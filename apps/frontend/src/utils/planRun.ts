import type { ProgramScheme } from "../types/program";

import { getAutoSchemeProblems, isAutoScheme } from "./programAuto";
import { buildRunSteps, type RunIds } from "./programRun";
import {
    getSetupProblems,
    isAdjustedScheme,
    isStoredScheme,
    readSavedProgramRun,
    readSetup,
    runnableScheme,
} from "./schemeSetup";

/**
 * По какой схеме идти и какие шаги получатся: начатое прохождение — по
 * той, с которой его начали, новое — по настроенной под себя
 * (utils/schemeSetup) или переданной с экрана подготовки, иначе по схеме
 * автора. undefined — схему нельзя пройти с таймерами. Общая для схем
 * программ (pages/ProgramSchemeRun) и схем из раздела «Схемы»
 * (pages/SchemeRun).
 */
export function planRun(
    ids: RunIds,
    original: ProgramScheme | undefined,
    passed: unknown
) {
    if (
        !original ||
        !isAutoScheme(original) ||
        getAutoSchemeProblems(original).length > 0
    ) {
        return undefined;
    }

    const stored = readSetup(ids);
    const scheme =
        readSavedProgramRun(ids, original)?.scheme ??
        (isStoredScheme(passed, original.id)
            ? passed
            : stored && runnableScheme(stored)) ??
        original;
    const isReady =
        scheme === original || getSetupProblems(scheme).length === 0;

    return {
        scheme,
        steps: isReady ? buildRunSteps(scheme) : [],
        isAdjusted: isAdjustedScheme(scheme, original),
        isReady,
    };
}
