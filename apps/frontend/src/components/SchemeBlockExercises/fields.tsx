import { useState } from "react";

import ExerciseSearchBox from "../ExerciseSearchBox/ExerciseSearchBox";

import type {
    ProgramBlockItem,
    ProgramSetRow,
    ProgramTargetKind,
    ProgramWeightKind,
} from "../../types/program";
import { useExerciseMaxes } from "../../hooks/useExerciseMaxes";
import { resolveTarget } from "../../utils/percentMax";
import { formatTarget, MAX_TARGET_PERCENT } from "../../utils/programAuto";
import { signedWeight } from "../../utils/schemeRows";
import {
    MAX_TARGET_REPS,
    MAX_TARGET_SECONDS,
} from "../../utils/programAuto";

import { useIsRecord } from "./recordContext";

/** Поля и части карточек, общие для обычного упражнения и круга. */

// Должно совпадать с MAX_BLOCK_EXERCISE_LOAD_LENGTH и MAX_WEIGHT_KG в
// app/models_program.py.
export const MAX_NOTE_LENGTH = 100;
const MAX_WEIGHT_KG = 500;

const KIND_OPTIONS: { value: ProgramTargetKind; label: string }[] = [
    { value: "reps", label: "Повторения" },
    { value: "seconds", label: "Время" },
    { value: "max", label: "Максимум" },
    { value: "amrap", label: "AMRAP" },
    { value: "emom", label: "EMOM" },
    { value: "percent_max", label: "% от Максимума" },
];

const KIND_HINTS: Partial<Record<ProgramTargetKind, string>> = {
    max: "Во время тренировки будет показано «Максимум». Примерное число подставится при отметке результата.",
    amrap: "Как можно больше повторений, пока идёт таймер.",
    emom: "Каждый интервал начинается по таймеру, отдых входит в интервал.",
    percent_max:
        "Повторения (у упражнений на время — секунды) посчитаются из максимума того, кто выполняет схему: лучший подход с той же нагрузкой.",
};

const RECORD_KIND_HINTS: Partial<Record<ProgramTargetKind, string>> = {
    max: "Впишите, сколько повторений получилось.",
    amrap: "Время таймера и сколько повторений за него получилось.",
    emom: "Длина интервала и сколько повторений в нём получилось.",
};

/** Пояснения к типам подходов: в записи результата они другие. */
export function useKindHints(): Partial<Record<ProgramTargetKind, string>> {
    return useIsRecord() ? RECORD_KIND_HINTS : KIND_HINTS;
}

/**
 * Числовое поле с черновиком: пока в поле печатают, оно может быть
 * пустым или недописанным («2.»), а в схему попадают только числа.
 */
export function NumberField({
    label,
    value,
    min,
    max,
    decimal = false,
    required = false,
    onChange,
}: {
    label: string;
    value: number | undefined;
    min: number;
    max: number;
    decimal?: boolean;

    /** Пустым значение не бывает: пока поле пустое, остаётся прежнее. */
    required?: boolean;
    onChange: (value: number | undefined) => void;
}) {
    const [draft, setDraft] = useState<string | null>(null);

    return (
        <input
            type="text"
            inputMode={decimal ? "decimal" : "numeric"}
            className="scheme-block__input scheme-block__input--number"
            aria-label={label}
            value={draft ?? (value === undefined ? "" : String(value).replace(".", ","))}
            onBlur={() => setDraft(null)}
            onChange={(event) => {
                const raw = event.target.value.replace(
                    decimal ? /[^\d.,]/g : /\D/g,
                    ""
                );
                setDraft(raw);

                if (raw === "") {
                    if (!required) onChange(undefined);
                    return;
                }

                const parsed = Number(raw.replace(",", "."));

                if (!Number.isNaN(parsed) && parsed >= min) {
                    onChange(
                        Math.min(
                            max,
                            decimal ? Math.round(parsed * 100) / 100 : parsed
                        )
                    );
                }
            }}
        />
    );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="scheme-block__field">
            <span className="scheme-block__label">{label}</span>
            {children}
        </div>
    );
}

/** Время «минуты : секунды». Два поля, чтобы на телефоне хватало
 *  цифровой клавиатуры. */
