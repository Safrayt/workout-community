import type {
    TimeOfDay,
    WorkoutEntry,
    WorkoutEntryLibraryScheme,
    WorkoutEntryPhoto,
} from "../../types/workoutEntry";
import type { NewWorkoutEntry } from "../../types/newWorkoutEntry";
import type { DiaryNote } from "../../types/diaryNote";
import type { NewDiaryNote } from "../../types/newDiaryNote";
import type { PersonalTag } from "../../types/personalTag";
import type { Comment } from "../../types/comment";
import type { DiaryRecordType } from "../../types/diaryRecord";

import { resolveMediaUrl } from "../media";
import {
    mapApiSchemeToScheme,
    mapSchemeToApi,
    type ApiProgramScheme,
} from "./program";

import { cleanDiaryScheme } from "../../utils/diaryScheme";
import { DIARY_SCHEME_ID } from "../../utils/schemeRecord";

export type ApiPhoto = {
    id: number;
    url: string;
    is_main: boolean;
};

function mapApiPhoto(photo: ApiPhoto): WorkoutEntryPhoto {
    return {
        id: String(photo.id),
        url: resolveMediaUrl(photo.url)!,
        isMain: photo.is_main,
    };
}

/** Схема из раздела «Схемы», добавленная в запись. scheme_id нет, если
 *  схему удалили: название остаётся. */
type ApiLibrarySchemeLink = {
    scheme_id: number | null;
    scheme_name: string;
};

function mapApiLibrarySchemes(
    apiEntry: ApiWorkoutEntry
): WorkoutEntryLibraryScheme[] | undefined {
    if (apiEntry.library_schemes && apiEntry.library_schemes.length > 0) {
        return apiEntry.library_schemes.map((link) => ({
            id: link.scheme_id != null ? String(link.scheme_id) : undefined,
            name: link.scheme_name,
        }));
    }

    // Сервер без списка схем (прежняя версия) отдаёт одну схему в старых
    // полях.
    if (
        apiEntry.library_schemes === undefined &&
        (apiEntry.library_scheme_id != null || apiEntry.library_scheme_name)
    ) {
        return [
            {
                id:
                    apiEntry.library_scheme_id != null
                        ? String(apiEntry.library_scheme_id)
                        : undefined,
                name: apiEntry.library_scheme_name ?? "",
            },
        ];
    }

    return undefined;
}

export type ApiWorkoutEntry = {
    id: number;
    user_id: number;
    playground_id: number | null;
    program_id: number | null;
    program_version_id: number | null;
    program_section: string | null;
    program_scheme: string | null;
    program_section_id?: string | null;
    program_scheme_id?: string | null;
    scheme?: ApiProgramScheme | null;
    library_scheme_id?: number | null;
    library_scheme_name?: string | null;
    library_schemes?: ApiLibrarySchemeLink[];
    date: string;
    time_of_day: TimeOfDay | null;
    title: string;
    description: string;
    tags: string[];
    temperature_c?: number | null;
    created_at: string;
    photos: ApiPhoto[];
    hide_from_feed: boolean;
    is_private: boolean;
};

export function mapApiWorkoutEntryToEntry(
    apiEntry: ApiWorkoutEntry
): WorkoutEntry {
    return {
        id: String(apiEntry.id),
        userId: String(apiEntry.user_id),
        playgroundId:
            apiEntry.playground_id !== null
                ? String(apiEntry.playground_id)
                : undefined,
        programId:
            apiEntry.program_id !== null
                ? String(apiEntry.program_id)
                : undefined,
        programVersionId:
            apiEntry.program_version_id !== null
                ? String(apiEntry.program_version_id)
                : undefined,
        programSection: apiEntry.program_section ?? undefined,
        programScheme: apiEntry.program_scheme ?? undefined,
        programSectionId: apiEntry.program_section_id ?? undefined,
        programSchemeId: apiEntry.program_scheme_id ?? undefined,
        scheme: apiEntry.scheme
            ? mapApiSchemeToScheme(
                  { ...apiEntry.scheme, id: DIARY_SCHEME_ID },
                  DIARY_SCHEME_ID
              )
            : undefined,
        librarySchemes: mapApiLibrarySchemes(apiEntry),
        date: apiEntry.date,
        timeOfDay: apiEntry.time_of_day ?? undefined,
        tags: apiEntry.tags.length > 0 ? apiEntry.tags : undefined,
        title: apiEntry.title,
        description: apiEntry.description || undefined,
        photos: apiEntry.photos.length > 0
            ? apiEntry.photos.map(mapApiPhoto)
            : undefined,
        temperatureC: apiEntry.temperature_c ?? undefined,
        createdAt: apiEntry.created_at,
        hideFromFeed: apiEntry.hide_from_feed,
        isPrivate: apiEntry.is_private,
    };
}

