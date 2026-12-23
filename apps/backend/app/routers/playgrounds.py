from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy import func
from sqlmodel import Session, select

from app.auth import ensure_owner_or_admin, get_current_user
from app.database import get_session
from app.files import delete_image, save_image
from app.models import User
from app.models_diary import DiaryNote, WorkoutEntry
from app.models_event import Event
from app.models_playground import (
    MANUFACTURER_URL_NEEDS_NAME_MESSAGE,
    Playground,
    PlaygroundCreate,
    PlaygroundHistoryEntry,
    PlaygroundHistoryEntryRead,
    PlaygroundHistoryEntryType,
    PlaygroundPhoto,
    PlaygroundPhotoRead,
    PlaygroundRead,
    PlaygroundUpdate,
)
from app.playground_city import lookup_city_ru
from app.models_review import PlaygroundReview
from app.models_social import PlaygroundFavorite

router = APIRouter(prefix="/playgrounds", tags=["playgrounds"])

# Человекочитаемые названия полей для записи "Изменена" в истории —
# соответствуют строка-в-строку тому, что фронтенд формировал сам
# в utils/playgroundHistory.ts (getChangedFields), чтобы страница
# истории площадки выглядела одинаково независимо от того, кто
# сформировал запись.
CHANGED_FIELD_LABELS = {
    "name": "Название",
    "locality": "Населённый пункт",
    "address": "Адрес",
    "size": "Размер",
    "surface": "Покрытие",
    "access": "Доступ",
    "access_restrictions": "Ограничения доступа",
    "condition": "Состояние",
    "opening_hours": "Время работы",
    "description": "Описание",
    # Название и ссылка — один пункт истории «Производитель».
    "manufacturer_name": "Производитель",
    "manufacturer_url": "Производитель",
}

# Эти поля на фронтенде объединены во вложенные объекты
# (coordinates, amenities) — при изменении любого поля внутри
# такой группы в историю пишется одна общая запись, а не по одной
# на каждое подполе.
COORDINATE_FIELDS = {"latitude", "longitude"}
AMENITY_FIELDS = {
    "lighting", "covered", "changing_room", "toilet", "drinking_water",
    "shower", "parking", "bicycle_parking", "trash_bins", "shade",
}


def _get_playground_or_404(
    playground_id: int,
    session: Session,
) -> Playground:
    playground = session.get(Playground, playground_id)

    if playground is None:
        raise HTTPException(status_code=404, detail="Playground not found")

    return playground


def _ensure_is_owner(playground: Playground, current_user: User) -> None:
    # Администратору можно всегда — см. ensure_owner_or_admin в app/auth.py.
    ensure_owner_or_admin(
        playground.creator_id,
        current_user,
        detail="Редактировать эту площадку может только её создатель",
    )


def _count_favorites(
    session: Session,
    playground_ids: list[int],
) -> dict[int, int]:
    """
    Сколько пользователей добавили в избранное каждую из площадок —
    одним сгруппированным запросом (для списка площадок иначе вышел
    бы лишний запрос на каждую). Считаем уникальных пользователей, а
    не строки: если в таблице когда-нибудь окажется дубль, человек
    всё равно один. Площадок без избранного в словаре нет.
    """
    if not playground_ids:
        return {}

    rows = session.exec(
        select(
            PlaygroundFavorite.playground_id,
            func.count(func.distinct(PlaygroundFavorite.user_id)),
        )
        .where(PlaygroundFavorite.playground_id.in_(playground_ids))
        .group_by(PlaygroundFavorite.playground_id)
    ).all()

    return {playground_id: count for playground_id, count in rows}


def _to_playground_read(
    playground: Playground,
    session: Session,
    favorites_count: Optional[int] = None,
) -> PlaygroundRead:
    """
    Собирает PlaygroundRead вручную (а не отдаёт ORM-объект как есть),
    потому что history требует username — а он не хранится в таблице
    PlaygroundHistoryEntry, только user_id (та же идея, что и с
    expected_participants в EventRead: подставляем вычисляемое поле
    на чтении, а не храним дублирующиеся данные в базе). То же самое
    с favorites_count.

    favorites_count можно передать готовым (список площадок считает
    его для всех сразу, см. list_playgrounds); если не передан —
    считается здесь, по одной площадке.
    """
    if favorites_count is None:
        favorites_count = _count_favorites(
            session, [playground.id]
        ).get(playground.id, 0)

    history_reads = []

    for entry in sorted(playground.history, key=lambda e: e.date):
        user = session.get(User, entry.user_id)
        history_reads.append(
            PlaygroundHistoryEntryRead(
                id=entry.id,
                type=entry.type,
                date=entry.date,
                user_id=entry.user_id,
                username=user.nickname if user else "?",
                changed_fields=entry.changed_fields,
            )
        )

    return PlaygroundRead(
        **playground.model_dump(),
        photos=playground.photos,
        history=history_reads,
        favorites_count=favorites_count,
    )


