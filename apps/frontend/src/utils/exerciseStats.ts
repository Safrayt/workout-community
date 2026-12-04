import type { ExerciseWorkout } from "../types/exerciseStats";

/** Что откладывать на графике: у статических упражнений повторений нет. */
export type VolumeMetric = "reps" | "seconds";

export type VolumeSegment = { weightKg: number; value: number; sets: number };

export type VolumePoint = {
    date: string;
    value: number;
    /** По возрастанию веса: помощь, свой вес, утяжеление. */
    segments: VolumeSegment[];
};

export type LoadKind = "assist" | "body" | "added";

export function getLoadKind(weightKg: number): LoadKind {
    if (weightKg === 0) {
        return "body";
    }

    return weightKg > 0 ? "added" : "assist";
}

export function formatLoad(weightKg: number): string {
    const kg = String(Math.abs(weightKg)).replace(".", ",");

    return {
        body: "Свой вес",
        assist: `Помощь: ${kg} кг`,
        added: `Утяжеление: +${kg} кг`,
    }[getLoadKind(weightKg)];
}

export function getVolumeMetric(workouts: ExerciseWorkout[]): VolumeMetric {
    const hasReps = workouts.some((workout) => workout.reps > 0);
    const hasSeconds = workouts.some((workout) => workout.seconds > 0);

    return !hasReps && hasSeconds ? "seconds" : "reps";
}

/** Объём по датам с разбивкой по нагрузке (несколько записей за день
 *  складываются). Дни без записанного результата не показываются. */
export function getVolumePoints(
    workouts: ExerciseWorkout[],
    metric: VolumeMetric
): VolumePoint[] {
    const byDate = new Map<string, Map<number, VolumeSegment>>();

    workouts.forEach((workout) => {
        workout.loads.forEach((load) => {
            if (load[metric] <= 0) {
                return;
            }

            const segments =
                byDate.get(workout.date) ?? new Map<number, VolumeSegment>();
            const previous = segments.get(load.weightKg);

            segments.set(load.weightKg, {
                weightKg: load.weightKg,
                value: (previous?.value ?? 0) + load[metric],
                sets: (previous?.sets ?? 0) + load.sets,
            });
            byDate.set(workout.date, segments);
        });
    });

    return [...byDate]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, byWeight]) => {
            const segments = [...byWeight.values()].sort(
                (a, b) => a.weightKg - b.weightKg
            );

            return {
                date,
                value: segments.reduce((total, item) => total + item.value, 0),
                segments,
            };
        });
}

/** «2026-12-03» → «03.12». Без Date: часовой пояс не должен сдвигать день. */
export function formatShortDate(date: string): string {
    const [, month, day] = date.split("-");

    return `${day}.${month}`;
}

export function formatFullDate(date: string): string {
    return date.split("-").reverse().join(".");
}
