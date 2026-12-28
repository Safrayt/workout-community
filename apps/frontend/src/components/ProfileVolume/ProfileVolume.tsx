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

/** То, что в повторения не входит, отмечается под столбцом значком. */
const MARKERS = [
    {
        key: "cardio",
        note: "Было кардио",
        label: "кардио",
        // Сердце.
        icon: "M12 21s-8-5.1-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.9-8 11-8 11z",
        happened: (day: TrainingDay) => day.exercises.some((item) => item.isCardio),
    },
    {
        key: "stretching",
        note: "Была растяжка",
        label: "растяжка",
        // Человек с поднятыми руками.
        icon: "M12 1.5a2.8 2.8 0 1 1 0 5.600 2.800 2.800 0 0 1 0-5.600zM2.5 5l7 3.500h5l7-3.500 1.500 3-7 4v3l2.500 7.500h-3.500L12 16.500l-3 6H5.500L8 15v-3l-7-4z",
        happened: (day: TrainingDay) =>
            day.exercises.some((item) => item.isStretching),
    },
] as const;

const markersOf = (day: TrainingDay) =>
    MARKERS.filter((marker) => marker.happened(day));

function DayDetails({ day }: { day: TrainingDay }) {
    return (
        <>
            <span className="volume-tooltip__date">
                {formatFullDate(day.date)} · весь день
            </span>

            <strong>
                {day.reps > 0 ? describeReps(day.reps) : "Повторений нет"}
            </strong>

            {markersOf(day).map((marker) => (
                <span key={marker.key} className="volume-tooltip__date">
                    {marker.note}
                </span>
            ))}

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
        markers: markersOf(day).map((marker) => ({
            key: marker.key,
            label: `${formatFullDate(day.date)}: ${marker.label}`,
            color: movementTypeColors[marker.key],
            icon: marker.icon,
        })),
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
                legend={movementTypes.filter(
                    (type) =>
                        usedTypes.has(type.key) ||
                        MARKERS.some(
                            (marker) =>
                                marker.key === type.key &&
                                days.some(marker.happened)
                        )
                )}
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
