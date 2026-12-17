from datetime import datetime, timedelta, timezone
from typing import List, Optional, get_args

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlmodel import Session, select

from app import marathons as logic
from app.auth import ensure_admin, get_current_user
from app.database import get_session
from app.files import delete_image, save_image
from app.models import User
from app.models_exercise import ExerciseDB as Exercise, MovementType
from app.models_marathon import (
    HINT_DAYS,
    MARATHON_IMAGE_SUBFOLDER,
    MARATHON_IMAGE_URL_RE,
    MARKDOWN_IMAGE_RE,
    MAX_MARATHON_DAYS,
    MAX_MARATHON_DESCRIPTION_LENGTH,
    MAX_MARATHON_GOAL,
    MAX_MARATHON_NAME_LENGTH,
    MarathonCreate,
    MarathonDB,
    MarathonDetailsRead,
    MarathonFeedExercise,
    MarathonFeedItem,
    MarathonGoalHint,
    MarathonImageRead,
    MarathonParticipantRead,
    MarathonPartRead,
    MarathonRead,
    MarathonSelection,
    MarathonStatus,
    marathon_description_images,
)

router = APIRouter(prefix="/marathons", tags=["marathons"])


def _require_admin(current_user: User = Depends(get_current_user)) -> User:
    ensure_admin(current_user, "Марафонами управляет только администратор")

    return current_user


def _invalid(detail: str) -> HTTPException:
    return HTTPException(status_code=422, detail=detail)


def _get_or_404(marathon_id: int, session: Session, viewer: User) -> MarathonDB:
    row = session.get(MarathonDB, marathon_id)

    # Ещё не начавшийся марафон видит только администратор.
    if row is None or (
        not viewer.is_admin and logic.status_of(row) == MarathonStatus.upcoming
    ):
        raise HTTPException(status_code=404, detail="Марафон не найден")

    logic.freeze_if_due(session, row)

    return row


def _delete_unreferenced_images(session: Session, urls: set[str]) -> None:
    """Удаляет картинки, на которые не ссылается ни один марафон."""
    for url in urls:
        still_used = session.exec(
            select(MarathonDB.id).where(MarathonDB.description.contains(url)).limit(1)
        ).first()

        if still_used is None:
            delete_image(url)


def _checked_selection(
    session: Session, movement_types: List[str], exercise_ids: List[str]
) -> tuple[List[str], List[str]]:
    types = list(dict.fromkeys(movement_types))
    ids = list(dict.fromkeys(exercise_ids))

    if set(types) - set(get_args(MovementType)):
        raise _invalid("Неизвестный тип движения")

    known = {
        exercise.id: exercise.movement_type
        for exercise in session.exec(select(Exercise)).all()
    }

    if set(ids) - set(known):
        raise _invalid("Одно из упражнений не найдено в базе")

    # Упражнение из уже выбранного целиком типа отдельно не хранится.
    ids = [exercise_id for exercise_id in ids if known[exercise_id] not in types]

    if not types and not ids:
        raise _invalid("Выберите, какие упражнения идут в зачёт")

    return types, ids


def _checked(
    data: MarathonCreate, session: Session, current: Optional[MarathonDB] = None
) -> dict:
    values = data.model_dump()
    values["name"] = data.name.replace("\x00", "").strip()
    values["description"] = data.description.replace("\x00", "").strip()
    values["unit"] = data.unit.value

    if not values["name"]:
        raise _invalid("Укажите название марафона")

    if len(values["name"]) > MAX_MARATHON_NAME_LENGTH:
        raise _invalid(f"Название — не длиннее {MAX_MARATHON_NAME_LENGTH} знаков")

    if len(values["description"]) > MAX_MARATHON_DESCRIPTION_LENGTH:
        raise _invalid(
            f"Описание — не длиннее {MAX_MARATHON_DESCRIPTION_LENGTH} знаков"
        )

    for url in MARKDOWN_IMAGE_RE.findall(values["description"]):
        if not MARATHON_IMAGE_URL_RE.fullmatch(url):
            raise _invalid(
                "В описании можно использовать только картинки, "
                "загруженные через редактор"
            )

    if data.end_date < data.start_date:
        raise _invalid("Окончание не может быть раньше начала")

    if (data.end_date - data.start_date).days >= MAX_MARATHON_DAYS:
        raise _invalid("Марафон не может длиться больше года")

    if data.goal is not None and not 0 < data.goal <= MAX_MARATHON_GOAL:
        raise _invalid("Цель должна быть положительным числом")

    # Одновременно идёт один марафон. Неделя записей предыдущего может
    # накладываться на начало следующего.
    for other in session.exec(select(MarathonDB)).all():
        if current is not None and other.id == current.id:
            continue

        if data.start_date <= other.end_date and other.start_date <= data.end_date:
            raise _invalid(f"Даты пересекаются с марафоном «{other.name}»")

    values["movement_types"], values["exercise_ids"] = _checked_selection(
        session, data.movement_types, data.exercise_ids
    )

    return values


