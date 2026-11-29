"""
Раздел «Мои упражнения» — статистика пользователя по упражнениям из
базы, которые он выполнял в тренировочных записях дневника.

Список (GET /diary/my-exercises) отдаёт плашки: одна плашка на пару
(упражнение, единица измерения) — у упражнения почти всегда одна
единица, но, например, удержания могут считаться и в повторениях, и в
секундах, а смешивать их в одной статистике нельзя. Кроме итогов у
каждой плашки есть точки мини-графиков (общий объём и прогрессия
максимума по записям) и тип движения из базы упражнений — по нему
страница раскладывает плашки по сворачиваемым секциям.

Детали (GET /diary/my-exercises/{exercise_id}) — те же итоги плюс
хронология выполнений для графика динамики.

Источники данных — один в один как у карты мышц (см. get_muscle_load
в routers/diary.py; это тот же набор данных, но с детализацией по
упражнениям):

  1. Прямые заполнения схемы в записи (WorkoutEntry.exercises) —
     единственный источник с реальными цифрами (подходы и вес). Сюда
     попадают и строки, автоматически подставленные из схемы программы
     при создании записи, и комплексы, пройденные с помощником.
  2. Привязанные к записям схемы программ (по зафиксированной версии)
     — только факт использования: цифры там либо уже вошли в источник 1,
     либо их нет вовсе («свободная» схема — нагрузка текстом автора).
  3. Привязанные выполнения комплексов (ComplexCompletion) — только
     факт использования по той же причине.

Упражнения «своим текстом» (без exercise_id) сюда не попадают: плашка
ведёт на страницу упражнения из базы, а у своего текста её нет.

Оба эндпоинта — только для самого пользователя (get_current_user):
это личная аналитика, как личный экспорт дневника (GET /diary/export).
"""

from datetime import date as date_type
from typing import Dict, List, Optional, Set, Tuple

from fastapi import APIRouter, Depends, HTTPException
from sqlmodel import Session, select

from app.auth import get_current_user
from app.database import get_session
from app.models import User
from app.models_complex import ComplexCompletion, ComplexDB
from app.models_diary import PerformedExerciseUnit, WorkoutEntry
from app.models_exercise import ExerciseDB
from app.models_my_exercise import (
    MyExerciseDetail,
    MyExerciseHistoryPoint,
    MyExerciseSparkPoint,
    MyExerciseSummary,
)
from app.models_program import ProgramVersionDB
from app.routers.programs import find_scheme_exercise_ids

router = APIRouter(prefix="/diary", tags=["diary"])


def _zero_stats(name: str) -> dict:
    """Нулевая статистика — для упражнения, у которого есть только факт
    использования в схемах программ/комплексах без вписанных подходов."""
    return {
        "name": name,
        "workouts_count": 0,
        "total_sets": 0,
        "total_volume": 0,
        "max_set": 0,
        "first_date": None,
        "last_date": None,
        "max_weight_kg": None,
        "max_assist_kg": None,
        "last_weight_kg": None,
        "with_weight_count": 0,
        "with_assist_count": 0,
    }


