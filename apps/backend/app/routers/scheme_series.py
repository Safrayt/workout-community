from datetime import datetime, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlmodel import Session, select

from app.auth import ensure_admin, get_current_user, get_optional_current_user
from app.database import get_session
from app.files import delete_image, save_image
from app.models import User
from app.models_scheme import SchemeDB, SchemeRead, can_view_scheme, clean_scheme_text
from app.models_scheme_series import (
    MAX_SERIES_DESCRIPTION_LENGTH,
    MAX_SERIES_NAME_LENGTH,
    MAX_SERIES_NOTE_LENGTH,
    MAX_SERIES_POSITION,
    MAX_SERIES_SCHEMES,
    MAX_SERIES_SUMMARY_LENGTH,
    SERIES_COVER_SUBFOLDER,
    SchemeSeriesCreate,
    SchemeSeriesDB,
    SchemeSeriesItem,
    SchemeSeriesRead,
    SchemeSeriesUpdate,
)
from app.routers.schemes import _to_reads as scheme_reads

# Отдельный префикс, а не /schemes/series: там уже живёт /schemes/{id}.
router = APIRouter(prefix="/scheme-series", tags=["scheme-series"])

_TEXT_FIELDS = {
    "summary": (MAX_SERIES_SUMMARY_LENGTH, "Краткое описание"),
    "description": (MAX_SERIES_DESCRIPTION_LENGTH, "Описание"),
    "label": (MAX_SERIES_NOTE_LENGTH, "Подпись"),
    "level": (MAX_SERIES_NOTE_LENGTH, "Уровень"),
    "duration": (MAX_SERIES_NOTE_LENGTH, "Продолжительность"),
}


def _require_admin(current_user: User = Depends(get_current_user)) -> User:
    ensure_admin(current_user, "Сериями управляет только администратор")

    return current_user


def _get_series_or_404(series_id: int, session: Session) -> SchemeSeriesDB:
    row = session.get(SchemeSeriesDB, series_id)

    if row is None:
        raise HTTPException(status_code=404, detail="Серия не найдена")

    return row


def _visible_scheme_ids(
    series_ids: List[int], session: Session, viewer: Optional[User]
) -> Dict[int, List[int]]:
    """Для каждой серии — id доступных смотрящему схем в порядке серии."""
    result: Dict[int, List[int]] = {series_id: [] for series_id in series_ids}

    if not series_ids:
        return result

    pairs = session.exec(
        select(SchemeSeriesItem, SchemeDB)
        .join(SchemeDB, SchemeDB.id == SchemeSeriesItem.scheme_id)
        .where(SchemeSeriesItem.series_id.in_(series_ids))
        .order_by(SchemeSeriesItem.position, SchemeSeriesItem.id)
    ).all()

    for item, scheme in pairs:
        if can_view_scheme(scheme, viewer):
            result[item.series_id].append(scheme.id)

    return result


def _to_read(row: SchemeSeriesDB, scheme_ids: List[int]) -> SchemeSeriesRead:
    return SchemeSeriesRead(
        **row.model_dump(), scheme_ids=scheme_ids, schemes_count=len(scheme_ids)
    )


def _read_one(
    row: SchemeSeriesDB, session: Session, viewer: Optional[User]
) -> SchemeSeriesRead:
    return _to_read(row, _visible_scheme_ids([row.id], session, viewer)[row.id])


def _is_admin(viewer: Optional[User]) -> bool:
    return viewer is not None and viewer.is_admin


def _get_visible_series_or_404(
    series_id: int, session: Session, viewer: Optional[User]
) -> SchemeSeriesRead:
    read = _read_one(_get_series_or_404(series_id, session), session, viewer)

    # Пустую для смотрящего серию не показываем и не подтверждаем.
    if read.schemes_count == 0 and not _is_admin(viewer):
        raise HTTPException(status_code=404, detail="Серия не найдена")

    return read


