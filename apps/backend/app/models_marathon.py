"""
Марафоны: общий сбор повторений (или секунд удержания) за период.

Участвуют все автоматически: в зачёт идут подходы из схем тренировочных
записей (WorkoutEntry.scheme) с датой внутри марафона. Отдельного
«вступления» и своих комментариев у марафона нет — лента ведёт на записи
дневника.

Пока идёт марафон и неделя «охлаждения» после него, всё считается на лету.
Потом итог замораживается в MarathonDB.result: поздние правки дневников и
базы упражнений архив уже не меняют. Заморозка происходит при первом
обращении к марафону после окончания недели (routers/marathons.py).
"""

import enum
import re
from datetime import date, datetime, timezone
from typing import List, Optional

from sqlalchemy import JSON, Column
from sqlmodel import Field, SQLModel

from app.utc import UtcDatetime

# Сколько дней после окончания ещё принимаются записи.
GRACE_DAYS = 7

MAX_MARATHON_NAME_LENGTH = 80
# Описание — Markdown, как у схемы и программы. Картинки загружает
# администратор в uploads/marathon-descriptions/ (POST
# /marathons/{id}/images); другие адреса картинок не принимаются.
MAX_MARATHON_DESCRIPTION_LENGTH = 30_000
MARATHON_IMAGE_SUBFOLDER = "marathon-descriptions"
MARATHON_IMAGE_URL_RE = re.compile(
    r"/uploads/marathon-descriptions/[0-9a-f]{32}\.(?:jpg|png|webp)"
)
# Картинка в Markdown: ![описание](адрес "подсказка"). Берём только адрес.
MARKDOWN_IMAGE_RE = re.compile(r"!\[[^\]]*\]\(\s*<?([^)\s>]+)")
MAX_MARATHON_DAYS = 366
MAX_MARATHON_GOAL = 100_000_000
# За сколько дней считается подсказка для цели.
HINT_DAYS = 30


class MarathonUnit(str, enum.Enum):
    reps = "reps"
    seconds = "seconds"


class MarathonStatus(str, enum.Enum):
    upcoming = "upcoming"
    active = "active"
    # Марафон окончен, но записи ещё принимаются.
    wrapping = "wrapping"
    finished = "finished"


class MarathonDB(SQLModel, table=True):
    __tablename__ = "marathon"

    id: Optional[int] = Field(default=None, primary_key=True)

    name: str
    description: str = ""
    unit: str = MarathonUnit.reps.value
    start_date: date
    end_date: date

    # Что идёт в зачёт: типы движения целиком (вместе с упражнениями,
    # добавленными в базу позже) и отдельные упражнения.
    movement_types: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    exercise_ids: List[str] = Field(default_factory=list, sa_column=Column(JSON))

    # Цель в повторениях или секундах; None — марафон без цели.
    goal: Optional[int] = None

    # Когда после старта меняли набор упражнений (для пометки на странице).
    exercises_changed_at: Optional[datetime] = None

    # Замороженный итог: {"contributions": [...], "exercises": {...}}.
    result: Optional[dict] = Field(default=None, sa_column=Column(JSON))

    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )


class MarathonCreate(SQLModel):
    name: str
    description: str = ""
    unit: MarathonUnit = MarathonUnit.reps
    start_date: date
    end_date: date
    movement_types: List[str] = []
    exercise_ids: List[str] = []
    goal: Optional[int] = None


class MarathonSelection(SQLModel):
    unit: MarathonUnit = MarathonUnit.reps
    movement_types: List[str] = []
    exercise_ids: List[str] = []


class MarathonRead(SQLModel):
    id: int
    name: str
    description: str
    unit: MarathonUnit
    start_date: date
    end_date: date
    # Последний день, когда записи ещё идут в зачёт.
    accepts_until: date
    status: MarathonStatus
    movement_types: List[str]
    exercise_ids: List[str]
    goal: Optional[int] = None
    exercises_changed_at: Optional[UtcDatetime] = None

    total: int
    # Вклад самого смотрящего (вместе со скрытыми записями).
    my_total: int
    participants_count: int


class MarathonPartRead(SQLModel):
    exercise_id: str
    name: str
    movement_type: str
    amount: int


class MarathonParticipantRead(SQLModel):
    user_id: int
    nickname: str
    avatar_url: Optional[str] = None
    amount: int


class MarathonFeedExercise(SQLModel):
    name: str
    amount: int


class MarathonFeedItem(SQLModel):
    entry_id: int
    user_id: int
    nickname: str
    avatar_url: Optional[str] = None
    date: date
    amount: int
    # Общая сумма марафона после этой записи.
    total_after: int
    exercises: List[MarathonFeedExercise]


class MarathonDetailsRead(MarathonRead):
    parts: List[MarathonPartRead]
    participants: List[MarathonParticipantRead]
    feed: List[MarathonFeedItem]


def marathon_description_images(description: str) -> set[str]:
    return {
        match.group(0)
        for match in MARATHON_IMAGE_URL_RE.finditer(description or "")
    }


class MarathonImageRead(SQLModel):
    url: str


class MarathonGoalHint(SQLModel):
    days: int
    total: int
