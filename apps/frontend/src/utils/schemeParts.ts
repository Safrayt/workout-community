import { generateLocalId } from "../api/mappers/program";
import type {
    NewWorkoutEntryLibraryScheme,
    SchemePart,
} from "../types/newWorkoutEntry";
import type { ProgramBlock, ProgramScheme } from "../types/program";

import {
    createDiaryScheme,
    hasExercises,
    schemeSignature,
} from "./diaryScheme";

/**
 * Схема записи дневника, сложенная из нескольких схем: схема программы,
 * схемы из избранного и свои комплексы идут друг за другом, ничего не
 * заменяя. Какие комплексы от какой схемы, помнят «части» (SchemePart):
 * по ним схему программы можно заменить, не трогая остальное, а любую
 * схему — убрать. Все функции чистые: берут состояние схемы записи и
 * возвращают новое.
 */

/** Что в форме записи относится к схеме. */
export type SchemeState = {
    scheme?: ProgramScheme;
    schemeParts?: SchemePart[];
    librarySchemes?: NewWorkoutEntryLibraryScheme[];
};

/** Схема, которую добавляют в запись: комплексы уже с новыми id. */
export type IncomingPart = {
    kind: SchemePart["kind"];
    name: string;
    librarySchemeId?: string;
    blocks: ProgramBlock[];
};

/** Отпечаток набора комплексов (как у схемы целиком). */
export function blocksSignature(blocks: ProgramBlock[]): string {
    return schemeSignature(createDiaryScheme(blocks));
}

/** Комплексы схемы записи, которые принадлежат части. */
export function partBlocks(
    scheme: ProgramScheme | undefined,
    part: SchemePart
): ProgramBlock[] {
    const ids = new Set(part.blockIds);

    return scheme?.blocks.filter((block) => ids.has(block.id)) ?? [];
}

/** Часть осталась такой, какой её добавили: человек её не менял. */
export function isPartUntouched(
    scheme: ProgramScheme | undefined,
    part: SchemePart
): boolean {
    const blocks = partBlocks(scheme, part);

    return (
        blocks.length === part.blockIds.length &&
        blocksSignature(blocks) === part.signature
    );
}

/** Комплексы части — то же самое, что в схеме, которую хотят добавить
 *  (подписи комплексам без названия не в счёт). */
export function partMatches(
    scheme: ProgramScheme | undefined,
    part: SchemePart,
    blocks: ProgramBlock[]
): boolean {
    const current = blocksSignature(partBlocks(scheme, part));

    return (
        current === blocksSignature(blocks) ||
        current === blocksSignature(labelUntitled(blocks, part.name))
    );
}

export function findProgramPart(
    parts: SchemePart[] | undefined
): SchemePart | undefined {
    return parts?.find((part) => part.kind === "program");
}

/** Части без комплексов (их стёрли в конструкторе) пропадают. */
function syncParts(
    scheme: ProgramScheme | undefined,
    parts: SchemePart[]
): SchemePart[] {
    const existing = new Set(scheme?.blocks.map((block) => block.id));

    return parts
        .map((part) => ({
            ...part,
            blockIds: part.blockIds.filter((id) => existing.has(id)),
        }))
        .filter((part) => part.blockIds.length > 0);
}

/** Привязки к схемам из раздела «Схемы» без тех, чьих частей больше нет. */
function pruneLibrarySchemes(
    librarySchemes: NewWorkoutEntryLibraryScheme[] | undefined,
    removed: SchemePart[],
    remaining: SchemePart[]
): NewWorkoutEntryLibraryScheme[] | undefined {
    if (!librarySchemes) {
        return undefined;
    }

    const stillUsed = new Set(
        remaining.map((part) => part.librarySchemeId).filter(Boolean)
    );
    const gone = new Set(
        removed
            .map((part) => part.librarySchemeId)
            .filter((id): id is string => Boolean(id) && !stillUsed.has(id))
    );

    return librarySchemes.filter((item) => !gone.has(item.id));
}

function withLibraryScheme(
    librarySchemes: NewWorkoutEntryLibraryScheme[] | undefined,
    part: IncomingPart
): NewWorkoutEntryLibraryScheme[] | undefined {
    if (part.kind !== "library" || !part.librarySchemeId) {
        return librarySchemes;
    }

    const current = librarySchemes ?? [];

    // Одна и та же схема может войти в запись дважды (два круга), а
    // привязка к ней — одна.
    return current.some((item) => item.id === part.librarySchemeId)
        ? current
        : [...current, { id: part.librarySchemeId, name: part.name }];
}

function labelUntitled(blocks: ProgramBlock[], name: string): ProgramBlock[] {
    return blocks.map((block) =>
        block.title.trim() ? block : { ...block, title: name }
    );
}

/**
 * Правка схемы в конструкторе: части подстраиваются под оставшиеся
 * комплексы. Если стёрты все комплексы схемы из раздела «Схемы», запись
 * больше к ней не привязана.
 */
export function afterManualEdit(
    state: SchemeState,
    scheme: ProgramScheme | undefined
): SchemeState {
    const previous = state.schemeParts ?? [];
    const parts = syncParts(scheme, previous);
    const removed = previous.filter(
        (part) => !parts.some((item) => item.id === part.id)
    );

    return {
        scheme,
        schemeParts: parts,
        librarySchemes: pruneLibrarySchemes(
            state.librarySchemes,
            removed,
            parts
        ),
    };
}

