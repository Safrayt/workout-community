import { useEffect, useId, useRef, useState } from "react";

import { formatWeight } from "../../utils/performedExercises";

export type ExerciseChartPoint = {
    /** Дата записи, «ГГГГ-ММ-ДД». */
    date: string;

    /** Значение показателя в записи. */
    total: number;

    /** Название записи — для hover-подписи точки. */
    title?: string;

    /** Количество подходов — техническое поле сводных точек. */
    setsCount?: number;

    /** Вес со знаком: >0 — отягощение, <0 — помощь. */
    weightKg?: number;

    /** Запись дневника — для прямой ссылки на тренировку. */
    entryId?: string;

    /**
     * Тренировки этой даты, сгруппированные по записям — для подсказки
     * агрегированной точки (график объёма): «N тренировка:» и её
     * строки «· 68 повторений · +10 кг».
     */
    trainings?: {
        entryId: string;
        title: string;
        lines: { value: number; weightKg?: number }[];
    }[];
};

type ExerciseVolumeChartProps = {
    /** Точки по дате ascending. */
    points: ExerciseChartPoint[];

    /** Короткая подпись единицы: «повт.» или «с». */
    unitLabel: string;

    /**
     * Что измеряется — для aria-подписи и hover-подписей.
     * По умолчанию «Динамика объёма».
     */
    title?: string;

    /** Сглаженная линия скользящего среднего (окно 3). */
    smooth?: boolean;

    /**
     * Полный диапазон оси X («ГГГГ-ММ-ДД») — обычно вся история:
     * от первой тренировки до сегодня.
     */
    domain?: { from: string; to: string };

    /**
     * Масштаб нижней оси в днях: ширина видимого окна. Прокрутка
     * смещает окно по полному диапазону (панорама оси — сам график
     * не масштабируется и не двигается).
     */
    windowDays?: number;

    /**
     * Полное название единицы для подсказки («повторений», «секунд»,
     * «подходов») — unitLabel короткий, в карточке читается полное.
     */
    tooltipUnit?: string;

    /**
     * Цвет линии и заливки — цвет типа движения упражнения из
     * constants/movementTypes.ts. Без color — фирменный синий.
     */
    color?: string;

    /** Заливка области под линией. */
    area?: boolean;
};

// Рисуем сами, без библиотеки: в проекте её нет, а для линии тренда
// с точками достаточно обычного SVG.
const WIDTH = 640;
const HEIGHT = 260;
const PAD = { top: 24, right: 20, bottom: 34, left: 48 };

/** Минимальный зазор между подписями дат в свободном режиме. */
const MIN_LABEL_GAP = 46;

const MONTHS_GENITIVE = [
    "января",
    "февраля",
    "марта",
    "апреля",
    "мая",
    "июня",
    "июля",
    "августа",
    "сентября",
    "октября",
    "ноября",
    "декабря",
];

/** «ГГГГ-ММ-ДД» → «ДД.ММ» — компактная горизонтальная подпись на оси. */
function formatAxisDate(isoDate: string): string {
    const [year, month, day] = isoDate.split("-");

    if (!year || !month || !day) {
        return isoDate;
    }

    return `${day}.${month}`;
}

/** «ГГГГ-ММ-ДД» → «26 ноября 2026» — дата для подсказки точки. */
function formatLongDate(isoDate: string): string {
    const [year, month, day] = isoDate.split("-");

    if (!year || !month || !day) {
        return isoDate;
    }

    const monthName = MONTHS_GENITIVE[Number(month) - 1] ?? month;

    return `${Number(day)} ${monthName} ${year}`;
}

