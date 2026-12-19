"""
Раздел «Схемы» — отдельные тренировочные схемы, не объединённые в
программы.

Схема здесь — та же автоматическая схема, что у программ и комплексов
(models_program.ProgramScheme): комплексы с упражнениями, подходами,
целями и отдыхом, по которой можно тренироваться с помощником. Хранится
она одним JSON-полем целиком: всегда читается и сохраняется вместе, без
join'ов (та же логика, что у ProgramVersionDB.structure).

Видимость:
  • «публичная» схема (is_public) — «официальная» схема портала: видна
    всем, в том числе гостям, и показывается на странице «Схемы» первой;
    сделать схему публичной может только администратор;
  • остальные схемы личные: их создают пользователи для себя, но они не
    скрыты — любой вошедший пользователь может их открыть, а изменяет и
    удаляет только автор (или администратор).
"""

import copy
import json
import re
from datetime import date as date_type
from datetime import datetime, timezone
from typing import List, Optional

from pydantic import ValidationError
from sqlalchemy import JSON, Column
from sqlmodel import Field, SQLModel

from app.models_program import (
    ProgramScheme,
    ProgramSchemeMode,
    auto_scheme_problems,
    structure_exercise_ids,
)
from app.utc import UtcDatetime

MAX_SCHEME_NAME_LENGTH = 120
# Описание схемы — Markdown, как у программы и статьи: заголовки,
# выделение, цитаты, ссылки и картинки. Картинки загружает автор в
# uploads/scheme-descriptions/ (POST /schemes/{id}/images); любой другой
# адрес картинки в тексте — не наш файл (пиксели слежения, файлы, которые
# однажды пропадут), поэтому не принимается (то же правило, что у программ).
MAX_SCHEME_DESCRIPTION_LENGTH = 30_000

SCHEME_IMAGE_SUBFOLDER = "scheme-descriptions"
SCHEME_IMAGE_URL_RE = re.compile(
    r"/uploads/scheme-descriptions/[0-9a-f]{32}\.(?:jpg|png|webp)"
)

# Картинка в Markdown: ![описание](адрес "подсказка"). Берём только адрес.
_MARKDOWN_IMAGE_RE = re.compile(r"!\[[^\]]*\]\(\s*<?([^)\s>]+)")

# Схема отдаётся списком (каталог), поэтому её размер ограничен.
MAX_LIBRARY_SCHEME_BYTES = 100_000
MAX_LIBRARY_SCHEME_BLOCKS = 20
MAX_LIBRARY_BLOCK_ITEMS = 50


class SchemeCategory:
    """Значения фильтра «Категория» каталога схем (строки в query)."""

    public = "public"
    mine = "mine"
    others = "others"
    # Личные: непубличные схемы пользователей. Сужаются параметром
    # authorship.
    personal = "personal"
    # Все схемы, доступные смотрящему: публичные и личные, свои и чужие.
    # Гостю — только публичные (их ограничивает _visible_to).
    all = "all"

    ALL = (public, mine, others, personal, all)


class SchemeAuthorship:
    """Значения фильтра «Авторство» для категории «personal»."""

    mine = "mine"
    others = "others"

    ALL = (mine, others)


class SchemeSort:
    newest = "newest"
    popularity = "popularity"

    ALL = (newest, popularity)


class SchemeDB(SQLModel, table=True):
    __tablename__ = "scheme"

    id: Optional[int] = Field(default=None, primary_key=True)
    author_id: int = Field(foreign_key="user.id")

    name: str
    description: Optional[str] = None

    # Что видит каталог. Ставит только администратор (см. routers/schemes).
    is_public: bool = False

    # ProgramScheme в виде словаря: комплексы с упражнениями. Название и
    # описание схемы живут в колонках выше, а не здесь — при отдаче они
    # подставляются в схему (routers/schemes._scheme_payload).
    scheme: dict = Field(default_factory=dict, sa_column=Column(JSON))

    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )
    updated_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )


class SchemeFavorite(SQLModel, table=True):
    """
    Пара пользователь-схема, как ProgramFavorite. Избранное и «пройти
    схему» — независимые действия.
    """

    __tablename__ = "schemefavorite"

    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id")
    scheme_id: int = Field(foreign_key="scheme.id")

    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )


class SchemeCreate(SQLModel):
    name: str
    description: Optional[str] = None
    # Не-администратор не может присылать true (403), см. routers/schemes.
    is_public: bool = False
    scheme: dict


class SchemeUpdate(SQLModel):
    """Все поля необязательны — меняется только переданное."""

    name: Optional[str] = None
    description: Optional[str] = None
    is_public: Optional[bool] = None
    scheme: Optional[dict] = None