def _add_history_entry(
    playground_id: int,
    user_id: int,
    entry_type: PlaygroundHistoryEntryType,
    session: Session,
    changed_fields: Optional[list[str]] = None,
) -> None:
    session.add(
        PlaygroundHistoryEntry(
            playground_id=playground_id,
            user_id=user_id,
            type=entry_type,
            changed_fields=changed_fields,
        )
    )


def _compute_changed_field_labels(
    playground: Playground,
    updates: dict,
) -> list[str]:
    """
    Сравнивает текущие значения площадки с тем, что реально пришло
    в updates (только затронутые поля — exclude_unset уже применён
    до вызова), и возвращает список подписей на русском для истории.
    Вызывать ДО применения updates к playground.
    """
    labels: list[str] = []
    coordinates_changed = False
    amenities_changed = False

    for field_name, new_value in updates.items():
        old_value = getattr(playground, field_name)

        if old_value == new_value:
            continue

        if field_name in COORDINATE_FIELDS:
            coordinates_changed = True
        elif field_name in AMENITY_FIELDS:
            amenities_changed = True
        elif field_name in CHANGED_FIELD_LABELS:
            label = CHANGED_FIELD_LABELS[field_name]

            # У нескольких полей может быть одна подпись.
            if label not in labels:
                labels.append(label)
        elif field_name == "equipment":
            if set(old_value) != set(new_value):
                labels.append("Оборудование")

    if coordinates_changed:
        labels.append("Координаты")

    if amenities_changed:
        labels.append("Удобства")

    return labels


