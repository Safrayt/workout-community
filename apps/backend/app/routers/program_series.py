from datetime import datetime, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlmodel import Session, select

from app.auth import ensure_admin, get_current_user, get_optional_current_user
from app.database import get_session
from app.files import delete_image, save_image
from app.models import User
from app.models_program import ProgramDB, ProgramRead
from app.models_program_series import (
    MAX_PROGRAM_SERIES_DESCRIPTION_LENGTH,
    MAX_PROGRAM_SERIES_NAME_LENGTH,
    MAX_PROGRAM_SERIES_NOTE_LENGTH,
    MAX_PROGRAM_SERIES_POSITION,
    MAX_PROGRAM_SERIES_PROGRAMS,
    MAX_PROGRAM_SERIES_SUMMARY_LENGTH,
    PROGRAM_SERIES_COVER_SUBFOLDER,
    ProgramSeriesCreate,
    ProgramSeriesDB,
    ProgramSeriesItem,
    ProgramSeriesRead,
    ProgramSeriesUpdate,
)
from app.models_scheme import clean_scheme_text
from app.routers.programs import _to_program_read

# Отдельный префикс, а не /programs/series: там уже живёт /programs/{id}.
router = APIRouter(prefix="/program-series", tags=["program-series"])

_TEXT_FIELDS = {
    "summary": (MAX_PROGRAM_SERIES_SUMMARY_LENGTH, "Краткое описание"),
    "description": (MAX_PROGRAM_SERIES_DESCRIPTION_LENGTH, "Описание"),
    "label": (MAX_PROGRAM_SERIES_NOTE_LENGTH, "Подпись"),
    "level": (MAX_PROGRAM_SERIES_NOTE_LENGTH, "Уровень"),
    "duration": (MAX_PROGRAM_SERIES_NOTE_LENGTH, "Продолжительность"),
}


def _require_admin(current_user: User = Depends(get_current_user)) -> User:
    ensure_admin(current_user, "Сериями управляет только администратор")

    return current_user


def _get_series_or_404(series_id: int, session: Session) -> ProgramSeriesDB:
    row = session.get(ProgramSeriesDB, series_id)

    if row is None:
        raise HTTPException(status_code=404, detail="Серия не найдена")

    return row


def _is_admin(viewer: Optional[User]) -> bool:
    return viewer is not None and viewer.is_admin


def _can_view_program(program: ProgramDB, viewer: Optional[User]) -> bool:
    """Опубликованную программу видят все, черновик — автор и администратор."""
    if program.is_published:
        return True

    return viewer is not None and (
        viewer.id == program.author_id or viewer.is_admin
    )


def _visible_program_ids(
    series_ids: List[int], session: Session, viewer: Optional[User]
) -> Dict[int, List[int]]:
    """Для каждой серии — id доступных смотрящему программ в порядке серии."""
    result: Dict[int, List[int]] = {series_id: [] for series_id in series_ids}

    if not series_ids:
        return result

    pairs = session.exec(
        select(ProgramSeriesItem, ProgramDB)
        .join(ProgramDB, ProgramDB.id == ProgramSeriesItem.program_id)
        .where(ProgramSeriesItem.series_id.in_(series_ids))
        .order_by(ProgramSeriesItem.position, ProgramSeriesItem.id)
    ).all()

    for item, program in pairs:
        if _can_view_program(program, viewer):
            result[item.series_id].append(program.id)

    return result


def _to_read(row: ProgramSeriesDB, program_ids: List[int]) -> ProgramSeriesRead:
    return ProgramSeriesRead(
        **row.model_dump(),
        program_ids=program_ids,
        programs_count=len(program_ids),
    )


def _read_one(
    row: ProgramSeriesDB, session: Session, viewer: Optional[User]
) -> ProgramSeriesRead:
    return _to_read(row, _visible_program_ids([row.id], session, viewer)[row.id])


def _get_visible_series_or_404(
    series_id: int, session: Session, viewer: Optional[User]
) -> ProgramSeriesRead:
    read = _read_one(_get_series_or_404(series_id, session), session, viewer)

    # Пустую для смотрящего серию не показываем и не подтверждаем.
    if read.programs_count == 0 and not _is_admin(viewer):
        raise HTTPException(status_code=404, detail="Серия не найдена")

    return read


def _checked_fields(values: dict) -> dict:
    """Проверенные и очищенные значения полей; 422 — если с ними не так."""
    result = dict(values)

    try:
        if "name" in result:
            result["name"] = clean_scheme_text(
                result["name"], MAX_PROGRAM_SERIES_NAME_LENGTH, "Название"
            )

            if not result["name"]:
                raise ValueError("Укажите название серии")

        for field, (limit, label) in _TEXT_FIELDS.items():
            if field in result:
                result[field] = clean_scheme_text(
                    (result[field] or "").replace("\x00", ""), limit, label
                )

        if "position" in result:
            if result["position"] is None:
                del result["position"]
            elif not 0 <= result["position"] <= MAX_PROGRAM_SERIES_POSITION:
                raise ValueError(
                    f"Порядок — число от 0 до {MAX_PROGRAM_SERIES_POSITION}"
                )

        if "is_ordered" in result and result["is_ordered"] is None:
            del result["is_ordered"]
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    return result


