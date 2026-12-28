import { formatDistance } from "./cardio";
import type {
    ProgramBlock,
    ProgramBlockItem,
    ProgramItemTarget,
    ProgramScheme,
    ProgramSetRow,
} from "../types/program";

import { getBlockSets, isEmomTogetherSet } from "./programAuto";
import { buildRunSteps } from "./programRun";
import { formatPercentMax } from "./percentLabel";
import { formatRowWeight } from "./schemeRows";
import { pluralizeRu } from "./pluralize";
import { hasSetRows } from "./schemeRows";

/**
 * Как показывать автоматическую схему: по каждому упражнению — строки
 * подходов с весом и отдыхом.
 *
 * У блока нового формата строки берутся как есть. У старого они
 * строятся по тем же шагам, что проходит помощник с таймерами
 * (buildRunSteps), поэтому паузы на странице совпадают с помощником.
 * Сохранённые данные при этом не меняются.
 */

export type SchemeViewExercise = {
    item: ProgramBlockItem;

    /** Номер упражнения в блоке (с 0). */
    index: number;

    rows: ProgramSetRow[];

    /** Пауза перед следующим упражнением — у последнего упражнения
     *  группы; нет у последнего в тренировке. */
    transitionRest?: number;
};

export type SchemeViewGroup = {
    /** «Суперсет», «Круг» — только у групп из нескольких упражнений. */
    title?: string;
    hint?: string;

    exercises: SchemeViewExercise[];

    /** EMOM «все вместе»: номера упражнений, которые делаются в одном
     *  интервале, — по списку на каждый такой набор. */
    together: number[][];
};

type RoundEntry = {
    target?: ProgramItemTarget;
    rest?: number;

    /** Последний подход упражнения (группы): пауза после него — это
     *  пауза перед следующим упражнением, в строки она не входит. */
    isTransition: boolean;
};

function sameTarget(a?: ProgramItemTarget, b?: ProgramItemTarget): boolean {
    return (
        a?.kind === b?.kind &&
        a?.value === b?.value &&
        a?.withReps === b?.withReps &&
        a?.reps === b?.reps &&
        a?.percent === b?.percent
    );
}

/** Подряд идущие одинаковые подходы — в одну строку. */
function compressRounds(entries: RoundEntry[]): ProgramSetRow[] {
    const rows: ProgramSetRow[] = [];

    entries.forEach((entry) => {
        const last = rows[rows.length - 1];

        if (
            last &&
            sameTarget(last.target, entry.target) &&
            // Пауза перед следующим упражнением показывается отдельно и не
            // повод выносить подход в отдельную строку.
            (entry.isTransition || last.rest === entry.rest)
        ) {
            last.count += 1;
            return;
        }

        rows.push({
            count: 1,
            target: entry.target,
            rest: entry.isTransition ? undefined : entry.rest,
        });
    });

    return rows;
}

type LegacyExercise = {
    rows: ProgramSetRow[];
    transitionRest?: number;
};

/** Как идут группы старого блока: «по кругу» все сеты образуют один круг. */
function legacyGroupSizes(block: ProgramBlock): number[] {
    const sets = getBlockSets(block);

    return isLegacyCircle(block)
        ? [block.items.length]
        : sets.map((set) => set.length);
}

/** Старый порядок «по кругу», где круг действительно есть. */
function isLegacyCircle(block: ProgramBlock): boolean {
    const sets = getBlockSets(block);

    return (
        block.order === "interleaved" &&
        sets.length > 1 &&
        ((block.rounds ?? 1) > 1 || sets.some((set) => set.length > 1))
    );
}