/**
 * Добавляет схему в запись после того, что в ней уже есть. Схема
 * программы встаёт в начало — это основная тренировка, а добавленное к
 * ней идёт следом. Когда схем в записи несколько, комплексы без названия
 * подписываются названием своей схемы, чтобы было видно границы.
 */
export function addPart(
    state: SchemeState,
    incoming: IncomingPart,
    where: "start" | "end" = "end"
): SchemeState {
    const hasContent = hasExercises(state.scheme);
    const oldScheme = hasContent ? state.scheme : undefined;
    const oldParts = oldScheme
        ? syncParts(oldScheme, state.schemeParts ?? [])
        : [];

    let blocks = oldScheme?.blocks ?? [];
    let parts = oldParts;

    if (hasContent) {
        // Уже лежащие схемы тоже подписываем, если они были без названий.
        // Подпись не должна превращать изменённую часть в «нетронутую».
        const untouched = new Set(
            oldParts
                .filter((part) => isPartUntouched(oldScheme, part))
                .map((part) => part.id)
        );
        const nameOfBlock = new Map<string, string>();

        for (const part of oldParts) {
            for (const id of part.blockIds) {
                nameOfBlock.set(id, part.name);
            }
        }

        blocks = blocks.map((block) => {
            const name = nameOfBlock.get(block.id);

            return name && !block.title.trim()
                ? { ...block, title: name }
                : block;
        });

        const relabeled = createDiaryScheme(blocks);

        parts = oldParts.map((part) =>
            untouched.has(part.id)
                ? {
                      ...part,
                      signature: blocksSignature(partBlocks(relabeled, part)),
                  }
                : part
        );
    }

    const newBlocks = hasContent
        ? labelUntitled(incoming.blocks, incoming.name)
        : incoming.blocks;

    const newPart: SchemePart = {
        id: generateLocalId("part"),
        kind: incoming.kind,
        name: incoming.name,
        librarySchemeId: incoming.librarySchemeId,
        blockIds: newBlocks.map((block) => block.id),
        signature: blocksSignature(newBlocks),
    };

    return {
        scheme: createDiaryScheme(
            where === "start"
                ? [...newBlocks, ...blocks]
                : [...blocks, ...newBlocks]
        ),
        schemeParts:
            where === "start" ? [newPart, ...parts] : [...parts, newPart],
        librarySchemes: withLibraryScheme(
            // Схема без упражнений начинается заново: привязки её прежних
            // частей больше ни к чему.
            hasContent
                ? state.librarySchemes
                : pruneLibrarySchemes(
                      state.librarySchemes,
                      state.schemeParts ?? [],
                      []
                  ),
            incoming
        ),
    };
}

/**
 * Заменяет комплексы части новыми на том же месте; остальные части и
 * свои комплексы не трогает.
 */
export function replacePart(
    state: SchemeState,
    partId: string,
    incoming: IncomingPart
): SchemeState {
    const part = state.schemeParts?.find((item) => item.id === partId);

    if (!state.scheme || !part) {
        return addPart(state, incoming);
    }

    const ids = new Set(part.blockIds);
    const firstIndex = state.scheme.blocks.findIndex((block) =>
        ids.has(block.id)
    );
    const rest = state.scheme.blocks.filter((block) => !ids.has(block.id));
    const insertAt = firstIndex < 0 ? rest.length : firstIndex;

    const stacked = rest.length > 0;
    const newBlocks = stacked
        ? labelUntitled(incoming.blocks, incoming.name)
        : incoming.blocks;

    const replacement: SchemePart = {
        ...part,
        name: incoming.name,
        librarySchemeId: incoming.librarySchemeId,
        blockIds: newBlocks.map((block) => block.id),
        signature: blocksSignature(newBlocks),
    };

    return {
        ...state,
        scheme: createDiaryScheme([
            ...rest.slice(0, insertAt),
            ...newBlocks,
            ...rest.slice(insertAt),
        ]),
        schemeParts: (state.schemeParts ?? []).map((item) =>
            item.id === partId ? replacement : item
        ),
    };
}

/** Убирает часть вместе с её комплексами (и привязкой к её схеме, если
 *  других частей с этой схемой нет). */
export function removePart(state: SchemeState, partId: string): SchemeState {
    const part = state.schemeParts?.find((item) => item.id === partId);

    if (!part || !state.scheme) {
        return state;
    }

    const ids = new Set(part.blockIds);

    return afterManualEdit(
        state,
        createDiaryScheme(
            state.scheme.blocks.filter((block) => !ids.has(block.id))
        )
    );
}

/** Снимает привязку к схеме из раздела «Схемы», не трогая комплексы:
 *  для схем, чьих комплексов в форме не отметить (запись открыли на
 *  правку). */
export function removeLibraryLink(
    state: SchemeState,
    schemeId: string
): SchemeState {
    return {
        ...state,
        librarySchemes: state.librarySchemes?.filter(
            (item) => item.id !== schemeId
        ),
    };
}

/** Привязки, у которых в форме нет части, — их можно только снять. */
export function unmappedLibrarySchemes(
    state: SchemeState
): NewWorkoutEntryLibraryScheme[] {
    const mapped = new Set(
        (state.schemeParts ?? []).map((part) => part.librarySchemeId)
    );

    return (state.librarySchemes ?? []).filter((item) => !mapped.has(item.id));
}