export function mapNewWorkoutEntryToApi(
    entry: NewWorkoutEntry
): Record<string, unknown> {
    const scheme = cleanDiaryScheme(entry.scheme);

    return {
        // null — схемы нет (или её убрали при редактировании).
        scheme: scheme ? mapSchemeToApi(scheme) : null,
        // Схемы из раздела «Схемы» в порядке добавления; пустой список
        // снимает привязки (при правке).
        library_scheme_ids: (entry.librarySchemes ?? []).map((item) =>
            Number(item.id)
        ),
        date: entry.date,
        time_of_day: entry.timeOfDay || null,
        playground_id: entry.playgroundId
            ? Number(entry.playgroundId)
            : null,
        program_id: entry.programId ? Number(entry.programId) : null,
        program_section: entry.programSection || null,
        program_scheme: entry.programScheme || null,
        program_section_id: entry.programSectionId || null,
        program_scheme_id: entry.programSchemeId || null,
        title: entry.title,
        description: entry.description,
        tags: entry.tags,
        hide_from_feed: entry.hideFromFeed ?? false,
        is_private: entry.isPrivate ?? false,
    };
}

export type ApiDiaryNote = {
    id: number;
    user_id: number;
    playground_id: number | null;
    date: string;
    title: string | null;
    text: string;
    tags: string[];
    created_at: string;
    photos: ApiPhoto[];
    hide_from_feed: boolean;
    is_private: boolean;
};

export function mapApiDiaryNoteToNote(apiNote: ApiDiaryNote): DiaryNote {
    return {
        id: String(apiNote.id),
        userId: String(apiNote.user_id),
        date: apiNote.date,
        title: apiNote.title ?? undefined,
        text: apiNote.text,
        photos:
            apiNote.photos.length > 0
                ? apiNote.photos.map(mapApiPhoto)
                : undefined,
        playgroundId:
            apiNote.playground_id !== null
                ? String(apiNote.playground_id)
                : undefined,
        tags: apiNote.tags.length > 0 ? apiNote.tags : undefined,
        createdAt: apiNote.created_at,
        hideFromFeed: apiNote.hide_from_feed,
        isPrivate: apiNote.is_private,
    };
}

export function mapNewDiaryNoteToApi(
    note: NewDiaryNote
): Record<string, unknown> {
    return {
        title: note.title.trim() || null,
        text: note.text,
        playground_id: note.playgroundId ? Number(note.playgroundId) : null,
        tags: note.tags,
        hide_from_feed: note.hideFromFeed ?? false,
        is_private: note.isPrivate ?? false,
    };
}

export type ApiPersonalTag = {
    id: number;
    user_id: number;
    name: string;
    created_at: string;
};

export function mapApiPersonalTagToTag(
    apiTag: ApiPersonalTag
): PersonalTag {
    return {
        id: String(apiTag.id),
        userId: String(apiTag.user_id),
        name: apiTag.name,
        createdAt: apiTag.created_at,
    };
}

export type ApiComment = {
    id: number;
    record_id: number;
    record_type: DiaryRecordType;
    user_id: number;
    text: string;
    created_at: string;
};

export function mapApiCommentToComment(apiComment: ApiComment): Comment {
    return {
        id: String(apiComment.id),
        recordId: String(apiComment.record_id),
        recordType: apiComment.record_type,
        userId: String(apiComment.user_id),
        text: apiComment.text,
        createdAt: apiComment.created_at,
    };
}
