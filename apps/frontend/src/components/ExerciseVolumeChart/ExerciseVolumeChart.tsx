import StackedBarChart, {
    type BarColumn,
} from "../StackedBarChart/StackedBarChart";

import {
    formatCardioValue,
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
    /** Вес снаряда: другие подписи и цвет. */
    apparatus?: boolean;
    /** Кардио: дистанция и время подписываются по-своему, нагрузки нет. */
    plain?: boolean;
    emptyText?: string;
};

const METRIC_TITLES: Record<VolumeMetric, string> = {
    reps: "Повторения по датам",
    seconds: "Секунды по датам",
    meters: "Дистанция по датам",
};

const METRIC_FORMS: Record<VolumeMetric, [string, string, string]> = {
    reps: ["повторение", "повторения", "повторений"],
    seconds: ["секунда", "секунды", "секунд"],
    meters: ["метр", "метра", "метров"],
};

const LEGEND: { kind: LoadKind; label: string }[] = [
    { kind: "assist", label: "С помощью" },
    { kind: "body", label: "Свой вес" },
    { kind: "added", label: "Утяжеление" },
];

const APPARATUS_LEGEND = [
    { kind: "unknown", label: "Вес не указан" },
    { kind: "apparatus", label: "С весом" },
];

const describeValue = (value: number, metric: VolumeMetric, plain: boolean) =>
    plain && metric !== "reps"
        ? formatCardioValue(value, metric)
        : `${value} ${pluralizeRu(value, METRIC_FORMS[metric])}`;

/**
 * График объёма одного упражнения по датам тренировок: столбец делится на
 * участки по нагрузке.
 */
export default function ExerciseVolumeChart({
    points,
    metric,
    scaleMax,
    apparatus = false,
    plain = false,
    emptyText = "Объём не записан: укажите подходы в схеме тренировки",
}: ExerciseVolumeChartProps) {
    // У снаряда только «с весом» и «вес не указан».
    const classOf = (weightKg: number) =>
        plain
            ? "body"
            : apparatus
            ? weightKg
                ? "apparatus"
                : "unknown"
            : getLoadKind(weightKg);
    const legend = apparatus ? APPARATUS_LEGEND : LEGEND;
    const kinds = new Set<string>(
        points.flatMap((point) =>
            point.segments.map((segment) => classOf(segment.weightKg))
        )
    );

    const columns: BarColumn[] = points.map((point) => ({
        date: point.date,
        value: point.value,
        label: plain ? formatCardioValue(point.value, metric) : undefined,
        segments: point.segments.map((segment) => ({
            key: String(segment.weightKg),
            value: segment.value,
            className: `volume-chart__segment--${classOf(segment.weightKg)}`,
            ariaLabel: `${formatFullDate(point.date)}: ${describeValue(segment.value, metric, plain)}${plain ? "" : `, ${formatLoad(segment.weightKg, apparatus)}`}`,
            tooltip: (
                <>
                    <span className="volume-tooltip__date">
                        {formatFullDate(point.date)}
                    </span>
                    <strong>{describeValue(segment.value, metric, plain)}</strong>
                    {!plain && (
                        <span>{formatLoad(segment.weightKg, apparatus)}</span>
                    )}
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
            title={
                plain && metric === "seconds"
                    ? "Время по датам"
                    : METRIC_TITLES[metric]
            }
            columns={columns}
            legend={legend.filter((item) => !plain && kinds.has(item.kind)).map(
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
