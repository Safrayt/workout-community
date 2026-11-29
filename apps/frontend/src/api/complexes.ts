import { apiFetch } from "./client";
import {
    mapApiCommentToComment,
    mapApiComplexToComplex,
    mapApiCompletionToCompletion,
    mapApiLeaderboardToLeaderboard,
    mapCompletionUpdateToApi,
    mapNewCompletionToApi,
    mapNewComplexToApi,
    type ApiComplex,
    type ApiComplexComment,
    type ApiComplexCompletion,
    type ApiComplexLeaderboard,
} from "./mappers/complex";

import type { Complex } from "../types/complex";
import type { ComplexComment } from "../types/complexComment";
import type { ComplexCompletion } from "../types/complexCompletion";
import type { ComplexLeaderboard } from "../types/complexLeaderboard";
import type { NewComplex } from "../types/newComplex";
import type { NewComplexCompletion } from "../types/newComplexCompletion";

// =====================================================================
// Каталог
// =====================================================================

export async function listComplexes(): Promise<Complex[]> {
    const apiComplexes = await apiFetch<ApiComplex[]>("/complexes/");

    return apiComplexes.map(mapApiComplexToComplex);
}

/**
 * Создание и редактирование — только для администратора (403 от
 * бэкенда для остальных, см. ensure_admin в app/routers/complexes.py).
 * Форма (ComplexForm) уже проверяет это на уровне UI, но именно
 * сервер — источник правды по правам доступа.
 */
export async function createComplex(complex: NewComplex): Promise<Complex> {
    const apiComplex = await apiFetch<ApiComplex>("/complexes/", {
        method: "POST",
        body: mapNewComplexToApi(complex),
    });

    return mapApiComplexToComplex(apiComplex);
}

export async function updateComplex(
    id: string,
    complex: NewComplex
): Promise<Complex> {
    // id в теле PUT не нужен и не ожидается (см. ComplexUpdate в
    // app/models_complex.py) — сама запись определяется id в URL,
    // а менять "адрес" уже существующего комплекса нельзя (см.
    // комментарий у ComplexUpdate).
    const { id: _unusedId, ...rest } = mapNewComplexToApi(complex);

    const apiComplex = await apiFetch<ApiComplex>(`/complexes/${id}`, {
        method: "PUT",
        body: rest,
    });

    return mapApiComplexToComplex(apiComplex);
}

/**
 * Только для администратора. Удаляет комплекс вместе с выполнениями,
 * комментариями и уведомлениями об упоминаниях на его странице (записи
 * дневника остаются) — см. delete_complex в app/routers/complexes.py.
 */
export async function deleteComplex(id: string): Promise<void> {
    await apiFetch(`/complexes/${id}`, { method: "DELETE" });
}

// =====================================================================
// Рейтинг комплекса — открыт всем, включая гостей
// =====================================================================

/**
 * Компактный рейтинг для страницы комплекса: первые пять мест, затем
 * текущий пользователь и последнее место (см. _compact_leaderboard в
 * app/routers/complexes.py).
 *
 * УСТАРЕВШЕЕ: рейтинг убран вместе с показателями результата — эти
 * функции остаются только для нетронутых страниц-остатков; эндпоинты
 * сервера удалены.
 */
export async function getComplexLeaderboard(
    id: string
): Promise<ComplexLeaderboard> {
    const apiBoard = await apiFetch<ApiComplexLeaderboard>(
        `/complexes/${id}/leaderboard`
    );

    return mapApiLeaderboardToLeaderboard(apiBoard);
}

/** Рейтинг по всем пользователям, постранично (страница «Все результаты»). */
export async function getFullComplexLeaderboard(
    id: string,
    limit: number,
    offset: number
): Promise<ComplexLeaderboard> {
    const apiBoard = await apiFetch<ApiComplexLeaderboard>(
        `/complexes/${id}/leaderboard/all?limit=${limit}&offset=${offset}`
    );

    return mapApiLeaderboardToLeaderboard(apiBoard);
}

export async function getComplex(id: string): Promise<Complex> {
    const apiComplex = await apiFetch<ApiComplex>(`/complexes/${id}`);

    return mapApiComplexToComplex(apiComplex);
}

// =====================================================================
// История выполнений — вместо рейтинга
// =====================================================================

/** Одна строка истории: дата, кто, ссылка на запись (если видна). */
export type ComplexHistoryRow = {
    completionId: string;
    completedDate: string;
    userId: string;
    nickname: string;
    diaryEntryId?: string;
};