export function ClockField({
    label,
    value,
    max,
    onChange,
    zeroLabel,
}: {
    label: string;
    value: number | undefined;
    max: number;
    onChange: (seconds: number | undefined) => void;

    /** Подпись кнопки, которая ставит 0:00 одним нажатием (для отдыха:
     *  «Без отдыха»). Нет — кнопки нет. */
    zeroLabel?: string;
}) {
    const minutes = value === undefined ? undefined : Math.floor(value / 60);
    const seconds = value === undefined ? undefined : value % 60;

    const update = (
        nextMinutes: number | undefined,
        nextSeconds: number | undefined
    ) => {
        onChange(
            nextMinutes === undefined && nextSeconds === undefined
                ? undefined
                : Math.min(max, (nextMinutes ?? 0) * 60 + (nextSeconds ?? 0))
        );
    };

    return (
        <Field label={`${label}, мин : сек`}>
            <span className="scheme-block__clock">
                <NumberField
                    label={`${label}: минуты`}
                    value={minutes}
                    min={0}
                    max={60}
                    onChange={(next) => update(next, seconds)}
                />
                <span aria-hidden="true">:</span>
                <NumberField
                    label={`${label}: секунды`}
                    value={seconds}
                    min={0}
                    max={59}
                    onChange={(next) => update(minutes, next)}
                />

                {
                    zeroLabel && (
                        <button
                            type="button"
                            className={
                                value === 0
                                    ? "scheme-block__button scheme-block__button--small scheme-block__button--active"
                                    : "scheme-block__button scheme-block__button--small"
                            }
                            aria-label={`${label}: ${zeroLabel.toLowerCase()}`}
                            aria-pressed={value === 0}
                            onClick={() => onChange(0)}
                        >
                            {zeroLabel}
                        </button>
                    )
                }
            </span>
        </Field>
    );
}

/** Что получится из коэффициента у того, кто сейчас редактирует схему. */
function PercentPreview({
    row,
    exerciseId,
}: {
    row: ProgramSetRow;
    exerciseId: string | undefined;
}) {
    const { maxes, isLoading } = useExerciseMaxes(exerciseId !== undefined);

    if (!row.target?.value || isLoading) {
        return null;
    }

    const max = exerciseId ? maxes.get(exerciseId) : undefined;
    const weight = signedWeight(row);
    const resolved = resolveTarget(row.target, max, weight);
    const best = max?.byWeight.get(weight);

    return (
        <p className="scheme-block__hint scheme-block__percent">
            {
                resolved.percent !== undefined
                    ? `У вас: максимум ${best} → ${formatTarget({ kind: resolved.kind, value: resolved.value })}`
                    : `У вас пока нет максимума с такой нагрузкой: будет «${formatTarget(row.target)}»`
            }
        </p>
    );
}

