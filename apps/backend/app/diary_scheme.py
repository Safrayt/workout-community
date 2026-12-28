"""
Схема тренировки в записи дневника (WorkoutEntry.scheme): что человек
сделал на самом деле. Формат тот же, что у автоматических схем программ
(models_program.ProgramScheme), с двумя отличиями:

  • это запись результата, поэтому повторения и секунды могут быть
    нулевыми (подход не получился);
  • названия, описания и режима у такой схемы нет — только комплексы
    с упражнениями.
"""

import copy
import json
from typing import Optional

from pydantic import ValidationError

from app.models_program import (
    ProgramScheme,
    ProgramSchemeMode,
    auto_scheme_problems,
    structure_exercise_ids,
)

# Схема хранится в самой записи и отдаётся вместе со списком записей,
# поэтому её размер ограничен.
MAX_DIARY_SCHEME_BYTES = 100_000
MAX_DIARY_SCHEME_BLOCKS = 20
MAX_DIARY_BLOCK_ITEMS = 50

DIARY_SCHEME_ID = "diary"
DIARY_SCHEME_NAME = "Схема тренировки"


def _targets(scheme: dict):
    """Цели всех подходов — в порядке схемы."""
    for block in scheme.get("blocks") or []:
        if not isinstance(block, dict):
            continue

        for item in block.get("items") or []:
            if not isinstance(item, dict):
                continue

            for row in item.get("rows") or []:
                if isinstance(row, dict) and isinstance(row.get("target"), dict):
                    yield row["target"]


def _is_zero(value) -> bool:
    return type(value) is int and value == 0


def normalize_diary_scheme(raw: Optional[dict]) -> Optional[dict]:
    """
    Проверяет присланную схему и возвращает то, что сохраняется в записи.
    None — схемы нет (не прислана или в ней нет ни одного упражнения).
    ValueError — с сообщением для пользователя.
    """
    if raw is None:
        return None

    if len(json.dumps(raw, ensure_ascii=False).encode()) > MAX_DIARY_SCHEME_BYTES:
        raise ValueError("Схема тренировки слишком большая")

    data = copy.deepcopy(raw)

    if not isinstance(data.get("blocks"), list):
        raise ValueError("Схема тренировки составлена неверно")

    # Пустые комплексы не сохраняются.
    data["blocks"] = [
        block
        for block in data["blocks"]
        if not isinstance(block, dict) or block.get("items")
    ]

    if not data["blocks"]:
        return None

    if len(data["blocks"]) > MAX_DIARY_SCHEME_BLOCKS:
        raise ValueError(
            f"В схеме не может быть больше {MAX_DIARY_SCHEME_BLOCKS} комплексов"
        )

    data.update(
        id=DIARY_SCHEME_ID,
        name=DIARY_SCHEME_NAME,
        description=None,
        note=None,
        extra_materials=None,
        mode=ProgramSchemeMode.auto.value,
    )

    # Правила целей у программ не допускают нуля, а в записи результата
    # он нужен: на время проверки подставляем единицу и потом возвращаем.
    zeros: list[tuple[int, str]] = []

    for index, target in enumerate(_targets(data)):
        for field in ("value", "reps", "distance", "duration"):
            if field in ("distance", "duration") and _is_zero(target.get(field)):
                del target[field]
            elif _is_zero(target.get(field)):
                zeros.append((index, field))
                target[field] = 1

    try:
        scheme = ProgramScheme.model_validate(data).model_dump(mode="json")
    except ValidationError as error:
        raise ValueError("Схема тренировки составлена неверно") from error

    if any(len(block["items"]) > MAX_DIARY_BLOCK_ITEMS for block in scheme["blocks"]):
        raise ValueError(
            f"В комплексе не может быть больше {MAX_DIARY_BLOCK_ITEMS} упражнений"
        )

    problems = auto_scheme_problems({"sections": [{"schemes": [scheme]}]})

    if problems:
        prefix = f"Схема «{DIARY_SCHEME_NAME}», "

        raise ValueError(
            "Заполните схему тренировки: "
            + "; ".join(problem.removeprefix(prefix) for problem in problems)
        )

    targets = list(_targets(scheme))
    legacy_targets = [
        item.get("target") or {}
        for block in scheme["blocks"]
        for item in block["items"]
    ]

    if any(
        target.get("kind") == "percent_max" for target in targets + legacy_targets
    ):
        raise ValueError(
            "В записи тренировки укажите сделанные повторения или секунды, "
            "а не долю от максимума"
        )

    for index, field in zeros:
        # Ноль мог относиться к полю, которое у этого типа не хранится.
        if targets[index].get(field) is not None:
            targets[index][field] = 0

    return scheme


