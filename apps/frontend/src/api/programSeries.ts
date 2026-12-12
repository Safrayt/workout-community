import { apiFetch } from "./client";
import { dataUrlToFile, isDataUrl } from "./imageUpload";
import { mapApiProgramToProgram, type ApiProgram } from "./mappers/program";
import { resolveMediaUrl } from "./media";

import type { Program } from "../types/program";
import type { NewProgramSeries, ProgramSeries } from "../types/programSeries";

type ApiProgramSeries = {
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
    program_ids: number[];
    programs_count: number;
};

function mapApiSeries(api: ApiProgramSeries): ProgramSeries {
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
        programIds: api.program_ids.map(String),
        programsCount: api.programs_count,
    };
}

export async function listProgramSeries(): Promise<ProgramSeries[]> {
    const series = await apiFetch<ApiProgramSeries[]>("/program-series/");

    return series.map(mapApiSeries);
}

export async function getProgramSeries(id: string): Promise<ProgramSeries> {
    return mapApiSeries(
        await apiFetch<ApiProgramSeries>(`/program-series/${id}`)
    );
}

export async function listSeriesPrograms(id: string): Promise<Program[]> {
    const programs = await apiFetch<ApiProgram[]>(
        `/program-series/${id}/programs`
    );

    return programs.map(mapApiProgramToProgram);
}

/** Создаёт (без id) или сохраняет серию. Обложка отправляется отдельно. */
export async function saveProgramSeries(
    series: NewProgramSeries,
    id?: string
): Promise<ProgramSeries> {
    return mapApiSeries(
        await apiFetch<ApiProgramSeries>(
            id ? `/program-series/${id}` : "/program-series/",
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
                    program_ids: series.programIds.map(Number),
                },
            }
        )
    );
}

/**
 * Приводит обложку на сервере к выбранной в форме: новую (data URL)
 * загружает, убранную удаляет, прежнюю не трогает.
 */
export async function syncProgramSeriesCover(
    id: string,
    coverUrl: string,
    hadCover: boolean
): Promise<void> {
    if (isDataUrl(coverUrl)) {
        const formData = new FormData();

        formData.append("file", dataUrlToFile(coverUrl, "cover.jpg"));

        await apiFetch(`/program-series/${id}/cover`, {
            method: "POST",
            body: formData,
        });
    } else if (!coverUrl && hadCover) {
        await apiFetch(`/program-series/${id}/cover`, { method: "DELETE" });
    }
}

export async function deleteProgramSeries(id: string): Promise<void> {
    await apiFetch<void>(`/program-series/${id}`, { method: "DELETE" });
}
