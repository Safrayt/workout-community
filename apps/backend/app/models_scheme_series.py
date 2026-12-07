"""
Серии тренировочных схем («Античность», «Бруклинский стиль»…).

Серия — не папка, а подборка ссылок на существующие схемы
(SchemeSeriesItem): одна схема может входить в несколько серий, а при
удалении серии сами схемы остаются на месте.

Серии заводит и меняет только администратор, видят все, в том числе
гости. Внутри серии каждый видит только доступные ему схемы
(models_scheme.can_view_scheme): гость — публичные, вошедший — любые.
Серия, в которой смотрящему не видна ни одна схема, показывается только
администратору.
"""

from datetime import datetime, timezone
from typing import List, Optional

from sqlmodel import Field, SQLModel

from app.utc import UtcDatetime

SERIES_COVER_SUBFOLDER = "scheme-series"

MAX_SERIES_NAME_LENGTH = 80
MAX_SERIES_SUMMARY_LENGTH = 200
MAX_SERIES_DESCRIPTION_LENGTH = 3000
# Короткие подписи: «Интенсивно», «Базовый», «30–40 минут».
MAX_SERIES_NOTE_LENGTH = 40
MAX_SERIES_SCHEMES = 100
MAX_SERIES_POSITION = 9999


class SchemeSeriesDB(SQLModel, table=True):
    __tablename__ = "schemeseries"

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

    # Важен ли порядок прохождения: тогда схемы на странице нумеруются.
    is_ordered: bool = False

    # Место в списке серий: меньше — раньше.
    position: int = 0

    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )
    updated_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )


class SchemeSeriesItem(SQLModel, table=True):
    """Схема в серии; position — порядок внутри серии."""

    __tablename__ = "schemeseriesitem"

    id: Optional[int] = Field(default=None, primary_key=True)
    series_id: int = Field(foreign_key="schemeseries.id", index=True)
    scheme_id: int = Field(foreign_key="scheme.id", index=True)
    position: int = 0


class SchemeSeriesCreate(SQLModel):
    name: str
    summary: Optional[str] = None
    description: Optional[str] = None
    label: Optional[str] = None
    level: Optional[str] = None
    duration: Optional[str] = None
    is_ordered: bool = False
    position: int = 0
    # Порядок списка — это порядок схем в серии.
    scheme_ids: List[int] = []


class SchemeSeriesUpdate(SQLModel):
    """Все поля необязательны — меняется только переданное."""

    name: Optional[str] = None
    summary: Optional[str] = None
    description: Optional[str] = None
    label: Optional[str] = None
    level: Optional[str] = None
    duration: Optional[str] = None
    is_ordered: Optional[bool] = None
    position: Optional[int] = None
    scheme_ids: Optional[List[int]] = None


class SchemeSeriesRead(SQLModel):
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

    # Только схемы, доступные смотрящему, в порядке серии.
    scheme_ids: List[int] = []
    schemes_count: int = 0
