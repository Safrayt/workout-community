import type { CardioMeasure } from "../types/exercise";
import type { ExerciseWorkout } from "../types/exerciseStats";

import { formatDistance, formatPace, formatTime } from "./cardio";

/** Что откладывать на графике: у статических упражнений повторений нет. */
export type VolumeMetric = "reps" | "seconds" | "meters";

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

export function formatLoad(weightKg: number, apparatus = false): string {
    const kg = String(Math.abs(weightKg)).replace(".", ",");

    if (apparatus) {
        return weightKg ? `${kg} кг` : "Вес не указан";
    }

    return {
        body: "Свой вес",
        assist: `Помощь: ${kg} кг`,
        added: `Утяжеление: +${kg} кг`,
    }[getLoadKind(weightKg)];
}

/** У кардио сначала то, что измеряет упражнение, а пока оно нигде не
 *  записано — время. */
export function getVolumeMetric(
    workouts: ExerciseWorkout[],
    cardio?: CardioMeasure
): VolumeMetric {
    const primary: VolumeMetric = cardio === "distance" ? "meters" : "reps";
    const hasPrimary = workouts.some((workout) => workout[primary] > 0);
    const hasSeconds = workouts.some((workout) => workout.seconds > 0);

    return !hasPrimary && hasSeconds ? "seconds" : primary;
}

/** У растяжки сначала время, а если записаны только повторения — они. */
export function getStretchMetric(workouts: ExerciseWorkout[]): VolumeMetric {
    const hasSeconds = workouts.some((workout) => workout.seconds > 0);
    const hasReps = workouts.some((workout) => workout.reps > 0);

    return !hasSeconds && hasReps ? "reps" : "seconds";
}

/** Значение на графике и в сводке кардио и растяжки: «5 км», «28:10». */
export function formatCardioValue(value: number, metric: VolumeMetric): string {
    if (metric === "meters") {
        return formatDistance(value);
    }

    return metric === "seconds" ? formatTime(value) : String(value);
}

/** Средний темп по подходам, где записаны и время, и дистанция. */
export function getPace(workouts: ExerciseWorkout[]): string | undefined {
    let seconds = 0;
    let meters = 0;

    workouts.forEach((workout) =>
        workout.setRows.forEach((row) => {
            if (row.seconds > 0 && row.meters > 0) {
                seconds += row.count * row.seconds;
                meters += row.count * row.meters;
            }
        })
    );

    return meters ? formatPace(seconds, meters) : undefined;
}

/** Объём по датам с разбивкой по нагрузке (несколько записей за день
 *  складываются). Дни без записанного результата не показываются. */
export function getVolumePoints(
    workouts: ExerciseWorkout[],
    metric: VolumeMetric
): VolumePoint[] {
    const byDate = new Map<string, Map<number, VolumeSegment>>();

    workouts.forEach((workout) => {
        // Дистанция по нагрузкам не делится: веса у кардио нет.
        const loads =
            metric === "meters"
                ? [
                      {
                          weightKg: 0,
                          sets: workout.sets,
                          reps: 0,
                          seconds: 0,
                          meters: workout.meters,
                      },
                  ]
                : workout.loads.map((load) => ({ ...load, meters: 0 }));

        loads.forEach((load) => {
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
