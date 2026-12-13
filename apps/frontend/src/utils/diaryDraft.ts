import type { NewDiaryNote } from "../types/newDiaryNote";
import type {
    NewWorkoutEntry,
    NewWorkoutEntryLibraryScheme,
    ParsedWorkoutPrefill,
    SchemePart,
} from "../types/newWorkoutEntry";
import type { ProgramScheme } from "../types/program";

import { MAX_WORKOUT_ENTRY_PHOTOS } from "../constants/workoutEntryPhotos";
import {
    hasExercises,
    parseDiaryScheme,
    schemeSignature,
} from "./diaryScheme";
import { generateLocalId } from "../api/mappers/program";
import { blocksSignature } from "./schemeParts";
import { getTodayDateString } from "./today";

/**
 * Пустые формы и правила черновиков для записей дневника — тренировки
 * и заметки. Само хранение и автосохранение — hooks/useFormDraft.ts.
 */

/** Ключи черновиков: у каждого пользователя и вида записи свой. */
export function getWorkoutDraftKey(userId: string) {
    return `diary-workout:${userId}`;
}

export function getNoteDraftKey(userId: string) {
    return `diary-note:${userId}`;
}

export function createEmptyWorkoutEntry(): NewWorkoutEntry {
    return {
        // По умолчанию подставляем сегодняшнюю дату — так пользователю
        // почти никогда не придётся трогать это поле (UX-DIARY-CREATE §7).
        date: getTodayDateString(),
        timeOfDay: "",
        playgroundId: "",
        programId: "",
        programSection: "",
        programScheme: "",
        programSectionId: "",
        programSchemeId: "",
        title: "",
        description: "",
        photos: [],
        tags: [],
        hideFromFeed: false,
        isPrivate: false,
    };
}

const PREFILL_FIELDS = [
    "title",
    "description",
    "programId",
    "programSection",
    "programScheme",
    "programSectionId",
    "programSchemeId",
] as const;

/**
 * Заготовка записи из состояния адреса (location.state): состояние
 * может оказаться чем угодно, поэтому берём только известные строковые
 * поля. null — подставлять нечего.
 *
 * Схема, с которой пришли (пройденная схема программы или схема из
 * раздела «Схемы»), становится частью схемы записи: потом её можно
 * заменить или убрать, не трогая то, что добавят следом.
 */
export function parseWorkoutPrefill(
    state: unknown
): ParsedWorkoutPrefill | null {
    if (!state || typeof state !== "object") {
        return null;
    }

    const raw = (state as { workoutPrefill?: unknown }).workoutPrefill;

    if (!raw || typeof raw !== "object") {
        return null;
    }

    const fields = raw as Record<string, unknown>;
    const prefill: ParsedWorkoutPrefill = {};

    for (const field of PREFILL_FIELDS) {
        const value = fields[field];

        if (typeof value === "string") {
            prefill[field] = value;
        }
    }

    const scheme = parseDiaryScheme(fields.scheme);

    if (scheme) {
        prefill.scheme = scheme;
    }

    const libraryId =
        typeof fields.librarySchemeId === "string" && fields.librarySchemeId
            ? fields.librarySchemeId
            : undefined;

    if (libraryId) {
        const libraryName =
            typeof fields.librarySchemeName === "string"
                ? fields.librarySchemeName
                : "";

        prefill.librarySchemes = [{ id: libraryId, name: libraryName }];
    } else if (Array.isArray(fields.librarySchemes)) {
        const items = fields.librarySchemes.filter(
            (item): item is NewWorkoutEntryLibraryScheme =>
                Boolean(item) &&
                typeof item === "object" &&
                typeof (item as { id?: unknown }).id === "string" &&
                Boolean((item as { id: string }).id) &&
                typeof (item as { name?: unknown }).name === "string"
        );

        if (items.length > 0) {
            // Части схемы не создаём: из записи не видно, какие комплексы
            // от какой схемы, — вся схема считается «своей» (как при
            // правке существующей записи).
            prefill.librarySchemes = items;
        }
    }

    if (scheme && hasExercises(scheme)) {
        if (libraryId) {
            prefill.schemeParts = [
                makeWholeSchemePart(
                    scheme,
                    "library",
                    prefill.librarySchemes?.[0].name ?? "",
                    libraryId
                ),
            ];
        } else if (prefill.programSchemeId) {
            prefill.schemeParts = [
                makeWholeSchemePart(
                    scheme,
                    "program",
                    prefill.programScheme ?? ""
                ),
            ];
        }
    }

    return Object.keys(prefill).length > 0 ? prefill : null;
}

/** Часть, в которую входят все комплексы схемы. */
function makeWholeSchemePart(
    scheme: ProgramScheme,
    kind: SchemePart["kind"],
    name: string,
    librarySchemeId?: string
): SchemePart {
    return {
        id: generateLocalId("part"),
        kind,
        name,
        librarySchemeId,
        blockIds: scheme.blocks.map((block) => block.id),
        signature: blocksSignature(scheme.blocks),
    };
}

export function createEmptyDiaryNote(): NewDiaryNote {
    return {
        title: "",
        text: "",
        photos: [],
        playgroundId: "",
        tags: [],
        hideFromFeed: false,
        isPrivate: false,
    };
}

/**
 * Пустая форма — это и есть «нет черновика»: ничего не введено и не
 * выбрано. Дату (она по умолчанию сегодняшняя) и переключатели
 * видимости сами по себе содержимым не считаем.
 */
