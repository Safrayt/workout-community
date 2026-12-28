import { getCardioMeasure, isStretching } from "./apparatus";
import { defaultCardioKind } from "./cardio";
import type {
    ProgramBlock,
    ProgramBlockItem,
    ProgramItemTarget,
    ProgramScheme,
    ProgramSetRow,
    ProgramTargetKind,
} from "../types/program";

import { getBlockSets, isEmomTogetherSet } from "./programAuto";
import { hasSetRows } from "./schemeRows";
import { buildSchemeView } from "./schemeView";

/**
 * Редактирование автоматической схемы. Конструктор работает только со
 * строками подходов: блоки старого формата переводятся в них при
 * открытии, а сохраняется перевод вместе с первой правкой схемы.
 */

/** Значения новой строки подходов и нового упражнения. */
export const DEFAULT_SETS = 3;
export const DEFAULT_REST = 90;
export const DEFAULT_TRANSITION_REST = 120;

// --- Перевод старых блоков -------------------------------------------------

export function isLegacyBlock(block: ProgramBlock): boolean {
    return block.items.length > 0 && !hasSetRows(block);
}

/**
 * Старый блок «по кругу», где вместе за один интервал делается только
 * часть круга. В новом формате «все вместе» относится ко всей группе,
 * поэтому без изменения тренировки такой блок не перевести.
 */
function hasPartialTogether(block: ProgramBlock): boolean {
    const sets = getBlockSets(block);

    return (
        block.order === "interleaved" &&
        sets.length > 1 &&
        sets.some((set) => isEmomTogetherSet(block, set))
    );
}

/** Упражнения, которым ещё ничего не задавали: например, из свободной
 *  схемы, переключённой в автоматическую. */
function isBlankBlock(block: ProgramBlock): boolean {
    return (
        isLegacyBlock(block) &&
        block.items.every((item) => !item.target) &&
        (block.rounds ?? 1) === 1 &&
        block.restBetweenRounds === undefined &&
        block.restBetweenSets === undefined
    );
}

/** Есть ли упражнения без строк, которым нужны строки по умолчанию. */
function needsDefaultRows(block: ProgramBlock): boolean {
    return (
        isBlankBlock(block) ||
        (hasSetRows(block) && block.items.some((item) => !item.rows?.length))
    );
}

function withDefaultRows(block: ProgramBlock): ProgramBlock {
    const groups = toGroups(block.items).map((group) => ({
        restAfter: group.restAfter ?? DEFAULT_TRANSITION_REST,
        items: group.items.map((item) => {
            if (item.rows?.length) {
                return item;
            }

            const { target, rounds, ...rest } = item;
            void target;
            void rounds;

            return {
                ...rest,
                rows: createRows(
                    rest.kind === "exercise" ? rest.exerciseId : undefined
                ),
            } as ProgramBlockItem;
        }),
    }));

    return {
        ...(hasSetRows(block) ? block : newBlockOf(block, block.items)),
        items: fromGroups(groups),
    };
}

function newBlockOf(
    block: ProgramBlock,
    items: ProgramBlockItem[]
): ProgramBlock {
    return {
        id: block.id,
        title: block.title,
        note: block.note,
        emomTogether: block.emomTogether,
        items,
    };
}

/**
 * Переводит старые блоки схемы в строки подходов: порядок упражнений,
 * цели и паузы остаются прежними (паузы берутся по шагам помощника,
 * см. buildSchemeView). Блоки, которые так перевести нельзя, остаются
 * как есть — их переводит только flattenLegacyBlock по решению автора.
 * Упражнения, которым ещё ничего не задавали, получают строки по
 * умолчанию. Если менять нечего, возвращает ту же схему.
 */