/** Тип подхода, цель, подсчёт повторений и вес. */
export function SetFields({
    row,
    exerciseId,
    lockedInterval,
    onChange,
    onKindChange,
}: {
    row: ProgramSetRow;

    /** Упражнение из базы; у своего (текстом) его нет. */
    exerciseId: string | undefined;

    /** EMOM «все вместе»: интервал задаётся в другом месте. */
    lockedInterval: boolean;
    onChange: (row: ProgramSetRow) => void;
    onKindChange: (kind: ProgramTargetKind) => void;
}) {
    // В записи дневника числа — сделанное: ноль тоже результат.
    const isRecord = useIsRecord();
    const minReps = isRecord ? 0 : 1;
    const kind = row.target?.kind ?? "reps";
    const isEmom = kind === "emom";
    const isTimed = kind === "seconds" || kind === "amrap" || isEmom;
    const countsReps =
        kind === "amrap" ||
        isEmom ||
        (kind === "seconds" && row.target?.withReps === true);

    const setTarget = (patch: Partial<NonNullable<ProgramSetRow["target"]>>) =>
        onChange({ ...row, target: { ...row.target, kind, ...patch } });

    return (
        <>
            <Field label="Тип">
                <select
                    className="scheme-block__input"
                    aria-label="Тип подхода"
                    value={kind}
                    onChange={(event) =>
                        onKindChange(event.target.value as ProgramTargetKind)
                    }
                >
                    {
                        // В записи дневника только сделанное — доли
                        // там не бывает.
                        KIND_OPTIONS.filter(
                            (option) => !isRecord || option.value !== "percent_max"
                        ).map((option) => (
                            <option key={option.value} value={option.value}>
                                {option.label}
                            </option>
                        ))
                    }
                </select>
            </Field>

            {
                kind === "percent_max" ? (
                    <Field label="Коэффициент">
                        <NumberField
                            label="Коэффициент от максимума, например 0,5 или 2"
                            value={
                                row.target?.value === undefined
                                    ? undefined
                                    : row.target.value / 100
                            }
                            min={0.01}
                            max={MAX_TARGET_PERCENT / 100}
                            decimal
                            onChange={(value) =>
                                setTarget({
                                    value:
                                        value === undefined
                                            ? undefined
                                            : Math.round(value * 100),
                                })
                            }
                        />
                    </Field>
                ) : isTimed ? (
                    lockedInterval ? (
                        <Field label="Интервал">
                            <span className="scheme-block__locked">общий, задан выше</span>
                        </Field>
                    ) : (
                        <ClockField
                            label={isEmom ? "Интервал" : kind === "amrap" ? "Таймер" : "Время"}
                            value={row.target?.value}
                            max={MAX_TARGET_SECONDS}
                            onChange={(value) =>
                                setTarget({
                                    value: isRecord ? value : value || undefined,
                                })
                            }
                        />
                    )
                ) : (
                    <Field
                        label={
                            kind !== "max"
                                ? "Повторы"
                                : isRecord
                                  ? "Получилось повторов"
                                  : "Примерно повторов"
                        }
                    >
                        <NumberField
                            label={
                                kind === "max" && !isRecord
                                    ? "Примерное число повторений"
                                    : "Число повторений"
                            }
                            value={row.target?.value}
                            min={minReps}
                            max={MAX_TARGET_REPS}
                            onChange={(value) => setTarget({ value })}
                        />
                    </Field>
                )
            }

            {
                kind === "seconds" && (
                    <label className="scheme-block__check">
                        <input
                            type="checkbox"
                            checked={row.target?.withReps === true}
                            onChange={(event) =>
                                setTarget({
                                    withReps: event.target.checked || undefined,
                                    reps: event.target.checked ? row.target?.reps : undefined,
                                })
                            }
                        />
                        Считать повторения
                    </label>
                )
            }

            {
                countsReps && (
                    <Field label={isRecord ? "Получилось повторов" : "Примерно повторов"}>
                        <NumberField
                            label={
                                isRecord
                                    ? "Сделано повторений за это время"
                                    : "Примерное число повторений за это время"
                            }
                            value={row.target?.reps}
                            min={minReps}
                            max={MAX_TARGET_REPS}
                            onChange={(reps) => setTarget({ reps, withReps: true })}
                        />
                    </Field>
                )
            }

            <Field label="Вес">
                <select
                    className="scheme-block__input"
                    aria-label="Дополнительный вес или помощь"
                    value={row.weightKind ?? ""}
                    onChange={(event) => {
                        const weightKind =
                            (event.target.value as ProgramWeightKind) || undefined;

                        onChange({
                            ...row,
                            weightKind,
                            weightKg: weightKind ? row.weightKg : undefined,
                        });
                    }}
                >
                    <option value="">Без веса</option>
                    <option value="added">Доп. вес</option>
                    <option value="assist">Помощь</option>
                </select>
            </Field>

            {
                row.weightKind && (
                    <Field label="кг">
                        <NumberField
                            label={row.weightKind === "added" ? "Дополнительный вес, кг" : "Помощь, кг"}
                            value={row.weightKg}
                            min={0.01}
                            max={MAX_WEIGHT_KG}
                            decimal
                            onChange={(weightKg) => onChange({ ...row, weightKg })}
                        />
                    </Field>
                )
            }

            {
                kind === "percent_max" && (
                    <PercentPreview row={row} exerciseId={exerciseId} />
                )
            }
        </>
    );
}

export type Replacement =
    | { kind: "exercise"; exerciseId: string }
    | { kind: "text"; text: string };

/** Другое упражнение с теми же подходами. Примечание относилось к
 *  прежнему, поэтому убирается. */
export function replaceExercise(
    item: ProgramBlockItem,
    exercise: Replacement
): ProgramBlockItem {
    const { target, rounds, groupWithPrevious, restAfter } = item;

    return {
        ...exercise,
        rows: item.rows,
        target,
        rounds,
        groupWithPrevious,
        restAfter,
    };
}

/** Выбор замены под названием упражнения. */
export function ReplacePanel({
    item,
    name,
    onSelect,
    onCancel,
}: {
    item: ProgramBlockItem;
    name: string;
    onSelect: (exercise: Replacement) => void;
    onCancel: () => void;
}) {
    return (
        <div className="scheme-block__replace">
            <ExerciseSearchBox
                label={`Чем заменить «${name || "это упражнение"}»`}
                excludedIds={
                    item.kind === "exercise" ? [item.exerciseId] : undefined
                }
                onSelect={(exercise) =>
                    onSelect({ kind: "exercise", exerciseId: exercise.id })
                }
                emptyText="В базе нет других упражнений."
            />

            <p className="scheme-block__hint">
                Подходы, повторения, вес и отдых останутся.
                {item.load ? " Примечание к прежнему упражнению уберётся." : ""}
            </p>

            <div className="scheme-block__links">
                <button
                    type="button"
                    className="scheme-block__button"
                    onClick={() => onSelect({ kind: "text", text: "" })}
                >
                    Своё упражнение (нет в базе)
                </button>

                <button
                    type="button"
                    className="scheme-block__button"
                    onClick={onCancel}
                >
                    Отмена
                </button>
            </div>
        </div>
    );
}
