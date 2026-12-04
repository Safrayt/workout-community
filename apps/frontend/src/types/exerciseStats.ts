/** Объём с одной и той же нагрузкой. */
export type ExerciseLoad = {
    /** Дополнительный вес — положительный, помощь — отрицательная,
     *  0 — свой вес. */
    weightKg: number;
    sets: number;
    reps: number;
    seconds: number;
};

/** Одна тренировочная запись, в которой было упражнение. */
export type ExerciseWorkout = {
    entryId: string;
    /** «ГГГГ-ММ-ДД» */
    date: string;
    title: string;

    /** Нули — упражнение было, но результат в записи не указан. */
    sets: number;
    reps: number;
    seconds: number;
    bestSetReps: number;
    bestSetSeconds: number;
    maxAddedWeightKg?: number;
    /** Тот же объём в разбивке по нагрузке, по возрастанию веса. */
    loads: ExerciseLoad[];
};

export type ExerciseStats = {
    exerciseId: string;
    /** По возрастанию даты. */
    workouts: ExerciseWorkout[];
};
