import { formatDistance } from "./cardio";
import { isApparatusItem } from "./apparatus";
import type { ProgramSetRow } from "../types/program";

import { formatCoefficient } from "./percentLabel";
import { pluralizeRu } from "./pluralize";
import {
    formatRestClock,
    formatRowWeight,
    type SchemeViewGroup,
} from "./schemeView";

/**
 * Суперсет или круг «по кругам»: названия упражнений в одну строку, а
 * ниже — что делать в каждом круге: «1: 10 + 30 + 20».
 */

export type SchemeRoundLine = {
    /** Номера первого и последнего круга: одинаковые идут одной строкой. */
    from: number;
    to: number;

    /** По значению на каждое упражнение, в порядке названий. */
    cells: string[];

    /** Отдых этого круга — только тот, что различается по кругам. */
    rest: string;
};

export type SchemeRoundTable = {
    /** «Круг · 11 кругов». */
    title: string;

    /** Что означают числа в строках. */
    legend: string;

    /** Отдых, одинаковый во всех кругах. */
    rest: string;

    /** Старые схемы: какие упражнения круга делаются в одном интервале
     *  (номера упражнений в блоке). */
    together: number[][];

    lines: SchemeRoundLine[];

    /** Чем подписаны строки: у «EMOM вместе» это интервалы. */
    unit: "круг" | "интервал";

    /** Ширина столбца в знаках, чтобы числа стояли друг под другом;
     *  0 — не выравнивать: с длинными значениями остаются пустоты. */
    widths: number[];
};

const MAX_ALIGNED_WIDTH = 4;

function formatSeconds(seconds: number): string {
    return seconds < 60 ? `${seconds} сек` : formatRestClock(seconds);
}

function formatCell(
    row: ProgramSetRow | undefined,
    /** Общий интервал назван в заголовке — в строках только повторы. */
    isSharedInterval: boolean,
    isRecord: boolean,
    apparatus: boolean
): string {
    const target = row?.target;

    if (!row) {
        return "—";
    }

    let value = "—";

    // В записи результата ноль — настоящее значение.
    const has = (number: number | undefined) =>
        isRecord ? number !== undefined : !!number;

    if (isSharedInterval) {
        value = has(target?.reps) ? String(target!.reps) : "—";
    } else if (isRecord && target?.value !== undefined && target.kind === "max") {
        value = `${target.value} макс.`;
    } else if (target && has(target.value)) {
        const done =
            isRecord && target.reps !== undefined ? `: ${target.reps}` : "";
        value =
            target.kind === "reps"
                ? String(target.value) +
                  (target.duration
                      ? ` за ${formatRestClock(target.duration)}`
                      : "")
                : target.kind === "seconds"
                  ? formatSeconds(target.value!) +
                    done +
                    (target.distance
                        ? `, ${formatDistance(target.distance)}`
                        : "")
                  : target.kind === "distance"
                    ? formatDistance(target.value!) +
                      (target.duration
                          ? ` за ${formatRestClock(target.duration)}`
                          : "")
                  : target.kind === "max"
                    ? "макс."
                    : target.kind === "percent_max"
                      ? `макс. × ${formatCoefficient(target.value!)}`
                    : `${target.kind.toUpperCase()} ${formatRestClock(target.value!)}${done}`;
    }

    if (target?.perSide) {
        value += " на сторону";
    }

    const weight = formatRowWeight(row, apparatus);

    return weight ? `${value} (${weight})` : value;
}

/** [15, 15] → «0:15»; [15, 20] → «0:15 + 0:20»; без пауз — пустая строка. */
function describeRests(rests: (number | undefined)[]): string {
    const values = rests
        .filter((rest): rest is number => rest !== undefined)
        .map((rest) => (rest === 0 ? "без отдыха" : formatRestClock(rest)));

    return new Set(values).size > 1 ? values.join(" + ") : values[0] ?? "";
}

const NO_REST = "без отдыха";

