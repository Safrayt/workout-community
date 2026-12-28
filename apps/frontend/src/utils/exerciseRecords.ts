import type { CardioMeasure } from "../types/exercise";
import type { ExerciseWorkout } from "../types/exerciseStats";
import {
    formatCardioValue,
    formatLoad,
    type VolumeMetric,
} from "./exerciseStats";
import { filterByVariant, type Variant } from "./exerciseVariants";

export type ExerciseRecord = {
    key: "set" | "total" | "sets" | "meters" | "seconds";
    label: string;
    value: number;
    /** Если значение показывается не числом: «5 км», «28:10». */
    text?: string;
    date: string;
    entryId: string;
    /** Нагрузка, с которой поставлен рекорд. */
    load: string;
};

const describeLoads = (weights: number[], apparatus: boolean) =>
    [...new Set(weights)]
        .sort((a, b) => a - b)
        .map((weight) => formatLoad(weight, apparatus))
        .join(", ");

/**
 * Какие подходы идут в рекорды. Разные нагрузки не смешиваются: при
 * варианте «Все» считается свой вес, а если с ним не выполняли — всё, что
 * есть (нагрузка подписана на карточке).
 */
export function getRecordsSource(
    workouts: ExerciseWorkout[],
    variant: Variant,
    apparatus = false
): { variant: Variant; workouts: ExerciseWorkout[] } {
    // У снаряда вариантов нет: в рекорды идут все подходы.
    if (apparatus) {
        return { variant: "all", workouts };
    }

    if (variant !== "all") {
        return { variant, workouts: filterByVariant(workouts, variant) };
    }

    const body = filterByVariant(workouts, "body");

    return body.length
        ? { variant: "body", workouts: body }
        : { variant: "all", workouts };
}

/** Рекорды; при равенстве остаётся тот, что достигнут раньше.
 *  workouts — по возрастанию даты. */
export function getRecords(
    workouts: ExerciseWorkout[],
    metric: VolumeMetric,
    apparatus = false
): ExerciseRecord[] {
    const unit = metric === "reps" ? "Повторений" : "Секунд";
    const records = new Map<ExerciseRecord["key"], ExerciseRecord>();
    let setWeight = 0;

    function offer(record: ExerciseRecord) {
        const current = records.get(record.key);

        if (record.value > 0 && (!current || record.value > current.value)) {
            records.set(record.key, record);
        }
    }

    workouts.forEach((workout) => {
        const base = { date: workout.date, entryId: workout.entryId };
        const load = describeLoads(
            workout.setRows.map((row) => row.weightKg),
            apparatus
        );

        workout.setRows.forEach((row) => {
            const value = row[metric];
            const best = records.get("set");

            // Лучше — это больше, а при равенстве — с большим весом.
            if (
                value > 0 &&
                (!best ||
                    value > best.value ||
                    (value === best.value && row.weightKg > setWeight))
            ) {
                setWeight = row.weightKg;
                records.set("set", {
                    ...base,
                    key: "set",
                    label: `${unit} за подход`,
                    value,
                    load: formatLoad(row.weightKg, apparatus),
                });
            }
        });

        offer({
            ...base,
            key: "total",
            label: `${unit} за тренировку`,
            value: workout[metric],
            load,
        });
        offer({
            ...base,
            key: "sets",
            label: "Подходов за тренировку",
            value: workout.sets,
            load,
        });
    });

    return (["set", "total", "sets"] as const).flatMap(
        (key) => records.get(key) ?? []
    );
}

/** Рекорды кардио: самая большая дистанция (или число повторений) и самое
 *  долгое время за тренировку. Темп в рекорды не входит. */
export function getCardioRecords(
    workouts: ExerciseWorkout[],
    measure: CardioMeasure
): ExerciseRecord[] {
    const items = [
        measure === "reps"
            ? { key: "total" as const, metric: "reps" as const, label: "Повторений за тренировку" }
            : { key: "meters" as const, metric: "meters" as const, label: "Дистанция за тренировку" },
        { key: "seconds" as const, metric: "seconds" as const, label: "Время за тренировку" },
    ];

    return items.flatMap(({ key, metric, label }) => {
        // При равенстве остаётся тот, что достигнут раньше.
        const best = workouts.reduce<ExerciseWorkout | undefined>(
            (current, item) =>
                item[metric] > (current?.[metric] ?? 0) ? item : current,
            undefined
        );

        return best
            ? [
                  {
                      key,
                      label,
                      value: best[metric],
                      text: formatCardioValue(best[metric], metric),
                      date: best.date,
                      entryId: best.entryId,
                      load: "",
                  },
              ]
            : [];
    });
}
