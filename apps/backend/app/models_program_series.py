"""
Серии программ тренировок («Для новичков», «Силовые на турнике»…).

Серия — не папка, а подборка ссылок на существующие программы
(ProgramSeriesItem): одна программа может входить в несколько серий,
а при удалении серии сами программы остаются на месте.

Серии заводит и меняет только администратор, видят все, в том числе
гости. Внутри серии каждый видит только доступные ему программы:
опубликованные — все, черновики — только их автор и администратор.
Серия, в которой смотрящему не видна ни одна программа, показывается
только администратору.
"""

from datetime import datetime, timezone
from typing import List, Optional

from sqlmodel import Field, SQLModel

from app.utc import UtcDatetime

PROGRAM_SERIES_COVER_SUBFOLDER = "program-series"

MAX_PROGRAM_SERIES_NAME_LENGTH = 80
MAX_PROGRAM_SERIES_SUMMARY_LENGTH = 200
MAX_PROGRAM_SERIES_DESCRIPTION_LENGTH = 3000
# Короткие подписи: «Интенсивно», «Базовый», «3 месяца».
MAX_PROGRAM_SERIES_NOTE_LENGTH = 40
MAX_PROGRAM_SERIES_PROGRAMS = 100
MAX_PROGRAM_SERIES_POSITION = 9999


class ProgramSeriesDB(SQLModel, table=True):
    __tablename__ = "programseries"

    id: Optional[int] = Field(default=None, primary_key=True)

    name: str
    # Строка под названием на карточке серии.
    summary: Optional[str] = None
    # Подробное описание на странице серии (обычный текст).
    description: Optional[str] = None
    cover_url: Optional[str] = None

    label: Optional[str] = None
    level: Optional[str] = None
    duration: Optional[str] = None

    # Важен ли порядок прохождения: тогда программы на странице нумеруются.
    is_ordered: bool = False

    # Место в списке серий: меньше — раньше.
    position: int = 0

    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )
    updated_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )


class ProgramSeriesItem(SQLModel, table=True):
    """Программа в серии; position — порядок внутри серии."""

    __tablename__ = "programseriesitem"

    id: Optional[int] = Field(default=None, primary_key=True)
    series_id: int = Field(foreign_key="programseries.id", index=True)
    program_id: int = Field(foreign_key="program.id", index=True)
    position: int = 0


class ProgramSeriesCreate(SQLModel):
    name: str
    summary: Optional[str] = None
    description: Optional[str] = None
    label: Optional[str] = None
    level: Optional[str] = None
    duration: Optional[str] = None
    is_ordered: bool = False
    position: int = 0
    # Порядок списка — это порядок программ в серии.
    program_ids: List[int] = []


class ProgramSeriesUpdate(SQLModel):
    """Все поля необязательны — меняется только переданное."""

    name: Optional[str] = None
    summary: Optional[str] = None
    description: Optional[str] = None
    label: Optional[str] = None
    level: Optional[str] = None
    duration: Optional[str] = None
    is_ordered: Optional[bool] = None
    position: Optional[int] = None
    program_ids: Optional[List[int]] = None


class ProgramSeriesRead(SQLModel):
    id: int
    name: str
    summary: Optional[str] = None
    description: Optional[str] = None
    cover_url: Optional[str] = None
    label: Optional[str] = None
    level: Optional[str] = None
    duration: Optional[str] = None
    is_ordered: bool
    position: int
    created_at: UtcDatetime
    updated_at: UtcDatetime

    # Только программы, доступные смотрящему, в порядке серии.
    program_ids: List[int] = []
    programs_count: int = 0
