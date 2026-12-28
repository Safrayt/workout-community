import logging
import re
import time
import zipfile
from datetime import date as date_type
from datetime import datetime, timedelta, timezone
from io import BytesIO
from pathlib import Path
from typing import List, Optional
from urllib.parse import quote

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    UploadFile,
    status,
)
from fastapi.responses import StreamingResponse
from sqlmodel import Session, select

from app.auth import ensure_admin, get_current_user, get_optional_current_user
from app.database import engine, get_session
from app.diary_scheme import (
    describe_diary_scheme,
    diary_scheme_exercise_ids,
    normalize_diary_scheme,
)
from app.exercise_stats import empty_volume, scheme_volume
from app.files import UPLOAD_ROOT, delete_image, save_image
from app.models import User
from app.models_notification import NotificationType
from app.models_playground import Playground
from app.program_stats import build_program_usage
from app.notifications import notify_mentions, notify_new_comment
from app.models_program import ProgramDB, ProgramVersionDB
from app.models_scheme import SchemeDB, can_view_scheme
from app.routers.complexes import clear_diary_link as _clear_complex_diary_link
from app.models_complex import ComplexCompletion, ComplexDB
from app.models_exercise import ExerciseDB
from app.routers.programs import (
    find_scheme_exercise_ids,
    resolve_program_link,
    resolve_program_part,
)
from app.workout_weather import temperature_for_entry
from app.models_diary import (
    ExerciseStatsRead,
    ExerciseWorkoutRead,
    MuscleLoadRead,
    ActivityMapMarker,
    Comment,
    CommentCreate,
    CommentRead,
    DiaryNote,
    DiaryNoteCreate,
    DiaryNotePhoto,
    DiaryNotePhotoRead,
    DiaryNoteRead,
    DiaryNoteUpdate,
    DiaryRecordType,
    PersonalTag,
    PersonalTagCreate,
    PersonalTagRead,
    PersonalTagUpdate,
    ProgramUsageRead,
    TimeOfDay,
    WorkoutEntry,
    WorkoutEntryCreate,
    WorkoutEntryPhoto,
    WorkoutEntryPhotoRead,
    WorkoutEntryRead,
    WorkoutEntrySchemeLink,
    WorkoutEntryUpdate,
)

router = APIRouter(prefix="/diary", tags=["diary"])

logger = logging.getLogger(__name__)

# Значения продублированы с фронтенда (см. utils/workoutTags.ts,
# constants/personalTags.ts, constants/workoutEntryPhotos.ts,
# constants/diaryNotes.ts, validation/comment.ts) — единого источника
# правды на два разных языка нет, так что при изменении лимита на
# фронте не забыть поправить и здесь.
MAX_TAGS_PER_ENTRY = 10
MAX_PERSONAL_TAGS = 50
MAX_TAG_NAME_LENGTH = 30
MAX_WORKOUT_ENTRY_PHOTOS = 5
# Сколько схем из раздела «Схемы» можно добавить в одну запись.
MAX_LIBRARY_SCHEMES_PER_ENTRY = 20
MAX_NOTE_TITLE_LENGTH = 100
COMMENT_MAX_LENGTH = 500


# --- Общие вспомогательные функции ------------------------------------

def _normalize_tag_name(name: str) -> str:
    """Совпадает с normalizeTagName на фронтенде: обрезаем края,
    схлопываем внутренние пробелы."""
    return re.sub(r"\s+", " ", name.strip())


def _check_diary_visible(owner: User, viewer: Optional[User]) -> None:
    """
    Дневник виден всем, если только владелец не скрыл его в настройках
    приватности — тогда доступ есть только самому владельцу.
    """
    if owner.diary_visible:
        return

    if viewer is not None and viewer.id == owner.id:
        return

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail="Дневник этого пользователя скрыт настройками приватности",
    )


def _get_target_user_or_404(user_id: int, session: Session) -> User:
    user = session.get(User, user_id)

    if user is None:
        raise HTTPException(status_code=404, detail="Пользователь не найден")

    return user


def _sync_personal_tags(
    user_id: int, tag_names: List[str], session: Session
) -> None:
    """
    Регистрирует новые теги записи как личные теги пользователя, если
    их ещё нет в каталоге — как registerUsedTags в
    PersonalTagsContext.tsx: тег, введённый прямо в форме записи, всё
    равно должен появиться в общем списке "Мои теги".
    """
    if not tag_names:
        return

    existing = session.exec(
        select(PersonalTag).where(PersonalTag.user_id == user_id)
    ).all()
    existing_keys = {tag.name.lower() for tag in existing}

    for name in tag_names:
        key = name.lower()

        if key in existing_keys:
            continue

        existing_keys.add(key)
        session.add(PersonalTag(user_id=user_id, name=name))


def _validate_tags(tags: List[str]) -> None:
    if len(tags) > MAX_TAGS_PER_ENTRY:
        raise HTTPException(
            status_code=400,
            detail=f"Можно добавить не более {MAX_TAGS_PER_ENTRY} тегов.",
        )


# =====================================================================
# Записи тренировок
# =====================================================================

def _lookup_entry_temperature(
    playground_id: Optional[int], entry_date, session: Session
) -> Optional[float]:
    """
    Температура воздуха на площадке записи (см. app/workout_weather.py)
    или None: площадки нет, погоду не удалось определить или дата
    записи не сегодняшняя. Сбой здесь не должен мешать сохранить запись.
    """
    if playground_id is None:
        return None

    playground = session.get(Playground, playground_id)

    if playground is None:
        return None

    try:
        return temperature_for_entry(
            playground.latitude, playground.longitude, entry_date
        )
    except Exception:
        logger.exception("Не удалось определить температуру для записи")
        return None


# Повторные попытки узнать температуру в фоне, если при сохранении
# записи MET не ответил: паузы перед попытками (секунды) и таймаут
# каждой. Нужны потому, что с сервера MET бывает медленным (таймаут
# на установке TLS-соединения), а короткая первая попытка не должна
# задерживать сохранение. Пустой кортеж отключает повторы (так в тестах).
_TEMPERATURE_RETRY_DELAYS_SECONDS: tuple[float, ...] = (10, 30, 120)
_TEMPERATURE_RETRY_TIMEOUT_SECONDS = 15


def _open_background_session() -> Session:
    """Своя сессия для фоновой задачи: сессия запроса к этому моменту закрыта."""
    return Session(engine)


def _retry_entry_temperature(entry_id: int) -> None:
    """
    Фоновая задача: добирает температуру записи, которую не удалось
    получить при сохранении. Каждый раз перечитывает запись — если её
    удалили, убрали площадку или температуру уже проставили (например,
    при редактировании), ничего не делает.
    """
    for delay in _TEMPERATURE_RETRY_DELAYS_SECONDS:
        time.sleep(delay)

        try:
            with _open_background_session() as session:
                entry = session.get(WorkoutEntry, entry_id)

                if (
                    entry is None
                    or entry.playground_id is None
                    or entry.temperature_c is not None
                ):
                    return

                playground = session.get(Playground, entry.playground_id)

                if playground is None:
                    return

                temperature = temperature_for_entry(
                    playground.latitude,
                    playground.longitude,
                    entry.date,
                    timeout=_TEMPERATURE_RETRY_TIMEOUT_SECONDS,
                )

                if temperature is not None:
                    entry.temperature_c = temperature
                    session.add(entry)
                    session.commit()
                    return
        except Exception:
            logger.exception("Повторная попытка узнать температуру не удалась")


