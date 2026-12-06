import "../../styles/components/profile-volume.css";

import StackedBarChart, {
    type BarColumn,
} from "../StackedBarChart/StackedBarChart";

import {
    movementTypeColors,
    movementTypeLabels,
    movementTypes,
} from "../../constants/movementTypes";
import type { MovementType } from "../../types/exercise";
import { formatFullDate } from "../../utils/exerciseStats";
import { pluralizeRu } from "../../utils/pluralize";
import type {
    TrainingDay,
    TrainingSelection,
    TypeVolume,
} from "../../utils/trainingVolume";

type ProfileVolumeProps = {
    days: TrainingDay[];
    selection: TrainingSelection;
    onSelect: (selection: TrainingSelection) => void;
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

function DayDetails({ day }: { day: TrainingDay }) {
    return (
        <>
            <span className="volume-tooltip__date">
                {formatFullDate(day.date)} · весь день
            </span>

            <strong>
                {day.reps > 0 ? describeReps(day.reps) : "Повторений нет"}
            </strong>

            {day.types.length > 0 && (
                <ul className="volume-tooltip__list">
                    {day.types.map((volume) => (
                        <li key={volume.type}>
                            <span className="volume-tooltip__type">
                                <span
                                    className="volume-chart__swatch"
                                    style={{ background: movementTypeColors[volume.type] }}
                                />
                                {movementTypeLabels[volume.type]}
                            </span>
                            <span>{volume.reps}</span>
                        </li>
                    ))}
                </ul>
            )}
        </>
    );
}

/**
 * Общий тренировочный объём: повторения за каждую тренировочную дату,
 * разделённые по типам движения. Можно выбрать участок или весь день.
 */
export default function ProfileVolume({
    days,
    selection,
    onSelect,
}: ProfileVolumeProps) {
    const columns: BarColumn[] = days.map((day) => ({
        date: day.date,
        value: day.reps,
        ariaLabel: `${formatFullDate(day.date)}, весь день: ${describeReps(day.reps)}`,
        tooltip: <DayDetails day={day} />,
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
                selected={{ date: selection.date, segmentKey: selection.type }}
                onSelect={({ date, segmentKey }) =>
                    onSelect({
                        date,
                        type: segmentKey as MovementType | undefined,
                    })
                }
                emptyText="Повторений пока нет"
            />
        </div>
    );
}
