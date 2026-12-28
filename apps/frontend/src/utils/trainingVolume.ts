import { strengthMovementTypes } from "../constants/movementTypes";
import type { MovementType, MuscleGroupKey } from "../types/exercise";
import type { UserExercise } from "./userExercises";

export type DayExercise = {
    id: string;
    name: string;
    movementType: MovementType;
    reps: number;
    seconds: number;
    meters: number;
    isCardio: boolean;
    isStretching: boolean;
    targetMuscles: MuscleGroupKey[];
    auxiliaryMuscles: MuscleGroupKey[];
};

export type TypeVolume = {
    type: MovementType;
    reps: number;
    sets: number;
    /** Вклад упражнений, начиная с самого объёмного. */
    exercises: { id: string; name: string; reps: number }[];
};

export type TrainingDay = {
    date: string;
    reps: number;
    /** В порядке списка типов движения; только с повторениями. */
    types: TypeVolume[];
    /** Все упражнения дня, в том числе без повторений. */
    exercises: DayExercise[];
};

/** Выбор на графике: весь день или один тип движения в нём. */
export type TrainingSelection = { date: string; type?: MovementType };

type DayTotals = {
    exercises: Map<string, DayExercise>;
    sets: Map<MovementType, number>;
};

/**
 * Тренировочные даты с общим объёмом повторений по типам движения и
 * списком упражнений. Статика (секунды) в повторения не входит, но
 * упражнение в списке дня остаётся — как и упражнения без записанного
 * объёма (из программы или комплекса).
 */
export function getTrainingDays(items: UserExercise[]): TrainingDay[] {
    const byDate = new Map<string, DayTotals>();

    items.forEach(({ exercise, stats }) => {
        stats.workouts.forEach((workout) => {
            const day: DayTotals = byDate.get(workout.date) ?? {
                exercises: new Map(),
                sets: new Map(),
            };
            const previous = day.exercises.get(exercise.id);
            let reps = 0;
            let sets = 0;

            workout.loads.forEach((load) => {
                if (load.reps > 0) {
                    reps += load.reps;
                    sets += load.sets;
                }
            });

            day.exercises.set(exercise.id, {
                id: exercise.id,
                name: exercise.name,
                movementType: exercise.movementType,
                reps: (previous?.reps ?? 0) + reps,
                seconds: (previous?.seconds ?? 0) + workout.seconds,
                meters: (previous?.meters ?? 0) + workout.meters,
                isCardio: exercise.direction === "cardio",
                isStretching: exercise.direction === "stretching",
                targetMuscles: exercise.targetMuscles,
                auxiliaryMuscles: exercise.auxiliaryMuscles,
            });
            day.sets.set(
                exercise.movementType,
                (day.sets.get(exercise.movementType) ?? 0) + sets
            );
            byDate.set(workout.date, day);
        });
    });

    return [...byDate]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, day]) => {
            const exercises = [...day.exercises.values()].sort(
                (a, b) => b.reps - a.reps || a.name.localeCompare(b.name, "ru")
            );
            // Кардио в повторения не входит (прыжки на скакалке тоже):
            // такой день отмечается на графике значком.
            const types = strengthMovementTypes.flatMap(({ key }) => {
                const withReps = exercises.filter(
                    (item) => item.movementType === key && item.reps > 0
                );

                if (withReps.length === 0) {
                    return [];
                }

                return [
                    {
                        type: key,
                        reps: withReps.reduce((sum, item) => sum + item.reps, 0),
                        sets: day.sets.get(key) ?? 0,
                        exercises: withReps,
                    },
                ];
            });

            return {
                date,
                reps: types.reduce((sum, item) => sum + item.reps, 0),
                types,
                exercises,
            };
        });
}

/** Упражнения, попавшие в выбор. */
export function getSelectedExercises(
    day: TrainingDay,
    type?: MovementType
): DayExercise[] {
    return type
        ? day.exercises.filter((item) => item.movementType === type)
        : day.exercises;
}

/** Мышцы набора упражнений. Мышца, которая хоть где-то целевая, во
 *  вспомогательные не попадает. */
export function getMuscles(exercises: DayExercise[]): {
    target: MuscleGroupKey[];
    auxiliary: MuscleGroupKey[];
} {
    const target = new Set(exercises.flatMap((item) => item.targetMuscles));
    const auxiliary = new Set(
        exercises.flatMap((item) => item.auxiliaryMuscles)
    );

    return {
        target: [...target],
        auxiliary: [...auxiliary].filter((muscle) => !target.has(muscle)),
    };
}
