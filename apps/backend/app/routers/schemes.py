from datetime import datetime, timezone
from typing import Dict, List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlmodel import Session, func, or_, select

from app.auth import (
    ensure_owner_or_admin,
    get_current_user,
    get_optional_current_user,
)
from app.database import get_session
from app.files import delete_image, save_image
from app.models import User
from app.models_diary import WorkoutEntry, WorkoutEntrySchemeLink
from app.models_exercise import ExerciseDB
from app.models_scheme_series import SchemeSeriesItem
from app.models_scheme import (
    MAX_SCHEME_NAME_LENGTH,
    SCHEME_IMAGE_SUBFOLDER,
    SchemeAuthorship,
    SchemeCategory,
    SchemeCreate,
    SchemeDB,
    SchemeFavorite,
    SchemeImageRead,
    SchemeRead,
    SchemeSort,
    SchemeUpdate,
    SchemeUseRead,
    can_view_scheme,
    clean_scheme_description,
    clean_scheme_text,
    library_scheme_exercise_ids,
    scheme_description_images,
    normalize_library_scheme,
)
from app.routers.diary import _is_private_record_visible

router = APIRouter(prefix="/schemes", tags=["schemes"])

# Сколько последних выполнений схемы отдаёт её история.
MAX_USES_SHOWN = 200


# =====================================================================
# Вспомогательные функции
# =====================================================================


def get_scheme_or_404(scheme_id: int, session: Session) -> SchemeDB:
    scheme = session.get(SchemeDB, scheme_id)

    if scheme is None:
        raise HTTPException(status_code=404, detail="Схема не найдена")

    return scheme


def get_visible_scheme_or_404(
    scheme_id: int, session: Session, viewer: Optional[User]
) -> SchemeDB:
    scheme = get_scheme_or_404(scheme_id, session)

    # Чужую личную схему не выдаём и не подтверждаем, что она есть.
    if not can_view_scheme(scheme, viewer):
        raise HTTPException(status_code=404, detail="Схема не найдена")

    return scheme


def _scheme_payload(row: SchemeDB) -> dict:
    """Схема в формате ProgramScheme: id, название и описание подставлены."""
    return {
        **(row.scheme or {}),
        "id": str(row.id),
        "name": row.name,
        "description": row.description,
        "mode": "auto",
    }


def _to_reads(
    rows: List[SchemeDB], session: Session, viewer: Optional[User]
) -> List[SchemeRead]:
    """Превращает схемы в ответы API, считая счётчики одним запросом на всех."""
    if not rows:
        return []

    ids = [row.id for row in rows]

    favorites: Dict[int, int] = dict(
        session.exec(
            select(SchemeFavorite.scheme_id, func.count())
            .where(SchemeFavorite.scheme_id.in_(ids))
            .group_by(SchemeFavorite.scheme_id)
        ).all()
    )
    uses: Dict[int, int] = dict(
        session.exec(
            select(WorkoutEntrySchemeLink.scheme_id, func.count())
            .where(WorkoutEntrySchemeLink.scheme_id.in_(ids))
            .group_by(WorkoutEntrySchemeLink.scheme_id)
        ).all()
    )
    favorited: set[int] = (
        set(
            session.exec(
                select(SchemeFavorite.scheme_id).where(
                    SchemeFavorite.user_id == viewer.id,
                    SchemeFavorite.scheme_id.in_(ids),
                )
            ).all()
        )
        if viewer is not None
        else set()
    )
    authors = {
        user.id: user
        for user in session.exec(
            select(User).where(User.id.in_({row.author_id for row in rows}))
        ).all()
    }

    result = []

    for row in rows:
        author = authors.get(row.author_id)

        result.append(
            SchemeRead(
                id=row.id,
                author_id=row.author_id,
                author_nickname=author.nickname if author else "?",
                author_avatar_url=author.avatar_url if author else None,
                name=row.name,
                description=row.description,
                is_public=row.is_public,
                scheme=_scheme_payload(row),
                created_at=row.created_at,
                updated_at=row.updated_at,
                favorites_count=favorites.get(row.id, 0),
                uses_count=uses.get(row.id, 0),
                is_favorited_by_viewer=row.id in favorited,
            )
        )

    return result


