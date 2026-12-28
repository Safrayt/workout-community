import type { CardioMeasure } from "../types/exercise";
import type {
    ProgramBlock,
    ProgramBlockItem,
    ProgramItemTarget,
    ProgramScheme,
    ProgramSetRow,
} from "../types/program";

import { cardioMeasureOfItem } from "./apparatus";
import {
    MAX_CARDIO_REPS,
    MAX_CARDIO_SECONDS,
    MAX_DISTANCE_METERS,
    withTargetExtra,
} from "./cardio";
import { createDiaryScheme } from "./diaryScheme";
import {
    MAX_TARGET_REPS,
    MAX_TARGET_SECONDS,
    getBlockSets,
} from "./programAuto";
import {
    buildRunSteps,
    stepExtra,
    weightOf,
    type RunState,
} from "./programRun";
import { compressRows, expandRows } from "./schemeCircle";
import { hasSetRows } from "./schemeRows";
import { buildSchemeView, type SchemeViewGroup } from "./schemeView";

/**
 * Схема того, что человек сделал, пройдя тренировку с помощником:
 * упражнения и порядок — из пройденной схемы, повторения, время и вес —
 * отмеченные, отдых — по плану. Помощник предлагает запись только после
 * последнего подхода, поэтому выполнены все подходы.
 */

type ActualRun = Pick<
    RunState,
    | "results"
    | "repsResults"
    | "togetherReps"
    | "weights"
    | "togetherWeights"
    | "extras"
>;

function clamp(value: number, max: number): number {
    return Math.min(max, Math.max(0, Math.round(value)));
}

/** Отметка «на каждую сторону» переносится из плана в запись. */
function keepSides(
    planned: ProgramItemTarget | undefined,
    target: ProgramItemTarget
): ProgramItemTarget {
    return planned?.perSide ? { ...target, perSide: true } : target;
}

function actualTarget(
    planned: ProgramItemTarget | undefined,
    result: number,
    reps: number,
    cardio: CardioMeasure | undefined,
    extra: number
): ProgramItemTarget {
    const kind = planned?.kind ?? "reps";
    const countedReps = clamp(reps, MAX_TARGET_REPS);

    if (cardio) {
        const max =
            kind === "distance"
                ? MAX_DISTANCE_METERS
                : kind === "seconds"
                  ? MAX_CARDIO_SECONDS
                  : MAX_CARDIO_REPS;

        return withTargetExtra(
            { kind, value: clamp(result, max) },
            cardio,
            extra
        );
    }

    // «% от максимума», для которого максимума не было: в запись идёт
    // сделанное.
    if (kind === "percent_max") {
        return planned?.unit === "seconds"
            ? { kind: "seconds", value: clamp(result, MAX_TARGET_SECONDS) }
            : { kind: "max", value: clamp(result, MAX_TARGET_REPS) };
    }

    if (kind === "reps" || kind === "max") {
        return keepSides(planned, {
            kind,
            value: clamp(result, MAX_TARGET_REPS),
        });
    }

    // У AMRAP и EMOM время задано таймером, отмечаются только повторения.
    if (kind === "amrap" || kind === "emom") {
        return {
            kind,
            value: planned?.value,
            withReps: true,
            reps: countedReps,
        };
    }

    return keepSides(planned, {
        kind,
        value: clamp(result, MAX_TARGET_SECONDS),
        ...(planned?.withReps ? { withReps: true, reps: countedReps } : {}),
    });
}

function withWeight(set: ProgramSetRow, weight: number): ProgramSetRow {
    return {
        ...set,
        weightKind: weight > 0 ? "added" : weight < 0 ? "assist" : undefined,
        weightKg: weight ? Math.abs(weight) : undefined,
    };
}

