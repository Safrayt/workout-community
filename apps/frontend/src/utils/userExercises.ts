import type { Exercise } from "../types/exercise";
import type { ExerciseStats } from "../types/exerciseStats";

export type UserExercise = { exercise: Exercise; stats: ExerciseStats };

/** Соединяет статистику с базой упражнений, сохраняя порядок статистики.
 *  Упражнения, удалённые из базы, пропускаются. */
export function joinWithExercises(
    stats: ExerciseStats[],
    exercises: Exercise[]
): UserExercise[] {
    const byId = new Map(exercises.map((exercise) => [exercise.id, exercise]));

    return stats.flatMap((item) => {
        const exercise = byId.get(item.exerciseId);

        return exercise ? [{ exercise, stats: item }] : [];
    });
}
