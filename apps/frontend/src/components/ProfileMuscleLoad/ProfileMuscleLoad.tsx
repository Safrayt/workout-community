import "../../styles/components/profile-muscle-load.css";

import MuscleMap from "../MuscleMap/MuscleMap";
import MuscleMapLegend from "../MuscleMapLegend/MuscleMapLegend";
import Button from "../ui/Button/Button";

import {
    movementTypeColors,
    movementTypeLabels,
} from "../../constants/movementTypes";
import { muscleGroupLabels, muscleGroups } from "../../constants/muscleGroups";
import type { MovementType, MuscleGroupKey } from "../../types/exercise";
import { formatDistance, formatTime } from "../../utils/cardio";
import { formatFullDate } from "../../utils/exerciseStats";
import {
    getMuscles,
    getSelectedExercises,
    type DayExercise,
    type TrainingDay,
} from "../../utils/trainingVolume";

type ProfileMuscleLoadProps = {
    day: TrainingDay;
    /** Выбранный тип движения; без него показан весь день. */
    type?: MovementType;
    onSelectWholeDay: () => void;
};

/** Мышцы в порядке сверху вниз по телу, как в списках упражнений. */
function namesOf(keys: MuscleGroupKey[]): string {
    const set = new Set(keys);

    return muscleGroups
        .filter((group) => set.has(group.key))
        .map((group) => muscleGroupLabels[group.key])
        .join(", ");
}

function describeExercise({
    name,
    reps,
    seconds,
    meters,
    isCardio,
    isStretching,
}: DayExercise): string {
    const volume = [
        meters > 0 ? formatDistance(meters) : "",
        reps > 0 ? `${reps} повт.` : "",
        seconds > 0
            ? isCardio || (isStretching && seconds >= 60)
                ? formatTime(seconds)
                : `${seconds} сек.`
            : "",
    ]
        .filter(Boolean)
        .join(", ");

    return volume ? `${name} — ${volume}` : name;
}

/**
 * Карта мышц для выбора на графике объёма: всего тренировочного дня или
 * одного типа движения в нём. Мышцы берутся из базы упражнений.
 */
export default function ProfileMuscleLoad({
    day,
    type,
    onSelectWholeDay,
}: ProfileMuscleLoadProps) {
    const exercises = getSelectedExercises(day, type);
    const { target, auxiliary } = getMuscles(exercises);
    const hasMuscles = target.length > 0 || auxiliary.length > 0;

    return (
        <div className="profile-muscle-load">
            <div className="profile-muscle-load__selection" aria-live="polite">
                <strong>{formatFullDate(day.date)}</strong>

                {type ? (
                    <>
                        <span className="profile-muscle-load__type">
                            <span
                                className="profile-muscle-load__swatch"
                                style={{ background: movementTypeColors[type] }}
                            />
                            {movementTypeLabels[type]}
                        </span>

                        <Button
                            type="button"
                            variant="outline"
                            onClick={onSelectWholeDay}
                        >
                            Весь день
                        </Button>
                    </>
                ) : (
                    <span>Весь день</span>
                )}
            </div>

            <div className="profile-muscle-load__body">
                <div className="profile-muscle-load__map">
                    <MuscleMap
                        targetMuscles={target}
                        auxiliaryMuscles={auxiliary}
                    />
                </div>

                <div className="profile-muscle-load__text">
                    {hasMuscles ? (
                        <>
                            <MuscleMapLegend
                                items={
                                    auxiliary.length > 0
                                        ? ["target", "auxiliary"]
                                        : ["target"]
                                }
                            />

                            <p>
                                <strong>Целевые:</strong> {namesOf(target) || "—"}
                            </p>

                            {auxiliary.length > 0 && (
                                <p>
                                    <strong>Вспомогательные:</strong>{" "}
                                    {namesOf(auxiliary)}
                                </p>
                            )}
                        </>
                    ) : (
                        <p className="profile-muscle-load__note">
                            У выбранных упражнений в базе не указаны мышцы.
                        </p>
                    )}

                    <p>
                        <strong>Упражнения:</strong>
                    </p>

                    <ul className="profile-muscle-load__exercises">
                        {exercises.map((item) => (
                            <li key={item.id}>{describeExercise(item)}</li>
                        ))}
                    </ul>

                    <p className="profile-muscle-load__note">
                        Выберите на графике объёма день (нажатие над столбцом
                        или на дату) или отдельный участок столбца. Карта
                        показывает, какие мышцы нагружают выбранные упражнения,
                        а не фактический объём.
                    </p>
                </div>
            </div>
        </div>
    );
}
