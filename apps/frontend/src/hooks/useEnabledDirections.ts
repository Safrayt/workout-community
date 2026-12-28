import { useAuth } from "../context/CurrentUserContext";

import type { ExerciseDirection } from "../types/exercise";

/**
 * Какие направления упражнений предлагать посетителю при выборе. Калистеника —
 * всегда; гостю только он.
 */
export function useEnabledDirections(): ExerciseDirection[] {
    const { user } = useAuth();
    const enabled: ExerciseDirection[] = ["workout"];

    if (user?.showExpanders) {
        enabled.push("expanders");
    }

    if (user?.showFreeWeights) {
        enabled.push("free_weights");
    }

    if (user?.showMachines) {
        enabled.push("machines");
    }

    if (user?.showCardio) {
        enabled.push("cardio");
    }

    if (user?.showStretching) {
        enabled.push("stretching");
    }

    return enabled;
}