/** Число без лишних нулей: 12 вместо 12.0, 12.5 как есть. */
function prettyNumber(value: number): string {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** Вес строки подсказки: «+10 кг», «−20 кг, помощь», «+0 кг». У
 *  formatWeight слово «помощь» уже внутри — не дублируем. */
function entryWeightLabel(weightKg?: number): string {
    return weightKg ? formatWeight(weightKg) : "+0 кг";
}

/** «Красивый» шаг делений оси Y: 1/2/2.5/5 × степень десятки. */
function niceStep(roughStep: number): number {
    const magnitude = 10 ** Math.floor(Math.log10(roughStep));

    for (const factor of [1, 2, 2.5, 5, 10]) {
        const step = factor * magnitude;

        if (step >= roughStep) {
            return step;
        }
    }

    return roughStep;
}

/**
 * График динамики объёма по времени.
 *
 * - Ось Y от нуля с горизонтальной сеткой; сверху запас ~15%, чтобы
 *   максимальная точка не упиралась в край.
 * - Ось X: полный диапазон (domain), масштаб — windowDays дней на
 *   экран. Прокрутка смещает видимое окно по оси (панорама), при
 *   смене масштаба — к свежим данным. Метки за пределами окна
 *   обрезаются clipPath и остаются на своих местах шкалы.
 * - Точка выделяется кликом/Enter — закрепляется подсказка: дата,
 *   общий объём, тренировки этой даты со ссылками (в новой вкладке).
 * - Легенда объясняет сплошную линию и пунктир скользящего среднего.
 */
export default function ExerciseVolumeChart({
    points,
    unitLabel,
    title = "Динамика объёма",
    smooth = false,
    domain,
    windowDays,
    tooltipUnit,
    color,
    area = false,
}: ExerciseVolumeChartProps) {
    const scrollRef = useRef<HTMLDivElement>(null);
    const clipId = useId();

    // Индекс выделенной точки; null — выделения нет.
    const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

    // Панорама оси: 0 — самое начало истории, 1 — свежие данные
    // (правый край). Прокрутка смещает ВИДИМОЕ ОКНО по оси — сам
    // график не масштабируется и не двигается.
    const [pan, setPan] = useState(1);

    // При смене диапазона или масштаба — к свежим данным.
    useEffect(() => {
        setPan(1);

        const el = scrollRef.current;

        if (el) {
            el.scrollLeft = el.scrollWidth;
        }
    }, [domain?.from, domain?.to, windowDays]);

    function handleScroll() {
        const el = scrollRef.current;

        if (!el || !windowDays) {
            return;
        }

        const maxScroll = el.scrollWidth - el.clientWidth;

        if (maxScroll > 0) {
            setPan(el.scrollLeft / maxScroll);
        }
    }

    if (points.length === 0) {
        return null;
    }

    const totals = points.map((point) => point.total);
    const max = Math.max(...totals);
    // Масштаб всегда от нуля — начало отсчёта фиксировано. Сверху — запас
    // ~15%, чтобы максимальная точка не упиралась в край области построения.
    const span = max * 1.15 || 1;

    // Полный диапазон оси X (вся история) — по нему ходит прокрутка.
    const firstTime = domain
        ? new Date(domain.from).getTime()
        : new Date(points[0].date).getTime();
    const lastTime = domain
        ? new Date(domain.to).getTime()
        : new Date(points[points.length - 1].date).getTime();
    const fullSpan = lastTime - firstTime || 1;

    // Видимое окно: при заданном масштабе (windowDays) оно смещается
    // по полному диапазону панорамой; без масштаба видно всё.
    const windowMs = (windowDays ?? 0) * 86400000;
    const viewFrom = windowDays
        ? firstTime + pan * Math.max(0, fullSpan - windowMs)
        : firstTime;
    const viewTo = windowDays ? viewFrom + windowMs : lastTime;
    const timeSpan = viewTo - viewFrom || 1;

    const innerWidth = WIDTH - PAD.left - PAD.right;
    const innerHeight = HEIGHT - PAD.top - PAD.bottom;

    // Нулевая линия — низ области графика.
    const zeroY = PAD.top + innerHeight;

    const x = (index: number) => {
        const time = new Date(points[index].date).getTime();

        // Без прижатия: точки вне видимого окна уходят за края области
        // построения и обрезаются clipPath — каждая точка остаётся на
        // своём месте шкалы времени.
        return PAD.left + ((time - viewFrom) / timeSpan) * innerWidth;
    };

    const y = (value: number) =>
        PAD.top + (1 - value / span) * innerHeight;

    // Деления оси Y: ~4–5 «красивых» шагов от нуля до максимума.
    const step = niceStep(span / 4);
    const ticks: number[] = [];

    for (let value = 0; value <= span + step / 2; value += step) {
        ticks.push(Math.round(value * 100) / 100);
    }

    const coords = points.map((point, index) => ({
        cx: x(index),
        cy: y(point.total),
        ...point,
    }));

    const path = coords
        .map(
            (coord, index) =>
                `${index === 0 ? "M" : "L"}${coord.cx},${coord.cy}`
        )
        .join(" ");

    // Сглаженная линия: скользящее среднее с окном 3 (по краям —
    // среднее по доступным точкам).
    const smoothPath = (() => {
        if (!smooth || points.length < 3) {
            return null;
        }

        const window = Math.min(3, points.length);

        return totals
            .map((_, index) => {
                const slice = totals.slice(
                    Math.max(0, index - window + 1),
                    index + 1
                );
                const avg =
                    slice.reduce((sum, value) => sum + value, 0) /
                    slice.length;

                return `${index === 0 ? "M" : "L"}${x(index)},${y(avg)}`;
            })
            .join(" ");
    })();

    // При заданном окне ось X размечается равномерными делениями по
    // видимому диапазону; подписи точек в этом режиме не нужны — дату
    // каждой точки даёт закрепляемая подсказка.
    const axisTicks = domain
        ? Array.from({ length: 6 }, (_, index) => {
              const time = viewFrom + (timeSpan * index) / 5;
              const date = new Date(time);
              const month = String(date.getMonth() + 1).padStart(2, "0");
              const day = String(date.getDate()).padStart(2, "0");

              return {
                  cx: PAD.left + (innerWidth * index) / 5,
                  label:
                      timeSpan > 200 * 86400000
                          ? `${day}.${month}.${date.getFullYear()}`
                          : `${day}.${month}`,
              };
          })
        : null;

    // Подписи дат свободного режима: все точки сохраняются, но
    // подпись ставим не чаще, чем раз в MIN_LABEL_GAP; первую и
    // последнюю — всегда.
    const labelIndexes = (() => {
        const indexes: number[] = [];
        let lastLabelX = -Infinity;

        coords.forEach((coord, index) => {
            if (
                index === 0 ||
                index === coords.length - 1 ||
                coord.cx - lastLabelX >= MIN_LABEL_GAP
            ) {
                indexes.push(index);
                lastLabelX = coord.cx;
            }
        });

        return indexes;
    })();

    function toggleSelect(index: number) {
        setSelectedIndex((prev) => (prev === index ? null : index));
    }

    function openEntry(entryId?: string) {
        if (entryId) {
            // Запись открывается в новой вкладке — текущая страница
            // (с подсказкой и панорамой прокрутки) остаётся как есть.
            window.open(`/diary/${entryId}`, "_blank", "noopener");
        }
    }

    // Подсказку размещаем рядом с выделенной точкой, не давая ей
    // вылезти за края области графика. Высота зависит от набора строк.
    const tooltip = (() => {
        if (selectedIndex === null) {
            return null;
        }

        const point = coords[selectedIndex];

        const groups = point.trainings ?? [];
        const hasEntries = groups.length > 0;

        // Кликабельны только заголовки тренировок; строки внутри —
        // обычный текст (иначе подсказка выглядит как сплошной список
        // ссылок и мешает читать).
        const rows = hasEntries
            ? groups.flatMap((group, groupIndex) => [
                  {
                      key: `header-${group.entryId}`,
                      text: `${groupIndex + 1} тренировка:`,
                      entryId: group.entryId,
                      link: true,
                  },
                  ...group.lines.map((line, lineIndex) => ({
                      key: `line-${group.entryId}-${lineIndex}`,
                      text: `· ${prettyNumber(line.value)} ${tooltipUnit ?? unitLabel} · ${entryWeightLabel(line.weightKg)}`,
                      entryId: group.entryId,
                      link: false,
                  })),
              ])
            : [];

        const TOOLTIP_WIDTH = hasEntries ? 220 : 200;
        const TOOLTIP_HEIGHT = 56 + rows.length * 14 + 6;

        const left =
            point.cx + 12 + TOOLTIP_WIDTH > WIDTH - PAD.right + 60
                ? point.cx - 12 - TOOLTIP_WIDTH
                : point.cx + 12;

        const top = Math.max(
            PAD.top + 4,
            Math.min(
                point.cy - TOOLTIP_HEIGHT - 10,
                HEIGHT - PAD.bottom - TOOLTIP_HEIGHT
            )
        );

        return { point, left, top, rows, TOOLTIP_WIDTH, TOOLTIP_HEIGHT };
    })();

    return (
        <div className="exercise-chart-wrap">
            {/* Легенда: без неё сплошная и пунктирная линии
                неотличимы по смыслу. */}
            <div className="exercise-chart-legend">
                <span className="exercise-chart-legend__item">
                    <span
                        className="exercise-chart-legend__swatch exercise-chart-legend__swatch--solid"
                        style={color ? { borderTopColor: color } : undefined}
                    />
                    Результат тренировки
                </span>

                {
                    smoothPath && (
                        <span className="exercise-chart-legend__item">
                            <span className="exercise-chart-legend__swatch exercise-chart-legend__swatch--dashed" />
                            Скользящее среднее (3 тренировки)
                        </span>
                    )
                }
            </div>

            <div
                className="exercise-chart-scroll"
                ref={scrollRef}
                onScroll={handleScroll}
            >
            <svg
                className="exercise-chart"
                viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
                role="img"
                aria-label={`${title}: от 0 до ${prettyNumber(max)} ${unitLabel}`}
            >
                {/* Прозрачный фон: клик по нему снимает выделение точки. */}
                <rect
                    x={0}
                    y={0}
                    width={WIDTH}
                    height={HEIGHT}
                    fill="transparent"
                    onClick={() => setSelectedIndex(null)}
                />

                {/* Обрезка области построения: метки за пределами видимого
                    окна не рисуются. */}
                <defs>
                    <clipPath id={clipId}>
                        <rect
                            x={PAD.left}
                            y={PAD.top}
                            width={innerWidth}
                            height={innerHeight}
                        />
                    </clipPath>
                </defs>

                {/* Горизонтальная сетка и деления оси Y. */}
                {
                    ticks.map((tick) => (
                        <g key={`tick-${tick}`}>
                            <line
                                x1={PAD.left}
                                y1={y(tick)}
                                x2={WIDTH - PAD.right}
                                y2={y(tick)}
                                className="exercise-chart__grid"
                            />

                            <text
                                x={PAD.left - 8}
                                y={y(tick) + 4}
                                textAnchor="end"
                                className="exercise-chart__label"
                            >
                                {prettyNumber(tick)}
                            </text>
                        </g>
                    ))
                }

                {/* Ось Y — вертикальная линия от нуля вверх. */}
                <line
                    x1={PAD.left}
                    y1={PAD.top}
                    x2={PAD.left}
                    y2={zeroY}
                    className="exercise-chart__axis"
                />

                {/* Ось X — горизонтальная линия. */}
                <line
                    x1={PAD.left}
                    y1={zeroY}
                    x2={WIDTH - PAD.right}
                    y2={zeroY}
                    className="exercise-chart__axis"
                />

                {/* Подписи горизонтальной оси. */}
                {
                    axisTicks
                        ? axisTicks.map((tick) => (
                            <text
                                key={`axis-${tick.cx}`}
                                x={tick.cx}
                                y={HEIGHT - 8}
                                textAnchor="middle"
                                className="exercise-chart__label"
                            >
                                {tick.label}
                            </text>
                        ))
                        : labelIndexes.map((index) => (
                            <text
                                key={`date-${coords[index].date}-${index}`}
                                x={coords[index].cx}
                                y={HEIGHT - 8}
                                textAnchor="middle"
                                className="exercise-chart__label"
                            >
                                {formatAxisDate(coords[index].date)}
                            </text>
                        ))
                }

                <g clipPath={`url(#${clipId})`}>

                {/* Заливка под линией — не даёт области построения
                    выглядеть пустой. */}
                {
                    area &&
                    points.length > 1 && (
                        <path
                            d={`${path} L${coords[coords.length - 1].cx},${zeroY} L${coords[0].cx},${zeroY} Z`}
                            className="exercise-chart__area"
                            style={
                                color
                                    ? { fill: `color-mix(in srgb, ${color} 12%, transparent)` }
                                    : undefined
                            }
                        />
                    )
                }

                {
                    points.length > 1 && (
                        <path
                            d={path}
                            fill="none"
                            className="exercise-chart__line"
                            style={color ? { stroke: color } : undefined}
                        />
                    )
                }

                {
                    smoothPath && (
                        <path
                            d={smoothPath}
                            fill="none"
                            className="exercise-chart__average"
                        />
                    )
                }

                {
                    coords.map((coord, index) => (
                        <circle
                            key={`${coord.date}-${coord.cx}`}
                            cx={coord.cx}
                            cy={coord.cy}
                            r={selectedIndex === index ? 5.5 : 4}
                            tabIndex={0}
                            className={
                                selectedIndex === index
                                    ? "exercise-chart__point exercise-chart__point--selected"
                                    : "exercise-chart__point"
                            }
                            onClick={(event) => {
                                event.stopPropagation();
                                toggleSelect(index);
                            }}
                            onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === " ") {
                                    event.preventDefault();
                                    event.stopPropagation();
                                    toggleSelect(index);
                                }
                            }}
                        >
                            <title>
                                {`${formatLongDate(coord.date)}: ${prettyNumber(coord.total)} ${unitLabel}`}
                            </title>
                        </circle>
                    ))
                }

                </g>

                {/* Закреплённая подсказка выделенной точки. */}
                {
                    tooltip && (
                        <g
                            className="exercise-chart__tooltip"
                            onClick={(event) => event.stopPropagation()}
                        >
                            <rect
                                x={tooltip.left}
                                y={tooltip.top}
                                width={tooltip.TOOLTIP_WIDTH}
                                height={tooltip.TOOLTIP_HEIGHT}
                                rx={6}
                            />

                            <text
                                x={tooltip.left + 12}
                                y={tooltip.top + 17}
                                className="exercise-chart__tooltip-date"
                            >
                                {formatLongDate(tooltip.point.date)}
                                {
                                    tooltip.point.title
                                        ? ` · ${tooltip.point.title}`
                                        : ""
                                }
                            </text>

                            <text
                                x={tooltip.left + 12}
                                y={tooltip.top + 37}
                                className="exercise-chart__tooltip-value"
                            >
                                {
                                    `${prettyNumber(tooltip.point.total)} ${tooltipUnit ?? unitLabel}`
                                }
                            </text>

                            {
                                tooltip.rows.map((row, index) => (
                                    <text
                                        key={row.key}
                                        x={tooltip.left + 12}
                                        y={tooltip.top + 53 + index * 14}
                                        className={
                                            row.link
                                                ? "exercise-chart__tooltip-link"
                                                : "exercise-chart__tooltip-date"
                                        }
                                        onClick={
                                            row.link
                                                ? () => openEntry(row.entryId)
                                                : undefined
                                        }
                                    >
                                        {row.text}
                                    </text>
                                ))
                            }
                        </g>
                    )
                }
            </svg>

            {
                // Спейсер задаёт ширину прокрутки: сколько «окон» помещается
                // в полной истории. SVG при этом sticky и всегда шириной с
                // контейнер — двигается только ось.
                windowDays && (
                    <div
                        aria-hidden="true"
                        style={{
                            width: `${Math.max(1, fullSpan / windowMs) * 100}%`,
                            height: 1,
                            marginTop: -1,
                        }}
                    />
                )
            }
            </div>
        </div>
    );
}