@router.post("/", response_model=PlaygroundRead)
def create_playground(
    data: PlaygroundCreate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> Playground:
    """
    Создаёт площадку. Требует авторизации — creator_id берётся
    из токена, а не из тела запроса, чтобы нельзя было создать
    площадку "от имени" другого пользователя.
    """
    playground = Playground(
        name=data.name,
        locality=data.locality,
        address=data.address,
        latitude=data.latitude,
        longitude=data.longitude,
        size=data.size,
        surface=data.surface,
        access=data.access,
        access_restrictions=data.access_restrictions,
        condition=data.condition,
        opening_hours=data.opening_hours,
        description=data.description,
        manufacturer_name=data.manufacturer_name,
        manufacturer_url=data.manufacturer_url,
        lighting=data.lighting,
        covered=data.covered,
        changing_room=data.changing_room,
        toilet=data.toilet,
        drinking_water=data.drinking_water,
        shower=data.shower,
        parking=data.parking,
        bicycle_parking=data.bicycle_parking,
        trash_bins=data.trash_bins,
        shade=data.shade,
        equipment=data.equipment,
        creator_id=current_user.id,
        city_ru=lookup_city_ru(data.latitude, data.longitude),
    )

    session.add(playground)
    session.commit()
    session.refresh(playground)

    # Первая запись в истории площадки — "Добавлена". Делаем отдельным
    # commit'ом после того, как у playground уже точно есть id.
    _add_history_entry(
        playground_id=playground.id,
        user_id=current_user.id,
        entry_type=PlaygroundHistoryEntryType.created,
        session=session,
    )
    session.commit()
    session.refresh(playground)

    return _to_playground_read(playground, session)


@router.get("/", response_model=list[PlaygroundRead])
def list_playgrounds(
    session: Session = Depends(get_session),
) -> list[PlaygroundRead]:
    """Возвращает список всех площадок. Доступно без авторизации."""
    playgrounds = session.exec(select(Playground)).all()

    favorites_counts = _count_favorites(
        session, [pg.id for pg in playgrounds]
    )

    return [
        _to_playground_read(
            pg, session, favorites_count=favorites_counts.get(pg.id, 0)
        )
        for pg in playgrounds
    ]


@router.get("/{playground_id}", response_model=PlaygroundRead)
def get_playground(
    playground_id: int,
    session: Session = Depends(get_session),
) -> PlaygroundRead:
    """Возвращает одну площадку по id. Доступно без авторизации."""
    playground = _get_playground_or_404(playground_id, session)

    return _to_playground_read(playground, session)


@router.get(
    "/{playground_id}/history",
    response_model=list[PlaygroundHistoryEntryRead],
)
def get_playground_history(
    playground_id: int,
    session: Session = Depends(get_session),
) -> list[PlaygroundHistoryEntryRead]:
    """
    То же самое, что приходит внутри PlaygroundRead.history — отдельным
    эндпоинтом, на случай если фронтенду понадобится подгружать историю
    без остальных данных площадки (страница /playgrounds/{id}/history).
    """
    playground = _get_playground_or_404(playground_id, session)

    return _to_playground_read(playground, session).history


@router.put("/{playground_id}", response_model=PlaygroundRead)
def update_playground(
    playground_id: int,
    data: PlaygroundUpdate,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> PlaygroundRead:
    """
    Обновляет площадку. Только создатель площадки может это делать —
    иначе 403 Forbidden. Если реально что-то изменилось, в историю
    площадки добавляется запись "Изменена" со списком полей.
    """
    playground = _get_playground_or_404(playground_id, session)
    _ensure_is_owner(playground, current_user)

    # exclude_unset=True — берём только те поля, которые реально были
    # переданы в запросе, остальные не трогаем.
    updates = data.model_dump(exclude_unset=True)

    # Ссылка на сайт производителя без названия не допускается — смотрим
    # на итоговые значения (в запросе мог прийти только один из пары).
    if updates.get(
        "manufacturer_url", playground.manufacturer_url
    ) and not updates.get("manufacturer_name", playground.manufacturer_name):
        raise HTTPException(
            status_code=422, detail=MANUFACTURER_URL_NEEDS_NAME_MESSAGE
        )

    # Считаем изменения ДО того, как перезаписали значения — иначе
    # сравнивать будет уже не с чем.
    changed_field_labels = _compute_changed_field_labels(playground, updates)

    # Город по-русски узнаём заново, только если площадку передвинули или
    # сменили населённый пункт (или раньше узнать не получилось).
    moved = any(
        field_name in updates
        and updates[field_name] != getattr(playground, field_name)
        for field_name in ("latitude", "longitude", "locality")
    )

    for field_name, value in updates.items():
        setattr(playground, field_name, value)

    if moved or playground.city_ru is None:
        playground.city_ru = lookup_city_ru(
            playground.latitude, playground.longitude
        )

    # Обновляем updated_at при любом реальном изменении — используется
    # на фронтенде для карточки "последнее обновление" и записи в
    # историю площадки.
    playground.updated_at = datetime.now(timezone.utc)

    session.add(playground)

    if changed_field_labels:
        _add_history_entry(
            playground_id=playground_id,
            user_id=current_user.id,
            entry_type=PlaygroundHistoryEntryType.edit,
            session=session,
            changed_fields=changed_field_labels,
        )

    session.commit()
    session.refresh(playground)

    return _to_playground_read(playground, session)


@router.post(
    "/{playground_id}/confirm-inspection",
    response_model=PlaygroundRead,
)
def confirm_playground_inspection(
    playground_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> PlaygroundRead:
    """
    Подтверждает, что данные о площадке актуальны ("Всё верно" в
    PlaygroundInspectionPrompt на фронтенде). В отличие от edit/created,
    подтвердить может любой авторизованный пользователь, а не только
    владелец — это и есть смысл проверки силами сообщества.
    """
    playground = _get_playground_or_404(playground_id, session)

    _add_history_entry(
        playground_id=playground_id,
        user_id=current_user.id,
        entry_type=PlaygroundHistoryEntryType.inspection,
        session=session,
    )

    session.commit()
    session.refresh(playground)

    return _to_playground_read(playground, session)


@router.delete("/{playground_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_playground(
    playground_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    """
    Удаляет площадку. Только создатель площадки может это делать —
    иначе 403 Forbidden.

    Площадку с привязанными мероприятиями удалить нельзя (400) —
    иначе мероприятие осталось бы ссылаться на несуществующую
    площадку. Фото и записи истории площадки удаляются каскадом
    (см. cascade в models_playground.Playground), но файлы фото на
    диске каскад не трогает — их удаляем здесь сами. Отзывы и
    отметки "в избранном" не имеют ORM-связи с Playground, поэтому
    тоже удаляются здесь вручную, иначе остались бы в базе с
    playground_id, указывающим на уже удалённую площадку.

    Записи дневника (WorkoutEntry) и заметки (DiaryNote) могут
    необязательно ссылаться на площадку — в отличие от отзывов, их
    удалять не нужно (сама тренировка или заметка ценна сама по
    себе), поэтому здесь playground_id только обнуляется, а не
    удаляется вся запись. Без этого шага PostgreSQL сам заблокирует
    удаление площадки внешним ключом с непонятным 500 вместо
    предсказуемого поведения — та же логика, что и обнуление
    diary_entry_id у ComplexCompletion при удалении записи дневника
    (см. routers/complexes.py).
    """
    playground = _get_playground_or_404(playground_id, session)
    _ensure_is_owner(playground, current_user)

    has_events = session.exec(
        select(Event).where(Event.playground_id == playground_id)
    ).first()

    if has_events is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=(
                "Нельзя удалить площадку, для которой уже созданы "
                "мероприятия. Сначала удалите или перенесите эти "
                "мероприятия на другую площадку."
            ),
        )

    for photo in playground.photos:
        delete_image(photo.url)

    reviews = session.exec(
        select(PlaygroundReview).where(
            PlaygroundReview.playground_id == playground_id
        )
    ).all()
    for review in reviews:
        session.delete(review)

    favorites = session.exec(
        select(PlaygroundFavorite).where(
            PlaygroundFavorite.playground_id == playground_id
        )
    ).all()
    for favorite in favorites:
        session.delete(favorite)

    workout_entries = session.exec(
        select(WorkoutEntry).where(
            WorkoutEntry.playground_id == playground_id
        )
    ).all()
    for entry in workout_entries:
        entry.playground_id = None
        session.add(entry)

    diary_notes = session.exec(
        select(DiaryNote).where(DiaryNote.playground_id == playground_id)
    ).all()
    for note in diary_notes:
        note.playground_id = None
        session.add(note)

    session.delete(playground)
    session.commit()


@router.post(
    "/{playground_id}/photos",
    response_model=PlaygroundPhotoRead,
)
async def add_playground_photo(
    playground_id: int,
    file: UploadFile = File(...),
    description: Optional[str] = Form(None),
    is_main: bool = Form(False),
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> PlaygroundPhoto:
    """
    Загружает файл-изображение и привязывает его к площадке как фото.
    Только владелец площадки может добавлять фото.
    Если is_main=true, у остальных фото этой площадки снимаем отметку
    "главное" — она может быть только у одной фотографии одновременно.
    """
    playground = _get_playground_or_404(playground_id, session)
    _ensure_is_owner(playground, current_user)

    url = await save_image(file, "playgrounds")

    if is_main:
        for existing_photo in playground.photos:
            if existing_photo.is_main:
                existing_photo.is_main = False
                session.add(existing_photo)

    photo = PlaygroundPhoto(
        playground_id=playground_id,
        url=url,
        description=description,
        is_main=is_main,
    )

    session.add(photo)

    _add_history_entry(
        playground_id=playground_id,
        user_id=current_user.id,
        entry_type=PlaygroundHistoryEntryType.edit,
        session=session,
        changed_fields=["Фотографии"],
    )

    session.commit()
    session.refresh(photo)

    return photo


@router.put(
    "/{playground_id}/photos/{photo_id}/set-main",
    response_model=PlaygroundPhotoRead,
)
def set_main_playground_photo(
    playground_id: int,
    photo_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> PlaygroundPhoto:
    """
    Делает фото главным (сняв эту отметку с остальных). Отдельный
    эндпоинт, а не часть PUT /playgrounds/{id} — фото не входят в
    PlaygroundUpdate, у них своя мини-жизнь через /photos/*, как и
    добавление/удаление.
    """
    playground = _get_playground_or_404(playground_id, session)
    _ensure_is_owner(playground, current_user)

    target_photo = session.get(PlaygroundPhoto, photo_id)

    if target_photo is None or target_photo.playground_id != playground_id:
        raise HTTPException(status_code=404, detail="Photo not found")

    for photo in playground.photos:
        if photo.is_main and photo.id != photo_id:
            photo.is_main = False
            session.add(photo)

    target_photo.is_main = True
    session.add(target_photo)

    session.commit()
    session.refresh(target_photo)

    return target_photo


@router.delete(
    "/{playground_id}/photos/{photo_id}",
    status_code=status.HTTP_204_NO_CONTENT,
)
def delete_playground_photo(
    playground_id: int,
    photo_id: int,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> None:
    """Удаляет фото площадки — и запись в базе, и сам файл с диска."""
    playground = _get_playground_or_404(playground_id, session)
    _ensure_is_owner(playground, current_user)

    photo = session.get(PlaygroundPhoto, photo_id)

    if photo is None or photo.playground_id != playground_id:
        raise HTTPException(status_code=404, detail="Photo not found")

    delete_image(photo.url)

    session.delete(photo)

    _add_history_entry(
        playground_id=playground_id,
        user_id=current_user.id,
        entry_type=PlaygroundHistoryEntryType.edit,
        session=session,
        changed_fields=["Фотографии"],
    )

    session.commit()
