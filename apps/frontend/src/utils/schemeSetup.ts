import type { ProgramScheme } from "../types/program";

import { restorePercentTargets } from "./percentMax";
import { getAutoSchemeProblems } from "./programAuto";
import {
    buildRunSteps,
    parseRunState,
    runStorageKey,
    type RunIds,
    type RunState,
} from "./programRun";
import { upgradeScheme } from "./schemeEdit";

/**
 * Схема, настроенная человеком под себя перед прохождением
 * (pages/ProgramSchemePrepare). Схема автора не меняется: настройка —
 * это её копия, которая хранится в браузере отдельно для каждой версии
 * программы. Начатое прохождение держит свою копию (RunState.scheme):
 * новые настройки не ломают незаконченную тренировку.
 */

export function setupStorageKey(ids: RunIds): string {
    return `swo:program-setup:${ids.programId}:${ids.versionId}:${ids.schemeId}`;
}

/** То, что пойдёт в помощника: блоки, из которых убрали все упражнения,
 *  пропускаются. */
export function runnableScheme(scheme: ProgramScheme): ProgramScheme {
    if (scheme.blocks.every((block) => block.items.length > 0)) {
        return scheme;
    }

    return {
        ...scheme,
        // Номера комплексов остаются прежними, чтобы человек их узнавал.
        blocks: scheme.blocks
            .map((block, index) => ({
                ...block,
                title: block.title.trim() || `Комплекс ${index + 1}`,
            }))
            .filter((block) => block.items.length > 0),
    };
}

/** Что мешает начать тренировку по настроенной схеме. */
export function getSetupProblems(scheme: ProgramScheme): string[] {
    const runnable = runnableScheme(scheme);

    if (runnable.blocks.length === 0) {
        return ["Добавьте хотя бы одно упражнение"];
    }

    const problems = getAutoSchemeProblems(runnable);

    if (
        runnable.blocks.some((block) =>
            block.items.some(
                (item) => item.kind === "text" && !item.text.trim()
            )
        )
    ) {
        problems.push("Напишите название своего упражнения");
    }

    return problems;
}

/** JSON с ключами по алфавиту: порядок полей на сравнение не влияет. */
function stableStringify(value: unknown): string {
    return JSON.stringify(value, (_key, item) =>
        item && typeof item === "object" && !Array.isArray(item)
            ? Object.fromEntries(
                  Object.entries(item).sort(([a], [b]) => a.localeCompare(b))
              )
            : item
    );
}

/** Изменил ли человек тренировку по сравнению с тем, что задал автор. */
export function isAdjustedScheme(
    scheme: ProgramScheme,
    original: ProgramScheme
): boolean {
    // У начатого прохождения доли уже заменены числами.
    const own = stableStringify(
        runnableScheme(restorePercentTargets(scheme)).blocks
    );

    return [original, upgradeScheme(original)].every(
        (source) => own !== stableStringify(runnableScheme(source).blocks)
    );
}

/** Годится ли сохранённое в браузере на роль этой схемы. */
export function isStoredScheme(
    value: unknown,
    schemeId: string
): value is ProgramScheme {
    const scheme = value as Partial<ProgramScheme> | null | undefined;

    return (
        !!scheme &&
        typeof scheme === "object" &&
        scheme.id === schemeId &&
        Array.isArray(scheme.blocks) &&
        scheme.blocks.every(
            (block) =>
                !!block &&
                Array.isArray(block.items) &&
                block.items.every(
                    (item) =>
                        !!item &&
                        (item.rows === undefined || Array.isArray(item.rows))
                )
        )
    );
}

// --- Хранилище -------------------------------------------------------------
// Все обращения в try/catch: хранилище может быть недоступно, тогда
// настройки и прохождение просто не переживут закрытие вкладки.

function readJson(key: string): unknown {
    try {
        const raw = window.localStorage.getItem(key);

        return raw ? JSON.parse(raw) : undefined;
    } catch {
        return undefined;
    }
}

export function readSetup(ids: RunIds): ProgramScheme | undefined {
    const stored = readJson(setupStorageKey(ids));

    return isStoredScheme(stored, ids.schemeId) ? stored : undefined;
}

export function writeSetup(ids: RunIds, scheme: ProgramScheme): void {
    try {
        window.localStorage.setItem(
            setupStorageKey(ids),
            JSON.stringify(scheme)
        );
    } catch {
        // См. выше.
    }
}

export function clearSetup(ids: RunIds): void {
    try {
        window.localStorage.removeItem(setupStorageKey(ids));
    } catch {
        // См. выше.
    }
}

export type SavedRun = {
    /** Схема, по которой идёт это прохождение. */
    scheme: ProgramScheme;
    state: RunState;
    stepsCount: number;
};

/** Сохранённое прохождение схемы программы, если оно ещё подходит.
 *  Прохождения, начатые до появления настройки, шли по схеме автора. */
export function readSavedProgramRun(
    ids: RunIds,
    original: ProgramScheme
): SavedRun | undefined {
    const raw = readJson(runStorageKey(ids)) as
        | { scheme?: unknown }
        | undefined;

    if (!raw) {
        return undefined;
    }

    const scheme = isStoredScheme(raw.scheme, ids.schemeId)
        ? raw.scheme
        : original;

    try {
        const stepsCount = buildRunSteps(scheme).length;
        const state = parseRunState(raw, ids, stepsCount);

        return state ? { scheme, state, stepsCount } : undefined;
    } catch {
        return undefined;
    }
}

export function clearSavedProgramRun(ids: RunIds): void {
    try {
        window.localStorage.removeItem(runStorageKey(ids));
    } catch {
        // См. выше.
    }
}
