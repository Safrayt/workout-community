from datetime import datetime, timezone
from typing import List

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from app.auth import ensure_admin, get_current_user
from app.database import get_session
from app.diary_scheme import diary_scheme_exercise_ids
from app.files import delete_upload, save_image, save_video
from app.models import User
from app.models_complex import ComplexDB
from app.models_diary import WorkoutEntry
from app.models_scheme import SchemeDB, library_scheme_exercise_ids
from app.models_exercise import (
    ExerciseDB,
    ExerciseRead,
    ExerciseWrite,
    apply_exercise_write,
    exercise_from_db,
    make_unique_slug,
)
from app.models_program import (
    ProgramDB,
    ProgramVersionDB,
    structure_exercise_ids,
)

router = APIRouter(prefix="/exercises", tags=["exercises"])

# Подпапка в uploads/ для фото и видео упражнений (см. app/files.py).
MEDIA_SUBFOLDER = "exercises"


# =====================================================================
# База упражнений (таблица ExerciseDB, см. models_exercise.py). Читать
# может кто угодно (как каталог комплексов), добавлять, править и
# удалять — только администратор (см. ensure_admin в app/auth.py).
# =====================================================================


def _get_exercise_db_or_404(exercise_id: str, session: Session) -> ExerciseDB:
    row = session.get(ExerciseDB, exercise_id)

    if row is None:
        raise HTTPException(status_code=404, detail="Упражнение не найдено")

    return row


@router.get("/", response_model=List[ExerciseRead])
def list_exercises(session: Session = Depends(get_session)) -> List[ExerciseRead]:
    """Все упражнения в порядке показа — одинаково для всех пользователей."""
    rows = session.exec(
        select(ExerciseDB).order_by(ExerciseDB.position, ExerciseDB.id)
    ).all()

    return [exercise_from_db(row) for row in rows]


@router.get("/{exercise_id}", response_model=ExerciseRead)
def get_exercise(
    exercise_id: str, session: Session = Depends(get_session)
) -> ExerciseRead:
    return exercise_from_db(_get_exercise_db_or_404(exercise_id, session))


def _ensure_related_exercises_exist(
    data: ExerciseWrite, session: Session, exercise_id: str | None
) -> None:
    """
    Менее сложные и более сложные упражнения — это ссылки на другие
    упражнения базы: они должны существовать и не могут вести на само
    упражнение (exercise_id — id редактируемого; при создании его ещё нет).
    """
    related_ids = [*data.easier_exercise_ids, *data.harder_exercise_ids]

    if not related_ids:
        return

    if exercise_id is not None and exercise_id in related_ids:
        raise HTTPException(
            status_code=422,
            detail=(
                "Упражнение не может быть более простым или более сложным "
                "вариантом самого себя"
            ),
        )

    known = set(
        session.exec(
            select(ExerciseDB.id).where(ExerciseDB.id.in_(related_ids))
        ).all()
    )
    unknown = [item for item in related_ids if item not in known]

    if unknown:
        raise HTTPException(
            status_code=422,
            detail="Этих упражнений нет в базе: " + ", ".join(unknown),
        )