def _checked_fields(values: dict) -> dict:
    """Проверенные и очищенные значения полей; 422 — если с ними не так."""
    result = dict(values)

    try:
        if "name" in result:
            result["name"] = clean_scheme_text(
                result["name"], MAX_SERIES_NAME_LENGTH, "Название"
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
            elif not 0 <= result["position"] <= MAX_SERIES_POSITION:
                raise ValueError(f"Порядок — число от 0 до {MAX_SERIES_POSITION}")

        if "is_ordered" in result and result["is_ordered"] is None:
            del result["is_ordered"]
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    return result


def _checked_scheme_ids(scheme_ids: List[int], session: Session) -> List[int]:
    unique = list(dict.fromkeys(scheme_ids))

    if len(unique) > MAX_SERIES_SCHEMES:
        raise HTTPException(
            status_code=422,
            detail=f"В серии не может быть больше {MAX_SERIES_SCHEMES} схем",
        )

    known = set(
        session.exec(select(SchemeDB.id).where(SchemeDB.id.in_(unique))).all()
    )

    if any(scheme_id not in known for scheme_id in unique):
        raise HTTPException(
            status_code=422,
            detail="Одной из выбранных схем больше нет. Обновите страницу.",
        )

    return unique


def _series_items(series_id: int, session: Session) -> List[SchemeSeriesItem]:
    return list(
        session.exec(
            select(SchemeSeriesItem).where(SchemeSeriesItem.series_id == series_id)
        ).all()
    )


def _replace_items(series_id: int, scheme_ids: List[int], session: Session) -> None:
    for item in _series_items(series_id, session):
        session.delete(item)

    for position, scheme_id in enumerate(scheme_ids):
        session.add(
            SchemeSeriesItem(
                series_id=series_id, scheme_id=scheme_id, position=position
            )
        )


@router.get("/", response_model=List[SchemeSeriesRead])
def list_series(
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> List[SchemeSeriesRead]:
    rows = session.exec(
        select(SchemeSeriesDB).order_by(SchemeSeriesDB.position, SchemeSeriesDB.id)
    ).all()
    visible = _visible_scheme_ids([row.id for row in rows], session, viewer)

    return [
        _to_read(row, visible[row.id])
        for row in rows
        if visible[row.id] or _is_admin(viewer)
    ]


@router.get("/{series_id}", response_model=SchemeSeriesRead)
def get_series(
    series_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> SchemeSeriesRead:
    return _get_visible_series_or_404(series_id, session, viewer)


@router.get("/{series_id}/schemes", response_model=List[SchemeRead])
def list_series_schemes(
    series_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> List[SchemeRead]:
    """Схемы серии (только доступные смотрящему) в порядке серии."""
    ids = _get_visible_series_or_404(series_id, session, viewer).scheme_ids
    by_id = {
        row.id: row
        for row in session.exec(select(SchemeDB).where(SchemeDB.id.in_(ids))).all()
    }

    return scheme_reads([by_id[item] for item in ids], session, viewer)


@router.post("/", response_model=SchemeSeriesRead)
def create_series(
    data: SchemeSeriesCreate,
    admin: User = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> SchemeSeriesRead:
    values = _checked_fields(data.model_dump(exclude={"scheme_ids"}))
    scheme_ids = _checked_scheme_ids(data.scheme_ids, session)

    row = SchemeSeriesDB(**values)
    session.add(row)
    session.flush()
    _replace_items(row.id, scheme_ids, session)
    session.commit()
    session.refresh(row)

    return _read_one(row, session, admin)


@router.put("/{series_id}", response_model=SchemeSeriesRead)
def update_series(
    series_id: int,
    data: SchemeSeriesUpdate,
    admin: User = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> SchemeSeriesRead:
    row = _get_series_or_404(series_id, session)

    # Всё проверяем до первого изменения: с ошибкой серия не меняется.
    values = _checked_fields(
        data.model_dump(exclude_unset=True, exclude={"scheme_ids"})
    )
    scheme_ids = (
        _checked_scheme_ids(data.scheme_ids, session)
        if data.scheme_ids is not None
        else None
    )

    for field, value in values.items():
        setattr(row, field, value)

    if scheme_ids is not None:
        _replace_items(row.id, scheme_ids, session)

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
    """Удаляет серию. Сами схемы остаются."""
    row = _get_series_or_404(series_id, session)
    cover_url = row.cover_url

    for item in _series_items(row.id, session):
        session.delete(item)

    session.flush()
    session.delete(row)
    session.commit()

    delete_image(cover_url)


@router.post("/{series_id}/cover", response_model=SchemeSeriesRead)
async def upload_series_cover(
    series_id: int,
    file: UploadFile = File(...),
    admin: User = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> SchemeSeriesRead:
    row = _get_series_or_404(series_id, session)
    previous = row.cover_url

    # Старую обложку удаляем только после успешного сохранения новой.
    row.cover_url = await save_image(file, SERIES_COVER_SUBFOLDER)
    row.updated_at = datetime.now(timezone.utc)
    session.add(row)
    session.commit()
    session.refresh(row)
    delete_image(previous)

    return _read_one(row, session, admin)


@router.delete("/{series_id}/cover", response_model=SchemeSeriesRead)
def delete_series_cover(
    series_id: int,
    admin: User = Depends(_require_admin),
    session: Session = Depends(get_session),
) -> SchemeSeriesRead:
    row = _get_series_or_404(series_id, session)
    previous = row.cover_url

    row.cover_url = None
    row.updated_at = datetime.now(timezone.utc)
    session.add(row)
    session.commit()
    session.refresh(row)
    delete_image(previous)

    return _read_one(row, session, admin)
