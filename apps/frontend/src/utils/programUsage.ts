import type { ProgramStructure } from "../types/program";
import type { ProgramSchemeUsage, ProgramUsage } from "../types/programUsage";

/** Отметки одной схемы актуальной версии программы. */
export type SchemeMark = {
    count: number;

    /** «ГГГГ-ММ-ДД». */
    lastDate: string;

    /** Эту схему отмечали последней среди всех схем программы. */
    isLast: boolean;
};

export type ProgramStructureUsage = {
    /** По id схемы из структуры; схем без отметок здесь нет. */
    marks: Map<string, SchemeMark>;

    /** По id раздела: сколько его схем отмечено хотя бы раз. */
    markedBySection: Map<string, number>;

    totalSchemes: number;
    markedSchemes: number;

    /** Тренировки по схемам, которых в этой версии программы нет. */
    otherWorkouts: number;

    /** Тренировок по программе, в том числе без схемы. */
    workouts: number;
    lastDate: string;
};

function normalizeName(name: string | undefined): string {
    return (name ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

function isLater(a: ProgramSchemeUsage, b: ProgramSchemeUsage): boolean {
    return (
        a.lastDate > b.lastDate ||
        (a.lastDate === b.lastDate && a.lastEntryId > b.lastEntryId)
    );
}

/**
 * Сопоставляет отметки схем в дневнике со схемами версии программы.
 * Схема узнаётся по id. Записи без id (старые, где название набрано
 * вручную) узнаются по названию — но только если в версии ровно одна
 * схема с таким названием: при нескольких одинаковых не угадать, какая
 * имелась в виду. Отметки схем, которых в версии нет (удалены или
 * записаны на другой версии), в схемы не попадают — их число идёт в
 * otherWorkouts.
 */
export function matchProgramUsage(
    structure: ProgramStructure,
    usage: ProgramUsage
): ProgramStructureUsage {
    const schemes = structure.sections.flatMap((section) =>
        section.schemes.map((scheme) => ({
            schemeId: scheme.id,
            sectionId: section.id,
            name: normalizeName(scheme.name),
        }))
    );

    const schemeIds = new Set(schemes.map((scheme) => scheme.schemeId));
    const idsByName = new Map<string, string[]>();

    schemes.forEach((scheme) => {
        if (!scheme.name) {
            return;
        }

        idsByName.set(scheme.name, [
            ...(idsByName.get(scheme.name) ?? []),
            scheme.schemeId,
        ]);
    });

    // Куда относится группа отметок: id схемы версии или ничего.
    function targetOf(group: ProgramSchemeUsage): string | undefined {
        if (group.schemeId) {
            return schemeIds.has(group.schemeId) ? group.schemeId : undefined;
        }

        const candidates = idsByName.get(normalizeName(group.name));

        return candidates?.length === 1 ? candidates[0] : undefined;
    }

    const grouped = new Map<string, ProgramSchemeUsage>();
    let otherWorkouts = 0;
    let latest: { group: ProgramSchemeUsage; target?: string } | undefined;

    for (const group of usage.schemes) {
        const target = targetOf(group);

        if (!latest || isLater(group, latest.group)) {
            latest = { group, target };
        }

        if (!target) {
            otherWorkouts += group.count;

            continue;
        }

        const current = grouped.get(target);

        if (!current) {
            grouped.set(target, { ...group });

            continue;
        }

        current.count += group.count;

        if (isLater(group, current)) {
            current.lastDate = group.lastDate;
            current.lastEntryId = group.lastEntryId;
        }
    }

    // «Последней» отмечена схема самой поздней записи; если это схема,
    // которой в версии нет, подсвечивать нечего.
    const lastSchemeId = latest?.target;

    const marks = new Map<string, SchemeMark>();

    grouped.forEach((group, schemeId) => {
        marks.set(schemeId, {
            count: group.count,
            lastDate: group.lastDate,
            isLast: schemeId === lastSchemeId,
        });
    });

    const markedBySection = new Map<string, number>();

    schemes.forEach((scheme) => {
        if (marks.has(scheme.schemeId)) {
            markedBySection.set(
                scheme.sectionId,
                (markedBySection.get(scheme.sectionId) ?? 0) + 1
            );
        }
    });

    return {
        marks,
        markedBySection,
        totalSchemes: schemes.length,
        markedSchemes: marks.size,
        otherWorkouts,
        workouts: usage.workouts,
        lastDate: usage.lastDate,
    };
}

/**
 * «2026-12-05» → «5 декабря»; если не этот год — «5 декабря 2025».
 * Дата разбирается вручную: Date("ГГГГ-ММ-ДД") считается по UTC и в
 * некоторых часовых поясах сдвигает день.
 */
export function formatMarkDate(date: string, today: Date = new Date()): string {
    const [year, month, day] = date.slice(0, 10).split("-").map(Number);

    const dayAndMonth = new Date(year, month - 1, day).toLocaleDateString(
        "ru-RU",
        { day: "numeric", month: "long" }
    );

    return year === today.getFullYear()
        ? dayAndMonth
        : `${dayAndMonth} ${year}`;
}

/** Сколько дней после последней тренировки программа считается «идёт сейчас». */
export const ACTIVE_PROGRAM_DAYS = 21;

/** Последняя тренировка по программе была не так давно. */
export function isProgramActive(
    lastDate: string,
    today: Date = new Date()
): boolean {
    const [year, month, day] = lastDate.slice(0, 10).split("-").map(Number);
    const last = new Date(year, month - 1, day);
    const now = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const days = Math.round((now.getTime() - last.getTime()) / (24 * 60 * 60 * 1000));

    return days <= ACTIVE_PROGRAM_DAYS;
}

/** «5 декабря» или «с 12 октября по 5 декабря». */
export function formatMarkPeriod(firstDate: string, lastDate: string): string {
    return firstDate === lastDate
        ? formatMarkDate(lastDate)
        : `с ${formatMarkDate(firstDate)} по ${formatMarkDate(lastDate)}`;
}

/**
 * Названия схем, по которым были тренировки, без повторов: сначала те,
 * что отмечали недавно.
 */
export function recentSchemeNames(usage: ProgramUsage): string[] {
    const names = new Map<string, string>();

    [...usage.schemes]
        .sort(
            (a, b) =>
                b.lastDate.localeCompare(a.lastDate) ||
                b.lastEntryId - a.lastEntryId
        )
        .forEach((group) => {
            const name = group.name.trim();
            const key = normalizeName(name);

            if (key && !names.has(key)) {
                names.set(key, name);
            }
        });

    return [...names.values()];
}
