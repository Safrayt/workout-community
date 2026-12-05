import type { SchemeSeries } from "../types/schemeSeries";
import { pluralizeRu } from "./pluralize";

export function schemesCountLabel(count: number): string {
    return `${count} ${pluralizeRu(count, ["схема", "схемы", "схем"])}`;
}

/** Короткие сведения о серии для страницы серии: только заполненные. */
export function seriesFacts(series: SchemeSeries): string[] {
    return [
        schemesCountLabel(series.schemesCount),
        series.isOrdered ? "По порядку" : "Свободный порядок",
        series.level && `Уровень: ${series.level}`,
        series.duration && `Длительность: ${series.duration}`,
    ].filter((fact): fact is string => Boolean(fact));
}
