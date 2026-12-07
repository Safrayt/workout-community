import { apiFetch, buildQuery } from "./client";
import {
    mapApiSchemeToScheme,
    mapSchemeToApi,
    type ApiProgramScheme,
} from "./mappers/program";

import type {
    LibraryScheme,
    LibrarySchemeUse,
    NewLibraryScheme,
    SchemeAuthorship,
    SchemeCategory,
    SchemeSort,
} from "../types/libraryScheme";

export type ApiLibraryScheme = {
    id: number;
    author_id: number;
    author_nickname: string;
    author_avatar_url: string | null;
    name: string;
    description: string | null;
    is_public: boolean;
    scheme: ApiProgramScheme;
    created_at: string;
    updated_at: string;
    favorites_count: number;
    uses_count: number;
    is_favorited_by_viewer: boolean;
};

type ApiLibrarySchemeUse = {
    entry_id: number;
    user_id: number;
    user_nickname: string;
    user_avatar_url: string | null;
    date: string;
    created_at: string;
};

export function mapApiLibraryScheme(api: ApiLibraryScheme): LibraryScheme {
    const id = String(api.id);

    return {
        id,
        authorId: String(api.author_id),
        authorNickname: api.author_nickname,
        authorAvatarUrl: api.author_avatar_url ?? undefined,
        name: api.name,
        description: api.description ?? undefined,
        isPublic: api.is_public,
        // Описание схемы — Markdown, его показывает страница схемы. Внутри
        // самой схемы его нет, чтобы оно не дублировалось в содержимом
        // схемы, на экранах подготовки и прохождения.
        scheme: { ...mapApiSchemeToScheme(api.scheme, id), description: undefined },
        createdAt: api.created_at,
        updatedAt: api.updated_at,
        favoritesCount: api.favorites_count,
        usesCount: api.uses_count,
        isFavorite: api.is_favorited_by_viewer,
    };
}

function mapNewSchemeToApi(scheme: Partial<NewLibraryScheme>) {
    return {
        name: scheme.name,
        description: scheme.description,
        is_public: scheme.isPublic,
        scheme: scheme.scheme ? mapSchemeToApi(scheme.scheme) : undefined,
    };
}

export type SchemeListParams = {
    category: SchemeCategory;
    /** Только для категории «personal». */
    authorship?: SchemeAuthorship;
    sort: SchemeSort;
    favoritesOnly: boolean;
};

export async function listSchemes(
    params: SchemeListParams
): Promise<LibraryScheme[]> {
    const apiSchemes = await apiFetch<ApiLibraryScheme[]>(
        `/schemes/${buildQuery({
            category: params.category,
            authorship: params.authorship,
            sort: params.sort,
            favorites: params.favoritesOnly ? true : undefined,
        })}`
    );

    return apiSchemes.map(mapApiLibraryScheme);
}

/** Избранные схемы текущего пользователя — для выбора в записи дневника. */
export async function listFavoriteSchemes(): Promise<LibraryScheme[]> {
    const apiSchemes = await apiFetch<ApiLibraryScheme[]>(
        "/schemes/favorites/mine"
    );

    return apiSchemes.map(mapApiLibraryScheme);
}

export async function getLibraryScheme(id: string): Promise<LibraryScheme> {
    return mapApiLibraryScheme(
        await apiFetch<ApiLibraryScheme>(`/schemes/${id}`)
    );
}

export async function createLibraryScheme(
    scheme: NewLibraryScheme
): Promise<LibraryScheme> {
    return mapApiLibraryScheme(
        await apiFetch<ApiLibraryScheme>("/schemes/", {
            method: "POST",
            body: mapNewSchemeToApi(scheme),
        })
    );
}

export async function updateLibraryScheme(
    id: string,
    scheme: NewLibraryScheme
): Promise<LibraryScheme> {
    return mapApiLibraryScheme(
        await apiFetch<ApiLibraryScheme>(`/schemes/${id}`, {
            method: "PUT",
            body: mapNewSchemeToApi(scheme),
        })
    );
}

export async function deleteLibraryScheme(id: string): Promise<void> {
    await apiFetch<void>(`/schemes/${id}`, { method: "DELETE" });
}

export async function addSchemeFavorite(id: string): Promise<void> {
    await apiFetch<void>(`/schemes/${id}/favorite`, { method: "POST" });
}

export async function removeSchemeFavorite(id: string): Promise<void> {
    await apiFetch<void>(`/schemes/${id}/favorite`, { method: "DELETE" });
}

export async function listSchemeUses(
    id: string
): Promise<LibrarySchemeUse[]> {
    const uses = await apiFetch<ApiLibrarySchemeUse[]>(`/schemes/${id}/uses`);

    return uses.map((use) => ({
        entryId: String(use.entry_id),
        userId: String(use.user_id),
        userNickname: use.user_nickname,
        userAvatarUrl: use.user_avatar_url ?? undefined,
        date: use.date,
        createdAt: use.created_at,
    }));
}

/**
 * Загружает картинку для описания схемы и возвращает её адрес, который
 * редактор вставит в текст (как uploadProgramImage у программ).
 * Загружать может только автор уже созданной схемы.
 */
export async function uploadSchemeImage(
    schemeId: string,
    file: File
): Promise<string> {
    const formData = new FormData();

    formData.append("file", file);

    const response = await apiFetch<{ url: string }>(
        `/schemes/${schemeId}/images`,
        { method: "POST", body: formData }
    );

    return response.url;
}