def _read(
    session: Session, row: MarathonDB, viewer: User, data: Optional[dict] = None
) -> MarathonRead:
    contributions = (data or logic.data_of(session, row))["contributions"]
    visible, _ = logic.public_contributions(session, contributions, viewer)

    return MarathonRead(
        **row.model_dump(exclude={"result", "created_at"}),
        accepts_until=logic.accepts_until(row),
        status=logic.status_of(row),
        total=sum(logic.amount_of(c) for c in contributions),
        my_total=logic.viewer_total(contributions, viewer.id),
        participants_count=len({c["user_id"] for c in visible}),
    )


def _details(session: Session, row: MarathonDB, viewer: User) -> MarathonDetailsRead:
    data = logic.data_of(session, row)
    contributions, exercises = data["contributions"], data["exercises"]
    visible, users = logic.public_contributions(session, contributions, viewer)

    parts: dict[str, int] = {}
    total_after: dict[int, int] = {}
    running = 0

    for contribution in contributions:
        for exercise_id, amount in contribution["amounts"].items():
            parts[exercise_id] = parts.get(exercise_id, 0) + amount

        running += logic.amount_of(contribution)

        if contribution["entry_id"]:
            total_after[contribution["entry_id"]] = running

    amounts: dict[int, int] = {}

    for contribution in visible:
        user_id = contribution["user_id"]
        amounts[user_id] = amounts.get(user_id, 0) + logic.amount_of(contribution)

    return MarathonDetailsRead(
        **_read(session, row, viewer, data).model_dump(),
        parts=[
            MarathonPartRead(
                exercise_id=exercise_id, amount=amount, **exercises[exercise_id]
            )
            for exercise_id, amount in sorted(
                parts.items(), key=lambda pair: (-pair[1], pair[0])
            )
        ],
        # По алфавиту: это участники, а не рейтинг.
        participants=sorted(
            (
                MarathonParticipantRead(
                    user_id=user_id,
                    nickname=users[user_id].nickname,
                    avatar_url=users[user_id].avatar_url,
                    amount=amount,
                )
                for user_id, amount in amounts.items()
            ),
            key=lambda item: item.nickname.casefold(),
        ),
        feed=[
            MarathonFeedItem(
                entry_id=c["entry_id"],
                user_id=c["user_id"],
                nickname=users[c["user_id"]].nickname,
                avatar_url=users[c["user_id"]].avatar_url,
                date=c["date"],
                amount=logic.amount_of(c),
                total_after=total_after[c["entry_id"]],
                exercises=[
                    MarathonFeedExercise(
                        name=exercises[exercise_id]["name"], amount=amount
                    )
                    for exercise_id, amount in c["amounts"].items()
                ],
            )
            for c in reversed(visible)
        ],
    )


@router.get("", response_model=List[MarathonRead])
def list_marathons(
    session: Session = Depends(get_session),
    viewer: User = Depends(get_current_user),
) -> List[MarathonRead]:
    """Все марафоны, новые первыми; не начавшиеся — только администратору."""
    result = []

    for row in session.exec(
        select(MarathonDB).order_by(MarathonDB.start_date.desc())
    ).all():
        if not viewer.is_admin and logic.status_of(row) == MarathonStatus.upcoming:
            continue

        logic.freeze_if_due(session, row)
        result.append(_read(session, row, viewer))

    return result


