from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlmodel import Session, SQLModel, func, select

from app.auth import (
    ensure_owner_or_admin,
    get_current_user,
    get_optional_current_user,
)
from app.database import get_session
from app.files import delete_image, save_image
from app.models import User
from app.models_diary import WorkoutEntry
from app.models_exercise import ExerciseDB
from app.models_program_series import ProgramSeriesItem
from app.notifications import notify_mentions
from app.models_program import (
    PROGRAM_IMAGE_SUBFOLDER,
    ProgramImageRead,
    program_description_images,
    ProgramCategory,
    ProgramComment,
    ProgramCommentCreate,
    ProgramCommentRead,
    ProgramCreate,
    ProgramDB,
    ProgramDifficulty,
    ProgramFavorite,
    ProgramFavoriteRead,
    ProgramRead,
    ProgramStructure,
    ProgramUpdate,
    ProgramVersionDB,
    ProgramVersionRead,
    ProgramVersionStatus,
    ProgramVersionSummary,
    bump_version_number,
    auto_scheme_problems,
    empty_structure,
    structure_exercise_ids,
)

router = APIRouter(prefix="/programs", tags=["programs"])


# =====================================================================
# Вспомогательные функции
# =====================================================================

def _get_program_or_404(program_id: int, session: Session) -> ProgramDB:
    program = session.get(ProgramDB, program_id)

    if program is None:
        raise HTTPException(status_code=404, detail="Программа не найдена")

    return program


def _ensure_can_view_program(program: ProgramDB, viewer: Optional[User]) -> None:
    """
    Черновик (программа без хотя бы одной опубликованной версии, п.3
    документа) виден только автору и администратору — как и
    непубликованные площадки/мероприятия не появляются в общих
    списках для остальных.
    """
    if program.is_published:
        return

    if viewer is not None and (
        viewer.id == program.author_id or viewer.is_admin
    ):
        return

    raise HTTPException(status_code=404, detail="Программа не найдена")


def _ensure_is_author(program: ProgramDB, current_user: User) -> None:
    ensure_owner_or_admin(
        program.author_id,
        current_user,
        detail="Редактировать эту программу может только её автор",
    )


def _ensure_can_delete_program(program: ProgramDB, current_user: User) -> None:
    """
    Как _ensure_is_author, но с формулировкой под удаление — по правам
    доступа это то же самое (ensure_owner_or_admin уже пускает
    администратора наравне с автором), разница только в тексте ошибки.
    """
    ensure_owner_or_admin(
        program.author_id,
        current_user,
        detail="Удалить эту программу может только её автор или администратор",
    )


def _trainings_count(program_id: int, session: Session) -> int:
    """
    Одна запись дневника со ссылкой на программу = одна тренировка по
    программе (п.8 документа) — считается прямым запросом, отдельного
    счётчика/состояния "прохождения" система не хранит (п.7).
    Импорт WorkoutEntry внутри функции — чтобы не заводить цикл
    импортов между models_diary.py и models_program.py на уровне
    модуля (models_diary.py ссылается на programversion по имени
    таблицы, а не импортирует этот файл, но симметрии ради держим
    зависимость только здесь, в роутере).
    """
    from app.models_diary import WorkoutEntry

    return session.exec(
        select(func.count()).where(WorkoutEntry.program_id == program_id)
    ).one()


def _favorites_count(program_id: int, session: Session) -> int:
    return session.exec(
        select(func.count()).where(ProgramFavorite.program_id == program_id)
    ).one()


def _is_favorited(program_id: int, viewer: Optional[User], session: Session) -> bool:
    if viewer is None:
        return False

    return (
        session.exec(
            select(ProgramFavorite).where(
                ProgramFavorite.program_id == program_id,
                ProgramFavorite.user_id == viewer.id,
            )
        ).first()
        is not None
    )


def _to_program_read(
    program: ProgramDB,
    session: Session,
    viewer: Optional[User],
) -> ProgramRead:
    author = session.get(User, program.author_id)

    return ProgramRead(
        **program.model_dump(),
        trainings_count=_trainings_count(program.id, session),
        favorites_count=_favorites_count(program.id, session),
        author_nickname=author.nickname if author else "?",
        author_avatar_url=author.avatar_url if author else None,
        is_favorited_by_viewer=_is_favorited(program.id, viewer, session),
    )


