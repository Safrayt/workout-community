import { useMemo } from "react";

import type { planRun } from "../utils/planRun";
import { buildRunSteps } from "../utils/programRun";

import { useResolvedScheme } from "./useExerciseMaxes";

/** Прохождение с числами под пользователя: «% от максимума» заменяется
 *  до того, как схема попадёт в помощника. */
export function useResolvedPlan(plan: ReturnType<typeof planRun>) {
    const { scheme, isLoading } = useResolvedScheme(
        plan?.isReady ? plan.scheme : undefined
    );
    const steps = useMemo(
        () => (scheme ? buildRunSteps(scheme) : []),
        [scheme]
    );

    return { scheme, steps, isLoading };
}