def diary_scheme_exercise_ids(scheme: Optional[dict]) -> list[str]:
    """Упражнения из базы в схеме записи (без повторов, по порядку)."""
    if not scheme:
        return []

    return structure_exercise_ids({"sections": [{"schemes": [scheme]}]})


# --- Текстом: для выгрузки дневника ----------------------------------------


def _plural(count: int, one: str, few: str, many: str) -> str:
    if count % 10 == 1 and count % 100 != 11:
        return one

    if 2 <= count % 10 <= 4 and not 12 <= count % 100 <= 14:
        return few

    return many


def _clock(seconds: int) -> str:
    return f"{seconds // 60}:{seconds % 60:02d}"


def _reps(count: int) -> str:
    return f"{count} {_plural(count, 'повторение', 'повторения', 'повторений')}"


def _distance(meters: int) -> str:
    if meters < 1000:
        return f"{meters} м"

    return f"{meters / 1000:.2f}".rstrip("0").rstrip(".").replace(".", ",") + " км"


def _describe_row(row: dict, apparatus: bool = False) -> str:
    count = row.get("count") or 0
    target = row.get("target") or {}
    kind = target.get("kind")
    value = target.get("value")
    sets = (
        f"{count} {_plural(count, 'интервал', 'интервала', 'интервалов')}"
        if kind == "emom"
        else f"{count} {_plural(count, 'подход', 'подхода', 'подходов')}"
    )

    if value is None:
        text = sets
    elif kind == "reps":
        text = f"{sets} × {_reps(value)}"
    elif kind == "max":
        text = f"{sets} на максимум: {_reps(value)}"
    elif kind == "distance":
        text = f"{sets} × {_distance(value)}"
    elif kind == "seconds" and value >= 60:
        text = f"{sets} × {_clock(value)}"
    elif kind == "seconds":
        text = f"{sets} × {value} {_plural(value, 'секунда', 'секунды', 'секунд')}"
    else:
        text = f"{sets} × {kind.upper()} {_clock(value)}"

    if target.get("reps") is not None:
        text += f" — {_reps(target['reps'])}"

    if target.get("distance") is not None:
        text += f", {_distance(target['distance'])}"

    if target.get("duration") is not None:
        text += f", за {_clock(target['duration'])}"

    if target.get("per_side"):
        text += " на каждую сторону"

    weight = row.get("weight_kg")

    if weight and apparatus:
        # Вес снаряда, а не добавка к своему весу.
        text += f", {f'{weight:g}'.replace('.', ',')} кг"
    elif weight:
        kilograms = f"{weight:g}".replace(".", ",")
        text += (
            f", помощь {kilograms} кг"
            if row.get("weight_kind") == "assist"
            else f", +{kilograms} кг"
        )

    rest = row.get("rest")

    if rest is not None:
        text += ", без отдыха" if rest == 0 else f", отдых {_clock(rest)}"

    return text


def describe_diary_scheme(
    scheme: dict,
    exercise_names: dict[str, str],
    apparatus_ids: frozenset[str] = frozenset(),
) -> list[str]:
    """Строки схемы для diary.txt."""
    lines: list[str] = []
    blocks = scheme.get("blocks") or []

    for block_index, block in enumerate(blocks, start=1):
        title = (block.get("title") or "").strip()

        if title or len(blocks) > 1:
            lines.append(f"  {title or f'Комплекс {block_index}'}")

        items = block.get("items") or []

        for index, item in enumerate(items):
            starts_group = index == 0 or not item.get("group_with_previous")
            next_grouped = index + 1 < len(items) and items[index + 1].get(
                "group_with_previous"
            )

            if starts_group and next_grouped:
                lines.append("    Суперсет или круг — по одному подходу по очереди:")

            name = item.get("text") or exercise_names.get(
                item.get("exercise_id"), "Упражнение недоступно"
            )
            note = f" ({item['load']})" if item.get("load") else ""
            lines.append(f"    {name}{note}:")
            apparatus = item.get("exercise_id") in apparatus_ids

            rows = item.get("rows") or []

            if rows:
                lines.extend(f"      {_describe_row(row, apparatus)}" for row in rows)
            else:
                # Старый формат комплекса: подходы заданы не строками.
                target = item.get("target") or {}
                lines.append(
                    "      "
                    + _describe_row(
                        {"count": block.get("rounds") or 1, "target": target}
                    )
                )

            if item.get("rest_after"):
                lines.append(
                    f"      Отдых перед следующим упражнением — {_clock(item['rest_after'])}"
                )

        if block.get("note"):
            lines.append(f"    Примечание: {block['note']}")

    return lines
