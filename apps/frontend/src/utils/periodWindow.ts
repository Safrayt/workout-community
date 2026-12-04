/**
 * Окно периода на графике статистики: отрезок из days дней, который можно
 * сдвигать в прошлое. Даты — «ГГГГ-ММ-ДД»; арифметика в UTC, чтобы перевод
 * часов и часовой пояс не сдвигали день.
 */
const DAY_MS = 24 * 60 * 60 * 1000;

const toDayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / DAY_MS;

const toIsoDate = (day: number) =>
    new Date(day * DAY_MS).toISOString().slice(0, 10);

export type PeriodWindow = {
    from: string;
    to: string;
    /** На сколько дней окно отодвинуто в прошлое (уже в допустимых границах). */
    offset: number;
    /** Дальше этого сдвигать некуда: в окно уже попала первая тренировка. */
    maxOffset: number;
};

export function getPeriodWindow(
    days: number,
    offset: number,
    firstDate: string,
    latestDate: string
): PeriodWindow {
    const end = toDayNumber(latestDate);
    const maxOffset = Math.max(0, end - toDayNumber(firstDate) - (days - 1));
    const clamped = Math.min(Math.max(offset, 0), maxOffset);

    return {
        from: toIsoDate(end - clamped - (days - 1)),
        to: toIsoDate(end - clamped),
        offset: clamped,
        maxOffset,
    };
}