export function buildRoundTable(
    group: SchemeViewGroup,
    /** false — каждому кругу своя строка (для правки по кругам). */
    {
        mergeSame = true,
        isRecord = false,
    }: { mergeSame?: boolean; isRecord?: boolean } = {}
): SchemeRoundTable {
    // Строки подходов каждого упражнения — по одному подходу на круг.
    const sets = group.exercises.map((exercise) =>
        exercise.rows.flatMap((row) =>
            Array.from({ length: row.count }, () => row)
        )
    );
    const count = Math.max(0, ...sets.map((list) => list.length));

    const isAllTogether =
        group.together.length === 1 &&
        group.together[0].length === group.exercises.length;

    const intervals = new Set(
        sets.flat().map((row) =>
            row.target?.kind === "emom" ? row.target.value : undefined
        )
    );
    const sharedInterval =
        isAllTogether && intervals.size === 1 ? [...intervals][0] : undefined;

    const rounds = Array.from({ length: count }, (_, round) => {
        const present = sets
            .map((list) => list[round])
            .filter((row): row is ProgramSetRow => row !== undefined);

        return {
            cells: sets.map((list, exerciseIndex) =>
                formatCell(
                    list[round],
                    sharedInterval !== undefined,
                    isRecord,
                    isApparatusItem(group.exercises[exerciseIndex].item)
                )
            ),
            // «Все вместе»: внутри интервала пауз нет.
            within: isAllTogether
                ? ""
                : describeRests(present.slice(0, -1).map((row) => row.rest)),
            // После самого последнего круга идёт уже следующее упражнение.
            after:
                round === count - 1
                    ? ""
                    : describeRests([present[present.length - 1]?.rest]),
        };
    });

    const isSame = (values: string[]) => new Set(values).size <= 1;
    const isWithinCommon = isSame(rounds.map((round) => round.within));
    const isAfterCommon = isSame(rounds.slice(0, -1).map((round) => round.after));

    const within = isWithinCommon ? rounds[0]?.within ?? "" : "";
    const after = isAfterCommon && count > 1 ? rounds[0].after : "";
    const betweenWhat = isAllTogether ? "интервалами" : "кругами";
    const roundName = isAllTogether ? "интервала" : "круга";

    let rest = [
        within &&
            `Между упражнениями — ${within === NO_REST ? within : `отдых ${within}`}`,
        after &&
            `${within ? "после" : "После"} ${roundName} — ${after === NO_REST ? after : `отдых ${after}`}`,
    ]
        .filter(Boolean)
        .join(" · ");

    if (within === NO_REST && after === NO_REST) {
        rest = `Без отдыха между упражнениями и ${betweenWhat}`;
    }

    const lines: SchemeRoundLine[] = [];

    rounds.forEach((round, index) => {
        const lineRest = [
            !isWithinCommon && round.within && `между упражнениями: ${round.within}`,
            !isAfterCommon && round.after && `после ${roundName}: ${round.after}`,
        ]
            .filter(Boolean)
            .join(" · ");

        const last = lines[lines.length - 1];

        // У последнего круга нет паузы после него — это не повод выносить
        // его в отдельную строку.
        const isFinalWithoutAfter =
            index === count - 1 && !isAfterCommon && isWithinCommon;

        if (
            mergeSame &&
            last &&
            last.cells.join("|") === round.cells.join("|") &&
            (last.rest === lineRest || isFinalWithoutAfter)
        ) {
            last.to = index + 1;
            return;
        }

        lines.push({
            from: index + 1,
            to: index + 1,
            cells: round.cells,
            rest: lineRest,
        });
    });

    const kinds = new Set(sets.flat().map((row) => row.target?.kind));
    const unit: [string, string, string] = isAllTogether
        ? ["интервал", "интервала", "интервалов"]
        : ["круг", "круга", "кругов"];
    const name = isAllTogether
        ? "EMOM вместе"
        : group.exercises.length === 2
          ? "Суперсет"
          : "Круг";

    return {
        title:
            `${name} · ${count} ${pluralizeRu(count, unit)}` +
            (sharedInterval ? ` по ${formatRestClock(sharedInterval)}` : ""),
        legend: [
            `Строка — один ${unit[0]}, значения идут в порядке названий.`,
            sharedInterval !== undefined
                ? isRecord
                    ? "Числа — сделанные повторения."
                    : "Числа — примерное число повторений."
                : kinds.has("reps")
                  ? "Числа без подписи — повторения."
                  : "",
            sets.flat().some((row) => row.target?.percent !== undefined)
                ? "Числа посчитаны от вашего максимума."
                : "",
        ]
            .filter(Boolean)
            .join(" "),
        rest,
        together: isAllTogether ? [] : group.together,
        lines,
        unit: isAllTogether ? "интервал" : "круг",
        widths: group.exercises.map((_, column) => {
            const width = Math.max(
                0,
                ...lines.map((line) => line.cells[column].length)
            );

            return width > MAX_ALIGNED_WIDTH ? 0 : width;
        }),
    };
}

/** «3 круг» или «1–3 круга», «7–11 кругов». */
export function formatRoundLabel(
    line: SchemeRoundLine,
    unit: SchemeRoundTable["unit"]
): string {
    return line.from === line.to
        ? `${line.from} ${unit}`
        : `${line.from}–${line.to} ${pluralizeRu(
              line.to,
              unit === "круг"
                  ? ["круг", "круга", "кругов"]
                  : ["интервал", "интервала", "интервалов"]
          )}`;
}
