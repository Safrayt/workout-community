/** Адреса раздела «Мои упражнения». Ник кодируем — как в utils/diaryPaths. */
export function getUserExercisesPath(nickname: string): string {
    return `/u/${encodeURIComponent(nickname)}/exercises`;
}

export function getUserExerciseStatsPath(
    nickname: string,
    exerciseId: string
): string {
    return `${getUserExercisesPath(nickname)}/${exerciseId}`;
}