def _checked_program_ids(program_ids: List[int], session: Session) -> List[int]:
    unique = list(dict.fromkeys(program_ids))

    if len(unique) > MAX_PROGRAM_SERIES_PROGRAMS:
        raise HTTPException(
            status_code=422,
            detail=(
                f"В серии не может быть больше "
                f"{MAX_PROGRAM_SERIES_PROGRAMS} программ"
            ),
        )

    known = set(
        session.exec(select(ProgramDB.id).where(ProgramDB.id.in_(unique))).all()
    )

    if any(program_id not in known for program_id in unique):
        raise HTTPException(
            status_code=422,
            detail="Одной из выбранных программ больше нет. Обновите страницу.",
        )

    return unique


def _series_items(series_id: int, session: Session) -> List[ProgramSeriesItem]:
    return list(
        session.exec(
            select(ProgramSeriesItem).where(ProgramSeriesItem.series_id == series_id)
        ).all()
    )


def _replace_items(series_id: int, program_ids: List[int], session: Session) -> None:
    for item in _series_items(series_id, session):
        session.delete(item)

    # Старые связи нужно убрать из базы до вставки новых, иначе порядок
    # операций в сессии не гарантирован.
    session.flush()

    for position, program_id in enumerate(program_ids):
        session.add(
            ProgramSeriesItem(
                series_id=series_id, program_id=program_id, position=position
            )
        )


@router.get("/", response_model=List[ProgramSeriesRead])
def list_series(
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> List[ProgramSeriesRead]:
    rows = session.exec(
        select(ProgramSeriesDB).order_by(ProgramSeriesDB.position, ProgramSeriesDB.id)
    ).all()
    visible = _visible_program_ids([row.id for row in rows], session, viewer)

    return [
        _to_read(row, visible[row.id])
        for row in rows
        if visible[row.id] or _is_admin(viewer)
    ]


@router.get("/{series_id}", response_model=ProgramSeriesRead)
def get_series(
    series_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> ProgramSeriesRead:
    return _get_visible_series_or_404(series_id, session, viewer)


@router.get("/{series_id}/programs", response_model=List[ProgramRead])
def list_series_programs(
    series_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> List[ProgramRead]:
    """Программы серии (только доступные смотрящему) в порядке серии."""
    ids = _get_visible_series_or_404(series_id, session, viewer).program_ids
    by_id = {
        row.id: row
        for row in session.exec(select(ProgramDB).where(ProgramDB.id.in_(ids))).all()
    }

    return [_to_program_read(by_id[item], session, viewer) for item in ids]


@router.post("/", response_model=ProgramSeriesRead)
def create_series(
    data: ProgramSeriesCreate,
    admin: User = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> ProgramSeriesRead:
    values = _checked_fields(data.model_dump(exclude={"program_ids"}))
    program_ids = _checked_program_ids(data.program_ids, session)

    row = ProgramSeriesDB(**values)
    session.add(row)
    session.flush()
    _replace_items(row.id, program_ids, session)
    session.commit()
    session.refresh(row)

    return _read_one(row, session, admin)


@router.put("/{series_id}", response_model=ProgramSeriesRead)
def update_series(
    series_id: int,
    data: ProgramSeriesUpdate,
    admin: User = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> ProgramSeriesRead:
    row = _get_series_or_404(series_id, session)

    # Всё проверяем до первого изменения: с ошибкой серия не меняется.
    values = _checked_fields(
        data.model_dump(exclude_unset=True, exclude={"program_ids"})
    )
    program_ids = (
        _checked_program_ids(data.program_ids, session)
        if data.program_ids is not None
        else None
    )

    for field, value in values.items():
        setattr(row, field, value)

    if program_ids is not None:
        _replace_items(row.id, program_ids, session)

    row.updated_at = datetime.now(timezone.utc)
    session.add(row)
    session.commit()
    session.refresh(row)

    return _read_one(row, session, admin)


@router.delete("/{series_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_series(
    series_id: int,
    admin: User = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> None:
    """Удаляет серию. Сами программы остаются."""
    row = _get_series_or_404(series_id, session)
    cover_url = row.cover_url

    for item in _series_items(row.id, session):
        session.delete(item)

    session.flush()
    session.delete(row)
    session.commit()

    delete_image(cover_url)


@router.post("/{series_id}/cover", response_model=ProgramSeriesRead)
async def upload_series_cover(
    series_id: int,
    file: UploadFile = File(...),
    admin: User = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> ProgramSeriesRead:
    row = _get_series_or_404(series_id, session)
    previous = row.cover_url

    # Старую обложку удаляем только после успешного сохранения новой.
    row.cover_url = await save_image(file, PROGRAM_SERIES_COVER_SUBFOLDER)
    row.updated_at = datetime.now(timezone.utc)
    session.add(row)
    session.commit()
    session.refresh(row)
    delete_image(previous)

    return _read_one(row, session, admin)


@router.delete("/{series_id}/cover", response_model=ProgramSeriesRead)
def delete_series_cover(
    series_id: int,
    admin: User = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> ProgramSeriesRead:
    row = _get_series_or_404(series_id, session)
    previous = row.cover_url

    row.cover_url = None
    row.updated_at = datetime.now(timezone.utc)
    session.add(row)
    session.commit()
    session.refresh(row)
    delete_image(previous)

    return _read_one(row, session, admin)
