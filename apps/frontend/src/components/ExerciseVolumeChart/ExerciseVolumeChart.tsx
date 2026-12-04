import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import "../../styles/components/exercise-volume-chart.css";

import {
    formatFullDate,
    formatLoad,
    formatShortDate,
    getLoadKind,
    type LoadKind,
    type VolumeMetric,
    type VolumePoint,
    type VolumeSegment,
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

type Active = {
    key: string;
    date: string;
    segment: VolumeSegment;
    anchor: DOMRect;
    /** Выбран нажатием: подсказка остаётся, когда курсор ушёл. */
    pinned: boolean;
};

const describeValue = (value: number, metric: VolumeMetric) =>
    `${value} ${pluralizeRu(value, METRIC_FORMS[metric])}`;

/** Подсказка выводится в body: карточка и прокрутка графика её бы обрезали. */
function Tooltip({ active, metric }: { active: Active; metric: VolumeMetric }) {
    const { anchor, segment } = active;
    const half = 100;
    const center = anchor.left + anchor.width / 2;
    const left = Math.min(Math.max(center, half), window.innerWidth - half);
    const below = anchor.top < 110;

    return createPortal(
        <div
            role="tooltip"
            className={`volume-tooltip${below ? " volume-tooltip--below" : ""}`}
            style={{ left, top: below ? anchor.bottom : anchor.top }}
        >
            <span className="volume-tooltip__date">
                {formatFullDate(active.date)}
            </span>
            <strong>{describeValue(segment.value, metric)}</strong>
            <span>{formatLoad(segment.weightKg)}</span>
            <span className="volume-tooltip__date">
                {segment.sets}{" "}
                {pluralizeRu(segment.sets, ["подход", "подхода", "подходов"])}
            </span>
        </div>,
        document.body
    );
}

/**
 * Столбчатый график объёма упражнения по датам тренировок: столбец делится
 * на участки по нагрузке. Занимает всю высоту родителя; когда дат много,
 * прокручивается по горизонтали.
 */
export default function ExerciseVolumeChart({
    points,
    metric,
    scaleMax,
    emptyText = "Объём не записан: укажите подходы в схеме тренировки",
}: ExerciseVolumeChartProps) {
    const [active, setActive] = useState<Active | null>(null);
    const isOpen = active !== null;

    // Подсказка привязана к месту на экране: при прокрутке, нажатии мимо
    // и Escape она закрывается.
    useEffect(() => {
        if (!isOpen) {
            return;
        }

        const close = () => setActive(null);
        const onPointerDown = (event: PointerEvent) => {
            if (!(event.target as Element).closest(".volume-chart__segment")) {
                close();
            }
        };
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                close();
            }
        };

        window.addEventListener("scroll", close, true);
        window.addEventListener("resize", close);
        document.addEventListener("pointerdown", onPointerDown);
        document.addEventListener("keydown", onKeyDown);

        return () => {
            window.removeEventListener("scroll", close, true);
            window.removeEventListener("resize", close);
            document.removeEventListener("pointerdown", onPointerDown);
            document.removeEventListener("keydown", onKeyDown);
        };
    }, [isOpen]);

    if (points.length === 0) {
        return (
            <div className="volume-chart volume-chart--empty">
                {emptyText}
            </div>
        );
    }

    const max = scaleMax ?? Math.max(...points.map((point) => point.value));
    const kinds = new Set(
        points.flatMap((point) =>
            point.segments.map((segment) => getLoadKind(segment.weightKg))
        )
    );

    function show(
        element: HTMLElement,
        date: string,
        segment: VolumeSegment,
        pinned: boolean
    ) {
        setActive({
            key: `${date}:${segment.weightKg}`,
            date,
            segment,
            anchor: element.getBoundingClientRect(),
            pinned,
        });
    }

    return (
        <figure className="volume-chart">
            <figcaption className="volume-chart__title">
                {METRIC_TITLES[metric]}
            </figcaption>

            {/* row-reverse в стилях: прокрутка сразу стоит на свежих датах. */}
            <div className="volume-chart__scroll" tabIndex={0}>
                <ol className="volume-chart__bars">
                    {points.map((point) => (
                        <li key={point.date} className="volume-chart__column">
                            <div className="volume-chart__track">
                                <span className="volume-chart__value">
                                    {point.value}
                                </span>

                                <div
                                    className="volume-chart__bar"
                                    style={{
                                        height: `${(point.value / max) * 82}%`,
                                    }}
                                >
                                    {point.segments.map((segment) => {
                                        const key = `${point.date}:${segment.weightKg}`;
                                        const isActive = active?.key === key;

                                        return (
                                            <button
                                                key={key}
                                                type="button"
                                                className={[
                                                    "volume-chart__segment",
                                                    `volume-chart__segment--${getLoadKind(segment.weightKg)}`,
                                                    isActive ? "is-active" : "",
                                                ].join(" ")}
                                                style={{ flexGrow: segment.value }}
                                                aria-label={`${formatFullDate(point.date)}: ${describeValue(segment.value, metric)}, ${formatLoad(segment.weightKg)}`}
                                                aria-pressed={isActive && active.pinned}
                                                onPointerEnter={(event) => {
                                                    if (event.pointerType === "mouse" && !active?.pinned) {
                                                        show(event.currentTarget, point.date, segment, false);
                                                    }
                                                }}
                                                onPointerLeave={() =>
                                                    setActive((current) =>
                                                        current?.pinned ? current : null
                                                    )
                                                }
                                                onFocus={(event) => {
                                                    if (event.currentTarget.matches(":focus-visible")) {
                                                        show(event.currentTarget, point.date, segment, false);
                                                    }
                                                }}
                                                onBlur={() => setActive(null)}
                                                onClick={(event) => {
                                                    // Карточки вокруг графика не должны реагировать.
                                                    event.stopPropagation();

                                                    if (isActive && active.pinned) {
                                                        setActive(null);
                                                    } else {
                                                        show(event.currentTarget, point.date, segment, true);
                                                    }
                                                }}
                                            />
                                        );
                                    })}
                                </div>
                            </div>

                            <span className="volume-chart__date">
                                {formatShortDate(point.date)}
                            </span>
                        </li>
                    ))}
                </ol>
            </div>

            <ul className="volume-chart__legend">
                {LEGEND.filter((item) => kinds.has(item.kind)).map((item) => (
                    <li key={item.kind}>
                        <span
                            className={`volume-chart__swatch volume-chart__segment--${item.kind}`}
                        />
                        {item.label}
                    </li>
                ))}
            </ul>

            {active && <Tooltip active={active} metric={metric} />}
        </figure>
    );
}
