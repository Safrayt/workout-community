import type { ProgramScheme } from "./program";

/**
 * Схема из раздела «Схемы» — отдельная тренировочная схема, не входящая
 * в программу (зеркалит app/models_scheme.py). Сама схема — та же
 * автоматическая схема, что у программ: по ней проходят тренировку с
 * помощником.
 */
export type LibraryScheme = {
    id: string;

    authorId: string;
    authorNickname: string;
    authorAvatarUrl?: string;

    name: string;
    description?: string;

    /** Публичные («официальные») схемы видны всем, в том числе гостям;
     *  делает схему публичной только администратор. Остальные схемы
     *  личные: их видят вошедшие пользователи. */
    isPublic: boolean;

    /** id схемы совпадает с id записи, название и описание — те же. */
    scheme: ProgramScheme;

    createdAt: string;
    updatedAt: string;

    /** Сколько человек добавили схему в избранное. */
    favoritesCount: number;

    /** В скольких записях дневников использована схема. */
    usesCount: number;

    /** Схема в избранном у текущего пользователя. */
    isFavorite: boolean;
};

/** Одно использование схемы — запись дневника, к которой она привязана. */
export type LibrarySchemeUse = {
    entryId: string;
    userId: string;
    userNickname: string;
    userAvatarUrl?: string;
    date: string;
    createdAt: string;
};

export type NewLibraryScheme = {
    name: string;
    description: string;
    isPublic: boolean;
    scheme: ProgramScheme;
};

/** Фильтр «Категория» каталога. */
export type SchemeCategory = "all" | "public" | "mine" | "others" | "personal";

/** Фильтр «Авторство» личных схем. */
export type SchemeAuthorship = "mine" | "others";

/** Фильтр «Сортировка» каталога. */
export type SchemeSort = "newest" | "popularity";