type ApiComplexHistoryRow = {
    completion_id: number;
    completed_date: string;
    user_id: number;
    nickname: string;
    diary_entry_id: number | null;
};

/**
 * Все выполнения комплекса (всех пользователей), от свежих к старым.
 * Сервер отдаёт ссылку на запись дневника только когда она видна
 * текущему пользователю — иначе diaryEntryId пуст.
 */
export async function getComplexHistory(
    complexId: string
): Promise<ComplexHistoryRow[]> {
    const apiRows = await apiFetch<ApiComplexHistoryRow[]>(
        `/complexes/${complexId}/history`
    );

    return apiRows.map((row) => ({
        completionId: String(row.completion_id),
        completedDate: row.completed_date,
        userId: String(row.user_id),
        nickname: row.nickname,
        diaryEntryId:
            row.diary_entry_id !== null ? String(row.diary_entry_id) : undefined,
    }));
}

// =====================================================================
// Выполнения
// =====================================================================

export async function listCompletions(
    complexId: string
): Promise<ComplexCompletion[]> {
    const apiCompletions = await apiFetch<ApiComplexCompletion[]>(
        `/complexes/${complexId}/completions`
    );

    return apiCompletions.map(mapApiCompletionToCompletion);
}

/**
 * Все выполнения текущего пользователя по всем комплексам — для его
 * профиля. Чужие выполнения сервер не отдаёт (история личная).
 */
export async function listMyCompletions(): Promise<ComplexCompletion[]> {
    const apiCompletions = await apiFetch<ApiComplexCompletion[]>(
        "/complexes/completions/mine"
    );

    return apiCompletions.map(mapApiCompletionToCompletion);
}

export async function getBestCompletion(
    complexId: string
): Promise<ComplexCompletion | undefined> {
    // УСТАРЕВШЕЕ: эндпоинт убран вместе с показателями результата.
    const apiCompletion = await apiFetch<ApiComplexCompletion | null>(
        `/complexes/${complexId}/best`
    );

    return apiCompletion
        ? mapApiCompletionToCompletion(apiCompletion)
        : undefined;
}

export async function createCompletion(
    complexId: string,
    completion: NewComplexCompletion
): Promise<ComplexCompletion> {
    const apiCompletion = await apiFetch<ApiComplexCompletion>(
        `/complexes/${complexId}/completions`,
        {
            method: "POST",
            body: mapNewCompletionToApi(completion),
        }
    );

    return mapApiCompletionToCompletion(apiCompletion);
}

export async function updateCompletion(
    id: string,
    completion: Partial<NewComplexCompletion>,
    clearDiaryEntry: boolean = false
): Promise<ComplexCompletion> {
    const apiCompletion = await apiFetch<ApiComplexCompletion>(
        `/complexes/completions/${id}`,
        {
            method: "PUT",
            body: mapCompletionUpdateToApi(completion, clearDiaryEntry),
        }
    );

    return mapApiCompletionToCompletion(apiCompletion);
}

export async function deleteCompletion(id: string): Promise<void> {
    await apiFetch(`/complexes/completions/${id}`, { method: "DELETE" });
}

export async function listCompletionsForDiaryEntry(
    entryId: string
): Promise<ComplexCompletion[]> {
    const apiCompletions = await apiFetch<ApiComplexCompletion[]>(
        `/complexes/completions/by-entry/${entryId}`
    );

    return apiCompletions.map(mapApiCompletionToCompletion);
}

// =====================================================================
// Комментарии
// =====================================================================

export async function listComplexComments(
    complexId: string
): Promise<ComplexComment[]> {
    const apiComments = await apiFetch<ApiComplexComment[]>(
        `/complexes/${complexId}/comments`
    );

    return apiComments.map(mapApiCommentToComment);
}

export async function createComplexComment(
    complexId: string,
    text: string
): Promise<ComplexComment> {
    const apiComment = await apiFetch<ApiComplexComment>(
        `/complexes/${complexId}/comments`,
        {
            method: "POST",
            body: { text },
        }
    );

    return mapApiCommentToComment(apiComment);
}

export async function updateComplexComment(
    id: string,
    text: string
): Promise<ComplexComment> {
    const apiComment = await apiFetch<ApiComplexComment>(
        `/complexes/comments/${id}`,
        {
            method: "PUT",
            body: { text },
        }
    );

    return mapApiCommentToComment(apiComment);
}

export async function deleteComplexComment(id: string): Promise<void> {
    await apiFetch(`/complexes/comments/${id}`, { method: "DELETE" });
}