def _schedule_temperature_retry(
    background_tasks: BackgroundTasks, entry: WorkoutEntry
) -> None:
    """
    Ставит повторные попытки, только если они имеют смысл: у записи
    есть площадка, температуры нет, а дата сегодняшняя (у MET нет
    истории — для старых записей температуру не получить никогда).
    ±1 день — запас на разницу часовых поясов; точную проверку
    делает temperature_for_entry.
    """
    if (
        entry.playground_id is None
        or entry.temperature_c is not None
        or entry.id is None
        or abs((entry.date - date_type.today()).days) > 1
    ):
        return

    background_tasks.add_task(_retry_entry_temperature, entry.id)


def _checked_scheme(raw: Optional[dict], session: Session) -> Optional[dict]:
    """Схема тренировки в том виде, в каком она сохраняется в записи."""
    try:
        scheme = normalize_diary_scheme(raw)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    exercise_ids = diary_scheme_exercise_ids(scheme)

    if exercise_ids:
        known = set(
            session.exec(
                select(ExerciseDB.id).where(ExerciseDB.id.in_(exercise_ids))
            ).all()
        )

        if any(item not in known for item in exercise_ids):
            raise HTTPException(
                status_code=422,
                detail=(
                    "В схеме есть упражнение, которого нет в базе упражнений. "
                    "Замените или уберите его."
                ),
            )

    return scheme


def _library_scheme_name(
    scheme_id: int, user: User, session: Session
) -> str:
    """
    Название схемы из раздела «Схемы», к которой привязывается запись.
    Привязать можно только схему, которую пользователь видит (публичную,
    свою; администратор — любую); иначе 422.
    """
    row = session.get(SchemeDB, scheme_id)

    if row is None or not can_view_scheme(row, user):
        raise HTTPException(
            status_code=422,
            detail="Схема не найдена. Возможно, её удалили или скрыли.",
        )

    return row.name


def _resolve_library_links(
    entry: Optional[WorkoutEntry],
    scheme_ids: List[int],
    user: User,
    session: Session,
) -> List[WorkoutEntrySchemeLink]:
    """
    Связи записи со схемами из раздела «Схемы» в том порядке, в каком
    схемы добавлены; повторы схем отбрасываются. Схему, с которой запись
    уже связана, не перепроверяем: её могли скрыть после записи, а запись
    от этого меняться не должна. Остальные должны быть видны
    пользователю, иначе 422. Ничего не меняет в записи: подставляет
    результат _set_library_links.
    """
    unique_ids = list(dict.fromkeys(scheme_ids))

    if len(unique_ids) > MAX_LIBRARY_SCHEMES_PER_ENTRY:
        raise HTTPException(
            status_code=422,
            detail=(
                "В запись можно добавить не больше "
                f"{MAX_LIBRARY_SCHEMES_PER_ENTRY} схем из раздела «Схемы»"
            ),
        )

    existing = {
        link.scheme_id: link
        for link in (entry.library_schemes if entry is not None else [])
        if link.scheme_id is not None
    }

    links: List[WorkoutEntrySchemeLink] = []

    for scheme_id in unique_ids:
        link = existing.get(scheme_id)

        if link is None:
            link = WorkoutEntrySchemeLink(
                scheme_id=scheme_id,
                scheme_name=_library_scheme_name(scheme_id, user, session),
            )

        links.append(link)

    return links


def _set_library_links(
    entry: WorkoutEntry, links: List[WorkoutEntrySchemeLink]
) -> None:
    """
    Заменяет связи записи со схемами. library_scheme_id и
    library_scheme_name держим равными первой из них — их читают старые
    клиенты.
    """
    for position, link in enumerate(links):
        link.position = position

    entry.library_schemes = links

    first = links[0] if links else None
    entry.library_scheme_id = first.scheme_id if first else None
    entry.library_scheme_name = first.scheme_name if first else None


