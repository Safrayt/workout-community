import "../../styles/components/profile-volume.css";

import StackedBarChart, {
    type BarColumn,
} from "../StackedBarChart/StackedBarChart";

import {
    movementTypeColors,
    movementTypeLabels,
    movementTypes,
} from "../../constants/movementTypes";
import { useExercises } from "../../context/ExerciseContext";
import { useExerciseStats } from "../../hooks/useExerciseStats";
import { formatFullDate } from "../../utils/exerciseStats";
import { pluralizeRu } from "../../utils/pluralize";
import {
    getTrainingDays,
    type TrainingDay,
    type TypeVolume,
} from "../../utils/trainingVolume";
import { joinWithExercises } from "../../utils/userExercises";

type ProfileVolumeProps = {
    userId: string;
    isOwnProfile: boolean;
};

/** Сколько упражнений перечислять в подсказке. */
const TOOLTIP_EXERCISES = 5;

const describeReps = (reps: number) =>
    `${reps} ${pluralizeRu(reps, ["повторение", "повторения", "повторений"])}`;

function SegmentDetails({ day, volume }: { day: TrainingDay; volume: TypeVolume }) {
    const hidden = volume.exercises.length - TOOLTIP_EXERCISES;

    return (
        <>
            <span className="volume-tooltip__date">
                {formatFullDate(day.date)}
            </span>

            <span className="volume-tooltip__type">
                <span
                    className="volume-chart__swatch"
                    style={{ background: movementTypeColors[volume.type] }}
                />
                {movementTypeLabels[volume.type]}
            </span>

            <strong>{describeReps(volume.reps)}</strong>

            <span className="volume-tooltip__date">
                {volume.sets}{" "}
                {pluralizeRu(volume.sets, ["подход", "подхода", "подходов"])}
            </span>

            <ul className="volume-tooltip__list">
                {volume.exercises.slice(0, TOOLTIP_EXERCISES).map((item) => (
                    <li key={item.id}>
                        <span>{item.name}</span>
                        <span>{item.reps}</span>
                    </li>
                ))}
            </ul>

            {hidden > 0 && (
                <span className="volume-tooltip__date">и ещё {hidden}</span>
            )}

            <span className="volume-tooltip__total">
                Всего за день: {day.reps}
            </span>
        </>
    );
}

/**
 * Общий тренировочный объём: повторения за каждую тренировочную дату,
 * разделённые по типам движения.
 */
export default function ProfileVolume({
    userId,
    isOwnProfile,
}: ProfileVolumeProps) {
    const { exercises, isLoading: isBaseLoading, loadError } = useExercises();
    const stats = useExerciseStats(userId);

    if (stats.error || loadError) {
        return (
            <div className="profile-empty">
                <p>Не удалось загрузить объём. Попробуйте обновить страницу.</p>
            </div>
        );
    }

    if (!stats.data || isBaseLoading) {
        return (
            <div className="profile-empty">
                <p>Загружаем…</p>
            </div>
        );
    }

    const days = getTrainingDays(joinWithExercises(stats.data, exercises));

    if (days.length === 0) {
        return (
            <div className="profile-empty">
                <p>
                    {isOwnProfile
                        ? "Здесь появится объём, когда в тренировочных записях будут подходы с повторениями."
                        : "В тренировочных записях пользователя пока нет повторений."}
                </p>
            </div>
        );
    }

    const columns: BarColumn[] = days.map((day) => ({
        date: day.date,
        value: day.reps,
        segments: day.types.map((volume) => ({
            key: volume.type,
            value: volume.reps,
            color: movementTypeColors[volume.type],
            ariaLabel: `${formatFullDate(day.date)}: ${movementTypeLabels[volume.type]}, ${describeReps(volume.reps)}`,
            tooltip: <SegmentDetails day={day} volume={volume} />,
        })),
    }));

    const usedTypes = new Set(
        days.flatMap((day) => day.types.map((volume) => volume.type))
    );

    return (
        <div className="profile-volume">
            <StackedBarChart
                title="Повторения по датам тренировок"
                columns={columns}
                legend={movementTypes.filter((type) => usedTypes.has(type.key))}
                emptyText="Повторений пока нет"
            />
        </div>
    );
}
