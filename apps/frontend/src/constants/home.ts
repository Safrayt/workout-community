/** Скользящее окно для карты "Активность на площадках" (UX-HOME §5). */
export const HOME_ACTIVITY_WINDOW_HOURS = 24 * 7;

/**
 * Максимум записей одного пользователя в Home Feed за один
 * календарный день публикации (UX-HOME §15, §16).
 */
export const HOME_FEED_DAILY_USER_LIMIT = 3;

/** Размер одной "страницы" ленты при нажатии "Загрузить ещё" (UX-HOME §25). */
export const HOME_FEED_PAGE_SIZE = 10;

/**
 * Сколько записей показано в ленте сразу, пока не нажали "Загрузить
 * ещё", на десктопе — в два раза больше обычной страницы: в три колонки
 * десять карточек — это всего три-четыре ряда. Десктоп — ширина от
 * 1200px (три колонки, как в home-feed.css); на планшете и телефоне
 * лента сразу показывает обычную страницу.
 */
export const HOME_FEED_DESKTOP_INITIAL_SIZE = HOME_FEED_PAGE_SIZE * 2;
export const HOME_FEED_DESKTOP_MEDIA_QUERY = "(min-width: 1200px)";

/** localStorage-ключ состояния сворачивания карты (UX-HOME §10). */
export const HOME_ACTIVITY_MAP_COLLAPSED_KEY = "home.activityMap.collapsed";

/**
 * Цвета маркеров карты активности. Workout имеет приоритет над
 * Note — если на площадке есть и то, и другое, маркер зелёный
 * (UX-HOME §7).
 */
export const HOME_ACTIVITY_MARKER_COLORS = {
    workout: "#38a169",
    note: "#d69e2e",
} as const;

/**
 * Новогоднее оформление карты активности: метки — ёлочные шары.
 * Включается само с 15 декабря по 14 января включительно.
 */
export function isNewYearSeason(date = new Date()) {
    const month = date.getMonth();
    const day = date.getDate();

    return (month === 11 && day >= 15) || (month === 0 && day <= 14);
}

/** Цвета шаров для площадок с тренировками. Золотого здесь нет:
 *  золотой шар означает «только заметки». */
export const NEW_YEAR_BAUBLE_COLORS = [
    "#e53e3e",
    "#3182ce",
    "#38a169",
    "#805ad5",
    "#d53f8c",
    "#0bb5c4",
] as const;

export const NEW_YEAR_NOTE_BAUBLE_COLOR = "#e0a419";