@router.get("/current", response_model=Optional[MarathonDetailsRead])
def get_current_marathon(
    session: Session = Depends(get_session),
    viewer: User = Depends(get_current_user),
) -> Optional[MarathonDetailsRead]:
    """
    Марафон для карточки на главной: идущий, а если такого нет — тот, по
    которому ещё принимаются записи. Иначе null.
    """
    rows = session.exec(
        select(MarathonDB).order_by(MarathonDB.start_date.desc())
    ).all()

    for wanted in (MarathonStatus.active, MarathonStatus.wrapping):
        for row in rows:
            if logic.status_of(row) == wanted:
                return _details(session, row, viewer)

    return None


@router.post("/goal-hint", response_model=MarathonGoalHint)
def get_goal_hint(
    selection: MarathonSelection,
    session: Session = Depends(get_session),
    _: User = Depends(_require_admin),
) -> MarathonGoalHint:
    """Сколько все вместе сделали по этому набору за последние дни."""
    types, ids = _checked_selection(
        session, selection.movement_types, selection.exercise_ids
    )
    end = logic.today()
    contributions = logic.collect(
        session,
        selection.unit.value,
        logic.counted_exercises(session, types, ids),
        end - timedelta(days=HINT_DAYS - 1),
        end,
    )

    return MarathonGoalHint(
        days=HINT_DAYS, total=sum(logic.amount_of(c) for c in contributions)
    )


@router.get("/{marathon_id}", response_model=MarathonDetailsRead)
def get_marathon(
    marathon_id: int,
    session: Session = Depends(get_session),
    viewer: User = Depends(get_current_user),
) -> MarathonDetailsRead:
    return _details(session, _get_or_404(marathon_id, session, viewer), viewer)


@router.post("", response_model=MarathonRead, status_code=status.HTTP_201_CREATED)
def create_marathon(
    data: MarathonCreate,
    session: Session = Depends(get_session),
    admin: User = Depends(_require_admin),
) -> MarathonRead:
    values = _checked(data, session)

    # Задним числом, уже после «охлаждения», создать нельзя: такой марафон
    # сразу замёрз бы с тем, что случайно есть в дневниках.
    if data.end_date < logic.today():
        raise _invalid("Окончание марафона уже прошло")

    row = MarathonDB(**values)
    session.add(row)
    session.commit()
    session.refresh(row)

    return _read(session, row, admin)


@router.put("/{marathon_id}", response_model=MarathonRead)
def update_marathon(
    marathon_id: int,
    data: MarathonCreate,
    session: Session = Depends(get_session),
    admin: User = Depends(_require_admin),
) -> MarathonRead:
    row = _get_or_404(marathon_id, session, admin)
    current_status = logic.status_of(row)

    if current_status == MarathonStatus.finished:
        raise HTTPException(
            status_code=409,
            detail="Итоги уже подведены — завершённый марафон не меняется",
        )

    values = _checked(data, session, row)
    started = current_status != MarathonStatus.upcoming

    if started and values["unit"] != row.unit:
        raise _invalid("После старта нельзя менять, что считается")

    if data.end_date < logic.today() and data.end_date != row.end_date:
        raise _invalid("Новое окончание не может быть в прошлом")

    if started and (
        set(values["movement_types"]) != set(row.movement_types)
        or set(values["exercise_ids"]) != set(row.exercise_ids)
    ):
        row.exercises_changed_at = datetime.now(timezone.utc)

    images_before = marathon_description_images(row.description)

    for key, value in values.items():
        setattr(row, key, value)

    session.add(row)
    session.commit()
    session.refresh(row)
    _delete_unreferenced_images(
        session, images_before - marathon_description_images(row.description)
    )

    return _read(session, row, admin)


@router.delete("/{marathon_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_marathon(
    marathon_id: int,
    session: Session = Depends(get_session),
    admin: User = Depends(_require_admin),
) -> None:
    row = _get_or_404(marathon_id, session, admin)
    images = marathon_description_images(row.description)
    session.delete(row)
    session.commit()
    _delete_unreferenced_images(session, images)


@router.post(
    "/{marathon_id}/images",
    response_model=MarathonImageRead,
    status_code=status.HTTP_201_CREATED,
)
async def upload_marathon_image(
    marathon_id: int,
    file: UploadFile = File(...),
    session: Session = Depends(get_session),
    admin: User = Depends(_require_admin),
) -> MarathonImageRead:
    """Картинка для описания: редактор вставляет её адрес в текст."""
    _get_or_404(marathon_id, session, admin)

    return MarathonImageRead(url=await save_image(file, MARATHON_IMAGE_SUBFOLDER))