def _to_read(row: SchemeDB, session: Session, viewer: Optional[User]) -> SchemeRead:
    return _to_reads([row], session, viewer)[0]


def _checked_scheme(raw: dict, name: str, session: Session) -> dict:
    """Схема в том виде, в каком она хранится; 422 — если с ней не так."""
    try:
        scheme = normalize_library_scheme(raw, name)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    exercise_ids = library_scheme_exercise_ids(scheme)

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


def _checked_name(value: Optional[str]) -> str:
    try:
        name = clean_scheme_text(value, MAX_SCHEME_NAME_LENGTH, "Название")
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error

    if not name:
        raise HTTPException(status_code=422, detail="Укажите название схемы")

    return name


def _checked_description(value: Optional[str]) -> Optional[str]:
    try:
        return clean_scheme_description(value)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


def delete_unreferenced_scheme_images(
    session: Session, urls: set[str]
) -> None:
    """
    Удаляет файлы картинок, на которые после сохранения не ссылается ни
    одна схема (один адрес могли вставить в описания двух схем).
    """
    for url in urls:
        still_used = session.exec(
            select(SchemeDB.id).where(SchemeDB.description.contains(url)).limit(1)
        ).first()

        if still_used is None:
            delete_image(url)


def _ensure_can_publish(current_user: User) -> None:
    if not current_user.is_admin:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Сделать схему публичной может только администратор",
        )


# =====================================================================
# Каталог
# =====================================================================


def _visible_to(viewer: Optional[User]):
    """Условие SQL: какие схемы вообще доступны смотрящему."""
    if viewer is None:
        return SchemeDB.is_public == True  # noqa: E712

    # Вошедшему доступны все: личные схемы не скрыты от других.
    return True


@router.get("/", response_model=List[SchemeRead])
def list_schemes(
    category: str = Query(SchemeCategory.public),
    sort: str = Query(SchemeSort.newest),
    favorites: bool = False,
    authorship: Optional[str] = Query(None),
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> List[SchemeRead]:
    """
    Каталог схем.

    category: «public» — публичные схемы; «mine» — схемы самого
    пользователя; «others» — схемы других авторов (публичные и личные).
    «personal» — личные (непубличные) схемы, видны только вошедшим; их можно
    сузить параметром authorship: «mine» — свои, «others» — чужие.
    «all» — все схемы, доступные смотрящему (гостю — только публичные).
    favorites — только избранные схемы смотрящего.
    """
    if category not in SchemeCategory.ALL:
        raise HTTPException(status_code=422, detail="Неизвестная категория")

    if sort not in SchemeSort.ALL:
        raise HTTPException(status_code=422, detail="Неизвестная сортировка")

    if authorship is not None and (
        category != SchemeCategory.personal
        or authorship not in SchemeAuthorship.ALL
    ):
        raise HTTPException(status_code=422, detail="Неизвестное авторство")

    if (
        category in (SchemeCategory.mine, SchemeCategory.personal) or favorites
    ) and viewer is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Войдите, чтобы увидеть свои и избранные схемы",
        )

    statement = select(SchemeDB).where(_visible_to(viewer))

    if category == SchemeCategory.public:
        statement = statement.where(SchemeDB.is_public == True)  # noqa: E712
    elif category == SchemeCategory.mine:
        statement = statement.where(SchemeDB.author_id == viewer.id)
    elif category == SchemeCategory.personal:
        statement = statement.where(SchemeDB.is_public == False)  # noqa: E712

        if authorship == SchemeAuthorship.mine:
            statement = statement.where(SchemeDB.author_id == viewer.id)
        elif authorship == SchemeAuthorship.others:
            statement = statement.where(SchemeDB.author_id != viewer.id)
    elif category == SchemeCategory.all:
        # Без дополнительных условий: видимость уже ограничена _visible_to.
        pass
    elif viewer is not None:
        statement = statement.where(SchemeDB.author_id != viewer.id)

    if favorites:
        statement = statement.where(
            SchemeDB.id.in_(
                select(SchemeFavorite.scheme_id).where(
                    SchemeFavorite.user_id == viewer.id
                )
            )
        )

    rows = session.exec(statement).all()
    reads = _to_reads(list(rows), session, viewer)

    if sort == SchemeSort.popularity:
        reads.sort(
            key=lambda item: (item.favorites_count, item.created_at),
            reverse=True,
        )
    else:
        reads.sort(key=lambda item: item.created_at, reverse=True)

    return reads