export function upgradeScheme(scheme: ProgramScheme): ProgramScheme {
    const isConvertible = (block: ProgramBlock) =>
        isLegacyBlock(block) && !hasPartialTogether(block);

    if (
        !scheme.blocks.some(
            (block) => isConvertible(block) || needsDefaultRows(block)
        )
    ) {
        return scheme;
    }

    const view = buildSchemeView(scheme);

    return {
        ...scheme,
        blocks: scheme.blocks.map((block, blockIndex) => {
            if (needsDefaultRows(block)) {
                return withDefaultRows(block);
            }

            if (!isConvertible(block)) {
                return block;
            }

            const items = view[blockIndex].flatMap((group) =>
                group.exercises.map((exercise, position) => {
                    const isLast = position === group.exercises.length - 1;
                    const { target, rounds, ...item } = exercise.item;
                    void target;
                    void rounds;

                    return {
                        ...item,
                        groupWithPrevious: position > 0 || undefined,
                        rows: exercise.rows,
                        // У последнего упражнения тренировки паузы нет, но
                        // она понадобится, если после него что-то добавят.
                        restAfter: isLast
                            ? exercise.transitionRest ??
                              block.restAfterBlock ??
                              block.restBetweenSets ??
                              0
                            : undefined,
                    } as ProgramBlockItem;
                })
            );

            // «Все вместе» остаётся, только если так и было. Иначе круг из
            // одиночных EMOM-упражнений, шедших по очереди, стал бы
            // выполняться вместе.
            const wasTogether = getBlockSets(block).some((set) =>
                isEmomTogetherSet(block, set)
            );

            return {
                ...newBlockOf(block, items),
                emomTogether: wasTogether ? block.emomTogether : undefined,
            };
        }),
    };
}

/**
 * Перевод непереносимого блока по решению автора: весь круг остаётся
 * кругом, а EMOM-упражнения в нём идут по очереди.
 */
export function flattenLegacyBlock(
    scheme: ProgramScheme,
    blockIndex: number
): ProgramScheme {
    return upgradeScheme({
        ...scheme,
        blocks: scheme.blocks.map((block, index) =>
            index === blockIndex ? { ...block, emomTogether: undefined } : block
        ),
    });
}

/**
 * Свободная схема — в конструктор: упражнения и тексты автора остаются.
 * Нагрузка упражнения становится его примечанием, а «Схема» и «Отдых»
 * комплекса дописываются в примечание комплекса: автоматическая схема
 * этих полей не показывает, а по ним автору удобно заполнять числа.
 */
export function convertFreeScheme(scheme: ProgramScheme): ProgramScheme {
    return upgradeScheme({
        ...scheme,
        mode: "auto",
        blocks: scheme.blocks.map((block) => {
            const { scheme: description, rest, ...kept } = block;
            const note = [
                block.note?.trim(),
                description?.trim() && `Схема: ${description.trim()}`,
                rest?.trim() && `Отдых: ${rest.trim()}`,
            ]
                .filter(Boolean)
                .join("\n");

            return { ...kept, note: note || undefined };
        }),
    });
}

// --- Группы (одиночные упражнения, суперсеты и круги) ----------------------

export type EditGroup = {
    items: ProgramBlockItem[];

    /** Пауза после всей группы. */
    restAfter?: number;
};

export function toGroups(items: ProgramBlockItem[]): EditGroup[] {
    return getBlockSets({ id: "", title: "", items }).map((set) => ({
        items: set,
        restAfter: set[set.length - 1].restAfter,
    }));
}

/**
 * Обратно в список упражнений: пауза группы — у последнего упражнения.
 * Объекты, в которых ничего не поменялось, остаются теми же.
 */
export function fromGroups(groups: EditGroup[]): ProgramBlockItem[] {
    return groups.flatMap((group) =>
        group.items.map((item, position) => {
            const groupWithPrevious = position > 0 || undefined;
            const restAfter =
                position === group.items.length - 1
                    ? group.restAfter
                    : undefined;

            return item.groupWithPrevious === groupWithPrevious &&
                item.restAfter === restAfter
                ? item
                : { ...item, groupWithPrevious, restAfter };
        })
    );
}

