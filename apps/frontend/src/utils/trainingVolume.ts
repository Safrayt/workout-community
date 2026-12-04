import { movementTypes } from "../constants/movementTypes";
import type { MovementType } from "../types/exercise";
import type { UserExercise } from "./userExercises";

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
    /** В порядке списка типов движения; только выполнявшиеся. */
    types: TypeVolume[];
};

type TypeTotals = { sets: number; exercises: Map<string, { name: string; reps: number }> };

/**
 * Общий объём повторений по датам тренировок с разбивкой по типам
 * движения. Статика (секунды) в повторения не входит; дни без повторений
 * не показываются.
 */
export function getTrainingDays(items: UserExercise[]): TrainingDay[] {
    const byDate = new Map<string, Map<MovementType, TypeTotals>>();

    items.forEach(({ exercise, stats }) => {
        stats.workouts.forEach((workout) => {
            workout.loads.forEach((load) => {
                if (load.reps <= 0) {
                    return;
                }

                const types =
                    byDate.get(workout.date) ?? new Map<MovementType, TypeTotals>();
                const totals = types.get(exercise.movementType) ?? {
                    sets: 0,
                    exercises: new Map(),
                };
                const previous = totals.exercises.get(exercise.id);

                totals.sets += load.sets;
                totals.exercises.set(exercise.id, {
                    name: exercise.name,
                    reps: (previous?.reps ?? 0) + load.reps,
                });
                types.set(exercise.movementType, totals);
                byDate.set(workout.date, types);
            });
        });
    });

    return [...byDate]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, byType]) => {
            const types = movementTypes.flatMap(({ key }) => {
                const totals = byType.get(key);

                if (!totals) {
                    return [];
                }

                const exercises = [...totals.exercises]
                    .map(([id, item]) => ({ id, ...item }))
                    .sort((a, b) => b.reps - a.reps);

                return [
                    {
                        type: key,
                        reps: exercises.reduce((sum, item) => sum + item.reps, 0),
                        sets: totals.sets,
                        exercises,
                    },
                ];
            });

            return {
                date,
                reps: types.reduce((sum, item) => sum + item.reps, 0),
                types,
            };
        });
}
