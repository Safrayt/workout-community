import { apiFetch } from "./client";
import { resolveMediaUrl } from "./media";
import { mapApiLibraryScheme, type ApiLibraryScheme } from "./schemes";

import type { LibraryScheme } from "../types/libraryScheme";
import type { NewSchemeSeries, SchemeSeries } from "../types/schemeSeries";
import { dataUrlToFile, isDataUrl } from "./imageUpload";

type ApiSchemeSeries = {
    id: number;
    name: string;
    summary: string | null;
    description: string | null;
    cover_url: string | null;
    label: string | null;
    level: string | null;
    duration: string | null;
    is_ordered: boolean;
    position: number;
    scheme_ids: number[];
    schemes_count: number;
};

function mapApiSeries(api: ApiSchemeSeries): SchemeSeries {
    return {
        id: String(api.id),
        name: api.name,
        summary: api.summary ?? undefined,
        description: api.description ?? undefined,
        coverUrl: resolveMediaUrl(api.cover_url),
        label: api.label ?? undefined,
        level: api.level ?? undefined,
        duration: api.duration ?? undefined,
        isOrdered: api.is_ordered,
        position: api.position,
        schemeIds: api.scheme_ids.map(String),
        schemesCount: api.schemes_count,
    };
}

export async function listSchemeSeries(): Promise<SchemeSeries[]> {
    const series = await apiFetch<ApiSchemeSeries[]>("/scheme-series/");

    return series.map(mapApiSeries);
}

export async function getSchemeSeries(id: string): Promise<SchemeSeries> {
    return mapApiSeries(
        await apiFetch<ApiSchemeSeries>(`/scheme-series/${id}`)
    );
}

export async function listSeriesSchemes(id: string): Promise<LibraryScheme[]> {
    const schemes = await apiFetch<ApiLibraryScheme[]>(
        `/scheme-series/${id}/schemes`
    );

    return schemes.map(mapApiLibraryScheme);
}

/** Создаёт (без id) или сохраняет серию. Обложка отправляется отдельно. */
export async function saveSchemeSeries(
    series: NewSchemeSeries,
    id?: string
): Promise<SchemeSeries> {
    return mapApiSeries(
        await apiFetch<ApiSchemeSeries>(
            id ? `/scheme-series/${id}` : "/scheme-series/",
            {
                method: id ? "PUT" : "POST",
                body: {
                    name: series.name,
                    summary: series.summary,
                    description: series.description,
                    label: series.label,
                    level: series.level,
                    duration: series.duration,
                    is_ordered: series.isOrdered,
                    position: series.position,
                    scheme_ids: series.schemeIds.map(Number),
                },
            }
        )
    );
}

/**
 * Приводит обложку на сервере к выбранной в форме: новую (data URL)
 * загружает, убранную удаляет, прежнюю не трогает.
 */
export async function syncSeriesCover(
    id: string,
    coverUrl: string,
    hadCover: boolean
): Promise<void> {
    if (isDataUrl(coverUrl)) {
        const formData = new FormData();

        formData.append("file", dataUrlToFile(coverUrl, "cover.jpg"));

        await apiFetch(`/scheme-series/${id}/cover`, {
            method: "POST",
            body: formData,
        });
    } else if (!coverUrl && hadCover) {
        await apiFetch(`/scheme-series/${id}/cover`, { method: "DELETE" });
    }
}

export async function deleteSchemeSeries(id: string): Promise<void> {
    await apiFetch<void>(`/scheme-series/${id}`, { method: "DELETE" });
}
