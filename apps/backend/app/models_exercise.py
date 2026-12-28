import json
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Literal, Optional

from pydantic import field_validator, model_validator
from sqlalchemy import JSON, Column
from sqlmodel import Field, Session, SQLModel, select


# --- База упражнений ---------------------------------------------------
#
# Упражнения с собственным весом (раздел "База знаний → Упражнения").
# Как и каталог комплексов (models_complex.py), раньше жили в коде
# фронтенда, а теперь — настоящая таблица, чтобы администратор мог
# добавлять и править их через сайт. id — человекочитаемый слаг
# (например, "pillar-pull-ups"): на нём завязан адрес страницы
# /knowledge/exercises/<id>. Слаг создаётся автоматически из названия при
# добавлении и потом не меняется — иначе сломались бы ссылки на
# упражнение.

# Типы движения и мышечные группы — те же ключи, что на фронтенде
# (types/exercise.ts, constants/movementTypes.ts, constants/muscleGroups.ts).
# Если здесь добавить значение, его нужно добавить и там — и наоборот.
MovementType = Literal[
    "pull",
    "push",
    "abduction",
    "crunch",
    "kneeDominant",
    "hipDominant",
    "ankleExtension",
    # Сгибание кисти и удержание: кистевой эспандер, висы.
    "grip",
    # Только у направления «cardio»: семь силовых типов к нему не подходят.
    "cardio",
    # То же у направления «stretching».
    "stretching",
]

# Что измеряется у кардио кроме времени: дистанция (бег, лыжи) или повторы
# (скакалка).
CardioMeasure = Literal["distance", "reps"]

MuscleGroup = Literal[
    "pecMajor",
    "upperChest",
    "frontDelts",
    "sideDelts",
    "rearDelts",
    "biceps",
    "triceps",
    "forearms",
    "upperTrapezius",
    "lowerTrapezius",
    "lats",
    "spinalErectors",
    "abs",
    "obliques",
    "iliacus",
    "glutes",
    "quads",
    "hamstrings",
    "calves",
]

# Направление упражнения. «workout» — основная база портала: видна всегда.
# Остальные — дополнительные: предлагаются при выборе только тем, кто
# включил их в настройках профиля (User.show_free_weights, show_machines).
# На уже записанное и на статистику настройки не влияют.
# Те же ключи — constants/exerciseDirections.ts на фронтенде.
ExerciseDirection = Literal[
    "workout",
    "expanders",
    "free_weights",
    "machines",
    "cardio",
    "stretching",
]
WORKOUT_DIRECTION = "workout"

# Направления, у которых тип движения один и совпадает с направлением.
# Это не силовая работа: в марафоны такие упражнения не идут.
OWN_TYPE_DIRECTIONS = ("cardio", "stretching")

# Упражнения со своим весом (калистеника, ключ «workout»): статья и
# оборудование обязательны, марафоны берут их по типу движения.
BODYWEIGHT_DIRECTIONS = (WORKOUT_DIRECTION,)

# Оборудование упражнения. Ключи — те же, что у оборудования площадок
# (models_playground.PlaygroundEquipment, строка-в-строку), плюс
# "универсальное" оборудование, которое считается имеющимся на любой
# площадке и поэтому в форме площадки не отмечается (сейчас —
# вертикальный столб: дерево, фонарный столб и т. п.). Упражнение
# подходит к площадке, если оно «без оборудования», или в нём есть
# универсальный пункт, или хотя бы один его пункт есть у площадки —
# сопоставление делает фронтенд (utils/exerciseAvailability.ts).
# Если здесь добавить значение, его нужно добавить и во фронтенд
# (types/exercise.ts, constants/exerciseEquipment.ts); соответствие
# PlaygroundEquipment проверяет tests/test_exercise_equipment.py.
UNIVERSAL_EQUIPMENT = ("verticalPost",)

ExerciseEquipment = Literal[
    "widePullBar",
    "highPullBar",
    "mediumPullBar",
    "lowPullBar",
    "middlePushBar",
    "lowPushBar",
    "labyrinth",
    "highParallelBars",
    "mediumParallelBars",
    "parallettes",
    "pushUpBars",
    "wideMonkeyBars",
    "narrowMonkeyBars",
    "swedishWall",
    "Bench",
    "inclineBench",
    "posts",
    "rings",
    "rope",
    "verticalPost",
]

