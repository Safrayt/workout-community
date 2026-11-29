import type { MyExercise } from "../types/myExercise";
import type { PerformedExerciseUnit } from "../types/performedExercise";

/** Название единицы измерения для людей: «повторения» / «секунды». */
export function unitLabel(unit: PerformedExerciseUnit): string {
    return unit === "seconds" ? "секунды" : "повторения";
}

/** Короткая подпись единицы для чисел: «повт.» / «с». */
export function unitShortLabel(unit: PerformedExerciseUnit): string {
    return unit === "seconds" ? "с" : "повт.";
}

/**
 * Адрес страницы детальной статистики плашки. Единица уходит query-
 * параметром: одно и то же упражнение может иметь две плашки
 * (повторения и секунды), а в пути она не читается.
 */
export function myExerciseStatsPath(exercise: MyExercise): string {
    return `/profile/exercises/${encodeURIComponent(exercise.exerciseId)}?unit=${exercise.unit}`;
}
