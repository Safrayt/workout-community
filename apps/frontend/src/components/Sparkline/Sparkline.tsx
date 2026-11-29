import { useLayoutEffect, useRef, useState } from "react";

type SparklineProps = {
    /** Значения по времени (уже в нужном порядке, обычно ascending). */
    values: number[];

    /** Цвет линии и заливки — цвет типа движения упражнения. */
    color?: string;
};

// Мини-версия графика «Динамика объёма» со страницы статистики:
// линия с заливкой от нуля, без осей, подписей и значений — чистый
// сжатый тренд для плашки. Рисуем сами на SVG.
const WIDTH = 120;
const HEIGHT = 40;
const PAD = { top: 6, right: 6, bottom: 6, left: 6 };

/**
 * Спарклайн динамики объёма: тренд суммарного объёма по тренировкам.
 * Масштаб всегда от нуля — как на большом графике, начало отсчёта
 * фиксировано.
 */
export default function Sparkline({ values, color }: SparklineProps) {
    const svgRef = useRef<SVGSVGElement>(null);

    // Коэффициенты растяжения viewBox: точка-окружность в preserveAspectRatio="none"
    // превращалась в эллипс — компенсируем радиусами.
    const [stretch, setStretch] = useState({ x: 1, y: 1 });

    useLayoutEffect(() => {
        const el = svgRef.current;

        if (!el) {
            return;
        }

        const update = () => {
            const rect = el.getBoundingClientRect();

            if (rect.width > 0 && rect.height > 0) {
                setStretch({
                    x: WIDTH / rect.width,
                    y: HEIGHT / rect.height,
                });
            }
        };

        update();

        const observer = new ResizeObserver(update);
        observer.observe(el);

        return () => observer.disconnect();
    }, []);

    if (values.length === 0) {
        return null;
    }

    const max = Math.max(...values);
    // От нуля, как на большом графике; деление на ноль не даём.
    const span = max || 1;

    const innerWidth = WIDTH - PAD.left - PAD.right;
    const innerHeight = HEIGHT - PAD.top - PAD.bottom;

    const x = (index: number) =>
        values.length === 1
            ? PAD.left + innerWidth / 2
            : PAD.left + (index / (values.length - 1)) * innerWidth;

    const y = (value: number) =>
        PAD.top + (1 - value / span) * innerHeight;

    const coords = values.map((value, index) => [x(index), y(value)]);
    const path = coords
        .map(
            ([cx, cy], index) =>
                `${index === 0 ? "M" : "L"}${cx},${cy}`
        )
        .join(" ");

    // Заливка под линией — до нулевой линии, как на странице статистики.
    const zeroY = PAD.top + innerHeight;
    const areaPath =
        values.length > 1
            ? `${path} L${coords[coords.length - 1][0]},${zeroY} L${coords[0][0]},${zeroY} Z`
            : null;

    const [lastX, lastY] = coords[coords.length - 1];
    const lineColor = color ?? "currentColor";

    return (
        <svg
            ref={svgRef}
            className="sparkline-chart"
            viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
            preserveAspectRatio="none"
            role="img"
            aria-label={`Динамика объёма: от 0 до ${max}`}
        >
            {
                areaPath && (
                    <path
                        d={areaPath}
                        stroke="none"
                        style={{
                            fill: `color-mix(in srgb, ${lineColor} 12%, transparent)`,
                        }}
                    />
                )
            }

            {
                values.length > 1 && (
                    <path
                        d={path}
                        fill="none"
                        stroke={lineColor}
                        strokeWidth={1.5}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                    />
                )
            }

            <ellipse
                cx={lastX}
                cy={lastY}
                rx={2.5 * stretch.x}
                ry={2.5 * stretch.y}
                fill={lineColor}
            />
        </svg>
    );
}