export function isWorkoutDraftEmpty(entry: NewWorkoutEntry) {
    return (
        entry.title.trim() === "" &&
        entry.description.trim() === "" &&
        entry.timeOfDay === "" &&
        entry.playgroundId === "" &&
        entry.programId === "" &&
        entry.programSection.trim() === "" &&
        entry.programScheme.trim() === "" &&
        !entry.programSectionId &&
        !entry.programSchemeId &&
        !entry.librarySchemes?.length &&
        !hasExercises(entry.scheme) &&
        entry.photos.length === 0 &&
        entry.tags.length === 0
    );
}

export function isNoteDraftEmpty(note: NewDiaryNote) {
    return (
        note.title.trim() === "" &&
        note.text.trim() === "" &&
        note.playgroundId === "" &&
        note.photos.length === 0 &&
        note.tags.length === 0
    );
}

/**
 * Черновик мог быть сохранён более старой версией формы (например, до
 * появления нового поля) — накладываем его на актуальную пустую форму,
 * чтобы не получить undefined в новых полях. Дату оставляем ту, что
 * выбрал пользователь: тренировку обычно записывают задним числом, и
 * вчерашний черновик, скорее всего, как раз про вчерашнюю тренировку.
 */
export function normalizeWorkoutDraft(
    raw: Partial<NewWorkoutEntry>
): NewWorkoutEntry {
    const base = createEmptyWorkoutEntry();

    // Черновик старой формы: одна схема из раздела «Схемы» и отпечаток
    // подставленной схемы в отдельных полях.
    const {
        librarySchemeId: legacyLibraryId,
        librarySchemeName: legacyLibraryName,
        schemeTemplate: legacyTemplate,
        ...current
    } = raw as Partial<NewWorkoutEntry> & {
        librarySchemeId?: unknown;
        librarySchemeName?: unknown;
        schemeTemplate?: unknown;
    };

    const scheme = parseDiaryScheme(current.scheme);
    const librarySchemes = parseLibrarySchemes(
        current.librarySchemes,
        legacyLibraryId,
        legacyLibraryName
    );
    const schemeParts = parseSchemeParts(
        current.schemeParts,
        scheme,
        legacyTemplate,
        librarySchemes
    );

    return {
        ...base,
        ...current,
        scheme,
        librarySchemes,
        schemeParts,
        date: typeof raw.date === "string" && raw.date !== "" ? raw.date : base.date,
        tags: Array.isArray(raw.tags) ? raw.tags : [],
        photos: Array.isArray(raw.photos)
            ? raw.photos.slice(0, MAX_WORKOUT_ENTRY_PHOTOS)
            : [],
    };
}

function parseLibrarySchemes(
    value: unknown,
    legacyId: unknown,
    legacyName: unknown
): NewWorkoutEntryLibraryScheme[] | undefined {
    if (Array.isArray(value)) {
        const items = value.filter(
            (item): item is NewWorkoutEntryLibraryScheme =>
                Boolean(item) &&
                typeof item === "object" &&
                typeof (item as { id?: unknown }).id === "string" &&
                typeof (item as { name?: unknown }).name === "string"
        );

        return items.length > 0 ? items : undefined;
    }

    return typeof legacyId === "string" && legacyId
        ? [
              {
                  id: legacyId,
                  name: typeof legacyName === "string" ? legacyName : "",
              },
          ]
        : undefined;
}

/** Части схемы из черновика: берём только те, что ссылаются на
 *  существующие комплексы. Из старого черновика (один отпечаток всей
 *  подставленной схемы) делаем одну часть, если схему не меняли. */
function parseSchemeParts(
    value: unknown,
    scheme: ProgramScheme | undefined,
    legacyTemplate: unknown,
    librarySchemes: NewWorkoutEntryLibraryScheme[] | undefined
): SchemePart[] | undefined {
    if (!scheme || !hasExercises(scheme)) {
        return undefined;
    }

    if (Array.isArray(value)) {
        const existing = new Set(scheme.blocks.map((block) => block.id));
        const parts = value.filter(
            (item): item is SchemePart =>
                Boolean(item) &&
                typeof item === "object" &&
                typeof (item as SchemePart).id === "string" &&
                ((item as SchemePart).kind === "program" ||
                    (item as SchemePart).kind === "library") &&
                typeof (item as SchemePart).name === "string" &&
                typeof (item as SchemePart).signature === "string" &&
                Array.isArray((item as SchemePart).blockIds)
        );

        const synced = parts
            .map((part) => ({
                ...part,
                blockIds: part.blockIds.filter(
                    (id) => typeof id === "string" && existing.has(id)
                ),
            }))
            .filter((part) => part.blockIds.length > 0);

        return synced.length > 0 ? synced : undefined;
    }

    if (
        typeof legacyTemplate === "string" &&
        schemeSignature(scheme) === legacyTemplate
    ) {
        const library = librarySchemes?.[0];

        return [
            makeWholeSchemePart(
                scheme,
                library ? "library" : "program",
                library?.name ?? "",
                library?.id
            ),
        ];
    }

    return undefined;
}

export function normalizeNoteDraft(raw: Partial<NewDiaryNote>): NewDiaryNote {
    const base = createEmptyDiaryNote();

    return {
        ...base,
        ...raw,
        tags: Array.isArray(raw.tags) ? raw.tags : [],
        photos: Array.isArray(raw.photos)
            ? raw.photos.slice(0, MAX_WORKOUT_ENTRY_PHOTOS)
            : [],
    };
}