# Сколько упражнений можно указать в каждом из списков «менее сложные» и
# «более сложные».
MAX_RELATED_EXERCISES = 10

# Сколько «других названий» можно указать у одного упражнения.
MAX_OTHER_NAMES = 10

# Пределы длины — чтобы одна ошибка (или вставка целой статьи в поле
# названия) не раздула страницу и базу.
MAX_NAME_LENGTH = 120
MAX_DESCRIPTION_LENGTH = 2000
MAX_ITEM_LENGTH = 500
MAX_LIST_ITEMS = 20

# Адрес /knowledge/exercises/create — это страница добавления, а не
# упражнение: слаг "create" занимать нельзя.
RESERVED_SLUGS = {"create"}


class ExerciseDB(SQLModel, table=True):
    """
    Таблица упражнений. Списки хранятся JSON-колонками (по той же
    причине, что и в ComplexDB: это короткие списки, которые никогда
    не запрашиваются отдельно от своего упражнения).
    """

    __tablename__ = "exercise"

    id: str = Field(primary_key=True)

    # Порядок в списке без фильтров: стартовые упражнения идут в том
    # порядке, в каком заданы в exercise_seed.json, новые — в конец.
    position: int = 0

    name: str
    name_en: Optional[str] = None

    # Другие устоявшиеся названия упражнения (синонимы): по ним
    # упражнение находят в поиске по сайту и в поисковиках.
    other_names: List[str] = Field(default_factory=list, sa_column=Column(JSON))

    movement_type: str

    # ExerciseDirection
    direction: str = WORKOUT_DIRECTION
    # CardioMeasure; имеет смысл только у кардио.
    cardio_measure: str = "distance"

    target_muscles: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    auxiliary_muscles: List[str] = Field(default_factory=list, sa_column=Column(JSON))

    # Оборудование: ключи ExerciseEquipment; «достаточно любого из
    # перечисленных». no_equipment — упражнение выполняется без
    # оборудования (тогда список пуст). Пустой список при
    # no_equipment=False — «оборудование не указано»: так выглядят
    # упражнения, у которых оно ещё не расставлено заново (см.
    # database._reset_exercise_equipment).
    equipment: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    no_equipment: bool = False

    description: str = ""
    advantages: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    disadvantages: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    technique: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    features: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    suitable_for: List[str] = Field(default_factory=list, sa_column=Column(JSON))

    # Связанные упражнения из этой же базы: что делать, когда это
    # слишком сложно (easier), и к чему переходить, когда стало легко
    # (harder). Список id в порядке, заданном администратором.
    easier_exercise_ids: List[str] = Field(default_factory=list, sa_column=Column(JSON))
    harder_exercise_ids: List[str] = Field(default_factory=list, sa_column=Column(JSON))

    # Ссылки на файлы. Загруженные через сайт лежат в /uploads/exercises/
    # (их можно удалять вместе с упражнением); стартовые указывают на
    # статику фронтенда (/exercises/...) — её бэкенд не трогает.
    photo_url: Optional[str] = None
    video_url: Optional[str] = None

    created_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )
    updated_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc)
    )


def _clean_text(value: str) -> str:
    return value.strip()


def _clean_items(value: List[str], field_label: str) -> List[str]:
    """Обрезает пробелы, выбрасывает пустые пункты, проверяет длину."""
    cleaned = [item.strip() for item in value if item and item.strip()]

    if len(cleaned) > MAX_LIST_ITEMS:
        raise ValueError(
            f"{field_label}: не больше {MAX_LIST_ITEMS} пунктов"
        )

    for item in cleaned:
        if len(item) > MAX_ITEM_LENGTH:
            raise ValueError(
                f"{field_label}: пункт длиннее {MAX_ITEM_LENGTH} символов"
            )

    return cleaned


def _name_key(value: str) -> str:
    """Ключ для сравнения названий: без регистра и без различия «е»/«ё»."""
    return value.casefold().replace("ё", "е")