class SchemeRead(SQLModel):
    id: int
    author_id: int
    author_nickname: str = ""
    author_avatar_url: Optional[str] = None
    name: str
    description: Optional[str] = None
    is_public: bool
    # ProgramScheme: id схемы, название и описание уже подставлены.
    scheme: dict
    created_at: UtcDatetime
    updated_at: UtcDatetime

    # Посчитано на момент запроса.
    favorites_count: int = 0
    uses_count: int = 0
    is_favorited_by_viewer: bool = False


class SchemeUseRead(SQLModel):
    """Одно использование схемы: запись дневника, к которой она привязана."""

    entry_id: int
    user_id: int
    user_nickname: str
    user_avatar_url: Optional[str] = None
    date: date_type
    created_at: UtcDatetime


def can_view_scheme(scheme: SchemeDB, viewer) -> bool:
    """
    Публичные схемы видны всем, личные — любому вошедшему пользователю
    (гостям они не показываются). viewer — User или None (гость). Лежит
    здесь, а не в роутере, чтобы ею пользовался и дневник (привязка схемы
    к записи) без цикла импортов.
    """
    return scheme.is_public or viewer is not None


def scheme_description_images(description: Optional[str]) -> set[str]:
    """Все картинки схем, на которые ссылается текст описания."""
    return {
        match.group(0)
        for match in SCHEME_IMAGE_URL_RE.finditer(description or "")
    }


def clean_scheme_description(value: Optional[str]) -> Optional[str]:
    """Описание схемы: Markdown с картинками только из нашей загрузки."""
    # Символ NUL PostgreSQL в текстовых полях не принимает вовсе.
    text = clean_scheme_text(
        (value or "").replace("\x00", ""),
        MAX_SCHEME_DESCRIPTION_LENGTH,
        "Описание",
    )

    for url in _MARKDOWN_IMAGE_RE.findall(text or ""):
        if not SCHEME_IMAGE_URL_RE.fullmatch(url):
            raise ValueError(
                "В описании можно использовать только картинки, "
                "загруженные через редактор"
            )

    return text


class SchemeImageRead(SQLModel):
    """Ответ на загрузку картинки для описания: адрес для текста."""

    url: str


def clean_scheme_text(value: Optional[str], limit: int, label: str) -> Optional[str]:
    text = (value or "").strip()

    if len(text) > limit:
        raise ValueError(f"{label} не может быть длиннее {limit} символов")

    return text or None


def normalize_library_scheme(raw: dict, name: str) -> dict:
    """
    Проверяет присланную схему и возвращает то, что сохраняется в базе
    (без id, названия и описания — они в колонках). ValueError — с
    сообщением для пользователя.

    Схема всегда автоматическая и заполненная целиком: по ней пользователи
    проходят тренировку с помощником, неполная схема не сработает.
    """
    if not isinstance(raw, dict):
        raise ValueError("Схема составлена неверно")

    if len(json.dumps(raw, ensure_ascii=False).encode()) > MAX_LIBRARY_SCHEME_BYTES:
        raise ValueError("Схема слишком большая")

    data = copy.deepcopy(raw)

    if not isinstance(data.get("blocks"), list):
        raise ValueError("Схема составлена неверно")

    # Пустые комплексы не сохраняются.
    data["blocks"] = [
        block
        for block in data["blocks"]
        if not isinstance(block, dict) or block.get("items")
    ]

    if not data["blocks"]:
        raise ValueError("Добавьте в схему хотя бы одно упражнение")

    if len(data["blocks"]) > MAX_LIBRARY_SCHEME_BLOCKS:
        raise ValueError(
            f"В схеме не может быть больше {MAX_LIBRARY_SCHEME_BLOCKS} комплексов"
        )

    data.update(
        id=None,
        name=name,
        description=None,
        note=None,
        extra_materials=None,
        mode=ProgramSchemeMode.auto.value,
    )

    try:
        scheme = ProgramScheme.model_validate(data).model_dump(mode="json")
    except ValidationError as error:
        raise ValueError("Схема составлена неверно") from error

    if any(
        len(block["items"]) > MAX_LIBRARY_BLOCK_ITEMS for block in scheme["blocks"]
    ):
        raise ValueError(
            f"В комплексе не может быть больше {MAX_LIBRARY_BLOCK_ITEMS} упражнений"
        )

    problems = auto_scheme_problems({"sections": [{"schemes": [scheme]}]})

    if problems:
        prefix = f"Схема «{name}», "

        raise ValueError(
            "Заполните схему: "
            + "; ".join(problem.removeprefix(prefix) for problem in problems[:5])
        )

    for key in ("id", "name", "description", "note", "extra_materials"):
        scheme.pop(key, None)

    scheme.pop("mode", None)

    return scheme


def library_scheme_exercise_ids(scheme: Optional[dict]) -> List[str]:
    """Упражнения из базы в схеме (без повторов, по порядку)."""
    if not scheme:
        return []

    return structure_exercise_ids({"sections": [{"schemes": [scheme]}]})
