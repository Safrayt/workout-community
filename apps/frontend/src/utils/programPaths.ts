/** Адрес раздела «Мои программы». Ник кодируем — как в utils/exercisePaths. */
export function getUserProgramsPath(nickname: string): string {
    return `/u/${encodeURIComponent(nickname)}/programs`;
}
