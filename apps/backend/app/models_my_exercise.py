"""
Модели ответов раздела «Мои упражнения» — агрегированная статистика
по упражнениям из базы, которые пользователь выполнял в тренировочных
записях дневника. См. routers/my_exercises.py, откуда берутся данные:
прямые заполнения схемы в записях дают цифры, привязанные схемы
программ и выполнения комплексов — факт использования.
"""

from datetime import date as date_type
from typing import List, Optional

from sqlmodel import SQLModel

from app.models_diary import PerformedExerciseUnit


class MyExerciseHistoryPoint(SQLModel):
    """Одно выполнение упражнения в конкретной записи дневника."""

    entry_id: int
    date: date_type
    title: str
    sets: List[int]
    total: int
    best_set: int
    weight_kg: Optional[float] = None

    # Контекст записи: упражнение встретилось в привязанной схеме
    # программы и/или выполненном комплексе (помимо прямых подходов).
    via_program_scheme: bool = False
    via_complex: bool = False


class MyExerciseSparkPoint(SQLModel):
    """
    Одна точка мини-графика на плашке: суммарный объём и лучший
    подход в конкретной записи. Дата ascending — порядок тот же, что
    у history детальной страницы.
    """

    date: date_type
    total: int
    best_set: int


class MyExerciseSummary(SQLModel):
    """
    Плашка упражнения в разделе «Мои упражнения». Одна плашка на пару
    (упражнение, единица измерения): повторения и секунды у одного и
    того же упражнения не смешиваются в одной статистике.
    """

    exercise_id: str
    name: str
    unit: PerformedExerciseUnit

    # Тип движения из базы упражнений (pull/push/...) — пустая строка,
    # если упражнения нет в базе (не должно случаться: плашки строятся
    # только по exercise_id из базы) или тип не задан. Группирует
    # плашки по секциям на странице списка.
    movement_type: str = ""

    # Статистика прямых заполнений (подходы, вписанные в записи).
    # Для упражнения, встреченного только в схемах программ/комплексах,
    # всё это нули, а first_date/last_date — None.
    workouts_count: int
    total_sets: int
    total_volume: int
    max_set: int
    first_date: Optional[date_type] = None
    last_date: Optional[date_type] = None

    # Вес со знаком, как в PerformedExercise: плюс — утяжелитель,
    # минус — помощь. max_assist_kg хранится по модулю.
    max_weight_kg: Optional[float] = None
    max_assist_kg: Optional[float] = None
    last_weight_kg: Optional[float] = None
    with_weight_count: int
    with_assist_count: int

    # Факт использования без собственных цифр: в скольких записях
    # упражнение входило в привязанную схему программы / выполненный
    # комплекс.
    program_schemes_count: int
    complexes_count: int

    # Точки мини-графиков плашки (общий объём и прогрессия максимума).
    # Пусто — подходов не вписывали (плашка «только использования»).
    points: List[MyExerciseSparkPoint] = []


class MyExerciseDetail(MyExerciseSummary):
    """Детальная страница: итоги плюс хронология выполнений."""

    history: List[MyExerciseHistoryPoint] = []