def _collect_my_exercise_data(
    user_id: int, session: Session
) -> Tuple[
    Dict[Tuple[str, str], dict],
    Dict[Tuple[str, str], list],
    Dict[str, int],
    Dict[str, int],
    Set[int],
]:
    """
    Собирает всё для обоих эндпоинтов за один проход по записям:
    статистику прямых заполнений по ключу (exercise_id, unit), историю
    выполнений, счётчики использования через схемы программ и комплексы
    (по exercise_id) и множество записей с привязанными комплексами.
    """
    entries = session.exec(
        select(WorkoutEntry).where(WorkoutEntry.user_id == user_id)
    ).all()

    stats: Dict[Tuple[str, str], dict] = {}
    history: Dict[Tuple[str, str], list] = {}
    usage_program: Dict[str, int] = {}
    usage_complex: Dict[str, int] = {}
    entries_with_complex: Set[int] = set()

    # 1. Прямые заполнения схемы записи — единственный источник цифр.
    for entry in entries:
        for raw in entry.exercises or []:
            exercise_id = raw.get("exercise_id")
            sets = [int(value) for value in (raw.get("sets") or [])]

            if not exercise_id or not sets:
                continue

            unit = raw.get("unit") or PerformedExerciseUnit.reps.value
            key = (exercise_id, unit)

            st = stats.get(key)

            if st is None:
                st = _zero_stats(raw.get("name") or exercise_id)
                stats[key] = st

            total = sum(sets)
            best = max(sets)
            weight = raw.get("weight_kg") or None

            st["workouts_count"] += 1
            st["total_sets"] += len(sets)
            st["total_volume"] += total

            if best > st["max_set"]:
                st["max_set"] = best

            if (
                st["first_date"] is None
                or entry.date < st["first_date"]
            ):
                st["first_date"] = entry.date

            # Дата/название/вес «последнего выполнения» берём из самой
            # поздней записи; при равных датах — из более поздней
            # добавленной (created_at у записи строго растёт).
            if st["last_date"] is None or entry.date >= st["last_date"]:
                st["last_date"] = entry.date
                st["name"] = raw.get("name") or st["name"]
                st["last_weight_kg"] = weight

            if weight:
                if weight > 0:
                    st["with_weight_count"] += 1

                    if (
                        st["max_weight_kg"] is None
                        or weight > st["max_weight_kg"]
                    ):
                        st["max_weight_kg"] = weight
                else:
                    st["with_assist_count"] += 1
                    assist = abs(weight)

                    if (
                        st["max_assist_kg"] is None
                        or assist > st["max_assist_kg"]
                    ):
                        st["max_assist_kg"] = assist

            history.setdefault(key, []).append((entry, raw))

    # 2. Привязанные схемы программ: упражнения берём из версии,
    # зафиксированной в записи (как в get_muscle_load).
    versions: Dict[int, Optional[ProgramVersionDB]] = {}

    for entry in entries:
        if not entry.program_version_id or not entry.program_scheme_id:
            continue

        if entry.program_version_id not in versions:
            versions[entry.program_version_id] = session.get(
                ProgramVersionDB, entry.program_version_id
            )

        version = versions[entry.program_version_id]

        if version is None:
            continue

        for exercise_id in find_scheme_exercise_ids(
            version.structure,
            entry.program_section_id,
            entry.program_scheme_id,
        ):
            usage_program[exercise_id] = usage_program.get(exercise_id, 0) + 1

    # 3. Привязанные выполнения комплексов.
    entry_ids = [entry.id for entry in entries if entry.id is not None]

    if entry_ids:
        complexes: Dict[str, List[str]] = {}

        for completion in session.exec(
            select(ComplexCompletion).where(
                ComplexCompletion.diary_entry_id.in_(entry_ids)
            )
        ).all():
            if completion.diary_entry_id is not None:
                entries_with_complex.add(completion.diary_entry_id)

            if completion.complex_id not in complexes:
                complex_row = session.get(ComplexDB, completion.complex_id)
                complexes[completion.complex_id] = (
                    list(complex_row.exercise_ids or []) if complex_row else []
                )

            for exercise_id in complexes[completion.complex_id]:
                usage_complex[exercise_id] = usage_complex.get(exercise_id, 0) + 1

    return (
        stats,
        history,
        usage_program,
        usage_complex,
        entries_with_complex,
    )


def _exercise_meta(
    exercise_ids: Set[str], session: Session
) -> Dict[str, Tuple[str, str]]:
    """
    Текущие названия и типы движения упражнений из базы. Снимки названий
    в записях могли устареть, а тип движения в записях не хранится вовсе
    — плашки группируются по актуальным данным базы.
    """
    if not exercise_ids:
        return {}

    rows = session.exec(
        select(ExerciseDB).where(ExerciseDB.id.in_(exercise_ids))
    ).all()

    return {row.id: (row.name, row.movement_type or "") for row in rows}


def _spark_points(pairs: list) -> List[MyExerciseSparkPoint]:
    """
    Точки мини-графиков плашки из сырых пар (запись, строка схемы):
    общий объём и лучший подход по каждой записи, по дате ascending.
    """
    points: List[MyExerciseSparkPoint] = []

    for entry, raw in sorted(
        pairs,
        key=lambda pair: (pair[0].date, pair[0].id or 0),
    ):
        sets = [int(value) for value in (raw.get("sets") or [])]

        if not sets:
            continue

        points.append(
            MyExerciseSparkPoint(
                date=entry.date,
                total=sum(sets),
                best_set=max(sets),
            )
        )

    return points


def _to_summary(
    exercise_id: str,
    key: Tuple[str, str],
    stats: Dict[Tuple[str, str], dict],
    meta: Dict[str, Tuple[str, str]],
    usage_program: Dict[str, int],
    usage_complex: Dict[str, int],
    points: List[MyExerciseSparkPoint],
) -> MyExerciseSummary:
    name, movement_type = meta.get(
        exercise_id, ("", "")
    )
    st = stats.get(key) or _zero_stats(name or exercise_id)

    return MyExerciseSummary(
        exercise_id=exercise_id,
        name=name or st["name"],
        unit=PerformedExerciseUnit(key[1]),
        movement_type=movement_type,
        workouts_count=st["workouts_count"],
        total_sets=st["total_sets"],
        total_volume=st["total_volume"],
        max_set=st["max_set"],
        first_date=st["first_date"],
        last_date=st["last_date"],
        max_weight_kg=st["max_weight_kg"],
        max_assist_kg=st["max_assist_kg"],
        last_weight_kg=st["last_weight_kg"],
        with_weight_count=st["with_weight_count"],
        with_assist_count=st["with_assist_count"],
        program_schemes_count=usage_program.get(exercise_id, 0),
        complexes_count=usage_complex.get(exercise_id, 0),
        points=points,
    )


