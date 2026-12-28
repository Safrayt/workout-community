import type { ProgramScheme } from "../types/program";

import { cardioMeasureOfItem, isStretchingItem } from "./apparatus";
import { buildRunSteps } from "./programRun";

export type SchemeVolume = {
    /** Повторения по плану за всю схему. Статика (секунды) не входит —
     *  как и в тренировочном объёме профиля. */
    reps: number;

    /** Сколько подходов (интервалов) в схеме. */
    sets: number;

    /** Объём приблизительный: в схеме есть «максимум», AMRAP или EMOM —
     *  там повторения оценены автором, а не заданы точно. */
    isApproximate: boolean;

    /** В схеме есть «% от максимума»: их повторения зависят от того, кто
     *  смотрит схему, и в объём не входят. */
    hasPercentMax: boolean;
};

/**
 * Общий объём схемы в повторениях по её плану: все подходы всех
 * комплексов с учётом кругов, суперсетов и строк подходов. Считается
 * по тем же шагам, по которым схему проходят с помощником
 * (utils/programRun), поэтому число совпадает с тем, что человек
 * выполнит.
 */
export function getSchemeVolume(scheme: ProgramScheme): SchemeVolume {
    const result: SchemeVolume = {
        reps: 0,
        sets: 0,
        isApproximate: false,
        hasPercentMax: false,
    };

    for (const step of buildRunSteps(scheme)) {
        result.sets += 1;

        // Кардио (и прыжки на скакалке) и растяжка в повторения не входят.
        if (cardioMeasureOfItem(step.item) || isStretchingItem(step.item)) {
            continue;
        }

        if (step.together) {
            // EMOM «все вместе»: за один интервал — повторения каждого
            // упражнения сета.
            result.reps += step.together.reduce(
                (sum, entry) => sum + entry.reps,
                0
            );
            result.isApproximate = true;
            continue;
        }

        // «На каждую сторону»: в объём идут обе.
        const sides = step.item.target?.perSide ? 2 : 1;

        switch (step.targetKind) {
            case "reps":
                result.reps += step.targetValue * sides;
                break;
            case "max":
                result.reps += step.targetValue * sides;
                result.isApproximate = true;
                break;
            case "amrap":
            case "emom":
                result.reps += step.targetReps * sides;
                result.isApproximate = true;
                break;
            case "seconds":
                if (step.trackReps) {
                    result.reps += step.targetReps * sides;
                    result.isApproximate = true;
                }
                break;
            case "percent_max":
                result.hasPercentMax = true;
                break;
        }
    }

    return result;
}
