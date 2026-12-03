import { useEffect, useState } from "react";

import { getLibraryScheme } from "../api/schemes";
import type { LibraryScheme } from "../types/libraryScheme";

type LoadResult = { id: string; scheme?: LibraryScheme };

export type LibrarySchemeState =
    | { status: "loading" }
    | { status: "missing" }
    | { status: "ready"; scheme: LibraryScheme };

/**
 * Загружает схему из раздела «Схемы» для страниц подготовки и
 * прохождения. Результат помнит, для какого id он получен: пока он не
 * совпадает с адресом, показывается загрузка, а не прежняя схема.
 */
export function useLibraryScheme(id: string | undefined): LibrarySchemeState {
    const [result, setResult] = useState<LoadResult | undefined>(undefined);

    useEffect(() => {
        if (!id) return;

        let cancelled = false;

        getLibraryScheme(id)
            .then((scheme) => {
                if (!cancelled) setResult({ id, scheme });
            })
            .catch((error: unknown) => {
                console.error("Не удалось загрузить схему:", error);
                if (!cancelled) setResult({ id });
            });

        return () => {
            cancelled = true;
        };
    }, [id]);

    if (!id) return { status: "missing" };
    if (result?.id !== id) return { status: "loading" };
    if (!result.scheme) return { status: "missing" };

    return { status: "ready", scheme: result.scheme };
}

/** Идентификаторы прохождения схемы из раздела «Схемы»: по ним в
 *  браузере хранятся настройка под себя и незавершённое прохождение. */
export function libraryRunIds(schemeId: string) {
    return {
        programId: "library-scheme",
        versionId: "current",
        schemeId,
    };
}
