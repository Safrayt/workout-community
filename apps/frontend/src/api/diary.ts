import { apiFetch, apiFetchBlob, buildQuery } from "./client";
import { dataUrlToFile, isDataUrl } from "./imageUpload";
import {
    mapApiCommentToComment,
    mapApiDiaryNoteToNote,
    mapApiPersonalTagToTag,
    mapApiWorkoutEntryToEntry,
    mapNewDiaryNoteToApi,
    mapNewWorkoutEntryToApi,
    type ApiComment,
    type ApiDiaryNote,
    type ApiPersonalTag,
    type ApiWorkoutEntry,
} from "./mappers/diary";

import type { WorkoutEntry } from "../types/workoutEntry";
import type { NewWorkoutEntry } from "../types/newWorkoutEntry";
import type { DiaryNote } from "../types/diaryNote";
import type { NewDiaryNote } from "../types/newDiaryNote";
import type { PersonalTag } from "../types/personalTag";
import type { Comment } from "../types/comment";
import type { DiaryRecordType } from "../types/diaryRecord";
import type { NewWorkoutEntryPhoto } from "../types/newWorkoutEntry";
import type { HomeActivityMarker } from "../types/homeActivityMarker";
import type { MuscleLoad } from "../types/muscleLoad";
import type { MuscleGroupKey } from "../types/exercise";
import type { MyExercise, MyExerciseDetail } from "../types/myExercise";
import type { MovementType } from "../types/exercise";
import type {
    PerformedExercise,
    PerformedExerciseUnit,
} from "../types/performedExercise";

// =====================================================================
// Записи тренировок
// =====================================================================

export async function listWorkoutEntries(
    options: { includeHidden?: boolean } = {}
): Promise<WorkoutEntry[]> {
    const apiEntries = await apiFetch<ApiWorkoutEntry[]>(
        `/diary/entries${buildQuery({ include_hidden: options.includeHidden })}`
    );

    return apiEntries.map(mapApiWorkoutEntryToEntry);
}

type ApiMuscleLoad = {
    date_from: string;
    date_to: string;
    target: string[];
    auxiliary: string[];
    entries_total: number;
    entries_with_data: number;
};

/**
 * Мышцы, которые пользователь нагружал за период (включительно, даты
 * «ГГГГ-ММ-ДД» по местному времени). Считается на сервере по записям
 * дневника с учётом приватности: закрытый дневник — 403.
 */
export async function getMuscleLoad(
    userId: string,
    dateFrom: string,
    dateTo: string
): Promise<MuscleLoad> {
    const load = await apiFetch<ApiMuscleLoad>(
        `/diary/muscle-load${buildQuery({
            user_id: userId,
            date_from: dateFrom,
            date_to: dateTo,
        })}`
    );

    return {
        dateFrom: load.date_from,
        dateTo: load.date_to,
        target: load.target as MuscleGroupKey[],
        auxiliary: load.auxiliary as MuscleGroupKey[],
        entriesTotal: load.entries_total,
        entriesWithData: load.entries_with_data,
    };
}

export async function getWorkoutEntry(id: string): Promise<WorkoutEntry> {
    const apiEntry = await apiFetch<ApiWorkoutEntry>(`/diary/entries/${id}`);

    return mapApiWorkoutEntryToEntry(apiEntry);
}

/**
 * Дописывает текст в конец описания записи, ничего больше в ней не
 * меняя: перед этим читает запись заново (чтобы не затереть правки,
 * сделанные на другом устройстве) и отправляет только поле описания
 * (сервер обновляет лишь переданные поля).
 */
export async function appendToWorkoutEntryDescription(
    id: string,
    text: string
): Promise<void> {
    const current = await getWorkoutEntry(id);
    const base = (current.description ?? "").trimEnd();

    await apiFetch(`/diary/entries/${id}`, {
        method: "PUT",
        body: { description: base ? `${base}\n\n${text}` : text },
    });
}