def clean_other_names(names: List[str]) -> List[str]:
    """
    Другие названия: лишние пробелы убираются, пустые и повторы (без
    учёта регистра) выбрасываются с сохранением порядка, проверяются
    длина названия и число названий.
    """
    cleaned: List[str] = []
    seen = set()

    for name in names:
        # " ".join(split()) заодно схлопывает двойные пробелы внутри.
        name = " ".join(name.split())

        if not name:
            continue

        if len(name) > MAX_NAME_LENGTH:
            raise ValueError(
                f"Другое название не длиннее {MAX_NAME_LENGTH} символов"
            )

        key = _name_key(name)

        if key in seen:
            continue

        seen.add(key)
        cleaned.append(name)

    if len(cleaned) > MAX_OTHER_NAMES:
        raise ValueError(
            f"Другие названия: не больше {MAX_OTHER_NAMES}"
        )

    return cleaned


def without_main_names(
    names: List[str], main_names: List[Optional[str]]
) -> List[str]:
    """Убирает из «других названий» те, что повторяют основные."""
    main_keys = {_name_key(name) for name in main_names if name}

    return [name for name in names if _name_key(name) not in main_keys]


class ExerciseWrite(SQLModel):
    """
    Тело запроса на добавление и на редактирование (PUT заменяет все
    перечисленные поля целиком — форма на сайте всегда отправляет
    упражнение полностью). Фото и видео сюда намеренно не входят: они
    загружаются отдельными запросами (см. routers/exercises.py) и при
    редактировании текста остаются как были.
    """

    name: str
    name_en: Optional[str] = None
    other_names: List[str] = []
    movement_type: MovementType
    direction: ExerciseDirection = WORKOUT_DIRECTION
    cardio_measure: CardioMeasure = "distance"

    target_muscles: List[MuscleGroup]
    auxiliary_muscles: List[MuscleGroup] = []
    equipment: List[ExerciseEquipment] = []
    no_equipment: bool = False

    description: str = ""
    advantages: List[str] = []
    disadvantages: List[str] = []
    technique: List[str] = []
    features: List[str] = []
    suitable_for: List[str] = []

    # Id менее сложных и более сложных упражнений из базы. Что они
    # существуют и не указывают на само упражнение, проверяет роутер
    # (здесь неизвестны ни база, ни id редактируемого упражнения).
    easier_exercise_ids: List[str] = []
    harder_exercise_ids: List[str] = []

    @field_validator("name")
    @classmethod
    def _validate_name(cls, value: str) -> str:
        value = _clean_text(value)

        if not value:
            raise ValueError("Укажите название упражнения")

        if len(value) > MAX_NAME_LENGTH:
            raise ValueError(
                f"Название не длиннее {MAX_NAME_LENGTH} символов"
            )

        return value

    @field_validator("name_en")
    @classmethod
    def _validate_name_en(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None

        value = _clean_text(value)

        if len(value) > MAX_NAME_LENGTH:
            raise ValueError(
                f"Название на английском не длиннее {MAX_NAME_LENGTH} символов"
            )

        # Пустая строка из формы — то же самое, что "не указано".
        return value or None

    @field_validator("other_names")
    @classmethod
    def _validate_other_names(cls, value: List[str]) -> List[str]:
        return clean_other_names(value)

    @model_validator(mode="after")
    def _drop_other_names_repeating_main(self) -> "ExerciseWrite":
        # «Другое название», совпадающее с основным или английским, —
        # лишний повтор на странице: молча убираем.
        self.other_names = without_main_names(
            self.other_names, [self.name, self.name_en]
        )

        return self

    @field_validator("description")
    @classmethod
    def _validate_description(cls, value: str) -> str:
        value = _clean_text(value)

        if len(value) > MAX_DESCRIPTION_LENGTH:
            raise ValueError(
                f"Описание не длиннее {MAX_DESCRIPTION_LENGTH} символов"
            )

        return value

    @field_validator("target_muscles", "auxiliary_muscles")
    @classmethod
    def _dedupe_muscles(cls, value: List[str]) -> List[str]:
        # dict.fromkeys убирает повторы, сохраняя порядок.
        return list(dict.fromkeys(value))

    @field_validator("equipment")
    @classmethod
    def _dedupe_equipment(
        cls, value: List[ExerciseEquipment]
    ) -> List[ExerciseEquipment]:
        return list(dict.fromkeys(value))

    @field_validator("technique")
    @classmethod
    def _validate_technique(cls, value: List[str]) -> List[str]:
        return _clean_items(value, "Техника выполнения")

    @field_validator("advantages")
    @classmethod
    def _validate_advantages(cls, value: List[str]) -> List[str]:
        return _clean_items(value, "Преимущества")

    @field_validator("disadvantages")
    @classmethod
    def _validate_disadvantages(cls, value: List[str]) -> List[str]:
        return _clean_items(value, "Недостатки")

    @field_validator("features")
    @classmethod
    def _validate_features(cls, value: List[str]) -> List[str]:
        return _clean_items(value, "Особенности")

    @field_validator("suitable_for")
    @classmethod
    def _validate_suitable_for(cls, value: List[str]) -> List[str]:
        return _clean_items(value, "Для кого подходит")

    @model_validator(mode="after")
    def _validate_muscles(self) -> "ExerciseWrite":
        if not self.target_muscles:
            raise ValueError("Выберите хотя бы одну целевую мышцу")

        overlap = set(self.target_muscles) & set(self.auxiliary_muscles)

        if overlap:
            raise ValueError(
                "Одна и та же мышца не может быть и целевой, и вспомогательной"
            )

        return self

    @field_validator("easier_exercise_ids", "harder_exercise_ids")
    @classmethod
    def _clean_related_exercises(cls, value: List[str]) -> List[str]:
        cleaned = list(
            dict.fromkeys(item.strip() for item in value if item.strip())
        )

        if len(cleaned) > MAX_RELATED_EXERCISES:
            raise ValueError(
                f"В списке не больше {MAX_RELATED_EXERCISES} упражнений"
            )

        return cleaned

    @model_validator(mode="after")
    def _validate_related_exercises(self) -> "ExerciseWrite":
        overlap = set(self.easier_exercise_ids) & set(self.harder_exercise_ids)

        if overlap:
            raise ValueError(
                "Одно и то же упражнение не может быть одновременно менее "
                "сложным и более сложным"
            )

        return self

    @model_validator(mode="after")
    def _validate_own_type(self) -> "ExerciseWrite":
        # Тип движения «cardio» и направление «cardio» — только вместе,
        # так же и «stretching».
        if self.direction in OWN_TYPE_DIRECTIONS:
            self.movement_type = self.direction
        elif self.movement_type in OWN_TYPE_DIRECTIONS:
            raise ValueError("Укажите тип движения")

        return self

    @model_validator(mode="after")
    def _validate_workout_texts(self) -> "ExerciseWrite":
        # Дополнительным упражнениям статья не нужна: хватает названия,
        # типа движения и мышц.
        if self.direction not in BODYWEIGHT_DIRECTIONS:
            return self

        if not self.description:
            raise ValueError("Заполните блок «Что это такое?»")

        if not self.technique:
            raise ValueError("Добавьте хотя бы один шаг техники выполнения")

        return self

    @model_validator(mode="after")
    def _validate_equipment(self) -> "ExerciseWrite":
        # Оборудование — это оборудование площадок; у дополнительных
        # направлений его нет.
        if self.direction not in BODYWEIGHT_DIRECTIONS:
            self.equipment = []
            self.no_equipment = False
            return self

        if self.no_equipment and self.equipment:
            raise ValueError(
                "Нельзя одновременно выбрать оборудование и «Без оборудования»"
            )

        if not self.no_equipment and not self.equipment:
            raise ValueError(
                "Укажите оборудование или отметьте «Без оборудования»"
            )

        return self


class ExerciseRead(SQLModel):
    id: str
    name: str
    name_en: Optional[str] = None
    other_names: List[str] = []
    movement_type: str
    direction: str
    cardio_measure: str

    target_muscles: List[str]
    auxiliary_muscles: List[str]
    equipment: List[str]
    no_equipment: bool

    description: str
    advantages: List[str]
    disadvantages: List[str]
    technique: List[str]
    features: List[str]
    suitable_for: List[str]

    easier_exercise_ids: List[str]
    harder_exercise_ids: List[str]

    photo_url: Optional[str] = None
    video_url: Optional[str] = None


# --- Адрес (слаг) из названия ------------------------------------------

_TRANSLIT = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "e",
    "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
    "ф": "f", "х": "h", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "sch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
}

