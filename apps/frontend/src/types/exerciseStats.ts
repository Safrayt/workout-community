import type { TimeOfDay } from "./workoutEntry";

/** Объём с одной и той же нагрузкой. */
export type ExerciseLoad = {
    /** Дополнительный вес — положительный, помощь — отрицательная,
     *  0 — свой вес. */
    weightKg: number;
    sets: number;
    reps: number;
    seconds: number;
};

/** count одинаковых подходов, как они записаны в схеме. */
export type ExerciseSetRow = {
    count: number;
    reps: number;
    seconds: number;
    /** Только у кардио на дистанцию. */
    meters: number;
    /** Как в ExerciseLoad. */
    weightKg: number;
    /** Пауза после подхода, секунды. */
    rest?: number;
    /** Повторения за время AMRAP. */
    isAmrap?: boolean;
    /** reps и seconds даны на одну сторону из двух. */
    perSide?: boolean;
};

/** Одна тренировочная запись, в которой было упражнение. */
export type ExerciseWorkout = {
    entryId: string;
    /** «ГГГГ-ММ-ДД» */
    date: string;
    title: string;
    timeOfDay?: TimeOfDay;

    /** Нули — упражнение было, но результат в записи не указан. */
    sets: number;
    reps: number;
    seconds: number;
    meters: number;
    bestSetReps: number;
    bestSetSeconds: number;
    bestSetMeters: number;
    maxAddedWeightKg?: number;
    /** Тот же объём в разбивке по нагрузке, по возрастанию веса. */
    loads: ExerciseLoad[];
    /** Подходы в порядке выполнения. */
    setRows: ExerciseSetRow[];
};

export type ExerciseStats = {
    exerciseId: string;
    /** По возрастанию даты. */
    workouts: ExerciseWorkout[];
};
