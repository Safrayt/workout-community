/** 50 → «Максимум × 0,5». Отдельный файл без зависимостей: подпись нужна
 *  всем форматировщикам схем. */
export function formatPercentMax(percent: number): string {
    return `Максимум × ${formatCoefficient(percent)}`;
}

export function formatCoefficient(percent: number): string {
    return String(percent / 100).replace(".", ",");
}