MAX_SLUG_LENGTH = 60


def slugify(name: str) -> str:
    """
    "Подтягивания к столбу" -> "podtyagivaniya-k-stolbu". Только строчные
    латинские буквы, цифры и дефисы: такой адрес безопасно вставлять в
    URL и в имена файлов.
    """
    transliterated = "".join(
        _TRANSLIT.get(char, char) for char in name.lower()
    )
    slug = re.sub(r"[^a-z0-9]+", "-", transliterated).strip("-")

    return slug[:MAX_SLUG_LENGTH].strip("-")


def make_unique_slug(session: Session, name: str, name_en: Optional[str]) -> str:
    """
    Слаг для нового упражнения: из английского названия, если оно есть
    (оно обычно короче и привычнее в адресе), иначе из русского. Если
    такой адрес занят (или зарезервирован), добавляется -2, -3 и т. д.
    """
    base = slugify(name_en or "") or slugify(name) or "exercise"

    candidate = base
    suffix = 2

    while (
        candidate in RESERVED_SLUGS
        or session.get(ExerciseDB, candidate) is not None
    ):
        tail = f"-{suffix}"
        candidate = f"{base[: MAX_SLUG_LENGTH - len(tail)]}{tail}"
        suffix += 1

    return candidate


# --- Преобразования -----------------------------------------------------


