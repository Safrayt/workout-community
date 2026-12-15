/**
 * Помощники для «устаревшей версии сайта».
 *
 * Страницы сайта подгружаются отдельными JS-файлами с хешем в имени
 * (например, AddWorkoutEntry-A2099Qim.js). После каждого деплоя хеши
 * меняются, а старые файлы пропадают с сервера. Если у человека
 * вкладка была открыта ещё до деплоя, она помнит старые имена файлов
 * и при переходе на ленивую страницу получает
 * «Failed to fetch dynamically imported module». Лечится обычной
 * перезагрузкой страницы — её мы и делаем сами, один раз.
 */

const RELOAD_KEY = "chunk-reload-at";

// Если после перезагрузки ошибка повторилась раньше чем через это
// время, значит дело не в устаревшей вкладке (например, пропал
// интернет или файл правда сломан) — повторно не перезагружаем,
// чтобы не зациклиться.
const RELOAD_COOLDOWN_MS = 30_000;

const CHUNK_ERROR_PATTERN =
    /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS/i;

export function isChunkLoadError(error: unknown): boolean {
    const message =
        error instanceof Error
            ? error.message
            : typeof error === "string"
              ? error
              : "";

    return CHUNK_ERROR_PATTERN.test(message);
}

/**
 * Перезагружает страницу, но не чаще раза в RELOAD_COOLDOWN_MS.
 * Возвращает true, если перезагрузка запущена; false — если её
 * нельзя делать (уже перезагружали только что или не получается
 * запомнить момент перезагрузки — тогда риск цикла).
 */
export function reloadOnceForNewVersion(): boolean {
    try {
        const last = Number(sessionStorage.getItem(RELOAD_KEY) ?? 0);

        if (Date.now() - last < RELOAD_COOLDOWN_MS) {
            return false;
        }

        sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    } catch {
        return false;
    }

    window.location.reload();

    return true;
}