async function syncEntryPhotos(
    entryId: string,
    existingEntry: WorkoutEntry | undefined,
    formPhotos: NewWorkoutEntryPhoto[]
): Promise<void> {
    const formPhotoIds = new Set(
        formPhotos.filter((p) => !isDataUrl(p.url)).map((p) => p.id)
    );

    for (const existingPhoto of existingEntry?.photos ?? []) {
        if (!formPhotoIds.has(existingPhoto.id)) {
            await apiFetch(
                `/diary/entries/${entryId}/photos/${existingPhoto.id}`,
                { method: "DELETE" }
            );
        }
    }

    for (const photo of formPhotos) {
        if (!isDataUrl(photo.url)) {
            continue;
        }

        const file = dataUrlToFile(photo.url, `${photo.id}.jpg`);
        const formData = new FormData();
        formData.set("file", file);
        formData.set("is_main", String(photo.isMain));

        await apiFetch(`/diary/entries/${entryId}/photos`, {
            method: "POST",
            body: formData,
        });
    }

    const mainFormPhoto = formPhotos.find((p) => p.isMain);

    if (mainFormPhoto && !isDataUrl(mainFormPhoto.url)) {
        const wasAlreadyMain = existingEntry?.photos?.find(
            (p) => p.id === mainFormPhoto.id
        )?.isMain;

        if (!wasAlreadyMain) {
            await apiFetch(
                `/diary/entries/${entryId}/photos/${mainFormPhoto.id}/set-main`,
                { method: "PUT" }
            );
        }
    }
}

export async function createWorkoutEntry(
    entry: NewWorkoutEntry
): Promise<WorkoutEntry> {
    const apiEntry = await apiFetch<ApiWorkoutEntry>("/diary/entries", {
        method: "POST",
        body: mapNewWorkoutEntryToApi(entry),
    });

    await syncEntryPhotos(String(apiEntry.id), undefined, entry.photos);

    return getWorkoutEntry(String(apiEntry.id));
}

export async function updateWorkoutEntry(
    id: string,
    entry: NewWorkoutEntry,
    existingEntry: WorkoutEntry
): Promise<WorkoutEntry> {
    await apiFetch<ApiWorkoutEntry>(`/diary/entries/${id}`, {
        method: "PUT",
        body: mapNewWorkoutEntryToApi(entry),
    });

    await syncEntryPhotos(id, existingEntry, entry.photos);

    return getWorkoutEntry(id);
}

export async function deleteWorkoutEntry(id: string): Promise<void> {
    await apiFetch(`/diary/entries/${id}`, { method: "DELETE" });
}

// =====================================================================
// Заметки дневника
// =====================================================================

export async function listDiaryNotes(
    options: { includeHidden?: boolean } = {}
): Promise<DiaryNote[]> {
    const apiNotes = await apiFetch<ApiDiaryNote[]>(
        `/diary/notes${buildQuery({ include_hidden: options.includeHidden })}`
    );

    return apiNotes.map(mapApiDiaryNoteToNote);
}

export async function getDiaryNote(id: string): Promise<DiaryNote> {
    const apiNote = await apiFetch<ApiDiaryNote>(`/diary/notes/${id}`);

    return mapApiDiaryNoteToNote(apiNote);
}

async function syncNotePhotos(
    noteId: string,
    existingNote: DiaryNote | undefined,
    formPhotos: NewWorkoutEntryPhoto[]
): Promise<void> {
    const formPhotoIds = new Set(
        formPhotos.filter((p) => !isDataUrl(p.url)).map((p) => p.id)
    );

    for (const existingPhoto of existingNote?.photos ?? []) {
        if (!formPhotoIds.has(existingPhoto.id)) {
            await apiFetch(
                `/diary/notes/${noteId}/photos/${existingPhoto.id}`,
                { method: "DELETE" }
            );
        }
    }

    for (const photo of formPhotos) {
        if (!isDataUrl(photo.url)) {
            continue;
        }

        const file = dataUrlToFile(photo.url, `${photo.id}.jpg`);
        const formData = new FormData();
        formData.set("file", file);
        formData.set("is_main", String(photo.isMain));

        await apiFetch(`/diary/notes/${noteId}/photos`, {
            method: "POST",
            body: formData,
        });
    }

    const mainFormPhoto = formPhotos.find((p) => p.isMain);

    if (mainFormPhoto && !isDataUrl(mainFormPhoto.url)) {
        const wasAlreadyMain = existingNote?.photos?.find(
            (p) => p.id === mainFormPhoto.id
        )?.isMain;

        if (!wasAlreadyMain) {
            await apiFetch(
                `/diary/notes/${noteId}/photos/${mainFormPhoto.id}/set-main`,
                { method: "PUT" }
            );
        }
    }
}

export async function createDiaryNote(
    note: NewDiaryNote
): Promise<DiaryNote> {
    const apiNote = await apiFetch<ApiDiaryNote>("/diary/notes", {
        method: "POST",
        body: mapNewDiaryNoteToApi(note),
    });

    await syncNotePhotos(String(apiNote.id), undefined, note.photos);

    return getDiaryNote(String(apiNote.id));
}