def exercise_from_db(row: ExerciseDB) -> ExerciseRead:
    return ExerciseRead(
        id=row.id,
        name=row.name,
        name_en=row.name_en,
        other_names=list(row.other_names or []),
        movement_type=row.movement_type,
        direction=row.direction,
        cardio_measure=row.cardio_measure,
        target_muscles=list(row.target_muscles or []),
        auxiliary_muscles=list(row.auxiliary_muscles or []),
        equipment=list(row.equipment or []),
        no_equipment=bool(row.no_equipment),
        description=row.description,
        advantages=list(row.advantages or []),
        disadvantages=list(row.disadvantages or []),
        technique=list(row.technique or []),
        features=list(row.features or []),
        suitable_for=list(row.suitable_for or []),
        easier_exercise_ids=list(row.easier_exercise_ids or []),
        harder_exercise_ids=list(row.harder_exercise_ids or []),
        photo_url=row.photo_url,
        video_url=row.video_url,
    )


def apply_exercise_write(row: ExerciseDB, data: ExerciseWrite) -> None:
    row.name = data.name
    row.name_en = data.name_en
    row.other_names = list(data.other_names)
    row.movement_type = data.movement_type
    row.direction = data.direction
    row.cardio_measure = data.cardio_measure
    row.target_muscles = list(data.target_muscles)
    row.auxiliary_muscles = list(data.auxiliary_muscles)
    row.equipment = list(data.equipment)
    row.no_equipment = data.no_equipment
    row.description = data.description
    row.advantages = list(data.advantages)
    row.disadvantages = list(data.disadvantages)
    row.technique = list(data.technique)
    row.features = list(data.features)
    row.suitable_for = list(data.suitable_for)
    row.easier_exercise_ids = list(data.easier_exercise_ids)
    row.harder_exercise_ids = list(data.harder_exercise_ids)
    row.updated_at = datetime.now(timezone.utc)


# --- Стартовые данные ---------------------------------------------------

SEED_FILE = Path(__file__).with_name("exercise_seed.json")


def load_seed_exercises() -> List[dict]:
    with SEED_FILE.open(encoding="utf-8") as file:
        return json.load(file)


def seed_exercises_if_empty(session: Session) -> None:
    """
    Заполняет таблицу exercise стартовыми упражнениями, но только если
    она ещё совсем пуста — как seed_complexes_if_empty: ничего не
    трогает, если администратор уже что-то добавил или удалил.
    Вызывается один раз при старте (см. database.create_db_and_tables).

    Единственный нюанс: если администратор удалит ВСЕ упражнения, при
    следующем перезапуске сервера стартовые вернутся — таблица снова
    окажется пустой.
    """
    if session.exec(select(ExerciseDB)).first() is not None:
        return

    for position, seed in enumerate(load_seed_exercises()):
        # Через ExerciseWrite — чтобы стартовые данные проходили ту же
        # проверку, что и введённые вручную (см. тесты).
        # Поля, которых нет в сид-файле (например, связанные упражнения),
        # получают значения по умолчанию; обязательных полей это не
        # касается — их отсутствие проверка выше сообщит ошибкой.
        data = ExerciseWrite(
            **{
                key: seed[key]
                for key in ExerciseWrite.model_fields
                if key in seed
            }
        )

        row = ExerciseDB(
            id=seed["id"],
            position=position,
            name="",
            movement_type=data.movement_type,
            photo_url=seed.get("photo_url"),
            video_url=seed.get("video_url"),
        )
        apply_exercise_write(row, data)

        session.add(row)

    session.commit()
