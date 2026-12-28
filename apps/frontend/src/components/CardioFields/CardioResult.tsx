import { useState } from "react";

import type { CardioMeasure } from "../../types/exercise";
import type { ProgramTargetKind } from "../../types/program";
import { MAX_CARDIO_REPS, MAX_CARDIO_SECONDS } from "../../utils/cardio";

import DistanceInput from "./DistanceInput";

const INPUT_CLASS = "program-scheme-run__stepper-input";

/** Целое число; пустое поле — 0. */
function CountInput({
    value,
    max,
    label,
    onChange,
}: {
    value: number;
    max: number;
    label: string;
    onChange: (value: number) => void;
}) {
    const [draft, setDraft] = useState<string | null>(null);

    return (
        <input
            type="text"
            inputMode="numeric"
            className={INPUT_CLASS}
            aria-label={label}
            value={draft ?? (value ? String(value) : "")}
            onBlur={() => setDraft(null)}
            onChange={(event) => {
                const raw = event.target.value.replace(/\D/g, "");
                setDraft(raw);
                onChange(Math.min(max, Number(raw)));
            }}
        />
    );
}

/** Время «минуты : секунды». */
function TimeInput({
    value,
    label,
    onChange,
}: {
    value: number;
    label: string;
    onChange: (seconds: number) => void;
}) {
    const minutes = Math.floor(value / 60);
    const seconds = value % 60;
    const update = (nextMinutes: number, nextSeconds: number) =>
        onChange(
            Math.min(MAX_CARDIO_SECONDS, nextMinutes * 60 + nextSeconds)
        );

    return (
        <>
            <CountInput
                value={minutes}
                max={MAX_CARDIO_SECONDS / 60}
                label={`${label}: минуты`}
                onChange={(next) => update(next, seconds)}
            />
            <span aria-hidden="true">:</span>
            <CountInput
                value={seconds}
                max={59}
                label={`${label}: секунды`}
                onChange={(next) => update(minutes, next)}
            />
        </>
    );
}

/**
 * Что получилось в кардио-подходе: главное значение (время, дистанция или
 * повторения — по типу подхода) и второе, необязательное.
 */
export default function CardioResult({
    kind,
    measure,
    value,
    extra,
    onValue,
    onExtra,
}: {
    kind: ProgramTargetKind;
    measure: CardioMeasure;
    value: number;

    /** 0 — не указано. */
    extra: number;
    onValue: (value: number) => void;
    onExtra: (value: number) => void;
}) {
    return (
        <>
            <p className="program-scheme-run__result-unit">
                {kind === "seconds"
                    ? "Время, мин : сек"
                    : kind === "distance"
                      ? "Дистанция"
                      : "Повторения"}
            </p>

            <div className="program-scheme-run__stepper">
                {kind === "seconds" ? (
                    <TimeInput value={value} label="Время" onChange={onValue} />
                ) : kind === "distance" ? (
                    <DistanceInput
                        value={value}
                        label="Дистанция"
                        inputClassName={INPUT_CLASS}
                        onChange={(next) => onValue(next ?? 0)}
                    />
                ) : (
                    <CountInput
                        value={value}
                        max={MAX_CARDIO_REPS}
                        label="Сколько повторений сделано"
                        onChange={onValue}
                    />
                )}
            </div>

            <p className="program-scheme-run__result-unit">
                {kind !== "seconds"
                    ? "Время, мин : сек (необязательно)"
                    : measure === "reps"
                      ? "Повторения (необязательно)"
                      : "Дистанция (необязательно)"}
            </p>

            <div className="program-scheme-run__stepper">
                {kind !== "seconds" ? (
                    <TimeInput value={extra} label="Время" onChange={onExtra} />
                ) : measure === "reps" ? (
                    <CountInput
                        value={extra}
                        max={MAX_CARDIO_REPS}
                        label="Сколько повторений сделано за это время"
                        onChange={onExtra}
                    />
                ) : (
                    <DistanceInput
                        value={extra}
                        label="Дистанция за это время"
                        inputClassName={INPUT_CLASS}
                        onChange={(next) => onExtra(next ?? 0)}
                    />
                )}
            </div>
        </>
    );
}