export async function updateDiaryNote(
    id: string,
    note: NewDiaryNote,
    existingNote: DiaryNote
): Promise<DiaryNote> {
    await apiFetch<ApiDiaryNote>(`/diary/notes/${id}`, {
        method: "PUT",
        body: mapNewDiaryNoteToApi(note),
    });

    await syncNotePhotos(id, existingNote, note.photos);

    return getDiaryNote(id);
}

export async function deleteDiaryNote(id: string): Promise<void> {
    await apiFetch(`/diary/notes/${id}`, { method: "DELETE" });
}

// =====================================================================
// Личные теги
// =====================================================================

export async function listPersonalTags(): Promise<PersonalTag[]> {
    const apiTags = await apiFetch<ApiPersonalTag[]>("/diary/tags");

    return apiTags.map(mapApiPersonalTagToTag);
}

export async function createPersonalTag(
    name: string
): Promise<PersonalTag> {
    const apiTag = await apiFetch<ApiPersonalTag>("/diary/tags", {
        method: "POST",
        body: { name },
    });

    return mapApiPersonalTagToTag(apiTag);
}

export async function renamePersonalTag(
    id: string,
    name: string
): Promise<PersonalTag> {
    const apiTag = await apiFetch<ApiPersonalTag>(`/diary/tags/${id}`, {
        method: "PUT",
        body: { name },
    });

    return mapApiPersonalTagToTag(apiTag);
}

export async function deletePersonalTag(id: string): Promise<void> {
    await apiFetch(`/diary/tags/${id}`, { method: "DELETE" });
}

// =====================================================================
// Комментарии
// =====================================================================

export async function listAllComments(): Promise<Comment[]> {
    const apiComments = await apiFetch<ApiComment[]>("/diary/comments/all");

    return apiComments.map(mapApiCommentToComment);
}

export async function addComment(
    recordId: string,
    recordType: DiaryRecordType,
    text: string
): Promise<Comment> {
    const query = buildQuery({
        record_id: recordId,
        record_type: recordType,
    });

    const apiComment = await apiFetch<ApiComment>(
        `/diary/comments${query}`,
        {
            method: "POST",
            body: { text },
        }
    );

    return mapApiCommentToComment(apiComment);
}

export async function updateComment(
    id: string,
    text: string
): Promise<Comment> {
    const apiComment = await apiFetch<ApiComment>(`/diary/comments/${id}`, {
        method: "PUT",
        body: { text },
    });

    return mapApiCommentToComment(apiComment);
}

export async function deleteComment(id: string): Promise<void> {
    await apiFetch(`/diary/comments/${id}`, { method: "DELETE" });
}

// =====================================================================
// Карта активности (полностью анонимная агрегация)
// =====================================================================

type ApiActivityMapMarker = {
    playground_id: number;
    workout_count: number;
    note_count: number;
    last_activity_at: string;
};

/**
 * В отличие от listWorkoutEntries/listDiaryNotes выше, этот эндпоинт
 * специально игнорирует всю приватность (см. app/routers/diary.py:
 * get_activity_map) — карта показывает только "здесь недавно кто-то
 * тренировался", без привязки к конкретному пользователю, поэтому
 * даже приватные записи честно попадают в счётчик, не раскрывая
 * личность автора.
 */
export async function getActivityMap(
    hours: number
): Promise<HomeActivityMarker[]> {
    const apiMarkers = await apiFetch<ApiActivityMapMarker[]>(
        `/diary/activity-map${buildQuery({ hours })}`
    );

    return apiMarkers.map((marker) => ({
        playgroundId: String(marker.playground_id),
        hasWorkout: marker.workout_count > 0,
        hasNote: marker.note_count > 0,
        workoutCount: marker.workout_count,
        noteCount: marker.note_count,
        lastActivityAt: marker.last_activity_at,
    }));
}

/**
 * Кнопка «Скачать записи» на странице /diary — личный архив со всеми
 * записями (тренировки и заметки) и фотографиями, см.
 * GET /diary/export в routers/diary.py. Сам браузерный download
 * запускается через синтетическую ссылку — на этом файл и остаётся,
 * страница ничего никуда не открывает и не перезагружает.
 */
export async function downloadDiaryExport(): Promise<void> {
    const blob = await apiFetchBlob("/diary/export");

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "diary-export.zip";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}

// =====================================================================
// Схема записи: обновление выполненных упражнений
// =====================================================================

