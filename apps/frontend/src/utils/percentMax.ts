import type { ExerciseStats } from "../types/exerciseStats";
import type {
    ProgramBlockItem,
    ProgramItemTarget,
    ProgramScheme,
} from "../types/program";

import { getVolumeMetric, type VolumeMetric } from "./exerciseStats";
import { MAX_TARGET_REPS, MAX_TARGET_SECONDS } from "./programAuto";
import { signedWeight } from "./schemeRows";

/**
 * «% от максимума»: в схеме хранится только коэффициент, а повторения (у
 * упражнений на время — секунды) считаются при показе из статистики того,
 * кто смотрит схему. Максимум — лучший подход за всё время с той же
 * нагрузкой (свой вес, тот же дополнительный вес или та же помощь);
 * подходы AMRAP не в счёт.
 */

export type ExerciseMax = {
    metric: VolumeMetric;
    /** Вес (см. signedWeight) → лучший подход. */
    byWeight: Map<number, number>;
};

export type ExerciseMaxes = Map<string, ExerciseMax>;

export function getExerciseMaxes(stats: ExerciseStats[]): ExerciseMaxes {
    return new Map(
        stats.map(({ exerciseId, workouts }) => {
            const metric = getVolumeMetric(workouts);
            const byWeight = new Map<number, number>();

            workouts.forEach((workout) => {
                workout.setRows.forEach((row) => {
                    const value = row[metric];

                    if (!row.isAmrap && value > (byWeight.get(row.weightKg) ?? 0)) {
                        byWeight.set(row.weightKg, value);
                    }
                });
            });

            return [exerciseId, { metric, byWeight }];
        })
    );
}

/** Цель «% от максимума» с подставленным максимумом; без него остаётся
 *  долей (у упражнения на время — с пометкой unit). */
export function resolveTarget(
    target: ProgramItemTarget,
    max: ExerciseMax | undefined,
    weight: number
): ProgramItemTarget {
    if (target.kind !== "percent_max" || !target.value) {
        return target;
    }

    const best = max?.byWeight.get(weight);

    if (!max || !best) {
        return {
            kind: "percent_max",
            value: target.value,
            ...(max?.metric === "seconds" ? { unit: "seconds" as const } : {}),
        };
    }

    const isTimed = max.metric === "seconds";
    const value = Math.round((best * target.value) / 100);

    return {
        kind: isTimed ? "seconds" : "reps",
        value: Math.min(
            isTimed ? MAX_TARGET_SECONDS : MAX_TARGET_REPS,
            Math.max(1, value)
        ),
        percent: target.value,
    };
}

function mapTargets(
    scheme: ProgramScheme,
    map: (
        target: ProgramItemTarget,
        item: ProgramBlockItem,
        weight: number
    ) => ProgramItemTarget
): ProgramScheme {
    let changed = false;

    const apply = (
        target: ProgramItemTarget,
        item: ProgramBlockItem,
        weight: number
    ) => {
        const next = map(target, item, weight);
        changed ||= next !== target;

        return next;
    };

    const blocks = scheme.blocks.map((block) => ({
        ...block,
        items: block.items.map((item) => ({
            ...item,
            ...(item.target ? { target: apply(item.target, item, 0) } : {}),
            ...(item.rows
                ? {
                      rows: item.rows.map((row) =>
                          row.target
                              ? {
                                    ...row,
                                    target: apply(row.target, item, signedWeight(row)),
                                }
                              : row
                      ),
                  }
                : {}),
        })),
    }));

    return changed ? { ...scheme, blocks } : scheme;
}

export function hasPercentTargets(scheme: ProgramScheme | undefined): boolean {
    return (
        scheme?.blocks.some((block) =>
            block.items.some(
                (item) =>
                    item.target?.kind === "percent_max" ||
                    item.rows?.some((row) => row.target?.kind === "percent_max")
            )
        ) ?? false
    );
}

/** Схема с числами под конкретного человека. Если подставлять нечего,
 *  возвращает ту же схему. */
export function resolveScheme(
    scheme: ProgramScheme,
    maxes: ExerciseMaxes
): ProgramScheme {
    return mapTargets(scheme, (target, item, weight) =>
        target.kind === "percent_max"
            ? resolveTarget(
                  target,
                  item.kind === "exercise" ? maxes.get(item.exerciseId) : undefined,
                  weight
              )
            : target
    );
}

/** То же для списка упражнений — для карточек конструктора. */
export function resolveItems(
    items: ProgramBlockItem[],
    maxes: ExerciseMaxes
): ProgramBlockItem[] {
    return resolveScheme(
        { id: "", name: "", mode: "auto", blocks: [{ id: "", title: "", items }] },
        maxes
    ).blocks[0].items;
}

/** Обратно к долям — чтобы сравнивать пройденную схему с авторской. */
export function restorePercentTargets(scheme: ProgramScheme): ProgramScheme {
    return mapTargets(scheme, (target) =>
        target.percent !== undefined
            ? { kind: "percent_max", value: target.percent }
            : target.unit
              ? { kind: target.kind, value: target.value }
              : target
    );
}

/** Для записи дневника: там только сделанное. Посчитанная цель
 *  становится обычными числами, а без максимума результат нужно вписать
 *  самому. */
export function toRecordScheme(
    scheme: ProgramScheme,
    maxes: ExerciseMaxes
): ProgramScheme {
    return mapTargets(resolveScheme(scheme, maxes), (target) => {
        if (target.kind === "percent_max") {
            return { kind: target.unit ?? "max" };
        }

        return target.percent !== undefined
            ? { kind: target.kind, value: target.value }
            : target;
    });
}