def _get_draft_version(program_id: int, session: Session) -> Optional[ProgramVersionDB]:
    """
    У программы в любой момент времени не больше одной черновой
    версии (см. create_program и publish_draft ниже — новый черновик
    заводится ровно тогда, когда предыдущий публикуется).
    """
    return session.exec(
        select(ProgramVersionDB).where(
            ProgramVersionDB.program_id == program_id,
            ProgramVersionDB.status == ProgramVersionStatus.draft.value,
        )
    ).first()


def _get_version_or_404(version_id: int, session: Session) -> ProgramVersionDB:
    version = session.get(ProgramVersionDB, version_id)

    if version is None:
        raise HTTPException(status_code=404, detail="Версия программы не найдена")

    return version


# =====================================================================
# Каталог программ
# =====================================================================

@router.get("/", response_model=List[ProgramRead])
def list_programs(
    difficulty: Optional[ProgramDifficulty] = None,
    category: Optional[ProgramCategory] = None,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> List[ProgramRead]:
    """
    Публичный каталог — только опубликованные программы (п.3: у
    черновика "предназначение" ещё не публиковалось никому, кроме
    автора). Собственные черновики автор видит через GET /programs/mine.
    """
    query = select(ProgramDB).where(ProgramDB.is_published == True)  # noqa: E712

    if difficulty is not None:
        query = query.where(ProgramDB.difficulty == difficulty.value)

    if category is not None:
        query = query.where(ProgramDB.category == category.value)

    programs = session.exec(query.order_by(ProgramDB.created_at.desc())).all()

    return [_to_program_read(program, session, viewer) for program in programs]


@router.get("/mine", response_model=List[ProgramRead])
def list_my_programs(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> List[ProgramRead]:
    """Программы текущего пользователя — включая ещё не опубликованные."""
    programs = session.exec(
        select(ProgramDB)
        .where(ProgramDB.author_id == current_user.id)
        .order_by(ProgramDB.created_at.desc())
    ).all()

    return [_to_program_read(program, session, current_user) for program in programs]


@router.get("/{program_id}", response_model=ProgramRead)
def get_program(
    program_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> ProgramRead:
    program = _get_program_or_404(program_id, session)
    _ensure_can_view_program(program, viewer)

    return _to_program_read(program, session, viewer)


def _delete_unreferenced_description_images(
    session: Session, urls: set[str]
) -> None:
    """
    Удаляет файлы картинок, на которые после сохранения не ссылается ни
    одна программа. Проверка по всем программам нужна на случай, если
    один и тот же адрес вставили в описания двух программ.
    """
    for url in urls:
        still_used = session.exec(
            select(ProgramDB.id).where(ProgramDB.description.contains(url)).limit(1)
        ).first()

        if still_used is None:
            delete_image(url)


@router.post("/", response_model=ProgramRead)
def create_program(
    data: ProgramCreate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ProgramRead:
    """
    Заводит программу и сразу же её первую черновую версию (п.20:
    "Создание программы → Черновик → Редактирование") — автор
    приступает к наполнению структуры сразу после создания, без
    отдельного шага "создать версию".
    """
    values = data.model_dump()
    # В таблице категория — обычная строка, а не элемент enum.
    values["category"] = data.category.value

    program = ProgramDB(**values, author_id=current_user.id)

    session.add(program)
    session.commit()
    session.refresh(program)

    draft = ProgramVersionDB(program_id=program.id, structure=empty_structure())
    session.add(draft)
    session.commit()

    return _to_program_read(program, session, current_user)


@router.put("/{program_id}", response_model=ProgramRead)
def update_program(
    program_id: int,
    data: ProgramUpdate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ProgramRead:
    program = _get_program_or_404(program_id, session)
    _ensure_is_author(program, current_user)

    images_before = program_description_images(program.description)

    updates = data.model_dump(exclude_unset=True)

    for field_name, value in updates.items():
        if field_name == "category":
            # Категория обязательна: явный null («не менять») её не
            # стирает, а в таблицу пишется строка, не элемент enum.
            if value is None:
                continue

            value = ProgramCategory(value).value

        setattr(program, field_name, value)

    program.updated_at = datetime.now(timezone.utc)

    session.add(program)
    session.commit()
    session.refresh(program)

    # Картинки, которых в тексте больше нет, удаляем с диска — уже после
    # коммита: иначе при сбое программа осталась бы со ссылками на
    # удалённые файлы.
    _delete_unreferenced_description_images(
        session, images_before - program_description_images(program.description)
    )

    return _to_program_read(program, session, current_user)


@router.delete("/{program_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_program(
    program_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    """
    Автор или администратор может удалить программу в любой момент,
    даже опубликованную и уже привязанную к чужим записям в дневниках.

    Раньше это было запрещено ради "исторической достоверности" (п.6
    документа), но по просьбе администрации портала это ограничение
    снято. Чтобы удаление не оставляло битых ссылок, записи дневников,
    указывавшие на эту программу или любую её версию, отвязываются:
    WorkoutEntry.program_id и program_version_id обнуляются.
    program_section/program_scheme — свободный текст, а не ссылка (см.
    комментарий у WorkoutEntry в models_diary.py) — не трогаем, он как
    был написан пользователем, так и остаётся видимым в записи.
    """
    program = _get_program_or_404(program_id, session)
    _ensure_can_delete_program(program, current_user)

    versions = session.exec(
        select(ProgramVersionDB).where(ProgramVersionDB.program_id == program_id)
    ).all()
    version_ids = [version.id for version in versions]

    # Порядок ниже важен: перед DELETE строки, на которую ссылается
    # внешний ключ, нужно сначала явным flush() применить все UPDATE,
    # обнуляющие эту ссылку — иначе на PostgreSQL DELETE упадёт с
    # ошибкой целостности (foreign key violation), даже если сами
    # обновления уже поставлены в очередь той же сессии. SQLite в
    # тестах эту проверку не делает вовсе, поэтому в дев-режиме такой
    # баг был не виден.

    # ProgramDB.current_version_id — тоже внешний ключ на programversion
    # (кэш "текущей" версии для показа, см. models_program.py).
    if program.current_version_id is not None:
        program.current_version_id = None
        session.add(program)
        session.flush()

    linked_entries = session.exec(
        select(WorkoutEntry).where(WorkoutEntry.program_id == program_id)
    ).all()
    for entry in linked_entries:
        entry.program_id = None
        entry.program_version_id = None
        session.add(entry)

    if version_ids:
        # На случай, если у записи почему-то остался program_version_id
        # без program_id (не должно происходить в обычном сценарии, но
        # это внешний ключ на удаляемую версию — обнуляем на всякий
        # случай, а не полагаемся на то, что такого не бывает).
        orphaned_version_entries = session.exec(
            select(WorkoutEntry).where(
                WorkoutEntry.program_version_id.in_(version_ids)
            )
        ).all()
        for entry in orphaned_version_entries:
            entry.program_id = None
            entry.program_version_id = None
            session.add(entry)

    session.flush()

    for version in versions:
        session.delete(version)

    session.flush()

    for comment in session.exec(
        select(ProgramComment).where(ProgramComment.program_id == program_id)
    ).all():
        session.delete(comment)

    for favorite in session.exec(
        select(ProgramFavorite).where(ProgramFavorite.program_id == program_id)
    ).all():
        session.delete(favorite)

    # Программа пропадает и из серий; сами серии остаются.
    for item in session.exec(
        select(ProgramSeriesItem).where(ProgramSeriesItem.program_id == program_id)
    ).all():
        session.delete(item)

    session.flush()

    description_images = program_description_images(program.description)

    session.delete(program)
    session.commit()

    _delete_unreferenced_description_images(session, description_images)


# --- Картинки описания программы -------------------------------------------

@router.post(
    "/{program_id}/images",
    response_model=ProgramImageRead,
    status_code=status.HTTP_201_CREATED,
)
async def upload_program_image(
    program_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ProgramImageRead:
    """
    Картинка для текста описания (редактор вставляет её адрес в текст).
    Загружает автор программы — поэтому только для уже созданной
    программы. Файлы, которые так и не попали в сохранённое описание,
    остаются на диске; ненужные после правки или удаления программы
    удаляются сами (см. _delete_unreferenced_description_images).
    """
    program = _get_program_or_404(program_id, session)
    _ensure_is_author(program, current_user)

    return ProgramImageRead(url=await save_image(file, PROGRAM_IMAGE_SUBFOLDER))


# --- Обложка программы (п.2 документа) -------------------------------------

@router.post("/{program_id}/cover", response_model=ProgramRead)
async def upload_program_cover(
    program_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ProgramRead:
    """
    Как афиша мероприятия (upload_event_poster в routers/events.py):
    если обложка уже была, старый файл удаляется с диска, чтобы не
    копились неиспользуемые файлы.
    """
    program = _get_program_or_404(program_id, session)
    _ensure_is_author(program, current_user)

    delete_image(program.cover_url)
    program.cover_url = await save_image(file, "programs")
    program.updated_at = datetime.now(timezone.utc)

    session.add(program)
    session.commit()
    session.refresh(program)

    return _to_program_read(program, session, current_user)


@router.delete("/{program_id}/cover", response_model=ProgramRead)
def delete_program_cover(
    program_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ProgramRead:
    program = _get_program_or_404(program_id, session)
    _ensure_is_author(program, current_user)

    delete_image(program.cover_url)
    program.cover_url = None
    program.updated_at = datetime.now(timezone.utc)

    session.add(program)
    session.commit()
    session.refresh(program)

    return _to_program_read(program, session, current_user)


# =====================================================================
# Версии программы
# =====================================================================

@router.get("/{program_id}/versions", response_model=List[ProgramVersionSummary])
def list_program_versions(
    program_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> List[ProgramVersionDB]:
    """
    Только опубликованные версии (п.4.1 "Исторические версии доступны
    для просмотра") — черновик не является версией, которую можно
    просматривать как историю, он отдаётся отдельным эндпоинтом ниже.
    """
    program = _get_program_or_404(program_id, session)
    _ensure_can_view_program(program, viewer)

    versions = session.exec(
        select(ProgramVersionDB)
        .where(
            ProgramVersionDB.program_id == program_id,
            ProgramVersionDB.status == ProgramVersionStatus.published.value,
        )
        .order_by(ProgramVersionDB.published_at)
    ).all()

    return list(versions)


@router.get("/{program_id}/versions/{version_id}", response_model=ProgramVersionRead)
def get_program_version(
    program_id: int,
    version_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> ProgramVersionDB:
    """
    Показывает конкретную версию целиком, со структурой — нужна и для
    просмотра истории, и для того, чтобы в старой записи дневника можно
    было открыть именно ту версию программы, по которой тренировался
    пользователь (п.6: "Сила на турниках — версия 1.1").
    """
    program = _get_program_or_404(program_id, session)
    _ensure_can_view_program(program, viewer)

    version = _get_version_or_404(version_id, session)

    if version.program_id != program_id:
        raise HTTPException(status_code=404, detail="Версия программы не найдена")

    if version.status == ProgramVersionStatus.draft.value:
        if viewer is None:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Просматривать черновик может только автор программы",
            )
        _ensure_is_author(program, viewer)

    return version


@router.get("/{program_id}/draft", response_model=ProgramVersionRead)
def get_program_draft(
    program_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ProgramVersionDB:
    program = _get_program_or_404(program_id, session)
    _ensure_is_author(program, current_user)

    draft = _get_draft_version(program_id, session)

    if draft is None:
        # Не должно случаться в обычном потоке (create_program всегда
        # заводит черновик, а publish_draft — тут же новый следующий),
        # но на всякий случай отвечаем понятной ошибкой, а не 500.
        raise HTTPException(
            status_code=404,
            detail="У программы сейчас нет редактируемого черновика",
        )

    return draft


@router.put("/{program_id}/draft", response_model=ProgramVersionRead)
def update_program_draft(
    program_id: int,
    data: ProgramStructure,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ProgramVersionDB:
    """
    Полностью заменяет содержимое черновика — редактор структуры на
    фронтенде хранит дерево целиком и отправляет его сюда при
    сохранении, частичных патчей вложенной структуры не предусмотрено
    (п.1: сама структура — целиком авторская, дробить её обновление на
    уровне API смысла не имеет).
    """
    program = _get_program_or_404(program_id, session)
    _ensure_is_author(program, current_user)

    draft = _get_draft_version(program_id, session)

    if draft is None:
        raise HTTPException(
            status_code=404,
            detail="У программы сейчас нет редактируемого черновика",
        )

    structure = data.model_dump(mode="json")

    # Ссылки на упражнения должны вести в базу: иначе у схемы осталась бы
    # ссылка в никуда (и пропали бы её мышцы на картинке).
    exercise_ids = structure_exercise_ids(structure)

    if exercise_ids:
        known = set(
            session.exec(
                select(ExerciseDB.id).where(ExerciseDB.id.in_(exercise_ids))
            ).all()
        )
        unknown = [item for item in exercise_ids if item not in known]

        if unknown:
            raise HTTPException(
                status_code=422,
                detail=(
                    "Этих упражнений нет в базе упражнений: "
                    + ", ".join(unknown)
                    + ". Выберите упражнение из списка или добавьте своё "
                    "текстом."
                ),
            )

    draft.structure = structure
    draft.updated_at = datetime.now(timezone.utc)

    session.add(draft)
    session.commit()
    session.refresh(draft)

    return draft


class ProgramPublishRequest(SQLModel):
    changelog: Optional[str] = None
    major: bool = False


@router.post("/{program_id}/publish", response_model=ProgramVersionRead)
def publish_draft(
    program_id: int,
    data: ProgramPublishRequest,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ProgramVersionDB:
    """
    Публикует текущий черновик (п.3: "создаётся новая редактируемая
    версия → автор вносит изменения → добавляет комментарий → публикует
    новую версию") и сразу заводит следующий черновик — его исходное
    содержимое клонируется из только что опубликованной версии, чтобы
    автор продолжал редактирование от актуального состояния, а не с
    чистого листа.
    """
    program = _get_program_or_404(program_id, session)
    _ensure_is_author(program, current_user)

    draft = _get_draft_version(program_id, session)

    if draft is None:
        raise HTTPException(
            status_code=404,
            detail="У программы сейчас нет редактируемого черновика",
        )

    # Автоматические схемы публикуются только заполненными целиком: по
    # ним пользователи проходят тренировку с таймерами, и неполная схема
    # не сработает. Черновик при этом можно сохранять неполным.
    problems = auto_scheme_problems(draft.structure)

    if problems:
        shown = "; ".join(problems[:5])
        rest = len(problems) - 5
        suffix = f" … и ещё {rest}" if rest > 0 else ""

        raise HTTPException(
            status_code=422,
            detail=(
                "Автоматические схемы заполнены не полностью, "
                f"опубликовать нельзя. {shown}{suffix}"
            ),
        )

    is_first_publish = not program.is_published

    if not is_first_publish and not (data.changelog and data.changelog.strip()):
        raise HTTPException(
            status_code=400,
            detail=(
                "Опишите, что изменилось в новой версии — это обязательно "
                "для всех публикаций, кроме самой первой (п.4 документа)."
            ),
        )

    now = datetime.now(timezone.utc)

    previous_number = None
    if program.current_version_id is not None:
        previous_version = session.get(ProgramVersionDB, program.current_version_id)
        previous_number = previous_version.version_number if previous_version else None

    draft.status = ProgramVersionStatus.published.value
    draft.version_number = bump_version_number(previous_number, major=data.major)
    draft.changelog = data.changelog.strip() if data.changelog else None
    draft.published_at = now
    draft.updated_at = now

    session.add(draft)
    session.commit()
    session.refresh(draft)

    program.is_published = True
    program.current_version_id = draft.id
    program.updated_at = now
    session.add(program)

    next_draft = ProgramVersionDB(
        program_id=program.id,
        # Клон структуры только что опубликованной версии — новый
        # черновик продолжает с того же места, а не с пустой структуры.
        structure=draft.structure,
    )
    session.add(next_draft)

    session.commit()

    return draft


# =====================================================================
# Избранное (п.9 документа)
# =====================================================================

@router.post("/{program_id}/favorite", response_model=ProgramFavoriteRead)
def add_program_favorite(
    program_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ProgramFavorite:
    program = _get_program_or_404(program_id, session)
    _ensure_can_view_program(program, current_user)

    existing = session.exec(
        select(ProgramFavorite).where(
            ProgramFavorite.program_id == program_id,
            ProgramFavorite.user_id == current_user.id,
        )
    ).first()

    if existing is not None:
        return existing

    favorite = ProgramFavorite(program_id=program_id, user_id=current_user.id)
    session.add(favorite)
    session.commit()
    session.refresh(favorite)

    return favorite


@router.delete("/{program_id}/favorite", status_code=status.HTTP_204_NO_CONTENT)
def remove_program_favorite(
    program_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    favorite = session.exec(
        select(ProgramFavorite).where(
            ProgramFavorite.program_id == program_id,
            ProgramFavorite.user_id == current_user.id,
        )
    ).first()

    if favorite is None:
        return

    session.delete(favorite)
    session.commit()


@router.get("/favorites/mine", response_model=List[ProgramRead])
def list_my_favorite_programs(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> List[ProgramRead]:
    """
    Назначение избранного — быстро найти программу заново (п.9), в том
    числе при выборе программы в форме записи дневника.
    """
    favorites = session.exec(
        select(ProgramFavorite).where(ProgramFavorite.user_id == current_user.id)
    ).all()

    programs = [
        session.get(ProgramDB, favorite.program_id) for favorite in favorites
    ]

    return [
        _to_program_read(program, session, current_user)
        for program in programs
        if program is not None
    ]


# =====================================================================
# Комментарии (п.19 документа)
# =====================================================================

COMMENT_MAX_LENGTH = 500


def _validate_comment_text(text: str) -> str:
    trimmed = text.strip()

    if len(trimmed) == 0:
        raise HTTPException(status_code=400, detail="Напишите текст комментария.")

    if len(trimmed) > COMMENT_MAX_LENGTH:
        raise HTTPException(
            status_code=400,
            detail=f"Комментарий не должен превышать {COMMENT_MAX_LENGTH} символов.",
        )

    return trimmed


@router.get("/{program_id}/comments", response_model=List[ProgramCommentRead])
def list_program_comments(
    program_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> List[ProgramComment]:
    program = _get_program_or_404(program_id, session)
    _ensure_can_view_program(program, viewer)

    comments = session.exec(
        select(ProgramComment)
        .where(ProgramComment.program_id == program_id)
        .order_by(ProgramComment.created_at)
    ).all()

    return list(comments)


@router.post("/{program_id}/comments", response_model=ProgramCommentRead)
def create_program_comment(
    program_id: int,
    data: ProgramCommentCreate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ProgramComment:
    program = _get_program_or_404(program_id, session)
    _ensure_can_view_program(program, current_user)

    text = _validate_comment_text(data.text)

    comment = ProgramComment(
        program_id=program_id,
        user_id=current_user.id,
        text=text,
    )

    session.add(comment)

    notify_mentions(
        session,
        text=text,
        actor=current_user,
        target_url=f"/programs/{program_id}",
        target_title=program.title,
    )

    session.commit()
    session.refresh(comment)

    return comment


def _get_program_comment_or_404(comment_id: int, session: Session) -> ProgramComment:
    comment = session.get(ProgramComment, comment_id)

    if comment is None:
        raise HTTPException(status_code=404, detail="Комментарий не найден")

    return comment


@router.put("/comments/{comment_id}", response_model=ProgramCommentRead)
def update_program_comment(
    comment_id: int,
    data: ProgramCommentCreate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ProgramComment:
    comment = _get_program_comment_or_404(comment_id, session)

    # Строго только автор, даже для админа — как и у комментариев
    # комплексов (см. update_complex_comment в routers/complexes.py).
    if comment.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Изменять этот комментарий может только его автор",
        )

    comment.text = _validate_comment_text(data.text)

    session.add(comment)
    session.commit()
    session.refresh(comment)

    return comment


@router.delete("/comments/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_program_comment(
    comment_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    comment = _get_program_comment_or_404(comment_id, session)

    ensure_owner_or_admin(
        comment.user_id,
        current_user,
        detail="Удалять этот комментарий может только его автор",
    )

    session.delete(comment)
    session.commit()


# =====================================================================
# Используется routers/diary.py при создании/изменении записи тренировки
# =====================================================================

def resolve_program_link(
    program_id: int,
    session: Session,
) -> ProgramVersionDB:
    """
    Проверяет, что на программу можно сослаться из дневника (п.7 MVP:
    "выбор версии автоматически"), и возвращает её текущую
    опубликованную версию — именно её id фиксируется в записи дневника
    (WorkoutEntry.program_version_id).

    Сослаться можно только на опубликованную программу: у черновика
    ещё нет версии, которую можно было бы "зафиксировать" как то, по
    чему тренировался пользователь.
    """
    program = session.get(ProgramDB, program_id)

    if program is None:
        raise HTTPException(status_code=404, detail="Программа не найдена")

    if not program.is_published or program.current_version_id is None:
        raise HTTPException(
            status_code=400,
            detail="Указать можно только опубликованную программу",
        )

    return session.get(ProgramVersionDB, program.current_version_id)


def find_scheme_exercise_ids(
    structure: Optional[dict],
    section_id: Optional[str],
    scheme_id: Optional[str],
) -> List[str]:
    """
    Упражнения из базы, на которые ссылаются блоки схемы (без повторов, в
    порядке появления); упражнения «своим текстом» не входят. Схема ищется
    по id так же, как в resolve_program_part; раздел сужает поиск, если
    указан. Если схемы нет в структуре — пустой список.
    """
    sections = (structure or {}).get("sections") or []

    for section_index, section in enumerate(sections, start=1):
        if section_id is not None and (
            section.get("id") or f"section-{section_index}"
        ) != section_id:
            continue

        for scheme_index, scheme in enumerate(
            section.get("schemes") or [], start=1
        ):
            found_id = scheme.get("id") or f"scheme-{section_index}-{scheme_index}"

            if found_id != scheme_id:
                continue

            ids: dict[str, None] = {}

            for block in scheme.get("blocks") or []:
                for item in block.get("items") or []:
                    exercise_id = item.get("exercise_id")

                    if exercise_id:
                        ids[exercise_id] = None

            return list(ids)

    return []


def resolve_program_part(
    version: Optional[ProgramVersionDB],
    section_id: Optional[str],
    scheme_id: Optional[str],
) -> tuple[Optional[str], Optional[str]]:
    """
    Проверяет, что раздел и схема есть в структуре версии программы, и
    возвращает их названия (section_name, scheme_name) — снимок для записи
    дневника. Раздел и схема необязательны: можно указать только раздел
    или ничего, но схема без раздела не бывает (схемы лежат в разделах).

    id считаются так же, как на фронтенде (api/mappers/program.ts): у
    старых данных без сохранённого id раздел получает "section-N", схема
    — "scheme-N-M" по месту в структуре.
    """
    if section_id is None and scheme_id is None:
        return None, None

    if section_id is None:
        raise HTTPException(
            status_code=400,
            detail="Чтобы указать схему, выберите раздел программы",
        )

    if version is None:
        raise HTTPException(
            status_code=400,
            detail="Раздел и схему можно указать только у программы",
        )

    sections = (version.structure or {}).get("sections") or []

    for section_index, section in enumerate(sections, start=1):
        if (section.get("id") or f"section-{section_index}") != section_id:
            continue

        section_name = (section.get("name") or "").strip() or None

        if scheme_id is None:
            return section_name, None

        for scheme_index, scheme in enumerate(
            section.get("schemes") or [], start=1
        ):
            found_id = scheme.get("id") or f"scheme-{section_index}-{scheme_index}"

            if found_id == scheme_id:
                return section_name, (scheme.get("name") or "").strip() or None

        raise HTTPException(
            status_code=400,
            detail="Такой схемы нет в выбранном разделе программы",
        )

    raise HTTPException(
        status_code=400,
        detail="Такого раздела нет в этой версии программы",
    )
