import { useExercises } from "../context/ExerciseContext";
import { useEnabledDirections } from "./useEnabledDirections";

import { matchesSearchQuery } from "../utils/exerciseFilters";

import type { ExerciseDirection } from "../types/exercise";

const MAX_SUGGESTIONS = 50;

/**
 * Подсказки для полей выбора упражнения: только из включённых направлений.
 * direction задаёт одно направление независимо от настроек (форма
 * упражнения). hasHidden — по запросу что-то есть в выключенном
 * направлении: тогда вместо «нет в базе» подсказываем про настройки.
 */
export function useExerciseSuggestions(
    query: string,
    excludedIds: string[],
    direction?: ExerciseDirection
) {
    const { exercises } = useExercises();
    const enabled = useEnabledDirections();
    const allowed = direction ? [direction] : enabled;

    const matching = exercises.filter(
        (exercise) =>
            !excludedIds.includes(exercise.id) &&
            matchesSearchQuery(exercise, query)
    );
    const offered = matching.filter((exercise) =>
        allowed.includes(exercise.direction)
    );

    return {
        suggestions: offered.slice(0, MAX_SUGGESTIONS),
        hasHidden:
            !direction &&
            query.trim() !== "" &&
            offered.length === 0 &&
            matching.length > 0,
    };
}

export const HIDDEN_DIRECTION_HINT =
    "Есть в дополнительных направлениях. Включите их в настройках профиля.";
