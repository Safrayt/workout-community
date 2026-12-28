import type {
    ProgramBlock,
    ProgramBlockItem,
    ProgramSetRow,
} from "../types/program";

/**
 * Блоки нового формата, где у упражнений есть строки подходов
 * (ProgramBlockItem.rows).
 */

/** «+10 кг», «помощь 20 кг»; без веса — пустая строка. */
export function formatRowWeight(
    row: ProgramSetRow,
    /** Вес снаряда (см. utils/apparatus.ts). */
    apparatus = false
): string {
    return formatSignedWeight(signedWeight(row), apparatus);
}

/** Вес одним числом: дополнительный — положительный, помощь —
 *  отрицательное, 0 — без веса. */
export function signedWeight(row: ProgramSetRow): number {
    if (!row.weightKind || !row.weightKg) {
        return 0;
    }

    return row.weightKind === "added" ? row.weightKg : -row.weightKg;
}

/** «+10 кг», «помощь 20 кг»; без веса — пустая строка. */
export function formatSignedWeight(weight: number, apparatus = false): string {
    if (!weight) {
        return "";
    }

    const kg = String(Math.abs(weight)).replace(".", ",");

    if (apparatus) {
        return `${kg} кг`;
    }

    return weight > 0 ? `+${kg} кг` : `помощь ${kg} кг`;
}

export function hasSetRows(block: ProgramBlock): boolean {
    return block.items.some((item) => (item.rows?.length ?? 0) > 0);
}

/** Группы упражнений: одиночные и суперсеты или круги. */
function groupItems(items: ProgramBlockItem[]): ProgramBlockItem[][] {
    const groups: ProgramBlockItem[][] = [];

    items.forEach((item, index) => {
        if (index === 0 || !item.groupWithPrevious) {
            groups.push([item]);
            return;
        }

        groups[groups.length - 1].push(item);
    });

    return groups;
}

/**
 * Чего не хватает блоку нового формата. Те же правила, что в
 * _set_rows_problems (apps/backend/app/models_program.py) — менять
 * только вместе.
 */
export function getSetRowsProblems(
    block: ProgramBlock,
    title: string,
    /** Запись результата: ноль — настоящее значение. */
    isRecord = false
): string[] {
    if (block.items.some((item) => !item.rows?.length)) {
        return [`${title}: добавьте строки подходов каждому упражнению`];
    }

    const problems: string[] = [];
    const allRows = block.items.flatMap((item) => item.rows ?? []);

    const isMissing = (value: number | undefined) =>
        isRecord ? value === undefined : !value;

    if (allRows.some((row) => isMissing(row.target?.value))) {
        problems.push(
            `${title}: в каждой строке подходов укажите повторения, время или максимум`
        );
    }

    if (
        allRows.some(
            (row) =>
                (row.target?.withReps ||
                    row.target?.kind === "amrap" ||
                    row.target?.kind === "emom") &&
                isMissing(row.target.reps)
        )
    ) {
        problems.push(
            isRecord
                ? `${title}: у подходов с подсчётом повторений укажите, сколько их получилось`
                : `${title}: у подходов с подсчётом повторений укажите их ориентировочное число`
        );
    }

    if (allRows.some((row) => row.weightKind && !row.weightKg)) {
        problems.push(`${title}: укажите вес в килограммах`);
    }

    const kindsOf = (item: ProgramBlockItem) =>
        new Set((item.rows ?? []).map((row) => row.target?.kind));

    const isEmomOnly = (item: ProgramBlockItem) => {
        const kinds = kindsOf(item);

        return kinds.size === 1 && kinds.has("emom");
    };

    if (
        block.items.some((item) => {
            const kinds = kindsOf(item);

            return kinds.size > 1 && (kinds.has("amrap") || kinds.has("emom"));
        })
    ) {
        problems.push(
            `${title}: AMRAP и EMOM нельзя смешивать с другими подходами одного упражнения`
        );
    }

    let missingRest = false;
    let missingTransition = false;

    groupItems(block.items).forEach((group) => {
        const totals = new Set(
            group.map((item) =>
                (item.rows ?? []).reduce((sum, row) => sum + row.count, 0)
            )
        );

        if (totals.size > 1) {
            problems.push(
                `${title}: у упражнений суперсета или круга должно быть равное число подходов`
            );
        }

        // EMOM «все вместе»: интервал общий, поэтому паузы берутся только
        // у последнего упражнения группы.
        const together =
            block.emomTogether === true &&
            group.length > 1 &&
            group.every(isEmomOnly);

        (together ? group.slice(-1) : group).forEach((item) => {
            const rows = item.rows ?? [];
            const isLast = item === group[group.length - 1];

            if (isEmomOnly(item)) {
                // Отдых входит в интервал, поэтому пауза в строке не
                // обязательна (она есть у схем из старого формата).
                missingTransition ||= isLast && item.restAfter === undefined;
                return;
            }

            // Строка из одного подхода в самом конце: вместо её паузы
            // действует пауза перед следующим упражнением.
            missingRest ||= rows.some(
                (row, rowIndex) =>
                    row.rest === undefined &&
                    !(
                        isLast &&
                        item.restAfter !== undefined &&
                        rowIndex === rows.length - 1 &&
                        row.count === 1
                    )
            );
        });
    });

    if (missingRest) {
        problems.push(`${title}: укажите отдых между подходами (можно 0)`);
    }

    if (missingTransition) {
        problems.push(`${title}: укажите отдых перед следующим упражнением (можно 0)`);
    }

    return problems;
}
