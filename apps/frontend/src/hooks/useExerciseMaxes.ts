import { useMemo } from "react";

import { getExerciseStats } from "../api/diary";
import { useAuth } from "../context/CurrentUserContext";
import type { ProgramBlockItem, ProgramScheme } from "../types/program";
import {
    getExerciseMaxes,
    hasPercentTargets,
    resolveItems,
    resolveScheme,
    type ExerciseMaxes,
} from "../utils/percentMax";

import { useAsyncResource } from "./useAsyncResource";

const NO_MAXES: ExerciseMaxes = new Map();

/**
 * Максимумы вошедшего пользователя. Статистика запрашивается, только
 * когда она нужна (enabled). У гостя и при ошибке загрузки максимумов
 * нет — схема показывается с долями.
 */
export function useExerciseMaxes(enabled: boolean) {
    const { user } = useAuth();
    const userId = enabled ? user?.id : undefined;

    const { data, isLoading } = useAsyncResource(
        `exercise-maxes:${userId ?? ""}`,
        () => (userId ? getExerciseStats(userId) : Promise.resolve([]))
    );
    const maxes = useMemo(
        () => (data ? getExerciseMaxes(data) : NO_MAXES),
        [data]
    );

    return { maxes, isLoading: userId !== undefined && isLoading };
}

/** Свёрнутые карточки конструктора: те же числа, что на странице схемы. */
export function useResolvedItems(items: ProgramBlockItem[]) {
    const { maxes } = useExerciseMaxes(
        items.some((item) =>
            item.rows?.some((row) => row.target?.kind === "percent_max")
        )
    );

    return resolveItems(items, maxes);
}

/** Схема с числами под вошедшего пользователя (см. utils/percentMax). */
export function useResolvedScheme<T extends ProgramScheme | undefined>(
    scheme: T
) {
    const { maxes, isLoading } = useExerciseMaxes(hasPercentTargets(scheme));
    const resolved = useMemo(
        () => (scheme ? resolveScheme(scheme, maxes) : scheme) as T,
        [scheme, maxes]
    );

    return { scheme: resolved, isLoading };
}
