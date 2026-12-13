import { generateLocalId } from "../api/mappers/program";
import { getLibraryScheme } from "../api/schemes";
import { getProgramVersion } from "../api/programs";

import type { Program, ProgramScheme } from "../types/program";
import type { WorkoutEntry } from "../types/workoutEntry";
import type { WorkoutEntryPrefill } from "../types/newWorkoutEntry";

import { createDiaryScheme, hasExercises } from "./diaryScheme";

/**
 * «Создать запись с этой схемой»: заготовка новой записи из чужой или своей
 * прежней записи — схема тренировки, название и связи с программой и
 * схемами из раздела «Схемы». Дата, площадка, фотографии, теги, описание
 * и видимость не переносятся: это рассказ о конкретной тренировке.
 *
 * Связи переносим только те, что новая запись сможет сохранить, иначе
 * сервер отклонил бы всю запись:
 *  - программа должна быть опубликована (есть в каталоге); раздел и схема
 *    — существовать в её текущей версии (программу могли обновить с тех
 *    пор), иначе остаётся только программа;
 *  - схема из раздела «Схемы» — быть видна этому пользователю (её могли
 *    удалить или скрыть).
 * Сама схема тренировки копируется целиком, поэтому потеря связи ничего
 * не ломает — пропадает только запись в историю выполнения схемы.
 */
export async function buildCopyPrefill(
    entry: WorkoutEntry,
    catalog: Program[]
): Promise<WorkoutEntryPrefill | null> {
    if (!entry.scheme || !hasExercises(entry.scheme)) {
        return null;
    }

    const prefill: WorkoutEntryPrefill = {
        title: entry.title,
        scheme: copyScheme(entry.scheme),
    };

    const [programLink, librarySchemes] = await Promise.all([
        resolveProgramLink(entry, catalog),
        resolveLibrarySchemes(entry),
    ]);

    Object.assign(prefill, programLink);

    if (librarySchemes.length > 0) {
        prefill.librarySchemes = librarySchemes;
    }

    return prefill;
}

/** Копия схемы с новыми id комплексов: схемы двух записей не должны
 *  делить комплексы. */
function copyScheme(source: ProgramScheme): ProgramScheme {
    return createDiaryScheme(
        source.blocks
            .filter((block) => block.items.length > 0)
            .map((block) => ({
                ...structuredClone(block),
                id: generateLocalId("block"),
            }))
    );
}

async function resolveProgramLink(
    entry: WorkoutEntry,
    catalog: Program[]
): Promise<Partial<WorkoutEntryPrefill>> {
    if (!entry.programId) {
        return {};
    }

    const program = catalog.find((item) => item.id === entry.programId);

    if (!program) {
        return {};
    }

    const link: Partial<WorkoutEntryPrefill> = {
        programId: program.id,
    };

    const hasPart = entry.programSectionId || entry.programSchemeId;

    if (!hasPart) {
        // Запись со старым текстовым разделом и схемой: переносим как есть.
        link.programSection = entry.programSection ?? "";
        link.programScheme = entry.programScheme ?? "";

        return link;
    }

    if (!program.currentVersionId) {
        return link;
    }

    try {
        const version = await getProgramVersion(
            program.id,
            program.currentVersionId
        );

        const section = version.structure.sections.find(
            (item) =>
                !entry.programSectionId || item.id === entry.programSectionId
        );

        const scheme = section?.schemes.find(
            (item) => item.id === entry.programSchemeId
        );

        if (section && (scheme || !entry.programSchemeId)) {
            link.programSectionId = entry.programSectionId ?? "";
            link.programSchemeId = entry.programSchemeId ?? "";
        }
    } catch {
        // Структуру не загрузить — оставляем одну программу.
    }

    return link;
}

async function resolveLibrarySchemes(
    entry: WorkoutEntry
): Promise<{ id: string; name: string }[]> {
    const linked = (entry.librarySchemes ?? []).filter(
        (item): item is { id: string; name: string } => item.id !== undefined
    );

    const checked = await Promise.all(
        linked.map(async (item) => {
            try {
                const scheme = await getLibraryScheme(item.id);

                return { id: item.id, name: scheme.name || item.name };
            } catch {
                return null;
            }
        })
    );

    return checked.filter(
        (item): item is { id: string; name: string } => item !== null
    );
}