/** Строки подходов упражнений старого формата: блок → упражнения. */
function buildLegacyRows(scheme: ProgramScheme): Map<ProgramBlock, LegacyExercise[]> {
    // buildRunSteps пропускает пустые блоки и нумерует только остальные.
    const blocks = scheme.blocks.filter((block) => block.items.length > 0);
    const rounds = blocks.map((block) =>
        block.items.map((): RoundEntry[] => [])
    );
    const steps = buildRunSteps(scheme);

    // Последние упражнения групп: после их последнего подхода — переход.
    const groupEnds = blocks.map((block) => {
        let end = -1;

        return new Set(legacyGroupSizes(block).map((size) => (end += size)));
    });

    // Номер последнего шага, в котором встречается каждое упражнение.
    const lastStep = new Map<string, number>();

    const entriesOf = (stepNumber: number) => {
        const step = steps[stepNumber];
        const setStart = getBlockSets(blocks[step.blockIndex])
            .slice(0, step.setNumber - 1)
            .reduce((sum, set) => sum + set.length, 0);

        return step.together
            ? step.together.map((entry, entryIndex) => ({
                  item: entry.item,
                  index: setStart + entryIndex,
                  // Интервал общий — паузу показываем один раз, у
                  // последнего упражнения.
                  showsRest: entryIndex === step.together!.length - 1,
              }))
            : [
                  {
                      item: step.item,
                      index: setStart + Number(step.groupKey.split(":")[2]),
                      showsRest: true,
                  },
              ];
    };

    steps.forEach((step, stepNumber) => {
        entriesOf(stepNumber).forEach(({ index }) => {
            lastStep.set(`${step.blockIndex}:${index}`, stepNumber);
        });
    });

    const transitions = blocks.map((): (number | undefined)[] => []);

    steps.forEach((step, stepNumber) => {
        entriesOf(stepNumber).forEach(({ item, index, showsRest }) => {
            const rest = showsRest ? step.restAfter ?? undefined : undefined;
            const isTransition =
                groupEnds[step.blockIndex].has(index) &&
                lastStep.get(`${step.blockIndex}:${index}`) === stepNumber;

            if (isTransition) {
                transitions[step.blockIndex][index] = rest;
            }

            rounds[step.blockIndex][index].push({
                target: item.target,
                rest,
                isTransition,
            });
        });
    });

    return new Map(
        blocks.map((block, blockIndex) => [
            block,
            rounds[blockIndex].map((entries, index) => ({
                rows: compressRounds(entries),
                transitionRest: transitions[blockIndex][index],
            })),
        ])
    );
}

/**
 * Новый формат: у последнего упражнения группы пауза перед следующим —
 * restAfter, а если он не задан — пауза последней строки. Строка из
 * одного подхода в самом конце свою паузу не показывает.
 */
function applyTransition(
    exercise: SchemeViewExercise,
    isLastInWorkout: boolean
): SchemeViewExercise {
    const last = exercise.rows[exercise.rows.length - 1];

    if (!last) {
        return exercise;
    }

    return {
        ...exercise,
        rows:
            last.count === 1
                ? [...exercise.rows.slice(0, -1), { ...last, rest: undefined }]
                : exercise.rows,
        transitionRest: isLastInWorkout
            ? undefined
            : exercise.item.restAfter ?? last.rest,
    };
}

function describeGroup(
    exercises: SchemeViewExercise[],
    together: number[][]
): SchemeViewGroup {
    if (exercises.length < 2) {
        return { exercises, together };
    }

    const total = (exercises[0]?.rows ?? []).reduce(
        (sum, row) => sum + row.count,
        0
    );

    // Вся группа — один интервал.
    if (together.length === 1 && together[0].length === exercises.length) {
        return {
            title: "EMOM вместе",
            hint: `${total} ${pluralizeRu(total, ["интервал", "интервала", "интервалов"])} · все упражнения делаются в одном интервале`,
            exercises,
            together,
        };
    }

    // Старые схемы «по кругу»: вместе может делаться только часть круга.
    const togetherNotes = together.map(
        (indexes) =>
            ` · упражнения ${indexes.map((index) => index + 1).join(", ")} — вместе в одном интервале`
    );

    return {
        title: exercises.length === 2 ? "Суперсет" : "Круг",
        hint:
            `${total} ${pluralizeRu(total, ["круг", "круга", "кругов"])} · чередуйте по одному подходу` +
            togetherNotes.join(""),
        exercises,
        together,
    };
}

