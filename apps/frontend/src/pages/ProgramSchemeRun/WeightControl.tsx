import { useState } from "react";

import { NumberField } from "../../components/SchemeBlockExercises/fields";
import "../../styles/components/scheme-block-exercises.css";

import { MAX_WEIGHT_KG, formatSignedWeight } from "../../utils/programRun";

// Шаг кнопок «−» и «+»; точное значение можно напечатать.
const WEIGHT_STEP = 0.5;
const MIN_WEIGHT = 0.5;
const DEFAULT_WEIGHT = 5;

/** «Доп. вес +10 кг» или «Помощь 20 кг». */
function weightLabel(weight: number, apparatus: boolean): string {
    const text = formatSignedWeight(weight, apparatus);

    if (apparatus) {
        return `Вес ${text}`;
    }

    return weight > 0
        ? `Доп. вес ${text}`
        : text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Вес одного подхода в помощнике: сколько взяли на самом деле.
 * Положительное число — дополнительный вес, отрицательное — помощь,
 * 0 — без веса.
 */
export default function WeightControl({
    value,
    planned,
    exerciseName,
    apparatus,
    onChange,
}: {
    /** Вес снаряда: без выбора «доп. вес / помощь». */
    apparatus: boolean;
    value: number;
    planned: number;

    /** Для программ чтения с экрана: у «все вместе» весов несколько. */
    exerciseName: string;
    onChange: (value: number) => void;
}) {
    const [isOpen, setIsOpen] = useState(false);
    // Растёт при нажатии «−», «+» и смене вида: поле берёт новое число.
    const [version, setVersion] = useState(0);

    const kg = Math.abs(value);
    const sign = value < 0 ? -1 : 1;

    const set = (next: number) => {
        setVersion((current) => current + 1);
        onChange(next);
    };

    const clamp = (next: number) =>
        Math.min(MAX_WEIGHT_KG, Math.max(MIN_WEIGHT, next));

    const plannedNote =
        value !== planned &&
        (planned === 0
            ? "по плану без веса"
            : `по плану: ${formatSignedWeight(planned, apparatus)}`);

    return (
        <div className="program-scheme-run__weight-control">
            <button
                type="button"
                className={
                    value === 0
                        ? "program-scheme-run__weight-add"
                        : "program-scheme-run__weight"
                }
                aria-expanded={isOpen}
                aria-label={`${exerciseName}: ${value === 0 ? (apparatus ? "указать вес" : "указать вес или помощь") : `${weightLabel(value, apparatus)}, изменить`}`}
                onClick={() => {
                    // У снаряда выбирать нечего: сразу поле с весом.
                    if (apparatus && value === 0 && !isOpen) {
                        set(Math.abs(planned) || DEFAULT_WEIGHT);
                        setIsOpen(true);
                        return;
                    }

                    setIsOpen((current) => !current);
                }}
            >
                {
                    value === 0 ? (
                        apparatus ? "+ Вес" : "+ Вес или помощь"
                    ) : (
                        <>
                            {weightLabel(value, apparatus)}
                            <span
                                className="program-scheme-run__weight-edit"
                                aria-hidden="true"
                            >
                                ✎
                            </span>
                        </>
                    )
                }
            </button>

            {
                plannedNote && (
                    <p className="program-scheme-run__weight-planned">
                        {plannedNote}
                    </p>
                )
            }

            {
                isOpen && (
                    <div className="program-scheme-run__weight-editor">
                        {!apparatus && (
                            <div
                                className="program-scheme-run__weight-kinds"
                                role="group"
                                aria-label="Дополнительный вес или помощь"
                            >
                                {
                                    [
                                        { label: "Без веса", active: value === 0, next: 0 },
                                        { label: "Доп. вес", active: value > 0, next: kg || Math.abs(planned) || DEFAULT_WEIGHT },
                                        { label: "Помощь", active: value < 0, next: -(kg || Math.abs(planned) || DEFAULT_WEIGHT) },
                                    ].map((option) => (
                                        <button
                                            key={option.label}
                                            type="button"
                                            className="program-scheme-run__weight-kind"
                                            aria-pressed={option.active}
                                            onClick={() => set(option.next)}
                                        >
                                            {option.label}
                                        </button>
                                    ))
                                }
                            </div>
                        )}

                        {
                            // У снаряда поле есть всегда: после «Сброса» оно пустое.
                            (apparatus || value !== 0) && (
                                <div className="program-scheme-run__weight-amount">
                                    <button
                                        type="button"
                                        className="program-scheme-run__weight-step"
                                        aria-label={`Меньше на ${WEIGHT_STEP} кг`}
                                        onClick={() => {
                                            // Пустое поле уменьшать некуда.
                                            if (value !== 0) {
                                                set(sign * clamp(kg - WEIGHT_STEP));
                                            }
                                        }}
                                    >
                                        −
                                    </button>

                                    <NumberField
                                        key={version}
                                        label="Вес, кг"
                                        value={kg || undefined}
                                        min={0}
                                        max={MAX_WEIGHT_KG}
                                        decimal
                                        required={!apparatus}
                                        onChange={(next) => {
                                            // Пока печатают «0,5», ноль
                                            // не считается ответом.
                                            if (next) {
                                                onChange(sign * next);
                                            } else if (next === undefined) {
                                                // Стёрли поле у снаряда.
                                                onChange(0);
                                            }
                                        }}
                                    />

                                    <span>кг</span>

                                    <button
                                        type="button"
                                        className="program-scheme-run__weight-step"
                                        aria-label={`Больше на ${WEIGHT_STEP} кг`}
                                        onClick={() => set(sign * clamp(kg + WEIGHT_STEP))}
                                    >
                                        +
                                    </button>
                                </div>
                            )
                        }

                        <p className="program-scheme-run__hint">
                            Этот вес подставится и в следующие подходы
                            упражнения, где по плану тот же вес.
                        </p>

                        {apparatus && (
                            <button
                                type="button"
                                className="program-scheme-run__weight-kind"
                                onClick={() => set(0)}
                            >
                                Сброс
                            </button>
                        )}

                        <button
                            type="button"
                            className="program-scheme-run__weight-kind"
                            onClick={() => setIsOpen(false)}
                        >
                            Свернуть
                        </button>
                    </div>
                )
            }
        </div>
    );
}