@router.get("/my-exercises", response_model=List[MyExerciseSummary])
def list_my_exercises(
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> List[MyExerciseSummary]:
    """
    Плашки упражнений текущего пользователя для раздела «Мои упражнения».
    Сортировка: сначала недавно выполняемые, в конце — упомянутые только
    в схемах программ/комплексах (у них нет дат выполнения).
    """
    (
        stats,
        history,
        usage_program,
        usage_complex,
        _entries_with_complex,
    ) = _collect_my_exercise_data(current_user.id, session)

    # Счётчики использования вешаем на плашку с самой поздней датой
    # выполнения; у упражнения без прямых заполнений появляется плашка
    # с нулевой статистикой (только факт использования, единица — reps).
    usage_target: Dict[str, Tuple[str, str]] = {}

    for key in sorted(
        stats,
        key=lambda k: (stats[k]["last_date"] or date_type.min),
        reverse=True,
    ):
        usage_target.setdefault(key[0], key)

    exercise_ids = set(usage_target) | set(usage_program) | set(usage_complex)
    meta = _exercise_meta(exercise_ids, session)

    result = [
        _to_summary(
            exercise_id,
            usage_target.get(
                exercise_id, (exercise_id, PerformedExerciseUnit.reps.value)
            ),
            stats,
            meta,
            usage_program,
            usage_complex,
            _spark_points(
                history.get(
                    usage_target.get(
                        exercise_id,
                        (exercise_id, PerformedExerciseUnit.reps.value),
                    ),
                    [],
                )
            ),
        )
        for exercise_id in exercise_ids
    ]

    result.sort(
        key=lambda item: (item.last_date or date_type.min, item.name),
        reverse=True,
    )

    return result


@router.get("/my-exercises/{exercise_id}", response_model=MyExerciseDetail)
def get_my_exercise(
    exercise_id: str,
    unit: Optional[PerformedExerciseUnit] = None,
    current_user: User = Depends(get_current_user),
    session: Session = Depends(get_session),
) -> MyExerciseDetail:
    """
    Детальная статистика по одному упражнению: итоги (как в списке) и
    хронология выполнений по записям, отсортированная по дате ascending
    (так удобнее строить график динамики; список для показа фронтенд
    разворачивает сам). unit можно не передавать — тогда берётся единица
    последнего выполнения; у упражнения без прямых заполнений — reps.
    """
    (
        stats,
        history,
        usage_program,
        usage_complex,
        entries_with_complex,
    ) = _collect_my_exercise_data(current_user.id, session)

    keys = [key for key in stats if key[0] == exercise_id]
    known = (
        bool(keys)
        or exercise_id in usage_program
        or exercise_id in usage_complex
    )

    if not known:
        raise HTTPException(
            status_code=404,
            detail="Этого упражнения нет в ваших записях",
        )

    if unit is not None:
        key = (exercise_id, unit.value)
    elif keys:
        key = max(
            keys,
            key=lambda k: (stats[k]["last_date"] or date_type.min,),
        )
    else:
        key = (exercise_id, PerformedExerciseUnit.reps.value)

    pairs = history.get(key, [])
    meta = _exercise_meta({exercise_id}, session)
    summary = _to_summary(
        exercise_id,
        key,
        stats,
        meta,
        usage_program,
        usage_complex,
        _spark_points(pairs),
    )

    points: List[MyExerciseHistoryPoint] = []

    for entry, raw in sorted(
        pairs,
        key=lambda pair: (pair[0].date, pair[0].id or 0),
    ):
        sets = [int(value) for value in (raw.get("sets") or [])]

        points.append(
            MyExerciseHistoryPoint(
                entry_id=entry.id or 0,
                date=entry.date,
                title=entry.title,
                sets=sets,
                total=sum(sets),
                best_set=max(sets),
                weight_kg=raw.get("weight_kg") or None,
                via_program_scheme=bool(
                    entry.program_version_id and entry.program_scheme_id
                ),
                via_complex=entry.id in entries_with_complex,
            )
        )

    return MyExerciseDetail(
        **summary.model_dump(),
        history=points,
    )
