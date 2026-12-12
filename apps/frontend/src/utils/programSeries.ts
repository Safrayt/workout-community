import type { ProgramSeries } from "../types/programSeries";
import { pluralizeRu } from "./pluralize";

export function programsCountLabel(count: number): string {
    return `${count} ${pluralizeRu(count, ["программа", "программы", "программ"])}`;
}

/** Короткие сведения о серии для страницы серии: только заполненные. */
export function programSeriesFacts(series: ProgramSeries): string[] {
    return [
        programsCountLabel(series.programsCount),
        series.isOrdered ? "По порядку" : "Свободный порядок",
        series.level && `Уровень: ${series.level}`,
        series.duration && `Длительность: ${series.duration}`,
    ].filter((fact): fact is string => Boolean(fact));
}
