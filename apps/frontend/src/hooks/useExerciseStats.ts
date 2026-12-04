import { getExerciseStats } from "../api/diary";

import { useAsyncResource } from "./useAsyncResource";

export function useExerciseStats(userId: string) {
    return useAsyncResource(`exercise-stats:${userId}`, () =>
        getExerciseStats(userId)
    );
}