/** Группы упражнений каждого блока схемы — в порядке блоков. */
export function buildSchemeView(scheme: ProgramScheme): SchemeViewGroup[][] {
    const legacyRows = buildLegacyRows(scheme);
    const lastBlock = [...scheme.blocks]
        .reverse()
        .find((block) => block.items.length > 0);

    return scheme.blocks.map((block) => {
        const isNew = hasSetRows(block);
        const exercises: SchemeViewExercise[] = block.items.map(
            (item, index) => ({
                item,
                index,
                ...(isNew
                    ? { rows: item.rows ?? [] }
                    : legacyRows.get(block)?.[index] ?? { rows: [] }),
            })
        );

        let start = 0;

        const sets = getBlockSets(block).map((set) => {
            let members = exercises.slice(start, start + set.length);
            start += set.length;

            if (isNew) {
                const end = members.length - 1;
                members = members.map((member, index) =>
                    index === end
                        ? applyTransition(
                              member,
                              block === lastBlock && start === exercises.length
                          )
                        : member
                );
            }

            const isTogether = isNew
                ? block.emomTogether === true &&
                  members.length > 1 &&
                  members.every((member) =>
                      member.rows.every((row) => row.target?.kind === "emom")
                  )
                : isEmomTogetherSet(block, set);

            return {
                members,
                together: isTogether ? [members.map((member) => member.index)] : [],
            };
        });

        if (!isNew && isLegacyCircle(block)) {
            return [
                describeGroup(
                    exercises,
                    sets.flatMap((set) => set.together)
                ),
            ];
        }

        return sets.map((set) => describeGroup(set.members, set.together));
    });
}

// --- Подписи -----------------------------------------------------------

/** 90 → «1:30». */
export function formatRestClock(seconds: number): string {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

const REPS_FORMS: [string, string, string] = [
    "повторение",
    "повторения",
    "повторений",
];

/** «2 подхода × 6 повторений», «1 подход на максимум». isRecord — это
 *  результат из дневника: показываются и сделанные повторения. */
export function formatRowSummary(row: ProgramSetRow, isRecord = false): string {
    if (row.target?.perSide) {
        const plain = formatRowSummary(
            { ...row, target: { ...row.target, perSide: undefined } },
            isRecord
        );

        return `${plain} на каждую сторону`;
    }

    const { count, target } = row;
    const isEmom = target?.kind === "emom";
    const sets = `${count} ${pluralizeRu(
        count,
        isEmom
            ? ["интервал", "интервала", "интервалов"]
            : ["подход", "подхода", "подходов"]
    )}`;

    if (isRecord ? target?.value === undefined : !target?.value) {
        return sets;
    }

    const { kind } = target!;
    const value = target!.value!;
    // Сделанные за время повторения — только в записи результата: в
    // программе это лишь ориентир.
    const done =
        isRecord && target!.reps !== undefined
            ? ` — ${target!.reps} ${pluralizeRu(target!.reps, REPS_FORMS)}`
            : "";

    if (kind === "max") {
        return isRecord
            ? `${sets} на максимум: ${value} ${pluralizeRu(value, REPS_FORMS)}`
            : `${sets} на максимум`;
    }

    if (kind === "percent_max") {
        return `${sets}: ${formatPercentMax(value)}`;
    }

    if (kind === "amrap" || kind === "emom") {
        return `${sets} × ${kind.toUpperCase()} ${formatRestClock(value)}${done}`;
    }

    if (kind === "distance") {
        const time = target!.duration
            ? ` за ${formatRestClock(target!.duration)}`
            : "";

        return `${sets} × ${formatDistance(value)}${time}`;
    }

    const extra = target!.distance
        ? `, ${formatDistance(target!.distance)}`
        : target!.duration
          ? ` за ${formatRestClock(target!.duration)}`
          : "";

    // Длинное время — «30:00», а не «1800 секунд».
    if (kind === "seconds" && value >= 60) {
        return `${sets} × ${formatRestClock(value)}${done}${extra}`;
    }

    const unit: [string, string, string] =
        kind === "reps" ? REPS_FORMS : ["секунда", "секунды", "секунд"];

    const source =
        target!.percent !== undefined
            ? ` (${formatPercentMax(target!.percent)})`
            : "";

    return `${sets} × ${value} ${pluralizeRu(value, unit)}${done}${extra}${source}`;
}

export { formatRowWeight };

export function formatRowRest(row: ProgramSetRow): string {
    if (row.rest === undefined) {
        return "";
    }

    return row.rest === 0 ? "без отдыха" : `отдых ${formatRestClock(row.rest)}`;
}

export function formatTransitionRest(seconds: number): string {
    return seconds === 0
        ? "К следующему упражнению — без отдыха"
        : `Отдых перед следующим упражнением — ${formatRestClock(seconds)}`;
}
