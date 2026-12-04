import StackedBarChart, {
    type BarColumn,
} from "../StackedBarChart/StackedBarChart";

import {
    formatFullDate,
    formatLoad,
    getLoadKind,
    type LoadKind,
    type VolumeMetric,
    type VolumePoint,
} from "../../utils/exerciseStats";
import { pluralizeRu } from "../../utils/pluralize";

type ExerciseVolumeChartProps = {
    points: VolumePoint[];
    metric: VolumeMetric;
    /** Значение, соответствующее полной высоте; по умолчанию — наибольшее
     *  из показанных. Нужно, чтобы при прокрутке масштаб не менялся. */
    scaleMax?: number;
    emptyText?: string;
};

const METRIC_TITLES: Record<VolumeMetric, string> = {
    reps: "Повторения по датам",
    seconds: "Секунды по датам",
};

const METRIC_FORMS: Record<VolumeMetric, [string, string, string]> = {
    reps: ["повторение", "повторения", "повторений"],
    seconds: ["секунда", "секунды", "секунд"],
};

const LEGEND: { kind: LoadKind; label: string }[] = [
    { kind: "assist", label: "С помощью" },
    { kind: "body", label: "Свой вес" },
    { kind: "added", label: "Утяжеление" },
];

const describeValue = (value: number, metric: VolumeMetric) =>
    `${value} ${pluralizeRu(value, METRIC_FORMS[metric])}`;

/**
 * График объёма одного упражнения по датам тренировок: столбец делится на
 * участки по нагрузке.
 */
export default function ExerciseVolumeChart({
    points,
    metric,
    scaleMax,
    emptyText = "Объём не записан: укажите подходы в схеме тренировки",
}: ExerciseVolumeChartProps) {
    const kinds = new Set(
        points.flatMap((point) =>
            point.segments.map((segment) => getLoadKind(segment.weightKg))
        )
    );

    const columns: BarColumn[] = points.map((point) => ({
        date: point.date,
        value: point.value,
        segments: point.segments.map((segment) => ({
            key: String(segment.weightKg),
            value: segment.value,
            className: `volume-chart__segment--${getLoadKind(segment.weightKg)}`,
            ariaLabel: `${formatFullDate(point.date)}: ${describeValue(segment.value, metric)}, ${formatLoad(segment.weightKg)}`,
            tooltip: (
                <>
                    <span className="volume-tooltip__date">
                        {formatFullDate(point.date)}
                    </span>
                    <strong>{describeValue(segment.value, metric)}</strong>
                    <span>{formatLoad(segment.weightKg)}</span>
                    <span className="volume-tooltip__date">
                        {segment.sets}{" "}
                        {pluralizeRu(segment.sets, ["подход", "подхода", "подходов"])}
                    </span>
                </>
            ),
        })),
    }));

    return (
        <StackedBarChart
            title={METRIC_TITLES[metric]}
            columns={columns}
            legend={LEGEND.filter((item) => kinds.has(item.kind)).map(
                (item) => ({
                    key: item.kind,
                    label: item.label,
                    className: `volume-chart__segment--${item.kind}`,
                })
            )}
            scaleMax={scaleMax}
            emptyText={emptyText}
        />
    );
}