export function countSets(item: ProgramBlockItem): number {
    return (item.rows ?? []).reduce((sum, row) => sum + row.count, 0);
}

export function isEmomItem(item: ProgramBlockItem): boolean {
    return (
        (item.rows?.length ?? 0) > 0 &&
        item.rows!.every((row) => row.target?.kind === "emom")
    );
}

/** «Все вместе»: интервал один — секунды берутся из первой строки первого
 *  упражнения группы. */
export function syncTogetherGroups(block: ProgramBlock): ProgramBlock {
    if (block.emomTogether !== true) {
        return block;
    }

    let changed = false;

    const groups = toGroups(block.items).map((group) => {
        if (group.items.length < 2 || !group.items.every(isEmomItem)) {
            return group;
        }

        const seconds = group.items[0].rows![0].target!.value;

        return {
            ...group,
            items: group.items.map((item) => {
                if (item.rows!.every((row) => row.target!.value === seconds)) {
                    return item;
                }

                changed = true;

                return {
                    ...item,
                    rows: item.rows!.map((row) => ({
                        ...row,
                        target: { ...row.target!, value: seconds },
                    })),
                };
            }),
        };
    });

    return changed ? { ...block, items: fromGroups(groups) } : block;
}

// --- Строки ------------------------------------------------------------------

export function createRows(exerciseId?: string): ProgramSetRow[] {
    const cardio = getCardioMeasure(exerciseId);

    if (isStretching(exerciseId)) {
        return [
            { count: DEFAULT_SETS, target: { kind: "seconds" }, rest: DEFAULT_REST },
        ];
    }

    // Пробежку чаще делают один раз, а не тремя подходами.
    return [
        cardio
            ? {
                  count: 1,
                  target: { kind: defaultCardioKind(cardio) },
                  rest: DEFAULT_REST,
              }
            : { count: DEFAULT_SETS, target: { kind: "reps" }, rest: DEFAULT_REST },
    ];
}

/** Цель после смены типа: что имеет смысл, переносится. */
function retarget(
    target: ProgramItemTarget | undefined,
    kind: ProgramTargetKind
): ProgramItemTarget {
    const wasTimed =
        target?.kind === "seconds" ||
        target?.kind === "amrap" ||
        target?.kind === "emom";
    const isTimed = kind === "seconds" || kind === "amrap" || kind === "emom";
    const countsReps = kind === "amrap" || kind === "emom";

    const isSameUnit =
        wasTimed === isTimed &&
        (target?.kind === "percent_max") === (kind === "percent_max");

    return {
        kind,
        // Повторения, секунды и коэффициент — разные числа: не переносим
        // одно в другое.
        value: isSameUnit ? target?.value : undefined,
        ...(countsReps ? { withReps: true, reps: target?.reps } : {}),
        ...(target?.perSide &&
        (kind === "seconds" || kind === "reps" || kind === "max")
            ? { perSide: true }
            : {}),
    };
}

function isWholeExerciseKind(kind: ProgramTargetKind | undefined): boolean {
    return kind === "amrap" || kind === "emom";
}

/**
 * Смена типа строки. AMRAP и EMOM выбираются для всего упражнения,
 * поэтому переход в них и из них меняет все строки.
 */
export function changeRowKind(
    rows: ProgramSetRow[],
    rowIndex: number,
    kind: ProgramTargetKind
): ProgramSetRow[] {
    const previous = rows[rowIndex].target?.kind ?? "reps";
    const all = isWholeExerciseKind(kind) || isWholeExerciseKind(previous);

    return rows.map((row, index) => {
        if (!all && index !== rowIndex) {
            return row;
        }

        const next: ProgramSetRow = {
            ...row,
            target: retarget(row.target, kind),
        };

        if (kind === "emom") {
            // Отдых входит в интервал.
            next.rest = undefined;
        } else if (previous === "emom") {
            next.rest = DEFAULT_REST;
        }

        return next;
    });
}
