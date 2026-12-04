import type { ExerciseWorkout } from "../types/exerciseStats";
import { formatLoad, type VolumeMetric } from "./exerciseStats";
import { filterByVariant, type Variant } from "./exerciseVariants";

export type ExerciseRecord = {
    key: "set" | "total" | "sets";
    label: string;
    value: number;
    date: string;
    entryId: string;
    /** Нагрузка, с которой поставлен рекорд. */
    load: string;
};

const describeLoads = (weights: number[]) =>
    [...new Set(weights)]
        .sort((a, b) => a - b)
        .map(formatLoad)
        .join(", ");

/**
 * Какие подходы идут в рекорды. Разные нагрузки не смешиваются: при
 * варианте «Все» считается свой вес, а если с ним не выполняли — всё, что
 * есть (нагрузка подписана на карточке).
 */
export function getRecordsSource(
    workouts: ExerciseWorkout[],
    variant: Variant
): { variant: Variant; workouts: ExerciseWorkout[] } {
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
    metric: VolumeMetric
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
        const load = describeLoads(workout.setRows.map((row) => row.weightKg));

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
                    load: formatLoad(row.weightKg),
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
