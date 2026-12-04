import type {
    ExerciseLoad,
    ExerciseSetRow,
    ExerciseWorkout,
} from "../types/exerciseStats";
import { getLoadKind, type LoadKind } from "./exerciseStats";

/** Вариант выполнения: все подходы или только с одним видом нагрузки. */
export type Variant = "all" | LoadKind;

export const VARIANTS: { key: Variant; label: string }[] = [
    { key: "all", label: "Все" },
    { key: "assist", label: "С помощью" },
    { key: "body", label: "Свой вес" },
    { key: "added", label: "С утяжелением" },
];

function summarize(
    workout: ExerciseWorkout,
    setRows: ExerciseSetRow[]
): ExerciseWorkout {
    const loads = new Map<number, ExerciseLoad>();

    setRows.forEach((row) => {
        const load = loads.get(row.weightKg) ?? {
            weightKg: row.weightKg,
            sets: 0,
            reps: 0,
            seconds: 0,
        };

        loads.set(row.weightKg, {
            weightKg: row.weightKg,
            sets: load.sets + row.count,
            reps: load.reps + row.count * row.reps,
            seconds: load.seconds + row.count * row.seconds,
        });
    });

    const list = [...loads.values()].sort((a, b) => a.weightKg - b.weightKg);
    const total = (key: "sets" | "reps" | "seconds") =>
        list.reduce((result, load) => result + load[key], 0);

    return {
        ...workout,
        setRows,
        loads: list,
        sets: total("sets"),
        reps: total("reps"),
        seconds: total("seconds"),
        bestSetReps: Math.max(0, ...setRows.map((row) => row.reps)),
        bestSetSeconds: Math.max(0, ...setRows.map((row) => row.seconds)),
        maxAddedWeightKg:
            Math.max(0, ...setRows.map((row) => row.weightKg)) || undefined,
    };
}

/** Оставляет только подходы выбранного варианта; тренировки без таких
 *  подходов (в том числе без записанного результата) выпадают. */
export function filterByVariant(
    workouts: ExerciseWorkout[],
    variant: Variant
): ExerciseWorkout[] {
    if (variant === "all") {
        return workouts;
    }

    return workouts.flatMap((workout) => {
        const rows = workout.setRows.filter(
            (row) => getLoadKind(row.weightKg) === variant
        );

        return rows.length ? [summarize(workout, rows)] : [];
    });
}