@router.get("/favorites/mine", response_model=List[SchemeRead])
def list_my_favorite_schemes(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> List[SchemeRead]:
    """
    Избранные схемы — для выбора схемы в форме записи дневника. Схему,
    которую владелец скрыл от пользователя после добавления в избранное,
    не отдаём.
    """
    rows = session.exec(
        select(SchemeDB)
        .where(
            SchemeDB.id.in_(
                select(SchemeFavorite.scheme_id).where(
                    SchemeFavorite.user_id == current_user.id
                )
            )
        )
        .where(_visible_to(current_user))
        .order_by(SchemeDB.name)
    ).all()

    return _to_reads(list(rows), session, current_user)


@router.get("/{scheme_id}", response_model=SchemeRead)
def get_scheme(
    scheme_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> SchemeRead:
    row = get_visible_scheme_or_404(scheme_id, session, viewer)

    return _to_read(row, session, viewer)


# =====================================================================
# Создание, правка, удаление
# =====================================================================


@router.post("/", response_model=SchemeRead)
def create_scheme(
    data: SchemeCreate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> SchemeRead:
    if data.is_public:
        _ensure_can_publish(current_user)

    name = _checked_name(data.name)

    row = SchemeDB(
        author_id=current_user.id,
        name=name,
        description=_checked_description(data.description),
        is_public=data.is_public,
        scheme=_checked_scheme(data.scheme, name, session),
    )

    session.add(row)
    session.commit()
    session.refresh(row)

    return _to_read(row, session, current_user)


@router.put("/{scheme_id}", response_model=SchemeRead)
def update_scheme(
    scheme_id: int,
    data: SchemeUpdate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> SchemeRead:
    row = get_visible_scheme_or_404(scheme_id, session, current_user)

    ensure_owner_or_admin(
        row.author_id,
        current_user,
        "Изменять схему может только её автор",
    )

    updates = data.model_dump(exclude_unset=True)
    images_before = scheme_description_images(row.description)

    # Всё проверяем до первого изменения: с ошибкой схема не меняется.
    if updates.get("is_public") and not row.is_public:
        _ensure_can_publish(current_user)

    name = _checked_name(updates["name"]) if "name" in updates else row.name

    if "description" in updates:
        row.description = _checked_description(updates["description"])

    if "scheme" in updates:
        if updates["scheme"] is None:
            raise HTTPException(status_code=422, detail="Схема не может быть пустой")

        row.scheme = _checked_scheme(updates["scheme"], name, session)

    if "is_public" in updates and updates["is_public"] is not None:
        row.is_public = updates["is_public"]

    row.name = name
    row.updated_at = datetime.now(timezone.utc)

    session.add(row)
    session.commit()
    session.refresh(row)

    # Картинки, которых в тексте больше нет, удаляем с диска — уже после
    # коммита: иначе при сбое схема осталась бы со ссылками на удалённые
    # файлы.
    delete_unreferenced_scheme_images(
        session, images_before - scheme_description_images(row.description)
    )

    return _to_read(row, session, current_user)


@router.delete("/{scheme_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_scheme(
    scheme_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    row = get_visible_scheme_or_404(scheme_id, session, current_user)

    ensure_owner_or_admin(
        row.author_id,
        current_user,
        "Удалять схему может только её автор",
    )

    description_images = scheme_description_images(row.description)

    delete_scheme_row(row, session)
    session.commit()

    delete_unreferenced_scheme_images(session, description_images)


def delete_scheme_row(row: SchemeDB, session: Session) -> None:
    """
    Убирает схему вместе с избранным и местом в сериях. Записи дневника остаются: у них
    хранится своя копия схемы и название, а ссылка просто обнуляется.
    Не коммитит — это делает вызывающий код.
    """
    for entry in session.exec(
        select(WorkoutEntry).where(WorkoutEntry.library_scheme_id == row.id)
    ).all():
        entry.library_scheme_id = None
        session.add(entry)

    # Названия в связях остаются, пропадает только ссылка на схему.
    for link in session.exec(
        select(WorkoutEntrySchemeLink).where(
            WorkoutEntrySchemeLink.scheme_id == row.id
        )
    ).all():
        link.scheme_id = None
        session.add(link)

    for favorite in session.exec(
        select(SchemeFavorite).where(SchemeFavorite.scheme_id == row.id)
    ).all():
        session.delete(favorite)

    for item in session.exec(
        select(SchemeSeriesItem).where(SchemeSeriesItem.scheme_id == row.id)
    ).all():
        session.delete(item)

    session.flush()
    session.delete(row)


# =====================================================================
# Картинки описания
# =====================================================================


@router.post(
    "/{scheme_id}/images",
    response_model=SchemeImageRead,
    status_code=status.HTTP_201_CREATED,
)
async def upload_scheme_image(
    scheme_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> SchemeImageRead:
    """
    Картинка для текста описания (редактор вставляет её адрес в текст).
    Загружает автор схемы (или администратор) — поэтому только для уже
    созданной схемы. Файлы, которые так и не попали в сохранённое
    описание, остаются на диске; ненужные после правки или удаления схемы
    удаляются сами.
    """
    row = get_visible_scheme_or_404(scheme_id, session, current_user)

    ensure_owner_or_admin(
        row.author_id,
        current_user,
        "Загружать картинки может только автор схемы",
    )

    return SchemeImageRead(url=await save_image(file, SCHEME_IMAGE_SUBFOLDER))


# =====================================================================
# Избранное
# =====================================================================


@router.post("/{scheme_id}/favorite", status_code=status.HTTP_204_NO_CONTENT)
def add_scheme_favorite(
    scheme_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    get_visible_scheme_or_404(scheme_id, session, current_user)

    existing = session.exec(
        select(SchemeFavorite).where(
            SchemeFavorite.scheme_id == scheme_id,
            SchemeFavorite.user_id == current_user.id,
        )
    ).first()

    if existing is not None:
        return

    session.add(SchemeFavorite(scheme_id=scheme_id, user_id=current_user.id))
    session.commit()


@router.delete("/{scheme_id}/favorite", status_code=status.HTTP_204_NO_CONTENT)
def remove_scheme_favorite(
    scheme_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    favorite = session.exec(
        select(SchemeFavorite).where(
            SchemeFavorite.scheme_id == scheme_id,
            SchemeFavorite.user_id == current_user.id,
        )
    ).first()

    if favorite is None:
        return

    session.delete(favorite)
    session.commit()


# =====================================================================
# История выполнения
# =====================================================================


@router.get("/{scheme_id}/uses", response_model=List[SchemeUseRead])
def list_scheme_uses(
    scheme_id: int,
    session: Session = Depends(get_session),
    viewer: Optional[User] = Depends(get_optional_current_user),
) -> List[SchemeUseRead]:
    """
    Кто и когда использовал схему в своём дневнике: дата записи и имя
    пользователя. Записи, которые смотрящему не видны (личные записи,
    скрытые дневники), в историю не попадают.
    """
    get_visible_scheme_or_404(scheme_id, session, viewer)

    entries = session.exec(
        select(WorkoutEntry)
        .join(
            WorkoutEntrySchemeLink,
            WorkoutEntrySchemeLink.entry_id == WorkoutEntry.id,
        )
        .where(WorkoutEntrySchemeLink.scheme_id == scheme_id)
        .order_by(WorkoutEntry.date.desc(), WorkoutEntry.created_at.desc())
    ).all()

    owners = {
        user.id: user
        for user in session.exec(
            select(User).where(User.id.in_({entry.user_id for entry in entries}))
        ).all()
    }

    result: List[SchemeUseRead] = []

    for entry in entries:
        owner = owners.get(entry.user_id)

        if owner is None:
            continue

        is_owner_or_admin = viewer is not None and (
            viewer.id == owner.id or viewer.is_admin
        )

        if not owner.diary_visible and not is_owner_or_admin:
            continue

        if not _is_private_record_visible(entry.user_id, entry.is_private, viewer):
            continue

        result.append(
            SchemeUseRead(
                entry_id=entry.id,
                user_id=owner.id,
                user_nickname=owner.nickname,
                user_avatar_url=owner.avatar_url,
                date=entry.date,
                created_at=entry.created_at,
            )
        )

        if len(result) >= MAX_USES_SHOWN:
            break

    return result
