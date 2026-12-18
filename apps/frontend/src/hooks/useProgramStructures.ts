import { getProgramVersion } from "../api/programs";
import type { Program, ProgramStructure } from "../types/program";

import { useAsyncResource } from "./useAsyncResource";

/**
 * Структуры актуальных версий программ — по id программы. Нужны, чтобы
 * сопоставить тренировки со схемами программы. Версия, которую не
 * удалось загрузить (или программы без опубликованной версии), в
 * результат не попадает: страница показывает такую программу без схем.
 */
export function useProgramStructures(programs: Program[]) {
    const key = programs
        .map((program) => `${program.id}:${program.currentVersionId ?? ""}`)
        .join(",");

    return useAsyncResource(`program-structures:${key}`, async () => {
        const entries = await Promise.all(
            programs.map(async (program) => {
                if (!program.currentVersionId) {
                    return undefined;
                }

                try {
                    const version = await getProgramVersion(
                        program.id,
                        program.currentVersionId
                    );

                    return [program.id, version.structure] as const;
                } catch {
                    return undefined;
                }
            })
        );

        return new Map<string, ProgramStructure>(
            entries.filter((entry) => entry !== undefined)
        );
    });
}
