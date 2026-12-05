import { generateLocalId } from "../api/mappers/program";
import type { ProgramBlock, ProgramScheme } from "../types/program";

import { toRecordScheme, type ExerciseMaxes } from "./percentMax";
import { upgradeScheme } from "./schemeEdit";
import { DIARY_SCHEME_ID, DIARY_SCHEME_NAME } from "./schemeRecord";
import { getSetupProblems, isStoredScheme, runnableScheme } from "./schemeSetup";

/**
 * Схема тренировки в записи дневника: что человек сделал на самом деле.
 * Формат тот же, что у автоматических схем программ; от них она
 * отличается id (utils/schemeRecord) — по нему проверка полноты
 * разрешает нулевые результаты.
 */

export function createDiaryScheme(blocks: ProgramBlock[]): ProgramScheme {
    return {
        id: DIARY_SCHEME_ID,
        name: DIARY_SCHEME_NAME,
        mode: "auto",
        blocks,
    };
}

export function createEmptyBlock(): ProgramBlock {
    return { id: generateLocalId("block"), title: "", items: [] };
}

export function hasExercises(scheme: ProgramScheme | undefined): boolean {
    return scheme?.blocks.some((block) => block.items.length > 0) ?? false;
}

/** Можно ли подставить схему программы: свободные (текстом) и пустые
 *  схемы переносить нечем. */
export function canUseAsTemplate(source: ProgramScheme): boolean {
    return source.mode === "auto" && hasExercises(source);
}

/** Копия схемы программы для записи: комплексы с новыми id, без
 *  описания и примечаний к самой схеме. */
export function schemeFromTemplate(
    source: ProgramScheme,
    maxes: ExerciseMaxes
): ProgramScheme {
    return createDiaryScheme(
        toRecordScheme(upgradeScheme(source), maxes)
            .blocks.filter((block) => block.items.length > 0)
            .map((block) => ({
                ...structuredClone(block),
                id: generateLocalId("block"),
            }))
    );
}

/** Отпечаток содержимого — чтобы понять, менял ли человек схему. id
 *  комплексов, порядок полей и пустые поля не в счёт. */
export function schemeSignature(scheme: ProgramScheme): string {
    return JSON.stringify(
        scheme.blocks.map((block) => ({ ...block, id: undefined })),
        (key, value) =>
            // Порядок «по умолчанию» сервер возвращает всегда.
            key === "order" && value === "sequential"
                ? undefined
                : value && typeof value === "object" && !Array.isArray(value)
                ? Object.fromEntries(
                      Object.entries(value).sort(([a], [b]) =>
                          a.localeCompare(b)
                      )
                  )
                : value
    );
}

/** Схема в записи — подставленная из программы и с тех пор не менялась. */
export function isUntouchedTemplate(
    scheme: ProgramScheme | undefined,
    template: string | undefined
): boolean {
    return (
        scheme !== undefined &&
        template !== undefined &&
        schemeSignature(scheme) === template
    );
}

/** То, что сохраняется в записи; undefined — схемы нет. */
export function cleanDiaryScheme(
    scheme: ProgramScheme | undefined
): ProgramScheme | undefined {
    return scheme && hasExercises(scheme) ? runnableScheme(scheme) : undefined;
}

/** Что мешает сохранить запись с этой схемой. */
export function getDiarySchemeProblems(
    scheme: ProgramScheme | undefined
): string[] {
    return scheme && hasExercises(scheme) ? getSetupProblems(scheme) : [];
}

/** Схема из черновика или заготовки записи — там может лежать что
 *  угодно. */
export function parseDiaryScheme(value: unknown): ProgramScheme | undefined {
    return isStoredScheme(value, DIARY_SCHEME_ID) ? value : undefined;
}

/** Дописывает комплексы одной схемы в конец другой. title — название
 *  для добавляемых комплексов без своего. */
export function appendSchemes(
    target: ProgramScheme | undefined,
    addition: ProgramScheme,
    title: string
): ProgramScheme {
    return createDiaryScheme([
        ...(cleanDiaryScheme(target)?.blocks ?? []),
        ...addition.blocks.map((block) => ({
            ...block,
            id: generateLocalId("block"),
            title: block.title.trim() || title,
        })),
    ]);
}
