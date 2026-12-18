import type { Complex } from "../types/complex";
import type { ComplexCompletion } from "../types/complexCompletion";

import { findBestCompletion, formatCompletionResult } from "./complexResult";

function dayOf(date: string): string {
    return date.slice(0, 10);
}

export type ProfileComplex = {
    complex: Complex;

    /** Сколько раз выполнен комплекс. */
    attempts: number;

    /** Дата последнего выполнения, «ГГГГ-ММ-ДД». */
    lastDate: string;

    /** Лучший результат, как в таблице результатов («04:52», «120 повторений»). */
    bestResult: string;
};

/**
 * Комплексы, которые выполнял пользователь, и его лучший результат в
 * каждом. Выполнения комплексов, которых больше нет в каталоге,
 * пропускаются. Сначала те, что выполнялись недавно.
 */
export function buildProfileComplexes(
    completions: ComplexCompletion[],
    complexes: Complex[]
): ProfileComplex[] {
    const byComplex = new Map<string, ComplexCompletion[]>();

    completions.forEach((completion) => {
        const list = byComplex.get(completion.complexId) ?? [];

        list.push(completion);
        byComplex.set(completion.complexId, list);
    });

    const result: ProfileComplex[] = [];

    complexes.forEach((complex) => {
        const list = byComplex.get(complex.id);

        if (!list || list.length === 0) {
            return;
        }

        const best = findBestCompletion(complex, list);

        result.push({
            complex,
            attempts: list.length,
            lastDate: list
                .map((completion) => dayOf(completion.completedDate))
                .reduce((latest, day) => (day > latest ? day : latest)),
            bestResult: best ? formatCompletionResult(complex, best) : "",
        });
    });

    return result.sort((a, b) => b.lastDate.localeCompare(a.lastDate));
}

const MONTHS_GENITIVE = [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
];

/** «2026-11-19» → «19 ноября 2026». */
export function formatProfileDate(date: string): string {
    const [year, month, day] = dayOf(date).split("-").map(Number);

    return `${day} ${MONTHS_GENITIVE[month - 1]} ${year}`;
}