/** Подходы упражнения по плану — по одному. */
function plannedSets(rows: ProgramSetRow[]): ProgramSetRow[] {
    const sets = expandRows(rows);
    const last = sets[sets.length - 1];

    // Пауза самого последнего подхода может быть не задана: вместо неё
    // пауза перед следующим упражнением. Подставляем обычную, чтобы
    // одинаковые подходы остались одной строкой.
    if (last && last.rest === undefined && last.target?.kind !== "emom") {
        sets[sets.length - 1] = { ...last, rest: sets[sets.length - 2]?.rest };
    }

    return sets;
}

function actualBlock(
    block: ProgramBlock,
    view: SchemeViewGroup[],
    actual: ProgramSetRow[][]
): ProgramBlock {
    const items: ProgramBlockItem[] = [];

    view.forEach((group) => {
        group.exercises.forEach((exercise, position) => {
            const isLast = position === group.exercises.length - 1;
            const { target, rounds, groupWithPrevious, restAfter, ...item } =
                exercise.item;
            void target;
            void rounds;
            void groupWithPrevious;

            const isEmom = actual[exercise.index].every(
                (set) => set.target?.kind === "emom"
            );
            const transition = restAfter ?? exercise.transitionRest;

            items.push({
                ...item,
                groupWithPrevious: position > 0 || undefined,
                restAfter: isLast && isEmom ? transition ?? 0 : transition,
                rows: compressRows(
                    actual[exercise.index].map((set) =>
                        set.rest === undefined &&
                        !isEmom &&
                        transition === undefined
                            ? { ...set, rest: 0 }
                            : set
                    )
                ),
            } as ProgramBlockItem);
        });
    });

    const isTogether = view.some(
        (group) =>
            group.together.length === 1 &&
            group.together[0].length === group.exercises.length
    );

    return {
        id: block.id,
        title: block.title,
        note: block.note,
        emomTogether: isTogether || undefined,
        items,
    };
}

export function buildActualScheme(
    scheme: ProgramScheme,
    run: ActualRun
): ProgramScheme {
    const steps = buildRunSteps(scheme);
    const blocks = scheme.blocks.filter((block) => block.items.length > 0);
    const views = buildSchemeView({ ...scheme, blocks });

    // Блок → упражнение → подходы по плану и сделанные.
    const planned = blocks.map((block, blockIndex) => {
        const exercises = views[blockIndex].flatMap((group) => group.exercises);

        return block.items.map((item, index) =>
            plannedSets(
                hasSetRows(block)
                    ? item.rows ?? []
                    : exercises.find((entry) => entry.index === index)?.rows ?? []
            )
        );
    });
    const actual = blocks.map((block) =>
        block.items.map((): ProgramSetRow[] => [])
    );

    steps.forEach((step) => {
        const setStart = getBlockSets(blocks[step.blockIndex])
            .slice(0, step.setNumber - 1)
            .reduce((sum, set) => sum + set.length, 0);
        const result = run.results[step.index] ?? step.targetValue;
        const entries = step.together
            ? step.together.map((entry) => ({
                  groupKey: entry.groupKey,
                  reps:
                      run.togetherReps?.[step.index]?.[entry.groupKey] ??
                      entry.reps,
              }))
            : [
                  {
                      groupKey: step.groupKey,
                      reps: run.repsResults[step.index] ?? step.targetReps,
                  },
              ];

        entries.forEach(({ groupKey, reps }) => {
            const index = setStart + Number(groupKey.split(":")[2]);
            const done = actual[step.blockIndex][index];
            const plan = planned[step.blockIndex][index][done.length];

            done.push(
                withWeight(
                    {
                        count: 1,
                        rest: plan?.rest,
                        target: actualTarget(
                            plan?.target,
                            result,
                            reps,
                            cardioMeasureOfItem(step.item),
                            stepExtra(step, run.extras)
                        ),
                    },
                    weightOf(run, steps, step.index, groupKey)
                )
            );
        });
    });

    return createDiaryScheme(
        blocks.map((block, blockIndex) =>
            actualBlock(block, views[blockIndex], actual[blockIndex])
        )
    );
}