@router.post(
    "/", response_model=ExerciseRead, status_code=status.HTTP_201_CREATED
)
def create_exercise(
    data: ExerciseWrite,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ExerciseRead:
    ensure_admin(current_user, "Добавлять упражнения может только администратор")

    _ensure_related_exercises_exist(data, session, exercise_id=None)

    last_position = session.exec(
        select(ExerciseDB.position).order_by(ExerciseDB.position.desc())
    ).first()

    row = ExerciseDB(
        id=make_unique_slug(session, data.name, data.name_en),
        position=(last_position + 1) if last_position is not None else 0,
        name="",
        movement_type=data.movement_type,
    )
    apply_exercise_write(row, data)

    session.add(row)

    try:
        session.commit()
    except IntegrityError:
        # Два администратора одновременно добавили упражнение с одним и
        # тем же названием — редкий случай, достаточно повторить.
        session.rollback()
        raise HTTPException(
            status_code=409,
            detail="Не удалось сохранить упражнение, попробуйте ещё раз",
        )

    session.refresh(row)

    return exercise_from_db(row)


@router.put("/{exercise_id}", response_model=ExerciseRead)
def update_exercise(
    exercise_id: str,
    data: ExerciseWrite,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ExerciseRead:
    ensure_admin(
        current_user, "Редактировать упражнения может только администратор"
    )

    row = _get_exercise_db_or_404(exercise_id, session)

    _ensure_related_exercises_exist(data, session, exercise_id=exercise_id)

    apply_exercise_write(row, data)

    session.add(row)
    session.commit()
    session.refresh(row)

    return exercise_from_db(row)


@router.delete("/{exercise_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_exercise(
    exercise_id: str,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    ensure_admin(current_user, "Удалять упражнения может только администратор")

    row = _get_exercise_db_or_404(exercise_id, session)

    # Упражнение, которое входит в комплексы, удалять нельзя: у этих
    # комплексов осталась бы ссылка в никуда, а мышечная группа и
    # страница комплекса потеряли бы часть данных. Администратор
    # сначала убирает упражнение из комплексов (или заменяет его).
    used_in = [
        name
        for _complex_id, name, exercise_ids in session.exec(
            select(ComplexDB.id, ComplexDB.name, ComplexDB.exercise_ids)
        ).all()
        if exercise_id in (exercise_ids or [])
    ]

    if used_in:
        raise HTTPException(
            status_code=409,
            detail=(
                "Нельзя удалить упражнение — оно входит в комплексы: "
                + ", ".join(f"«{name}»" for name in used_in)
                + ". Сначала уберите его из этих комплексов."
            ),
        )

    # То же для программ: на упражнение ссылаются блоки схем (в том числе
    # в опубликованных версиях, которые менять нельзя, и в черновиках).
    program_ids = {
        program_id
        for program_id, structure in session.exec(
            select(ProgramVersionDB.program_id, ProgramVersionDB.structure)
        ).all()
        if exercise_id in structure_exercise_ids(structure)
    }

    if program_ids:
        titles = session.exec(
            select(ProgramDB.title).where(ProgramDB.id.in_(program_ids))
        ).all()

        raise HTTPException(
            status_code=409,
            detail=(
                "Нельзя удалить упражнение — оно используется в программах: "
                + ", ".join(f"«{title}»" for title in sorted(titles))
                + ". Сначала уберите его из схем этих программ."
            ),
        )

    # И для схем из раздела «Схемы».
    scheme_names = [
        name
        for name, scheme in session.exec(
            select(SchemeDB.name, SchemeDB.scheme)
        ).all()
        if exercise_id in library_scheme_exercise_ids(scheme)
    ]

    if scheme_names:
        raise HTTPException(
            status_code=409,
            detail=(
                "Нельзя удалить упражнение — оно используется в схемах: "
                + ", ".join(f"«{name}»" for name in sorted(scheme_names))
                + ". Сначала уберите его из этих схем."
            ),
        )

    # И для схем тренировок в дневниках: иначе из записей пропало бы, что
    # именно человек делал. Называем только число записей: чужие записи
    # могут быть приватными.
    diary_count = sum(
        1
        for scheme in session.exec(
            select(WorkoutEntry.scheme).where(WorkoutEntry.scheme.is_not(None))
        ).all()
        if exercise_id in diary_scheme_exercise_ids(scheme)
    )

    if diary_count:
        raise HTTPException(
            status_code=409,
            detail=(
                "Нельзя удалить упражнение — оно есть в схемах тренировок "
                f"в дневниках пользователей (записей: {diary_count})."
            ),
        )

    # И для других упражнений: оно может быть указано у них как менее
    # или более сложный вариант.
    related_names = [
        row.name
        for row in session.exec(
            select(ExerciseDB).where(ExerciseDB.id != exercise_id)
        ).all()
        if exercise_id in (row.easier_exercise_ids or [])
        or exercise_id in (row.harder_exercise_ids or [])
    ]

    if related_names:
        raise HTTPException(
            status_code=409,
            detail=(
                "Нельзя удалить упражнение — оно указано как менее или более "
                "сложное в упражнениях: "
                + ", ".join(f"«{name}»" for name in sorted(related_names))
                + ". Сначала уберите его из этих упражнений."
            ),
        )

    photo_url, video_url = row.photo_url, row.video_url

    session.delete(row)
    session.commit()

    # Файлы удаляем уже после того, как запись успешно удалена: если бы
    # коммит упал, упражнение осталось бы со ссылками на несуществующие
    # файлы. Стартовые фото/видео (статика фронтенда, /exercises/...)
    # delete_upload не трогает — он работает только с /uploads/.
    delete_upload(photo_url)
    delete_upload(video_url)


# =====================================================================
# Фото и видео. Загружаются отдельными запросами уже после того, как
# упражнение создано: так не остаётся "осиротевших" файлов от
# незавершённой формы, а замена файла сразу удаляет предыдущий.
# =====================================================================


def _save_media_url(
    row: ExerciseDB,
    field: str,
    new_url: str | None,
    session: Session,
) -> ExerciseRead:
    old_url = getattr(row, field)

    setattr(row, field, new_url)
    row.updated_at = datetime.now(timezone.utc)

    session.add(row)
    session.commit()
    session.refresh(row)

    # Старый файл удаляем после успешного коммита — по той же причине,
    # что и в delete_exercise.
    if old_url != new_url:
        delete_upload(old_url)

    return exercise_from_db(row)


@router.put("/{exercise_id}/photo", response_model=ExerciseRead)
async def upload_exercise_photo(
    exercise_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ExerciseRead:
    ensure_admin(
        current_user, "Загружать фото упражнений может только администратор"
    )

    row = _get_exercise_db_or_404(exercise_id, session)
    url = await save_image(file, MEDIA_SUBFOLDER)

    return _save_media_url(row, "photo_url", url, session)


@router.delete("/{exercise_id}/photo", response_model=ExerciseRead)
def delete_exercise_photo(
    exercise_id: str,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ExerciseRead:
    ensure_admin(
        current_user, "Удалять фото упражнений может только администратор"
    )

    row = _get_exercise_db_or_404(exercise_id, session)

    return _save_media_url(row, "photo_url", None, session)


@router.put("/{exercise_id}/video", response_model=ExerciseRead)
async def upload_exercise_video(
    exercise_id: str,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ExerciseRead:
    ensure_admin(
        current_user, "Загружать видео упражнений может только администратор"
    )

    row = _get_exercise_db_or_404(exercise_id, session)
    url = await save_video(file, MEDIA_SUBFOLDER)

    return _save_media_url(row, "video_url", url, session)


@router.delete("/{exercise_id}/video", response_model=ExerciseRead)
def delete_exercise_video(
    exercise_id: str,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> ExerciseRead:
    ensure_admin(
        current_user, "Удалять видео упражнений может только администратор"
    )

    row = _get_exercise_db_or_404(exercise_id, session)

    return _save_media_url(row, "video_url", None, session)
