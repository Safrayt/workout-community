"""
Подсчёт марафонов: кто и сколько внёс. Без HTTP — только данные.

Единица расчёта — «вклад» одной записи дневника:
{"entry_id", "user_id", "date", "amounts": {id упражнения: число}}.
Замороженный итог хранит те же вклады, поэтому живой и архивный марафон
показываются одним кодом. Видимость имён всегда проверяется по текущим
настройкам: скрыл человек запись после финиша — из архива пропадёт и имя,
а общая сумма не изменится.
"""

from datetime import date, datetime, timedelta, timezone
from typing import Optional

from sqlmodel import Session, select

from app.exercise_stats import scheme_volume
from app.models import User
from app.models_diary import WorkoutEntry
from app.models_exercise import BODYWEIGHT_DIRECTIONS, OWN_TYPE_DIRECTIONS
from app.models_exercise import ExerciseDB as Exercise
from app.models_marathon import (
    GRACE_DAYS,
    MarathonDB,
    MarathonStatus,
)


def today() -> date:
    return datetime.now(timezone.utc).date()


def accepts_until(row: MarathonDB) -> date:
    return row.end_date + timedelta(days=GRACE_DAYS)


def status_of(row: MarathonDB) -> MarathonStatus:
    now = today()

    if row.result is not None or now > accepts_until(row):
        return MarathonStatus.finished

    if now < row.start_date:
        return MarathonStatus.upcoming

    if now <= row.end_date:
        return MarathonStatus.active

    return MarathonStatus.wrapping


def counted_exercises(
    session: Session, movement_types: list[str], exercise_ids: list[str]
) -> dict[str, dict]:
    """Упражнения в зачёте: {id: {"name", "movement_type"}}."""
    types, ids = set(movement_types), set(exercise_ids)

    return {
        exercise.id: {
            "name": exercise.name,
            "movement_type": exercise.movement_type,
        }
        for exercise in session.exec(select(Exercise)).all()
        # Тип движения берёт в зачёт калистенику: веса и тренажёры
        # попадают в марафон, лишь если выбраны поимённо.
        # Кардио и растяжку марафоны не считают вовсе.
        if exercise.direction not in OWN_TYPE_DIRECTIONS
        and (
            (
                exercise.direction in BODYWEIGHT_DIRECTIONS
                and exercise.movement_type in types
            )
            or exercise.id in ids
        )
    }


def collect(
    session: Session,
    unit: str,
    exercises: dict[str, dict],
    start: date,
    end: date,
) -> list[dict]:
    """Вклады записей за период — по порядку тренировок."""
    entries = session.exec(
        select(WorkoutEntry)
        .where(WorkoutEntry.date >= start, WorkoutEntry.date <= end)
        .order_by(WorkoutEntry.date, WorkoutEntry.created_at, WorkoutEntry.id)
    ).all()
    result = []

    for entry in entries:
        amounts = {
            exercise_id: volume[unit]
            for exercise_id, volume in scheme_volume(entry.scheme).items()
            if exercise_id in exercises and volume[unit] > 0
        }

        if amounts:
            result.append(
                {
                    "entry_id": entry.id,
                    "user_id": entry.user_id,
                    "date": entry.date.isoformat(),
                    "amounts": amounts,
                }
            )

    return result


def data_of(session: Session, row: MarathonDB) -> dict:
    """{"contributions", "exercises"} — замороженные или посчитанные сейчас."""
    if row.result is not None:
        return row.result

    exercises = counted_exercises(session, row.movement_types, row.exercise_ids)

    return {
        "contributions": collect(
            session, row.unit, exercises, row.start_date, row.end_date
        ),
        "exercises": exercises,
    }


def freeze_if_due(session: Session, row: MarathonDB) -> None:
    """Замораживает итог, когда неделя «охлаждения» прошла."""
    if row.result is None and today() > accepts_until(row):
        row.result = data_of(session, row)
        session.add(row)
        session.commit()
        session.refresh(row)


def amount_of(contribution: dict) -> int:
    return sum(contribution["amounts"].values())


def public_contributions(
    session: Session, contributions: list[dict], viewer: User
) -> tuple[list[dict], dict[int, User]]:
    """
    Вклады, которые можно показать смотрящему с именем: свои — все, чужие —
    только из записей, видимых в общей ленте (не приватных, не скрытых из
    неё, из открытого дневника автора без ограничений администратора).
    """
    entry_ids = [c["entry_id"] for c in contributions if c["entry_id"]]
    entries = {
        entry.id: entry
        for entry in session.exec(
            select(WorkoutEntry).where(WorkoutEntry.id.in_(entry_ids))
        ).all()
    }
    users = {
        user.id: user
        for user in session.exec(
            select(User).where(
                User.id.in_({c["user_id"] for c in contributions if c["user_id"]})
            )
        ).all()
    }
    visible = []

    for contribution in contributions:
        entry = entries.get(contribution["entry_id"])
        user = users.get(contribution["user_id"])

        # Запись удалена (или её id достался другой) — только в общей сумме.
        if entry is None or user is None or entry.user_id != user.id:
            continue

        if user.id == viewer.id or (
            user.diary_visible
            and not user.is_feed_restricted
            and not entry.is_private
            and not entry.hide_from_feed
        ):
            visible.append(contribution)

    return visible, users


def forget_user(session: Session, user_id: int) -> None:
    """
    Убирает удаляемого пользователя из замороженных итогов: сумма остаётся,
    а id не должен достаться чужому человеку (SQLite переиспользует их).
    """
    for row in session.exec(select(MarathonDB)).all():
        if row.result is None:
            continue

        contributions = [
            {**c, "user_id": None, "entry_id": None}
            if c["user_id"] == user_id
            else c
            for c in row.result["contributions"]
        ]

        if contributions != row.result["contributions"]:
            row.result = {**row.result, "contributions": contributions}
            session.add(row)


def viewer_total(contributions: list[dict], viewer_id: Optional[int]) -> int:
    return sum(amount_of(c) for c in contributions if c["user_id"] == viewer_id)
