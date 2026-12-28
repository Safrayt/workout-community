import { useState } from "react";

import Input from "../ui/Input/Input";

import { exerciseDirections, isBodyweightDirection } from "../../constants/exerciseDirections";
import { strengthMovementTypes } from "../../constants/movementTypes";
import type { Exercise } from "../../types/exercise";
import type { MarathonSelection } from "../../types/marathon";
import { toggleExercise, toggleType } from "../../utils/marathon";

type Props = {
    exercises: Exercise[];
    value: MarathonSelection;
    onChange: (value: MarathonSelection) => void;
};

/**
 * Упражнения в зачёт: строка на каждый тип движения, под ней — свёрнутый
 * список его упражнений.
 */
export default function MarathonExercisePicker({
    exercises,
    value,
    onChange,
}: Props) {
    const [query, setQuery] = useState("");
    const [opened, setOpened] = useState<string[]>([]);
    const needle = query.trim().toLowerCase();

    return (
        <fieldset className="marathon-picker">
            <legend className="marathon-picker__legend">Упражнения в зачёт</legend>

            <Input
                id="marathon-exercise-search"
                type="search"
                aria-label="Найти упражнение по названию"
                placeholder="Найти упражнение по названию"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
            />

            <p className="marathon-muted">
                Галочка у типа движения выбирает его целиком, включая
                упражнения, которые добавят в базу позже. Разверните тип, чтобы
                выбрать отдельные.
                Эспандеры, веса и тренажёры в тип движения не входят: их отмечают
                по одному.
            </p>

            {strengthMovementTypes.map((type) => {
                const own = exercises.filter(
                    (exercise) => exercise.movementType === type.key
                );
                const shown = own.filter((exercise) =>
                    [exercise.name, ...(exercise.otherNames ?? [])]
                        .join(" ")
                        .toLowerCase()
                        .includes(needle)
                );

                if (needle && shown.length === 0) {
                    return null;
                }

                const isFull = value.movementTypes.includes(type.key);
                const count = own.filter((exercise) =>
                    value.exerciseIds.includes(exercise.id)
                ).length;
                const isOpen = needle !== "" || opened.includes(type.key);

                return (
                    <div key={type.key} className="marathon-picker__type">
                        <div className="marathon-picker__head">
                            <label className="marathon-picker__check">
                                <input
                                    type="checkbox"
                                    aria-label={`${type.label}: всё движение`}
                                    checked={isFull}
                                    ref={(input) => {
                                        if (input) {
                                            input.indeterminate = !isFull && count > 0;
                                        }
                                    }}
                                    onChange={() =>
                                        onChange(toggleType(value, exercises, type.key))
                                    }
                                />
                            </label>

                            <button
                                type="button"
                                className="marathon-picker__toggle"
                                aria-expanded={isOpen}
                                onClick={() =>
                                    setOpened((current) =>
                                        current.includes(type.key)
                                            ? current.filter((key) => key !== type.key)
                                            : [...current, type.key]
                                    )
                                }
                            >
                                <span
                                    className="marathon-swatch"
                                    style={{ background: type.color }}
                                />
                                <span className="marathon-picker__name">{type.label}</span>
                                <span className="marathon-muted">
                                    {isFull
                                        ? count > 0
                                            ? `всё движение + ${count}`
                                            : "всё движение"
                                        : count > 0
                                          ? `${count} из ${own.length}`
                                          : `${own.length} упр.`}
                                </span>
                                <span aria-hidden="true">{isOpen ? "▴" : "▾"}</span>
                            </button>
                        </div>

                        {isOpen && (
                            <div className="marathon-picker__list">
                                {shown.map((exercise) => (
                                    <label key={exercise.id} className="marathon-picker__item">
                                        <input
                                            type="checkbox"
                                            checked={
                                                (isFull && isBodyweightDirection(exercise.direction)) ||
                                                value.exerciseIds.includes(exercise.id)
                                            }
                                            onChange={() =>
                                                onChange(
                                                    toggleExercise(value, exercises, exercise)
                                                )
                                            }
                                        />
                                        {exercise.name}
                                        {exercise.direction !== "workout" && (
                                            <span className="marathon-muted">
                                                {" "}
                                                ·{" "}
                                                {exerciseDirections.find(
                                                    (item) => item.key === exercise.direction
                                                )?.label.toLowerCase()}
                                            </span>
                                        )}
                                    </label>
                                ))}
                            </div>
                        )}
                    </div>
                );
            })}
        </fieldset>
    );
}
