import {
    useEffect,
    useLayoutEffect,
    useRef,
    useState,
    type CSSProperties,
    type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import "../../styles/components/exercise-volume-chart.css";

import { formatShortDate } from "../../utils/exerciseStats";

export type BarSegment = {
    /** Уникален в пределах столбца. */
    key: string;
    value: number;
    className?: string;
    color?: string;
    ariaLabel: string;
    tooltip: ReactNode;
};

export type BarColumn = {
    date: string;
    value: number;
    /** Снизу вверх. */
    segments: BarSegment[];
};

export type LegendItem = {
    key: string;
    label: string;
    className?: string;
    color?: string;
};

type StackedBarChartProps = {
    title: string;
    columns: BarColumn[];
    legend: LegendItem[];
    /** Значение, соответствующее полной высоте; по умолчанию — наибольшее
     *  из показанных. Нужно, чтобы при прокрутке масштаб не менялся. */
    scaleMax?: number;
    emptyText: string;
};

/** Наименьшая высота участка и зазор между участками (как в стилях). */
const SEGMENT_MIN_PX = 6;
const SEGMENT_GAP_PX = 2;

type Active = {
    key: string;
    content: ReactNode;
    anchor: DOMRect;
    /** Выбран нажатием: подсказка остаётся, когда курсор ушёл. */
    pinned: boolean;
};

/** Подсказка выводится в body: карточка и прокрутка графика её бы обрезали. */
function Tooltip({ active }: { active: Active }) {
    const ref = useRef<HTMLDivElement>(null);

    // Размер подсказки зависит от содержимого, поэтому место выбирается
    // после отрисовки: над участком, а если не помещается — под ним.
    useLayoutEffect(() => {
        const element = ref.current;

        if (!element) {
            return;
        }

        const { anchor } = active;
        const gap = 8;
        const width = element.offsetWidth;
        const height = element.offsetHeight;
        const center = anchor.left + anchor.width / 2;
        const left = Math.max(
            gap,
            Math.min(center - width / 2, window.innerWidth - width - gap)
        );
        const above = anchor.top - gap - height;
        const below = anchor.bottom + gap;
        const top =
            above >= gap
                ? above
                : Math.max(gap, Math.min(below, window.innerHeight - height - gap));

        element.style.left = `${left}px`;
        element.style.top = `${top}px`;
    }, [active]);

    return createPortal(
        <div ref={ref} role="tooltip" className="volume-tooltip">
            {active.content}
        </div>,
        document.body
    );
}

/**
 * Столбчатый график по датам: столбец складывается из участков, по
 * наведению или нажатию на участок появляется подсказка. Занимает всю
 * высоту родителя; когда дат много, прокручивается по горизонтали.
 */
export default function StackedBarChart({
    title,
    columns,
    legend,
    scaleMax,
    emptyText,
}: StackedBarChartProps) {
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

    if (columns.length === 0) {
        return (
            <div className="volume-chart volume-chart--empty">
                {emptyText}
            </div>
        );
    }

    const max = scaleMax ?? Math.max(...columns.map((column) => column.value));

    function show(element: HTMLElement, key: string, content: ReactNode, pinned: boolean) {
        setActive({
            key,
            content,
            anchor: element.getBoundingClientRect(),
            pinned,
        });
    }

    return (
        <figure className="volume-chart">
            <figcaption className="volume-chart__title">
                {title}
            </figcaption>

            {/* row-reverse в стилях: прокрутка сразу стоит на свежих датах. */}
            <div className="volume-chart__scroll" tabIndex={0}>
                <ol className="volume-chart__bars">
                    {columns.map((point) => (
                        <li key={point.date} className="volume-chart__column">
                            <div className="volume-chart__track">
                                <span className="volume-chart__value">
                                    {point.value}
                                </span>

                                <div
                                    className="volume-chart__bar"
                                    style={{
                                        height: `${(point.value / max) * 82}%`,
                                        // Участки малого столбца не должны
                                        // наезжать на подпись.
                                        minHeight:
                                            point.segments.length *
                                                (SEGMENT_MIN_PX + SEGMENT_GAP_PX) -
                                            SEGMENT_GAP_PX,
                                    }}
                                >
                                    {point.segments.map((segment) => {
                                        const key = `${point.date}:${segment.key}`;
                                        const isActive = active?.key === key;

                                        return (
                                            <button
                                                key={key}
                                                type="button"
                                                className={[
                                                    "volume-chart__segment",
                                                    segment.className ?? "",
                                                    isActive ? "is-active" : "",
                                                ].join(" ")}
                                                style={{
                                                    flexGrow: segment.value,
                                                    ...swatchStyle(segment.color),
                                                }}
                                                aria-label={segment.ariaLabel}
                                                aria-pressed={isActive && active.pinned}
                                                onPointerEnter={(event) => {
                                                    if (event.pointerType === "mouse" && !active?.pinned) {
                                                        show(event.currentTarget, key, segment.tooltip, false);
                                                    }
                                                }}
                                                onPointerLeave={() =>
                                                    setActive((current) =>
                                                        current?.pinned ? current : null
                                                    )
                                                }
                                                onFocus={(event) => {
                                                    if (event.currentTarget.matches(":focus-visible")) {
                                                        show(event.currentTarget, key, segment.tooltip, false);
                                                    }
                                                }}
                                                onBlur={() => setActive(null)}
                                                onClick={(event) => {
                                                    // Карточки вокруг графика не должны реагировать.
                                                    event.stopPropagation();

                                                    if (isActive && active.pinned) {
                                                        setActive(null);
                                                    } else {
                                                        show(event.currentTarget, key, segment.tooltip, true);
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
                {legend.map((item) => (
                    <li key={item.key}>
                        <span
                            className={`volume-chart__swatch ${item.className ?? ""}`}
                            style={swatchStyle(item.color)}
                        />
                        {item.label}
                    </li>
                ))}
            </ul>

            {active && <Tooltip active={active} />}
        </figure>
    );
}

function swatchStyle(color?: string): CSSProperties {
    return color ? { background: color } : {};
}