/**
 * Обновляет только список выполненных упражнений записи. Серверный
 * PUT /diary/entries/{id} обновляет лишь переданные поля, поэтому
 * остальное содержимое записи не трогаем. Используется, когда
 * выполнение комплекса отмечается из его карточки: вписанные подходы
 * должны попасть в запись (и дальше — в «Мои упражнения»).
 */
export async function updateWorkoutEntryExercises(
    id: string,
    exercises: PerformedExercise[]
): Promise<void> {
    await apiFetch(`/diary/entries/${id}`, {
        method: "PUT",
        body: {
            exercises: exercises.map((exercise) => ({
                exercise_id: exercise.exerciseId,
                name: exercise.name,
                unit: exercise.unit,
                sets: exercise.sets,
                weight_kg: exercise.weightKg ?? null,
            })),
        },
    });
}

// =====================================================================
// Мои упражнения
// =====================================================================

type ApiMyExerciseSparkPoint = {
    date: string;
    total: number;
    best_set: number;
};

type ApiMyExerciseSummary = {
    exercise_id: string;
    name: string;
    unit: "reps" | "seconds";
    movement_type: string;
    workouts_count: number;
    total_sets: number;
    total_volume: number;
    max_set: number;
    first_date: string | null;
    last_date: string | null;
    max_weight_kg: number | null;
    max_assist_kg: number | null;
    last_weight_kg: number | null;
    with_weight_count: number;
    with_assist_count: number;
    program_schemes_count: number;
    complexes_count: number;
    points: ApiMyExerciseSparkPoint[];
};

type ApiMyExerciseHistoryPoint = {
    entry_id: number;
    date: string;
    title: string;
    sets: number[];
    total: number;
    best_set: number;
    weight_kg: number | null;
    via_program_scheme: boolean;
    via_complex: boolean;
};

function mapApiMyExerciseSummary(
    summary: ApiMyExerciseSummary
): MyExercise {
    return {
        exerciseId: summary.exercise_id,
        name: summary.name,
        unit: summary.unit,
        movementType: (summary.movement_type || null) as MovementType | null,
        workoutsCount: summary.workouts_count,
        totalSets: summary.total_sets,
        totalVolume: summary.total_volume,
        maxSet: summary.max_set,
        firstDate: summary.first_date ?? "",
        lastDate: summary.last_date ?? "",
        maxWeightKg: summary.max_weight_kg ?? undefined,
        maxAssistKg: summary.max_assist_kg ?? undefined,
        lastWeightKg: summary.last_weight_kg ?? undefined,
        withWeightCount: summary.with_weight_count,
        withAssistCount: summary.with_assist_count,
        programSchemesCount: summary.program_schemes_count,
        complexesCount: summary.complexes_count,
        points: summary.points.map((point) => ({
            date: point.date,
            total: point.total,
            bestSet: point.best_set,
        })),
    };
}

/**
 * Плашки упражнений текущего пользователя (раздел «Мои упражнения»,
 * GET /diary/my-exercises). Эндпоинт личный: сервер отдаёт только
 * данные самого пользователя, поэтому userId сюда не передаётся.
 */
export async function listMyExercises(): Promise<MyExercise[]> {
    const apiItems = await apiFetch<ApiMyExerciseSummary[]>(
        "/diary/my-exercises"
    );

    return apiItems.map(mapApiMyExerciseSummary);
}

/**
 * Детальная статистика по одному упражнению. unit можно не передавать —
 * сервер возьмёт единицу последнего выполнения; из списка плашек
 * единица всегда приходит в адресе страницы (см. myExerciseStatsPath).
 */
export async function getMyExercise(
    exerciseId: string,
    unit?: PerformedExerciseUnit
): Promise<MyExerciseDetail> {
    const apiDetail = await apiFetch<
        ApiMyExerciseSummary & { history: ApiMyExerciseHistoryPoint[] }
    >(
        `/diary/my-exercises/${encodeURIComponent(exerciseId)}${buildQuery({
            unit,
        })}`
    );

    return {
        ...mapApiMyExerciseSummary(apiDetail),
        history: apiDetail.history.map((point) => ({
            entryId: String(point.entry_id),
            date: point.date,
            title: point.title,
            sets: point.sets,
            total: point.total,
            bestSet: point.best_set,
            weightKg: point.weight_kg ?? undefined,
            viaProgramScheme: point.via_program_scheme,
            viaComplex: point.via_complex,
        })),
    };
}
