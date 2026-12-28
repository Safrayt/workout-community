"""
Страница упражнения целиком в виде HTML — для роботов без JavaScript.
Повторяет блоки pages/KnowledgeExerciseDetails.

Русские названия скопированы из frontend/src/constants (muscleGroups,
movementTypes, playgroundEquipment): меняя их там, поменяйте и здесь.
Тест проверяет, что названия есть для каждого ключа.
"""

from __future__ import annotations

from html import escape
from urllib.parse import quote

from app.models_exercise import BODYWEIGHT_DIRECTIONS

MOVEMENT_TYPES = {
    "pull": "Тяговые",
    "push": "Жимовые",
    "abduction": "Отведения",
    "crunch": "Скручивания",
    "kneeDominant": "Колено-доминантные",
    "hipDominant": "Тазо-доминантные",
    "ankleExtension": "Разгибание стопы",
    "grip": "Хват",
    "cardio": "Кардио",
    "stretching": "Растяжка",
}

MUSCLES = {
    "pecMajor": "Большие грудные",
    "upperChest": "Верх груди",
    "frontDelts": "Передние дельты",
    "sideDelts": "Средние дельты",
    "rearDelts": "Задние дельты",
    "biceps": "Бицепсы",
    "triceps": "Трицепсы",
    "forearms": "Предплечья",
    "upperTrapezius": "Верх трапеций",
    "lowerTrapezius": "Низ трапеций",
    "lats": "Широчайшие",
    "spinalErectors": "Разгибатели спины",
    "abs": "Пресс",
    "obliques": "Косые мышцы",
    "iliacus": "Подвздошная мышца",
    "glutes": "Ягодицы",
    "quads": "Четырёхглавые",
    "hamstrings": "Задняя поверхность бёдер",
    "calves": "Икры",
}

# (название группы, сворачивать ли всю группу в название, пункты)
EQUIPMENT_GROUPS = [
    (
        "Турники",
        True,
        {
            "widePullBar": "Широкий турник (>150 см)",
            "highPullBar": "Высокий турник (>200 см)",
            "mediumPullBar": "Средний турник (180–200 см)",
            "lowPullBar": "Низкий турник (160–180 см)",
        },
    ),
    (
        "Параллельные перекладины",
        True,
        {
            "labyrinth": "Лабиринт",
            "highParallelBars": "Высокие брусья (>160 см)",
            "mediumParallelBars": "Средние брусья (140–160 см)",
            "parallettes": "Паралетсы (30–100 см)",
            "pushUpBars": "Упоры (<30 см)",
        },
    ),
    (
        "Перекладины",
        True,
        {
            "middlePushBar": "Средняя перекладина (50–100 см)",
            "lowPushBar": "Низкая перекладина (<50 см)",
        },
    ),
    (
        "Лазательные элементы",
        True,
        {
            "wideMonkeyBars": "Рукоход (широкий)",
            "narrowMonkeyBars": "Рукоход (узкий)",
            "swedishWall": "Шведская стенка",
            "rope": "Канат",
        },
    ),
    (
        "Дополнительно",
        False,
        {
            "Bench": "Скамья",
            "inclineBench": "Наклонная скамья",
            "posts": "Столбики",
            "rings": "Кольца",
        },
    ),
]

UNIVERSAL_EQUIPMENT = {"verticalPost": "Вертикальный столб"}


def muscle_names(keys: list[str]) -> list[str]:
    return [MUSCLES[key] for key in keys or [] if key in MUSCLES]


def describe_equipment(equipment: list[str], no_equipment: bool) -> str:
    """То же, что describeExerciseEquipment на фронтенде."""

    if no_equipment:
        return "Без оборудования"

    parts: list[str] = []

    for label, collapsible, items in EQUIPMENT_GROUPS:
        chosen = [name for key, name in items.items() if key in equipment]

        if collapsible and len(items) > 1 and len(chosen) == len(items):
            parts.append(label)
        else:
            parts.extend(chosen)

    parts.extend(
        name for key, name in UNIVERSAL_EQUIPMENT.items() if key in equipment
    )

    return ", ".join(parts) or "Не указано"


def _fact(label: str, value: str) -> str:
    return f"<p><strong>{label}:</strong> {escape(value)}</p>" if value else ""


def _block(title: str, content: str) -> str:
    return f"<h2>{title}</h2>{content}" if content else ""


def _list(items: list[str], tag: str = "ul") -> str:
    rows = "".join(f"<li>{escape(item)}</li>" for item in items or [])

    return f"<{tag}>{rows}</{tag}>" if rows else ""


def _links(prefix: str, items: list[tuple[str, str]]) -> str:
    rows = "".join(
        f'<li><a href="{prefix}/{quote(item_id, safe="")}">{escape(name)}</a></li>'
        for item_id, name in items
    )

    return f"<ul>{rows}</ul>" if rows else ""


def exercise_body_html(
    row,
    *,
    easier: list[tuple[str, str]],
    harder: list[tuple[str, str]],
    complexes: list[tuple[str, str]],
) -> str:
    """row — ExerciseDB; остальное — пары (id, название)."""

    description = (
        f"<p>{escape(row.description)}</p>" if row.description else ""
    )

    return "".join(
        (
            _fact("Название на английском", row.name_en or ""),
            _fact("Другие названия", ", ".join(row.other_names or [])),
            _fact("Тип движения", MOVEMENT_TYPES.get(row.movement_type, "").lower()),
            _fact(
                "Оборудование",
                describe_equipment(row.equipment or [], row.no_equipment)
                if row.direction in BODYWEIGHT_DIRECTIONS
                else "",
            ),
            _fact("Целевые мышцы", ", ".join(muscle_names(row.target_muscles))),
            _fact(
                "Вспомогательные мышцы",
                ", ".join(muscle_names(row.auxiliary_muscles)),
            ),
            _block("Что это такое?", description),
            _block("Преимущества", _list(row.advantages)),
            _block("Недостатки", _list(row.disadvantages)),
            _block("Техника выполнения", _list(row.technique, "ol")),
            _block("Особенности", _list(row.features)),
            _block("Для кого подходит", _list(row.suitable_for)),
            _block("Входит в комплексы", _links("/complexes", complexes)),
            _block(
                "Менее сложные упражнения",
                _links("/knowledge/exercises", easier),
            ),
            _block(
                "Более сложные упражнения",
                _links("/knowledge/exercises", harder),
            ),
        )
    )
