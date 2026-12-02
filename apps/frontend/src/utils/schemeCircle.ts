import type { ProgramBlockItem, ProgramSetRow } from "../types/program";

import { DEFAULT_REST, changeRowKind, type EditGroup } from "./schemeEdit";

/**
 * Правка суперсета или круга по кругам. Хранится по-прежнему у каждого
 * упражнения свой список строк «N подходов × …»; здесь он раскладывается
 * по одному подходу на круг, правится и собирается обратно.
 */

export function expandRows(rows: ProgramSetRow[]): ProgramSetRow[] {
    return rows.flatMap((row) =>
        Array.from({ length: row.count }, () => ({ ...row, count: 1 }))
    );
}

/** Всё, кроме числа подходов; порядок полей и пустые поля не влияют. */
function signature(row: ProgramSetRow): string {
    const clean = (value: object | undefined) =>
        Object.entries(value ?? {})
            .filter(([key, entry]) => key !== "count" && entry !== undefined)
            .sort(([a], [b]) => a.localeCompare(b));

    return JSON.stringify(
        clean({ ...row, target: JSON.stringify(clean(row.target)) })
    );
}

/** Подряд идущие одинаковые подходы — снова одной строкой. */
export function compressRows(sets: ProgramSetRow[]): ProgramSetRow[] {
    const rows: ProgramSetRow[] = [];

    sets.forEach((set) => {
        const last = rows[rows.length - 1];

        if (last && signature(last) === signature(set)) {
            rows[rows.length - 1] = { ...last, count: last.count + set.count };
        } else {
            rows.push({ ...set });
        }
    });

    return rows;
}

export function countRounds(group: EditGroup): number {
    return Math.max(
        0,
        ...group.items.map((item) => expandRows(item.rows ?? []).length)
    );
}

/** Меняет подходы каждого упражнения круга. */
function mapSets(
    group: EditGroup,
    change: (sets: ProgramSetRow[], itemIndex: number) => ProgramSetRow[]
): EditGroup {
    return {
        ...group,
        items: group.items.map((item, itemIndex) => ({
            ...item,
            rows: compressRows(
                change(expandRows(item.rows ?? []), itemIndex)
            ),
        })),
    };
}

/** Подход одного упражнения в одном круге. */
export function setRoundSet(
    group: EditGroup,
    itemIndex: number,
    round: number,
    set: ProgramSetRow
): EditGroup {
    return mapSets(group, (sets, index) =>
        index === itemIndex
            ? sets.map((entry, i) => (i === round ? { ...set, count: 1 } : entry))
            : sets
    );
}

/** Смена типа. AMRAP и EMOM выбираются сразу для всех кругов
 *  упражнения (см. changeRowKind). */
export function changeRoundKind(
    group: EditGroup,
    itemIndex: number,
    round: number,
    kind: Parameters<typeof changeRowKind>[2]
): EditGroup {
    return mapSets(group, (sets, index) =>
        index === itemIndex ? changeRowKind(sets, round, kind) : sets
    );
}

/** Значения, вес и отдых упражнения из этого круга — во все круги.
 *  keepsRest — отдых этого круга задаётся не здесь (самый конец группы),
 *  тогда у остальных кругов остаётся свой. */
export function repeatInAllRounds(
    group: EditGroup,
    itemIndex: number,
    round: number,
    keepsRest: boolean
): EditGroup {
    return mapSets(group, (sets, index) => {
        const source = sets[round];

        if (index !== itemIndex || !source) {
            return sets;
        }

        return sets.map((entry) => ({
            ...source,
            rest: keepsRest ? entry.rest : source.rest,
        }));
    });
}

/**
 * Копия круга — сразу после него. Пауза после самого последнего круга не
 * действует (вместо неё пауза перед следующим упражнением), поэтому,
 * когда он перестаёт быть последним, ему достаётся такая же пауза, как
 * между остальными кругами.
 */
export function copyRound(group: EditGroup, round: number): EditGroup {
    const total = countRounds(group);

    return mapSets(group, (sets, itemIndex) => {
        const source = sets[round];

        if (!source) {
            return sets;
        }

        const next = [...sets];
        next.splice(round + 1, 0, { ...source });

        if (
            round === total - 1 &&
            itemIndex === group.items.length - 1 &&
            source.target?.kind !== "emom"
        ) {
            next[round] = {
                ...source,
                rest: sets[round - 1]?.rest ?? source.rest ?? DEFAULT_REST,
            };
        }

        return next;
    });
}

export function removeRound(group: EditGroup, round: number): EditGroup {
    return mapSets(group, (sets) => sets.filter((_, i) => i !== round));
}

/** Недостающие круги упражнения — копии его последнего подхода. */
export function equalizeRounds(group: EditGroup): EditGroup {
    const total = countRounds(group);

    return mapSets(group, (sets) => {
        const last = sets[sets.length - 1];

        if (!last || sets.length >= total) {
            return sets;
        }

        const rest =
            last.target?.kind === "emom"
                ? last.rest
                : last.rest ?? sets[sets.length - 2]?.rest ?? DEFAULT_REST;

        return [
            ...sets.slice(0, -1),
            { ...last, rest },
            ...Array.from({ length: total - sets.length }, () => ({
                ...last,
                rest,
            })),
        ];
    });
}

/**
 * Пауза последнего подхода могла быть не задана: вместо неё действовала
 * пауза перед следующим упражнением. Внутри круга она нужна снова.
 */
export function withLastRest(item: ProgramBlockItem): ProgramBlockItem {
    const sets = expandRows(item.rows ?? []);
    const last = sets[sets.length - 1];

    if (!last || last.rest !== undefined || last.target?.kind === "emom") {
        return item;
    }

    sets[sets.length - 1] = {
        ...last,
        rest: sets[sets.length - 2]?.rest ?? DEFAULT_REST,
    };

    return { ...item, rows: compressRows(sets) };
}