@router.post("/entries", response_model=WorkoutEntryRead)
def create_workout_entry(
    data: WorkoutEntryCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> WorkoutEntry:
    _validate_tags(data.tags)

    entry_data = data.model_dump()
    # Не колонка записи: связи со схемами создаются отдельно ниже.
    entry_data.pop("library_scheme_ids", None)

    # Версия программы фиксируется сервером в момент создания записи
    # (см. UX-документ «Раздел Программы», п.6-7 MVP) — клиент выбирает
    # только программу, текущая опубликованная версия подставляется
    # автоматически и дальше не меняется, даже если программа потом
    # обновится (resolve_program_link в routers/programs.py).
    version = None

    if data.program_id is not None:
        version = resolve_program_link(data.program_id, session)
        entry_data["program_version_id"] = version.id if version else None

    # Раздел и схему выбирают из структуры этой версии: названия берём из
    # неё, а не из присланного текста. Без id (старый клиент) остаётся
    # текст как есть.
    if data.program_section_id or data.program_scheme_id:
        section_name, scheme_name = resolve_program_part(
            version, data.program_section_id, data.program_scheme_id
        )
        entry_data["program_section"] = section_name
        entry_data["program_scheme"] = scheme_name

    entry_data["scheme"] = _checked_scheme(data.scheme, session)

    library_scheme_ids = (
        data.library_scheme_ids
        if data.library_scheme_ids is not None
        else ([data.library_scheme_id] if data.library_scheme_id is not None else [])
    )
    library_links = _resolve_library_links(
        None, library_scheme_ids, current_user, session
    )

    entry = WorkoutEntry(**entry_data, user_id=current_user.id)
    _set_library_links(entry, library_links)

    # Температуру воздуха смотрим один раз — при создании записи с
    # площадкой — и сохраняем в записи.
    entry.temperature_c = _lookup_entry_temperature(
        entry.playground_id, entry.date, session
    )

    session.add(entry)
    _sync_personal_tags(current_user.id, data.tags, session)
    session.commit()
    session.refresh(entry)

    _schedule_temperature_retry(background_tasks, entry)

    return entry


def _visible_diary_user_ids(
    session: Session, viewer: Optional[User]
) -> set[int]:
    """
    Все пользователи, чей дневник виден в общей ленте (Home.tsx):
    у кого diary_visible=True, плюс сам смотрящий — свои записи он
    должен видеть в ленте, даже если сам их от других скрыл.

    is_feed_restricted — отдельное от diary_visible ограничение,
    накладываемое администратором (раздел "Пользователи"), а не
    самим пользователем: убирает его записи из ленты для ВСЕХ, в том
    числе для него самого — в отличие от diary_visible, здесь
    исключения для смотрящего нет, потому что это не его собственная
    настройка приватности. На страницу его дневника (просмотр по
    user_id) это не влияет — см. list_workout_entries/list_diary_notes,
    там эта проверка не применяется.
    """
    return {
        user.id
        for user in session.exec(select(User)).all()
        if not user.is_feed_restricted
        and (
            user.diary_visible
            or (viewer is not None and viewer.id == user.id)
        )
    }


def _is_private_record_visible(
    record_owner_id: int, is_private: bool, viewer: Optional[User]
) -> bool:
    """
    is_private — это приватность ОТДЕЛЬНОЙ записи ("Запись видна
    только мне" при создании), а не всего дневника (для этого есть
    User.diary_visible). Она жёстче: такую запись не видит вообще
    никто, кроме самого автора и администратора, даже если дневник в
    остальном открыт всем.
    """
    if not is_private:
        return True

    if viewer is None:
        return False

    return viewer.id == record_owner_id or viewer.is_admin


@router.get("/activity-map", response_model=List[ActivityMapMarker])
def get_activity_map(
    hours: int = 168,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> List[ActivityMapMarker]:
    """
    Карта "Активность на площадках" на Главной (HomeActivityMap) —
    сознательно игнорирует и diary_visible (User), и is_private/
    hide_from_feed (WorkoutEntry/DiaryNote): карта не показывает, КТО
    тренировался, только сам факт "здесь недавно кто-то был", а
    агрегированное число само по себе никого не деанонимизирует.
    Именно поэтому это отдельный агрегирующий эндпоинт, а не
    смягчение фильтров в list_workout_entries/list_diary_notes ниже —
    те отдают "сырые" записи (заголовок, текст, дату) с привязкой к
    playground_id, которые сами по себе узнаваемы и не должны
    попадать в браузер кого попало в обход приватности; здесь же
    наружу уходят только посчитанные на сервере числа.

    Доступен любому авторизованному пользователю (не только
    администратору) — в этом и весь смысл: анонимность сохраняется
    самим устройством ответа, а не ограничением того, кто его видит.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(hours=hours)

    entries = session.exec(
        select(WorkoutEntry).where(
            WorkoutEntry.playground_id != None,  # noqa: E711
            WorkoutEntry.created_at >= cutoff,
        )
    ).all()
    notes = session.exec(
        select(DiaryNote).where(
            DiaryNote.playground_id != None,  # noqa: E711
            DiaryNote.created_at >= cutoff,
        )
    ).all()

    markers: dict[int, ActivityMapMarker] = {}

    def _touch(playground_id: int, created_at: datetime, is_workout: bool) -> None:
        marker = markers.get(playground_id)

        if marker is None:
            marker = ActivityMapMarker(
                playground_id=playground_id,
                workout_count=0,
                note_count=0,
                last_activity_at=created_at,
            )
            markers[playground_id] = marker

        if is_workout:
            marker.workout_count += 1
        else:
            marker.note_count += 1

        if created_at > marker.last_activity_at:
            marker.last_activity_at = created_at

    for entry in entries:
        _touch(entry.playground_id, entry.created_at, is_workout=True)

    for note in notes:
        _touch(note.playground_id, note.created_at, is_workout=False)

    return list(markers.values())


def _exercise_ids_by_entry(
    session: Session, entries: list[WorkoutEntry]
) -> dict[int, set[str]]:
    """
    Какие упражнения из базы были в каждой записи: из схемы самой записи, а
    если её нет — из выбранной схемы программы (по версии, на которой
    записана тренировка), плюс из выполненных комплексов, привязанных к записи.
    """
    exercise_ids_by_entry: dict[int, set[str]] = {
        entry.id: set() for entry in entries if entry.id is not None
    }

    # Схемы программ: упражнения берём из версии, зафиксированной в записи.
    versions: dict[int, Optional[ProgramVersionDB]] = {}

    for entry in entries:
        # Своя схема записи показывает, что сделано на самом деле, —
        # схема программы тогда не учитывается.
        if entry.id is not None and entry.scheme:
            exercise_ids_by_entry[entry.id].update(
                diary_scheme_exercise_ids(entry.scheme)
            )
            continue

        if entry.id is None or not entry.program_version_id or not entry.program_scheme_id:
            continue

        if entry.program_version_id not in versions:
            versions[entry.program_version_id] = session.get(
                ProgramVersionDB, entry.program_version_id
            )

        version = versions[entry.program_version_id]

        if version is not None:
            exercise_ids_by_entry[entry.id].update(
                find_scheme_exercise_ids(
                    version.structure,
                    entry.program_section_id,
                    entry.program_scheme_id,
                )
            )

    # Выполненные комплексы, привязанные к записям.
    if exercise_ids_by_entry:
        complexes: dict[str, list[str]] = {}

        for completion in session.exec(
            select(ComplexCompletion).where(
                ComplexCompletion.diary_entry_id.in_(list(exercise_ids_by_entry))
            )
        ).all():
            if completion.diary_entry_id is None:
                continue

            if completion.complex_id not in complexes:
                complex_row = session.get(ComplexDB, completion.complex_id)
                complexes[completion.complex_id] = (
                    list(complex_row.exercise_ids or []) if complex_row else []
                )

            exercise_ids_by_entry[completion.diary_entry_id].update(
                complexes[completion.complex_id]
            )

    return exercise_ids_by_entry


@router.get("/exercise-stats", response_model=List[ExerciseStatsRead])
def get_exercise_stats(
    user_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> List[ExerciseStatsRead]:
    """
    Упражнения из тренировочных записей пользователя и объём по каждой
    записи — для раздела «Мои упражнения». Первыми идут те, что выполнялись
    позже всего. Приватность та же, что у списка записей.
    """
    owner = _get_target_user_or_404(user_id, session)
    _check_diary_visible(owner, viewer)

    entries = sorted(
        (
            entry
            for entry in session.exec(
                select(WorkoutEntry).where(WorkoutEntry.user_id == user_id)
            ).all()
            if _is_private_record_visible(entry.user_id, entry.is_private, viewer)
        ),
        key=lambda entry: (entry.date, entry.id),
    )
    exercise_ids_by_entry = _exercise_ids_by_entry(session, entries)
    workouts: dict[str, list[ExerciseWorkoutRead]] = {}

    for entry in entries:
        volumes = scheme_volume(entry.scheme)

        for exercise_id in sorted(exercise_ids_by_entry[entry.id]):
            workouts.setdefault(exercise_id, []).append(
                ExerciseWorkoutRead(
                    entry_id=entry.id,
                    date=entry.date,
                    title=entry.title,
                    time_of_day=entry.time_of_day,
                    **volumes.get(exercise_id, empty_volume()),
                )
            )

    return [
        ExerciseStatsRead(exercise_id=exercise_id, workouts=items)
        for exercise_id, items in sorted(
            workouts.items(),
            key=lambda pair: (pair[1][-1].date, len(pair[1])),
            reverse=True,
        )
    ]


@router.get("/program-stats", response_model=List[ProgramUsageRead])
def get_program_stats(
    user_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> List[ProgramUsageRead]:
    """
    Программы, по которым пользователь тренировался: сколько записей дневника
    с отмеченной программой, за какой период и сколько раз отмечена каждая
    схема — для отметок на страницах программ и раздела «Мои программы».
    Первыми идут программы, по которым тренировались позже всего.
    Приватность та же, что у списка записей: закрытый дневник виден только
    владельцу, а записи «только мне» — только владельцу и администратору.
    """
    owner = _get_target_user_or_404(user_id, session)
    _check_diary_visible(owner, viewer)

    entries = [
        entry
        for entry in session.exec(
            select(WorkoutEntry).where(
                WorkoutEntry.user_id == user_id,
                WorkoutEntry.program_id != None,  # noqa: E711
            )
        ).all()
        if _is_private_record_visible(entry.user_id, entry.is_private, viewer)
    ]

    return build_program_usage(entries)


# Самый длинный период для карты мышц (месяц с запасом): запрос читает записи
# и справочники, ограничиваем окно, чтобы он не превращался в выгрузку всего
# дневника.
MUSCLE_LOAD_MAX_DAYS = 31


@router.get("/muscle-load", response_model=MuscleLoadRead)
def get_muscle_load(
    user_id: int,
    date_from: date_type,
    date_to: date_type,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> MuscleLoadRead:
    """
    Какие мышцы нагружал пользователь за период [date_from, date_to]
    (включительно) — для карты мышц на странице профиля. Считается по
    записям дневника: упражнения из базы в схеме тренировки самой записи, а
    если её нет — в выбранной схеме программы (по версии, на которой
    записана тренировка), и в выполненных комплексах, привязанных к записи.
    Записи без схемы и комплексов ничего не дают.

    Приватность та же, что у списка записей: закрытый дневник виден только
    владельцу, а записи «только мне» — только владельцу и администратору.
    """
    if date_to < date_from or (date_to - date_from).days >= MUSCLE_LOAD_MAX_DAYS:
        raise HTTPException(
            status_code=400,
            detail=f"Период должен быть от 1 до {MUSCLE_LOAD_MAX_DAYS} дней",
        )

    owner = _get_target_user_or_404(user_id, session)
    _check_diary_visible(owner, viewer)

    entries = [
        entry
        for entry in session.exec(
            select(WorkoutEntry).where(
                WorkoutEntry.user_id == user_id,
                WorkoutEntry.date >= date_from,
                WorkoutEntry.date <= date_to,
            )
        ).all()
        if _is_private_record_visible(entry.user_id, entry.is_private, viewer)
    ]

    exercise_ids_by_entry = _exercise_ids_by_entry(session, entries)

    all_exercise_ids = set().union(*exercise_ids_by_entry.values())
    target: set[str] = set()
    auxiliary: set[str] = set()

    if all_exercise_ids:
        for exercise in session.exec(
            select(ExerciseDB).where(ExerciseDB.id.in_(all_exercise_ids))
        ).all():
            target.update(exercise.target_muscles or [])
            auxiliary.update(exercise.auxiliary_muscles or [])

    return MuscleLoadRead(
        date_from=date_from,
        date_to=date_to,
        target=sorted(target),
        # Мышца, которая где-то целевая, не может быть «вспомогательной».
        auxiliary=sorted(auxiliary - target),
        entries_total=len(entries),
        entries_with_data=sum(1 for ids in exercise_ids_by_entry.values() if ids),
    )


@router.get("/entries", response_model=List[WorkoutEntryRead])
def list_workout_entries(
    user_id: Optional[int] = None,
    include_hidden: bool = False,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> List[WorkoutEntry]:
    """
    Без user_id — общая лента (Home.tsx/HomeFeed): записи всех, чей
    дневник не скрыт настройками приватности, плюс собственные записи
    смотрящего в любом случае. С user_id — дневник одного конкретного
    пользователя (/u/:username/diary), с обычной проверкой
    diary_visible через _check_diary_visible.

    include_hidden=true — вкладка "Администрирование" на Главной
    (HomeFeed): администратор видит вообще все записи, включая
    скрытые приватностью. Проверка прав — по HTTP, а не только по
    скрытию кнопки на фронтенде, иначе достаточно было бы знать URL
    параметра, чтобы обойти приватность чужого дневника.
    """
    if include_hidden:
        if viewer is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Требуется авторизация",
            )

        ensure_admin(
            viewer,
            "Просматривать скрытые записи может только администратор",
        )

        all_entries = session.exec(select(WorkoutEntry)).all()

        return list(all_entries)

    if user_id is not None:
        owner = _get_target_user_or_404(user_id, session)
        _check_diary_visible(owner, viewer)

        entries = session.exec(
            select(WorkoutEntry).where(WorkoutEntry.user_id == user_id)
        ).all()

        return [
            e
            for e in entries
            if _is_private_record_visible(e.user_id, e.is_private, viewer)
        ]

    visible_user_ids = _visible_diary_user_ids(session, viewer)
    all_entries = session.exec(select(WorkoutEntry)).all()

    return [
        e
        for e in all_entries
        if e.user_id in visible_user_ids
        and _is_private_record_visible(e.user_id, e.is_private, viewer)
    ]


def _get_workout_entry_or_404(
    entry_id: int, session: Session
) -> WorkoutEntry:
    entry = session.get(WorkoutEntry, entry_id)

    if entry is None:
        raise HTTPException(status_code=404, detail="Запись не найдена")

    return entry


@router.get("/entries/{entry_id}", response_model=WorkoutEntryRead)
def get_workout_entry(
    entry_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> WorkoutEntry:
    entry = _get_workout_entry_or_404(entry_id, session)
    owner = _get_target_user_or_404(entry.user_id, session)
    _check_diary_visible(owner, viewer)

    # Проверка diary_visible выше — про весь дневник; is_private —
    # про эту конкретную запись, и её нужно проверить отдельно, иначе
    # прямая ссылка на приватную запись обходила бы её приватность.
    if not _is_private_record_visible(entry.user_id, entry.is_private, viewer):
        raise HTTPException(status_code=404, detail="Запись не найдена")

    return entry


def _ensure_entry_owner(entry: WorkoutEntry, current_user: User) -> None:
    if entry.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Изменять эту запись может только её автор",
        )


@router.put("/entries/{entry_id}", response_model=WorkoutEntryRead)
def update_workout_entry(
    entry_id: int,
    data: WorkoutEntryUpdate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> WorkoutEntry:
    entry = _get_workout_entry_or_404(entry_id, session)
    _ensure_entry_owner(entry, current_user)

    updates = data.model_dump(exclude_unset=True, exclude={"clear_program"})

    # Схему проверяем до всех остальных изменений: с ошибкой в ней
    # запись не меняется вовсе.
    if "scheme" in updates:
        updates["scheme"] = _checked_scheme(updates["scheme"], session)

    # Привязка к схеме из раздела «Схемы»: null снимает её. Ту же схему,
    # к которой запись уже привязана, не перепроверяем: её могли скрыть
    # после записи, а запись от этого меняться не должна.
    # library_scheme_ids заменяет все привязки списком, library_scheme_id
    # (старые клиенты) — одной схемой; null снимает привязки.
    library_links: Optional[List[WorkoutEntrySchemeLink]] = None
    new_library_ids = updates.pop("library_scheme_ids", None)
    old_library_id = updates.pop("library_scheme_id", None)
    updates.pop("library_scheme_name", None)

    if "library_scheme_ids" in data.model_fields_set:
        library_links = _resolve_library_links(
            entry, new_library_ids or [], current_user, session
        )
    elif "library_scheme_id" in data.model_fields_set:
        library_links = _resolve_library_links(
            entry,
            [old_library_id] if old_library_id is not None else [],
            current_user,
            session,
        )

    if "tags" in updates:
        _validate_tags(updates["tags"])
        _sync_personal_tags(current_user.id, updates["tags"], session)

    # Как и у отвязки записи дневника от выполнения комплекса
    # (ComplexCompletionUpdate.clear_diary_entry) — явный флаг, чтобы
    # отличить "программу не трогаем" от "уберите программу".
    if data.clear_program:
        entry.program_id = None
        entry.program_version_id = None
        entry.program_section = None
        entry.program_scheme = None
        entry.program_section_id = None
        entry.program_scheme_id = None
        updates.pop("program_id", None)
        updates.pop("program_section", None)
        updates.pop("program_scheme", None)
        updates.pop("program_section_id", None)
        updates.pop("program_scheme_id", None)
    elif "program_id" in updates:
        if updates["program_id"] is None:
            entry.program_version_id = None
            entry.program_section_id = None
            entry.program_scheme_id = None
        elif updates["program_id"] != entry.program_id:
            # Программу сменили: фиксируем её текущую версию. Раньше
            # версия пересчитывалась при каждом сохранении, где форма
            # присылала programId, и запись молча «переезжала» на новую
            # версию, хотя должна оставаться на той, по которой
            # тренировались. Раздел и схема прежней программы к новой не
            # относятся.
            version = resolve_program_link(updates["program_id"], session)
            entry.program_version_id = version.id if version else None
            entry.program_section_id = None
            entry.program_scheme_id = None

    # Раздел и схему проверяем по структуре версии, на которой записана
    # тренировка (при смене программы — по новой версии). Названия берём
    # из структуры, присланный текст в этом случае игнорируем.
    if "program_section_id" in updates or "program_scheme_id" in updates:
        target_program_id = updates.get("program_id", entry.program_id)
        section_id = updates.pop("program_section_id", None)
        scheme_id = updates.pop("program_scheme_id", None)

        if target_program_id is None and (section_id or scheme_id):
            raise HTTPException(
                status_code=400,
                detail="Сначала выберите программу",
            )

        version = (
            session.get(ProgramVersionDB, entry.program_version_id)
            if entry.program_version_id is not None
            else None
        )

        if section_id or scheme_id:
            section_name, scheme_name = resolve_program_part(
                version, section_id, scheme_id
            )
            updates["program_section"] = section_name
            updates["program_scheme"] = scheme_name

        entry.program_section_id = section_id or None
        entry.program_scheme_id = scheme_id or None

    previous_playground_id = entry.playground_id
    previous_date = entry.date

    for field_name, value in updates.items():
        setattr(entry, field_name, value)

    if library_links is not None:
        _set_library_links(entry, library_links)

    # Температура принадлежит площадке и дате записи: убрали площадку —
    # убираем и температуру; сменили площадку или дату — определяем
    # заново. Если запись не менялась в этом смысле, а температуры нет
    # (при создании сервис погоды не ответил), пробуем ещё раз: для
    # несегодняшней даты это бесплатно — запрос к сервису не делается.
    if entry.playground_id is None:
        entry.temperature_c = None
    elif (
        entry.playground_id != previous_playground_id
        or entry.date != previous_date
        or entry.temperature_c is None
    ):
        entry.temperature_c = _lookup_entry_temperature(
            entry.playground_id, entry.date, session
        )

    session.add(entry)
    session.commit()
    session.refresh(entry)

    _schedule_temperature_retry(background_tasks, entry)

    return entry


@router.delete("/entries/{entry_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_workout_entry(
    entry_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    entry = _get_workout_entry_or_404(entry_id, session)
    _ensure_entry_owner(entry, current_user)

    for photo in entry.photos:
        delete_image(photo.url)
        session.delete(photo)

    _delete_comments_for_record(entry_id, DiaryRecordType.workout, session)

    # Выполнения комплексов, подтверждённые этой записью, не
    # удаляются вместе с ней — только теряют подтверждающую ссылку
    # (см. app/routers/complexes.py:clear_diary_link и п.27
    # UX-документа по комплексам).
    _clear_complex_diary_link(entry_id, session)

    session.delete(entry)
    session.commit()


@router.post(
    "/entries/{entry_id}/photos",
    response_model=WorkoutEntryPhotoRead,
)
async def add_workout_entry_photo(
    entry_id: int,
    file: UploadFile = File(...),
    is_main: bool = Form(False),
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> WorkoutEntryPhoto:
    entry = _get_workout_entry_or_404(entry_id, session)
    _ensure_entry_owner(entry, current_user)

    if len(entry.photos) >= MAX_WORKOUT_ENTRY_PHOTOS:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Можно загрузить не более "
                f"{MAX_WORKOUT_ENTRY_PHOTOS} фотографий."
            ),
        )

    url = await save_image(file, "workout_entries")

    if is_main:
        for existing_photo in entry.photos:
            if existing_photo.is_main:
                existing_photo.is_main = False
                session.add(existing_photo)

    photo = WorkoutEntryPhoto(entry_id=entry_id, url=url, is_main=is_main)

    session.add(photo)
    session.commit()
    session.refresh(photo)

    return photo


@router.delete(
    "/entries/{entry_id}/photos/{photo_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_workout_entry_photo(
    entry_id: int,
    photo_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    entry = _get_workout_entry_or_404(entry_id, session)
    _ensure_entry_owner(entry, current_user)

    photo = session.get(WorkoutEntryPhoto, photo_id)

    if photo is None or photo.entry_id != entry_id:
        raise HTTPException(status_code=404, detail="Фото не найдено")

    delete_image(photo.url)
    session.delete(photo)
    session.commit()


@router.put(
    "/entries/{entry_id}/photos/{photo_id}/set-main",
    response_model=WorkoutEntryPhotoRead,
)
def set_main_workout_entry_photo(
    entry_id: int,
    photo_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> WorkoutEntryPhoto:
    """Делает фото главным (сняв отметку с остальных) — тот же
    паттерн, что и set_main_playground_photo в routers/playgrounds.py."""
    entry = _get_workout_entry_or_404(entry_id, session)
    _ensure_entry_owner(entry, current_user)

    target_photo = session.get(WorkoutEntryPhoto, photo_id)

    if target_photo is None or target_photo.entry_id != entry_id:
        raise HTTPException(status_code=404, detail="Фото не найдено")

    for photo in entry.photos:
        if photo.is_main and photo.id != photo_id:
            photo.is_main = False
            session.add(photo)

    target_photo.is_main = True
    session.add(target_photo)

    session.commit()
    session.refresh(target_photo)

    return target_photo


# =====================================================================
# Заметки дневника
# =====================================================================

@router.post("/notes", response_model=DiaryNoteRead)
def create_diary_note(
    data: DiaryNoteCreate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> DiaryNote:
    _validate_tags(data.tags)

    note = DiaryNote(**data.model_dump(), user_id=current_user.id)

    session.add(note)
    _sync_personal_tags(current_user.id, data.tags, session)
    session.commit()
    session.refresh(note)

    return note


@router.get("/notes", response_model=List[DiaryNoteRead])
def list_diary_notes(
    user_id: Optional[int] = None,
    include_hidden: bool = False,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> List[DiaryNote]:
    """Без user_id — общая лента, с ним — дневник одного пользователя.
    См. подробный комментарий у list_workout_entries — та же логика,
    включая include_hidden для вкладки "Администрирование"."""
    if include_hidden:
        if viewer is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Требуется авторизация",
            )

        ensure_admin(
            viewer,
            "Просматривать скрытые записи может только администратор",
        )

        all_notes = session.exec(select(DiaryNote)).all()

        return list(all_notes)

    if user_id is not None:
        owner = _get_target_user_or_404(user_id, session)
        _check_diary_visible(owner, viewer)

        notes = session.exec(
            select(DiaryNote).where(DiaryNote.user_id == user_id)
        ).all()

        return [
            n
            for n in notes
            if _is_private_record_visible(n.user_id, n.is_private, viewer)
        ]

    visible_user_ids = _visible_diary_user_ids(session, viewer)
    all_notes = session.exec(select(DiaryNote)).all()

    return [
        n
        for n in all_notes
        if n.user_id in visible_user_ids
        and _is_private_record_visible(n.user_id, n.is_private, viewer)
    ]


def _get_diary_note_or_404(note_id: int, session: Session) -> DiaryNote:
    note = session.get(DiaryNote, note_id)

    if note is None:
        raise HTTPException(status_code=404, detail="Заметка не найдена")

    return note


@router.get("/notes/{note_id}", response_model=DiaryNoteRead)
def get_diary_note(
    note_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> DiaryNote:
    note = _get_diary_note_or_404(note_id, session)
    owner = _get_target_user_or_404(note.user_id, session)
    _check_diary_visible(owner, viewer)

    if not _is_private_record_visible(note.user_id, note.is_private, viewer):
        raise HTTPException(status_code=404, detail="Заметка не найдена")

    return note


def _ensure_note_owner(note: DiaryNote, current_user: User) -> None:
    if note.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Изменять эту заметку может только её автор",
        )


@router.put("/notes/{note_id}", response_model=DiaryNoteRead)
def update_diary_note(
    note_id: int,
    data: DiaryNoteUpdate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> DiaryNote:
    note = _get_diary_note_or_404(note_id, session)
    _ensure_note_owner(note, current_user)

    updates = data.model_dump(exclude_unset=True)

    if updates.get("title") is not None and (
        len(updates["title"]) > MAX_NOTE_TITLE_LENGTH
    ):
        raise HTTPException(
            status_code=400,
            detail=(
                f"Заголовок не должен превышать "
                f"{MAX_NOTE_TITLE_LENGTH} символов."
            ),
        )

    if "tags" in updates:
        _validate_tags(updates["tags"])
        _sync_personal_tags(current_user.id, updates["tags"], session)

    for field_name, value in updates.items():
        setattr(note, field_name, value)

    session.add(note)
    session.commit()
    session.refresh(note)

    return note


@router.delete("/notes/{note_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_diary_note(
    note_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    note = _get_diary_note_or_404(note_id, session)
    _ensure_note_owner(note, current_user)

    for photo in note.photos:
        delete_image(photo.url)
        session.delete(photo)

    _delete_comments_for_record(note_id, DiaryRecordType.note, session)

    session.delete(note)
    session.commit()


@router.post("/notes/{note_id}/photos", response_model=DiaryNotePhotoRead)
async def add_diary_note_photo(
    note_id: int,
    file: UploadFile = File(...),
    is_main: bool = Form(False),
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> DiaryNotePhoto:
    note = _get_diary_note_or_404(note_id, session)
    _ensure_note_owner(note, current_user)

    if len(note.photos) >= MAX_WORKOUT_ENTRY_PHOTOS:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Можно загрузить не более "
                f"{MAX_WORKOUT_ENTRY_PHOTOS} фотографий."
            ),
        )

    url = await save_image(file, "diary_notes")

    if is_main:
        for existing_photo in note.photos:
            if existing_photo.is_main:
                existing_photo.is_main = False
                session.add(existing_photo)

    photo = DiaryNotePhoto(note_id=note_id, url=url, is_main=is_main)

    session.add(photo)
    session.commit()
    session.refresh(photo)

    return photo


@router.delete(
    "/notes/{note_id}/photos/{photo_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_diary_note_photo(
    note_id: int,
    photo_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    note = _get_diary_note_or_404(note_id, session)
    _ensure_note_owner(note, current_user)

    photo = session.get(DiaryNotePhoto, photo_id)

    if photo is None or photo.note_id != note_id:
        raise HTTPException(status_code=404, detail="Фото не найдено")

    delete_image(photo.url)
    session.delete(photo)
    session.commit()


@router.put(
    "/notes/{note_id}/photos/{photo_id}/set-main",
    response_model=DiaryNotePhotoRead,
)
def set_main_diary_note_photo(
    note_id: int,
    photo_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> DiaryNotePhoto:
    """Делает фото заметки главным — тот же паттерн, что и
    set_main_workout_entry_photo выше."""
    note = _get_diary_note_or_404(note_id, session)
    _ensure_note_owner(note, current_user)

    target_photo = session.get(DiaryNotePhoto, photo_id)

    if target_photo is None or target_photo.note_id != note_id:
        raise HTTPException(status_code=404, detail="Фото не найдено")

    for photo in note.photos:
        if photo.is_main and photo.id != photo_id:
            photo.is_main = False
            session.add(photo)

    target_photo.is_main = True
    session.add(target_photo)

    session.commit()
    session.refresh(target_photo)

    return target_photo


# =====================================================================
# Личные теги
# =====================================================================

@router.get("/tags", response_model=List[PersonalTagRead])
def list_personal_tags(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> List[PersonalTag]:
    """
    В отличие от записей/заметок, чужие теги никому не показываются —
    это личный инструмент организации, у него нет аналога
    privacySettings на фронтенде, поэтому просто всегда "свои".
    """
    tags = session.exec(
        select(PersonalTag).where(PersonalTag.user_id == current_user.id)
    ).all()

    return list(tags)


def _validate_tag_name(
    name: str,
    current_user: User,
    session: Session,
    exclude_id: Optional[int] = None,
) -> str:
    trimmed = _normalize_tag_name(name)

    if len(trimmed) == 0:
        raise HTTPException(status_code=400, detail="Введите название тега.")

    if len(trimmed) > MAX_TAG_NAME_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Название тега не должно превышать "
                f"{MAX_TAG_NAME_LENGTH} символов."
            ),
        )

    existing = session.exec(
        select(PersonalTag).where(PersonalTag.user_id == current_user.id)
    ).all()

    for tag in existing:
        if tag.id == exclude_id:
            continue

        if tag.name.lower() == trimmed.lower():
            raise HTTPException(
                status_code=400,
                detail=f"Тег «{trimmed}» уже существует.",
            )

    return trimmed


@router.post("/tags", response_model=PersonalTagRead)
def create_personal_tag(
    data: PersonalTagCreate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> PersonalTag:
    trimmed = _validate_tag_name(data.name, current_user, session)

    user_tags_count = session.exec(
        select(PersonalTag).where(PersonalTag.user_id == current_user.id)
    ).all()

    if len(user_tags_count) >= MAX_PERSONAL_TAGS:
        raise HTTPException(
            status_code=400,
            detail=(
                "Достигнут лимит тегов. Вы можете удалить ненужный тег, "
                "чтобы создать новый."
            ),
        )

    tag = PersonalTag(user_id=current_user.id, name=trimmed)

    session.add(tag)
    session.commit()
    session.refresh(tag)

    return tag


def _get_personal_tag_or_404(tag_id: int, session: Session) -> PersonalTag:
    tag = session.get(PersonalTag, tag_id)

    if tag is None:
        raise HTTPException(status_code=404, detail="Тег не найден")

    return tag


def _rename_tag_everywhere(
    user_id: int, old_name: str, new_name: str, session: Session
) -> None:
    """
    Переименование тега применяется ко всем записям и заметкам
    пользователя, где он использовался — как renameTagInEntries и
    renameTagInNotes на фронтенде: новый тег не "создаётся" отдельно,
    просто у существующих записей меняется строка в списке tags.
    """
    entries = session.exec(
        select(WorkoutEntry).where(WorkoutEntry.user_id == user_id)
    ).all()

    for entry in entries:
        if old_name in entry.tags:
            entry.tags = [
                new_name if t == old_name else t for t in entry.tags
            ]
            # Убираем возможный дубль, если new_name уже был в списке.
            entry.tags = list(dict.fromkeys(entry.tags))
            session.add(entry)

    notes = session.exec(
        select(DiaryNote).where(DiaryNote.user_id == user_id)
    ).all()

    for note in notes:
        if old_name in note.tags:
            note.tags = [
                new_name if t == old_name else t for t in note.tags
            ]
            note.tags = list(dict.fromkeys(note.tags))
            session.add(note)


def _remove_tag_everywhere(
    user_id: int, tag_name: str, session: Session
) -> None:
    entries = session.exec(
        select(WorkoutEntry).where(WorkoutEntry.user_id == user_id)
    ).all()

    for entry in entries:
        if tag_name in entry.tags:
            entry.tags = [t for t in entry.tags if t != tag_name]
            session.add(entry)

    notes = session.exec(
        select(DiaryNote).where(DiaryNote.user_id == user_id)
    ).all()

    for note in notes:
        if tag_name in note.tags:
            note.tags = [t for t in note.tags if t != tag_name]
            session.add(note)


@router.put("/tags/{tag_id}", response_model=PersonalTagRead)
def rename_personal_tag(
    tag_id: int,
    data: PersonalTagUpdate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> PersonalTag:
    tag = _get_personal_tag_or_404(tag_id, session)

    if tag.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Изменять этот тег может только его владелец",
        )

    trimmed = _validate_tag_name(
        data.name, current_user, session, exclude_id=tag_id
    )

    if trimmed != tag.name:
        _rename_tag_everywhere(current_user.id, tag.name, trimmed, session)
        tag.name = trimmed
        session.add(tag)

    session.commit()
    session.refresh(tag)

    return tag


@router.delete("/tags/{tag_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_personal_tag(
    tag_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    tag = _get_personal_tag_or_404(tag_id, session)

    if tag.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Удалять этот тег может только его владелец",
        )

    _remove_tag_everywhere(current_user.id, tag.name, session)

    session.delete(tag)
    session.commit()


# =====================================================================
# Комментарии к записям дневника
# =====================================================================

def _delete_comments_for_record(
    record_id: int, record_type: DiaryRecordType, session: Session
) -> None:
    comments = session.exec(
        select(Comment).where(
            Comment.record_id == record_id,
            Comment.record_type == record_type,
        )
    ).all()

    for comment in comments:
        session.delete(comment)


@router.get("/comments/all", response_model=List[CommentRead])
def list_all_comments(session: Session = Depends(get_session)) -> List[Comment]:
    """
    Абсолютно все комментарии по всем записям и заметкам — без
    фильтров. Нужен главной странице (Home.tsx/HomeFeed) для счётчика
    комментариев у каждого элемента общей ленты: там одновременно
    показываются записи разных пользователей, делать по отдельному
    запросу на каждую было бы неоправданно.

    Публичный, без авторизации — то же обоснование, что и у
    GET /events/registrations: это не приватные данные (комментарии
    видно под любой открытой записью, включая чужие).

    Путь "/comments/all" не пересекается с "/comments/{comment_id}"
    (тот объявлен только для PUT/DELETE, не для GET), так что здесь,
    в отличие от /events/registrations, порядок объявления маршрутов
    ни на что не влияет.
    """
    return list(session.exec(select(Comment)).all())


@router.get("/comments", response_model=List[CommentRead])
def list_comments(
    record_id: int,
    record_type: DiaryRecordType,
    session: Session = Depends(get_session),
) -> List[Comment]:
    comments = session.exec(
        select(Comment).where(
            Comment.record_id == record_id,
            Comment.record_type == record_type,
        )
    ).all()

    return list(comments)


@router.post("/comments", response_model=CommentRead)
def create_comment(
    record_id: int,
    record_type: DiaryRecordType,
    data: CommentCreate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> Comment:
    trimmed = data.text.strip()

    if len(trimmed) == 0:
        raise HTTPException(
            status_code=400, detail="Напишите текст комментария."
        )

    if len(trimmed) > COMMENT_MAX_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Комментарий не должен превышать "
                f"{COMMENT_MAX_LENGTH} символов."
            ),
        )

    # Комментировать можно только то, что реально существует.
    if record_type == DiaryRecordType.workout:
        record = _get_workout_entry_or_404(record_id, session)
        target_path = f"diary/{record_id}"
        target_title = record.title
    else:
        record = _get_diary_note_or_404(record_id, session)
        target_path = f"diary/notes/{record_id}"
        target_title = record.title

    # Канонический адрес записи — в дневнике её автора:
    # /u/<ник автора>/diary/<id> (см. utils/diaryPaths.ts на фронтенде).
    # Ник кодируем целиком (safe=""), в нём может быть что угодно,
    # включая "/" — фронтенд раскодирует его через useParams().
    # Автора не нашли (не должно случаться) — старый адрес
    # /diary/<id>: фронтенд перекинет его на канонический сам.
    record_author = session.get(User, record.user_id)
    target_url = (
        f"/u/{quote(record_author.nickname, safe='')}/{target_path}"
        if record_author
        else f"/{target_path}"
    )

    comment = Comment(
        record_id=record_id,
        record_type=record_type,
        user_id=current_user.id,
        text=trimmed,
    )

    session.add(comment)

    notify_new_comment(
        session,
        recipient_ids=[record.user_id],
        actor=current_user,
        type=NotificationType.diary_comment,
        target_url=target_url,
        target_title=target_title,
    )

    notify_mentions(
        session,
        text=trimmed,
        actor=current_user,
        target_url=target_url,
        target_title=target_title,
    )

    session.commit()
    session.refresh(comment)

    return comment


@router.put("/comments/{comment_id}", response_model=CommentRead)
def update_comment(
    comment_id: int,
    data: CommentCreate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> Comment:
    comment = session.get(Comment, comment_id)

    if comment is None:
        raise HTTPException(status_code=404, detail="Комментарий не найден")

    if comment.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Изменять этот комментарий может только его автор",
        )

    trimmed = data.text.strip()

    if len(trimmed) == 0:
        raise HTTPException(
            status_code=400, detail="Напишите текст комментария."
        )

    if len(trimmed) > COMMENT_MAX_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Комментарий не должен превышать "
                f"{COMMENT_MAX_LENGTH} символов."
            ),
        )

    comment.text = trimmed

    session.add(comment)
    session.commit()
    session.refresh(comment)

    return comment


@router.delete(
    "/comments/{comment_id}", status_code=status.HTTP_204_NO_CONTENT
)
def delete_comment(
    comment_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    comment = session.get(Comment, comment_id)

    if comment is None:
        raise HTTPException(status_code=404, detail="Комментарий не найден")

    if comment.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Удалять этот комментарий может только его автор",
        )

    session.delete(comment)
    session.commit()


# --- Экспорт дневника (кнопка "Скачать записи" на странице /diary) --------

_TIME_OF_DAY_LABELS = {
    TimeOfDay.morning: "утро",
    TimeOfDay.day: "день",
    TimeOfDay.evening: "вечер",
    TimeOfDay.night: "ночь",
}


def _resolve_upload_path(url: str) -> Optional[Path]:
    """Превращает сохранённый в БД url вида "/uploads/xxx/yyy.jpg" в
    путь на диске — url всегда относительный (см. app/files.py:
    save_image), абсолютный адрес бэкенда в нём не хранится."""
    prefix = "/uploads/"

    if not url.startswith(prefix):
        return None

    return UPLOAD_ROOT / url[len(prefix):]


@router.get("/export")
def export_diary(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> StreamingResponse:
    """
    Личный архив дневника — по кнопке "Скачать записи" на странице
    /diary. Отдаёт ZIP с читаемым текстовым файлом diary.txt (все
    тренировки и заметки одним хронологическим списком, с площадкой,
    программой и тегами) и папкой photos/ со всеми прикреплёнными
    фотографиями.

    Это личный экспорт для самого автора, а не публичный вид дневника:
    сюда попадают и приватные записи, и то, что скрыто из общей ленты
    (is_private/hide_from_feed) — эти флаги влияют только на то, что
    видят ДРУГИЕ пользователи, а не на то, что видит сам автор.
    """
    workout_entries = session.exec(
        select(WorkoutEntry)
        .where(WorkoutEntry.user_id == current_user.id)
        .order_by(WorkoutEntry.date, WorkoutEntry.created_at)
    ).all()

    notes = session.exec(
        select(DiaryNote)
        .where(DiaryNote.user_id == current_user.id)
        .order_by(DiaryNote.date, DiaryNote.created_at)
    ).all()

    # Единый хронологический список вперемешку — именно так дневник и
    # ведётся на самом деле, разносить на "сначала все тренировки,
    # потом все заметки" было бы менее естественным для читателя.
    combined = [
        (entry.date, entry.created_at, "workout", entry) for entry in workout_entries
    ] + [
        (note.date, note.created_at, "note", note) for note in notes
    ]
    combined.sort(key=lambda item: (item[0], item[1]))

    playground_ids = {
        record.playground_id
        for _, _, _, record in combined
        if record.playground_id is not None
    }
    playgrounds = {}
    if playground_ids:
        for playground in session.exec(
            select(Playground).where(Playground.id.in_(playground_ids))
        ).all():
            playgrounds[playground.id] = playground

    program_ids = {
        record.program_id
        for _, _, kind, record in combined
        if kind == "workout" and record.program_id is not None
    }
    programs = {}
    if program_ids:
        for program in session.exec(
            select(ProgramDB).where(ProgramDB.id.in_(program_ids))
        ).all():
            programs[program.id] = program

    version_ids = {
        record.program_version_id
        for _, _, kind, record in combined
        if kind == "workout" and record.program_version_id is not None
    }
    versions = {}
    if version_ids:
        for version in session.exec(
            select(ProgramVersionDB).where(ProgramVersionDB.id.in_(version_ids))
        ).all():
            versions[version.id] = version

    scheme_exercise_ids = {
        exercise_id
        for entry in workout_entries
        for exercise_id in diary_scheme_exercise_ids(entry.scheme)
    }
    exercise_names: dict[str, str] = {}
    apparatus_ids: frozenset[str] = frozenset()
    if scheme_exercise_ids:
        rows = session.exec(
            select(ExerciseDB.id, ExerciseDB.name, ExerciseDB.direction).where(
                ExerciseDB.id.in_(scheme_exercise_ids)
            )
        ).all()
        exercise_names = {row_id: name for row_id, name, _ in rows}
        apparatus_ids = frozenset(
            row_id for row_id, _, direction in rows if direction in ("expanders", "free_weights", "machines")
        )

    lines: List[str] = [
        f"Дневник тренировок — {current_user.nickname}",
        f"Экспортировано: {datetime.now(timezone.utc).strftime('%d.%m.%Y %H:%M')} UTC",
        f"Всего записей: {len(combined)}",
        "=" * 60,
        "",
    ]

    zip_buffer = BytesIO()

    with zipfile.ZipFile(zip_buffer, "w", zipfile.ZIP_DEFLATED) as zip_file:
        for date_value, _, kind, record in combined:
            lines.append(
                f"{date_value.strftime('%d.%m.%Y')} — "
                f"{'Тренировка' if kind == 'workout' else 'Заметка'}"
            )

            if kind == "workout":
                if record.title:
                    lines.append(f"Название: {record.title}")

                if record.time_of_day:
                    lines.append(
                        "Время суток: "
                        + _TIME_OF_DAY_LABELS.get(
                            record.time_of_day, record.time_of_day
                        )
                    )

                if record.playground_id in playgrounds:
                    lines.append(
                        f"Площадка: {playgrounds[record.playground_id].name}"
                    )

                if record.program_id in programs:
                    program = programs[record.program_id]
                    version = versions.get(record.program_version_id)
                    version_suffix = (
                        f", версия {version.version_number}"
                        if version and version.version_number
                        else ""
                    )
                    lines.append(f"Программа: {program.title}{version_suffix}")

                    if record.program_section:
                        lines.append(f"Раздел программы: {record.program_section}")

                    if record.program_scheme:
                        lines.append(f"Схема программы: {record.program_scheme}")

                if record.description:
                    lines.append(f"Описание: {record.description}")

                if record.scheme:
                    lines.append("Схема тренировки:")
                    lines.extend(
                        describe_diary_scheme(
                            record.scheme, exercise_names, apparatus_ids
                        )
                    )

                photos = record.photos
            else:
                if record.title:
                    lines.append(f"Заголовок: {record.title}")

                if record.playground_id in playgrounds:
                    lines.append(
                        f"Площадка: {playgrounds[record.playground_id].name}"
                    )

                lines.append(f"Текст: {record.text}")

                photos = record.photos

            if record.tags:
                lines.append(f"Теги: {', '.join(record.tags)}")

            if record.is_private:
                lines.append("(запись помечена как видимая только вам)")
            elif record.hide_from_feed:
                lines.append("(запись скрыта из общей ленты)")

            for photo_index, photo in enumerate(photos, start=1):
                source_path = _resolve_upload_path(photo.url)

                if source_path is None or not source_path.exists():
                    continue

                extension = Path(photo.url).suffix or ".jpg"
                archive_name = (
                    f"photos/{date_value.isoformat()}_{kind}_"
                    f"{record.id}_{photo_index}{extension}"
                )
                zip_file.write(source_path, archive_name)
                lines.append(f"Фото: {archive_name}")

            lines.append("")

        zip_file.writestr("diary.txt", "\n".join(lines))

    zip_buffer.seek(0)

    return StreamingResponse(
        zip_buffer,
        media_type="application/zip",
        headers={
            "Content-Disposition": 'attachment; filename="diary-export.zip"'
        },
    )
