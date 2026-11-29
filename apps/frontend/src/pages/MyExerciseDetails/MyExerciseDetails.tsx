import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import Section from "../../components/ui/Section/Section";
import ExerciseVolumeChart from "../../components/ExerciseVolumeChart/ExerciseVolumeChart";

import { getMyExercise } from "../../api/diary";
import type {
    MyExerciseDetail,
    MyExerciseHistoryPoint,
} from "../../types/myExercise";
import type { PerformedExerciseUnit } from "../../types/performedExercise";

import { formatWeight } from "../../utils/performedExercises";
import { movementTypeColors } from "../../constants/movementTypes";
import { unitShortLabel } from "../../utils/myExercises";
import { formatDate } from "../../utils/formatDate";

import "../../styles/components/my-exercises.css";

/**
 * Статистика конкретного упражнения (ТЗ «Статистика упражнения
 * пользователя»). Все показатели считаются на клиенте из полной
 * истории (GET /diary/my-exercises/{id}): фильтр периода и фильтр
 * варианта выполнения применяются к одному и тому же набору точек,
 * поэтому сводка, оба графика, рекорды и история всегда согласованы.
 *
 * Чего в данных нет и что по ТЗ не показывается: продолжительность
 * отдыха между подходами (дневник её не записывает) и записи «только
 * общий объём без подходов» (схема записи хранит именно подходы —
 * запись без подходов в статистику не попадает вовсе, а не
 * интерпретируется как ноль).
 */

// ---------- Фильтры ----------

type PeriodKey = "7" | "30" | "90" | "365" | "all";

const PERIOD_OPTIONS: {
    key: PeriodKey;
    label: string;
    days: number | null;
}[] = [
    { key: "7", label: "7 дней", days: 7 },
    { key: "30", label: "30 дней", days: 30 },
    { key: "90", label: "90 дней", days: 90 },
    { key: "365", label: "365 дней", days: 365 },
    { key: "all", label: "Всё время", days: null },
];

/** Вариант выполнения по знаку веса записи (см. PerformedExercise). */
type VariantKey = "all" | "bodyweight" | "weighted" | "assisted";

const VARIANT_OPTIONS: { key: VariantKey; label: string }[] = [
    { key: "all", label: "Все варианты" },
    { key: "bodyweight", label: "Собственный вес" },
    { key: "weighted", label: "С отягощением" },
    { key: "assisted", label: "С помощью" },
];

function variantOf(
    point: MyExerciseHistoryPoint
): Exclude<VariantKey, "all"> {
    if (point.weightKg && point.weightKg > 0) {
        return "weighted";
    }

    if (point.weightKg && point.weightKg < 0) {
        return "assisted";
    }

    return "bodyweight";
}

/** Короткая подпись варианта для строк и рекордов. */
function variantLabel(point: MyExerciseHistoryPoint): string {
    if (point.weightKg && point.weightKg > 0) {
        return `с отягощением ${formatWeight(point.weightKg)}`;
    }

    if (point.weightKg && point.weightKg < 0) {
        // formatWeight уже содержит «, помощь».
        return formatWeight(point.weightKg);
    }

    return "с собственным весом";
}

/** «ГГГГ-ММ-ДД» (понедельник) → «23–29.11.2026» / «30.11–06.12.2026». */
function weekRangeLabel(mondayIso: string): string {
    const start = new Date(mondayIso);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);

    const dayOf = (date: Date) => String(date.getDate()).padStart(2, "0");
    const monthOf = (date: Date) =>
        String(date.getMonth() + 1).padStart(2, "0");

    if (
        start.getMonth() === end.getMonth()
        && start.getFullYear() === end.getFullYear()
    ) {
        return `${dayOf(start)}–${dayOf(end)}.${monthOf(start)}.${start.getFullYear()}`;
    }

    return (
        `${dayOf(start)}.${monthOf(start)}.${start.getFullYear()}`
        + `–${dayOf(end)}.${monthOf(end)}.${end.getFullYear()}`
    );
}

/** «ГГГГ-ММ» → «11.2026». */
function monthPeriodLabel(yearMonth: string): string {
    return `${yearMonth.slice(5, 7)}.${yearMonth.slice(0, 4)}`;
}

/** «ГГГГ-ММ-ДД» → «ГГГГ-ММ-ДД» понедельника той же недели. */
function weekStartOf(isoDate: string): string {
    const date = new Date(isoDate);
    const dayFromMonday = (date.getDay() + 6) % 7;

    date.setDate(date.getDate() - dayFromMonday);

    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${date.getFullYear()}-${month}-${day}`;
}

/** Число без лишних нулей: 12 вместо 12.0, 12.5 как есть. */
function prettyNumber(value: number): string {
    return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

// ---------- Показатели графика объёма ----------

type VolumeMetricKey = "total" | "sets" | "avg";

const VOLUME_METRICS: {
    key: VolumeMetricKey;
    label: string;
    unit: "unit" | "sets";
}[] = [
    { key: "total", label: "Повторения за тренировку", unit: "unit" },
    { key: "sets", label: "Подходы за тренировку", unit: "sets" },
    { key: "avg", label: "Среднее за подход", unit: "unit" },
];

// ---------- Личные рекорды ----------

type RecordItem = {
    key: string;
    label: string;
    value: string;
    date: string;

    /**
     * Запись дневника, к которой вести. null — для агрегатов за
     * неделю/месяц: они объединяют несколько тренировок, перехода к
     * одной из них нет, вместо даты показываем период.
     */
    entryId: string | null;

    /** Подпись периода («23–29.11.2026», «11.2026») для агрегатов. */
    periodLabel?: string;

    variant: string;
};

/**
 * Пять рекордов ТЗ п. 8 по отфильтрованным точкам. Значение — голое
 * число (единица читается из подписи), дата кликабельна и ведёт к
 * тренировке, в которой установлен рекорд. При просмотре всех
 * вариантов у рекорда указано, в каком варианте он установлен.
 */
function buildRecords(
    points: MyExerciseHistoryPoint[],
    unitGenitiveWord: string
): RecordItem[] {
    if (points.length === 0) {
        return [];
    }

    const records: RecordItem[] = [];

    // «Повторений» / «Секунд» — с заглавной для подписей карточек.
    const unitCap =
        unitGenitiveWord.charAt(0).toUpperCase() +
        unitGenitiveWord.slice(1);

    const best = <T extends { value: number }>(items: T[]): T | null => {
        if (items.length === 0) {
            return null;
        }

        let top = items[0];

        for (const item of items) {
            if (item.value > top.value) {
                top = item;
            }
        }

        return top;
    };

    // Максимум повторений за подход.
    const maxSet = best(
        points.map((point) => ({
            value: point.bestSet,
            point,
        }))
    );

    if (maxSet) {
        records.push({
            key: "max-set",
            label: `${unitCap} за подход`,
            value: prettyNumber(maxSet.value),
            date: maxSet.point.date,
            entryId: maxSet.point.entryId,
            variant: variantLabel(maxSet.point),
        });
    }

    // Максимум повторений за тренировку.
    const maxTotal = best(
        points.map((point) => ({
            value: point.total,
            point,
        }))
    );

    if (maxTotal) {
        records.push({
            key: "max-total",
            label: "За тренировку",
            value: prettyNumber(maxTotal.value),
            date: maxTotal.point.date,
            entryId: maxTotal.point.entryId,
            variant: variantLabel(maxTotal.point),
        });
    }

    // Максимум подходов за тренировку.
    const maxSets = best(
        points.map((point) => ({
            value: point.sets.length,
            point,
        }))
    );

    if (maxSets) {
        records.push({
            key: "max-sets",
            label: "Подходов за тренировку",
            value: String(maxSets.value),
            date: maxSets.point.date,
            entryId: maxSets.point.entryId,
            variant: variantLabel(maxSets.point),
        });
    }

    // Максимум объёма за календарную неделю (от понедельника)
    // и за календарный месяц: суммируем тренировки периода, дата
    // рекорда — день последней тренировки внутри лучшего периода.
    for (const [key, label] of [
        ["max-week", "За неделю"],
        ["max-month", "За месяц"],
    ] as const) {
        const buckets = new Map<
            string,
            { sum: number; last: MyExerciseHistoryPoint }
        >();

        for (const point of points) {
            const bucket =
                key === "max-week"
                    ? weekStartOf(point.date)
                    : point.date.slice(0, 7);
            const current = buckets.get(bucket);

            if (!current) {
                buckets.set(bucket, { sum: point.total, last: point });
            } else {
                buckets.set(bucket, {
                    sum: current.sum + point.total,
                    last:
                        point.date > current.last.date ? point : current.last,
                });
            }
        }

        const topBucket = best(
            [...buckets.entries()].map(([bucket, data]) => ({
                bucket,
                value: data.sum,
                point: data.last,
            }))
        );

        if (topBucket) {
            records.push({
                key,
                label,
                value: prettyNumber(topBucket.value),
                date: topBucket.point.date,
                // Неделя и месяц — агрегаты нескольких тренировок:
                // перехода к одной записи нет, показываем период.
                entryId: null,
                periodLabel:
                    key === "max-week"
                        ? weekRangeLabel(topBucket.bucket)
                        : monthPeriodLabel(topBucket.bucket),
                variant: variantLabel(topBucket.point),
            });
        }
    }

    return records;
}

export default function MyExerciseDetails() {
    const { exerciseId } = useParams<{ exerciseId: string }>();
    const [searchParams] = useSearchParams();
    const unitParam = searchParams.get("unit");

    const navigate = useNavigate();

    const [detail, setDetail] = useState<MyExerciseDetail | null>(null);
    const [failed, setFailed] = useState(false);

    const [period, setPeriod] = useState<PeriodKey>("all");
    const [variant, setVariant] = useState<VariantKey>("all");
    const [volumeMetric, setVolumeMetric] =
        useState<VolumeMetricKey>("total");

    useEffect(() => {
        if (!exerciseId) {
            return;
        }

        const unit: PerformedExerciseUnit | undefined =
            unitParam === "reps" || unitParam === "seconds"
                ? unitParam
                : undefined;

        let cancelled = false;

        getMyExercise(exerciseId, unit)
            .then((result) => {
                if (!cancelled) {
                    setDetail(result);
                }
            })
            .catch((error: unknown) => {
                console.error(
                    "Не удалось загрузить статистику упражнения:",
                    error
                );

                if (!cancelled) {
                    setFailed(true);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [exerciseId, unitParam]);

    // Точки для сводки, рекордов и истории: фильтр периода + варианта.
    const points = useMemo(() => {
        if (!detail) {
            return [];
        }

        const option = PERIOD_OPTIONS.find((item) => item.key === period);
        const days = option?.days ?? null;

        let cutoff = "";

        if (days !== null) {
            const date = new Date();
            date.setDate(date.getDate() - days);

            const month = String(date.getMonth() + 1).padStart(2, "0");
            const day = String(date.getDate()).padStart(2, "0");

            cutoff = `${date.getFullYear()}-${month}-${day}`;
        }

        return detail.history.filter((point) => {
            if (cutoff && point.date < cutoff) {
                return false;
            }

            if (variant !== "all" && variantOf(point) !== variant) {
                return false;
            }

            return true;
        });
    }, [detail, period, variant]);

    // Точки для графиков: только фильтр варианта — графики показывают
    // всю историю, а период задаёт лишь ширину видимого окна (масштаб
    // нижней оси) и фильтрует сводку, рекорды и список истории.
    const chartPoints = useMemo(() => {
        if (!detail) {
            return [];
        }

        return detail.history.filter((point) =>
            variant === "all" || variantOf(point) === variant
        );
    }, [detail, variant]);

    // Диапазон оси X графиков: вся история — от первой тренировки
    // до сегодня. Выбранный период задаёт ширину видимого окна
    // (windowDays): столько дней помещается на экране, остальная
    // история листается горизонтальной прокруткой.
    const fullDomain = useMemo(() => {
        if (!detail || detail.history.length === 0) {
            return null;
        }

        const to = new Date();

        return {
            from: detail.history[0].date,
            to: [
                to.getFullYear(),
                String(to.getMonth() + 1).padStart(2, "0"),
                String(to.getDate()).padStart(2, "0"),
            ].join("-"),
        };
    }, [detail]);

    // График объёма: одна точка = одна дата. Точка суммирует все
    // повторения за день (при выбранном варианте выполнения фильтр
    // уже применён к исходным тренировкам), а подсказка точки даёт
    // ссылки на каждую тренировку этой даты.
    const volumePoints = useMemo(() => {
        const byDate = new Map<string, MyExerciseHistoryPoint[]>();

        for (const point of chartPoints) {
            if (!byDate.has(point.date)) {
                byDate.set(point.date, []);
            }

            byDate.get(point.date)!.push(point);
        }

        return [...byDate.entries()]
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([date, items]) => {
                const total = items.reduce(
                    (sum, point) => sum + point.total,
                    0
                );
                const sets = items.reduce(
                    (sum, point) => sum + point.sets.length,
                    0
                );

                // Тренировки дня группируем по записям: одна запись —
                // один блок «N тренировка:» со своими строками.
                const trainings: {
                    entryId: string;
                    title: string;
                    lines: { value: number; weightKg?: number }[];
                }[] = [];

                const groupIndex = new Map<string, number>();

                for (const point of items) {
                    const existing = groupIndex.get(point.entryId);

                    if (existing === undefined) {
                        groupIndex.set(point.entryId, trainings.length);

                        trainings.push({
                            entryId: point.entryId,
                            title: point.title,
                            lines: [],
                        });
                    }

                    trainings[groupIndex.get(point.entryId)!].lines.push({
                        value:
                            volumeMetric === "sets"
                                ? point.sets.length
                                : volumeMetric === "avg"
                                    ? (point.sets.length
                                        ? point.total / point.sets.length
                                        : 0)
                                    : point.total,
                        weightKg: point.weightKg,
                    });
                }

                return {
                    date,
                    total:
                        volumeMetric === "sets"
                            ? sets
                            : volumeMetric === "avg"
                                ? (sets ? total / sets : 0)
                                : total,
                    setsCount: sets,
                    trainings,
                };
            });
    }, [chartPoints, volumeMetric]);

    // Ширина видимого окна графиков в днях (выбранный период).
    const windowDays =
        PERIOD_OPTIONS.find((item) => item.key === period)?.days ?? null;

    const records = useMemo(
        () =>
            buildRecords(
                points,
                detail?.unit === "seconds" ? "секунд" : "повторений"
            ),
        [points, detail]
    );

    const hasVariantData = useMemo(
        () =>
            (detail?.history ?? []).some(
                (point) => variantOf(point) !== "bodyweight"
            ),
        [detail]
    );

    if (failed) {
        return (
            <div className="my-exercise-page">
                <Section title="Моя статистика">
                <div className="my-exercises-empty">
                    <p>
                        Не удалось загрузить статистику — либо упражнение ещё
                        не встречалось в ваших записях, либо пропала связь с
                        сервером.
                    </p>
                    </div>
                </Section>
            </div>
        );
    }

    if (!detail) {
        return (
            <div className="my-exercise-page">
                <Section title="Моя статистика">
                <div className="my-exercises-empty">
                    <p>Загружаем…</p>
                    </div>
                </Section>
            </div>
        );
    }

    const shortUnit = unitShortLabel(detail.unit);

    // Цвет графика — как у меток типа движения упражнения: тяговые
    // синие, жимовые оранжевые и т.д. Без типа — фирменный синий.
    const movementColor = detail.movementType
        ? movementTypeColors[detail.movementType]
        : undefined;

    // Единица в родительном падеже для текстовых подписей.
    const unitGenitive =
        detail.unit === "seconds" ? "секунд" : "повторений";

    const summaryItems = [
        {
            key: "workouts",
            label: "Количество тренировок",
            value: String(points.length),
        },
        {
            key: "total",
            label: `Всего ${unitGenitive}`,
            value: points.length
                ? prettyNumber(
                      points.reduce((sum, point) => sum + point.total, 0)
                  )
                : "—",
        },
        {
            key: "avg",
            label: `Среднее количество ${unitGenitive} за тренировку`,
            value: points.length
                ? prettyNumber(
                      points.reduce((sum, point) => sum + point.total, 0) /
                          points.length
                  )
                : "—",
        },
        {
            key: "best-set",
            label: `Максимальное количество ${unitGenitive} в подходе`,
            value: points.length
                ? prettyNumber(
                      Math.max(...points.map((point) => point.bestSet))
                  )
                : "—",
        },
    ];

    const activeMetric = VOLUME_METRICS.find(
        (item) => item.key === volumeMetric
    )!;

    return (
        <div className="my-exercise-page">
            <Section title={detail.name}>
            <p className="my-exercise-detail__subtitle">
                <Link to="/profile/exercises">
                    ← К списку моих упражнений
                </Link>
            </p>

            {/* Фильтры: период — всегда; вариант выполнения — только
                если в данных есть отягощение или помощь (ТЗ п. 4.2). */}
            <div className="my-exercise-filters">
                <div className="my-exercise-filters__group">
                    <span className="my-exercise-filters__caption">
                        Период
                    </span>

                    <div
                        className="my-exercise-filters__row my-exercise-filters__row--joined"
                        role="group"
                        aria-label="Период статистики"
                    >
                        {
                            PERIOD_OPTIONS.map((option) => (
                                <button
                                    key={option.key}
                                    type="button"
                                    className={
                                        period === option.key
                                            ? "my-exercise-chip my-exercise-chip--active"
                                            : "my-exercise-chip"
                                    }
                                    onClick={() => setPeriod(option.key)}
                                >
                                    {option.label}
                                </button>
                            ))
                        }
                    </div>
                </div>

                {
                    hasVariantData && (
                        <div className="my-exercise-filters__group">
                            <span className="my-exercise-filters__caption">
                                Вариант выполнения
                            </span>

                            <div
                                className="my-exercise-filters__row my-exercise-filters__row--joined"
                                role="group"
                                aria-label="Вариант выполнения"
                            >
                                {
                                    VARIANT_OPTIONS.map((option) => (
                                        <button
                                            key={option.key}
                                            type="button"
                                            className={
                                                variant === option.key
                                                    ? "my-exercise-chip my-exercise-chip--active"
                                                    : "my-exercise-chip"
                                            }
                                            onClick={() => setVariant(option.key)}
                                        >
                                            {option.label}
                                        </button>
                                    ))
                                }
                            </div>
                        </div>
                    )
                }
            </div>

            {
                points.length === 0 ? (
                    <div className="my-exercises-empty">
                        <p>
                            Нет данных за выбранный период и вариант
                            выполнения. Попробуйте расширить фильтры.
                        </p>
                    </div>
                ) : (
                    <>
                        {/* Краткая сводка — четыре карточки по ТЗ п. 5. */}
                        <dl className="my-exercise-stats">
                            {
                                summaryItems.map((item) => (
                                    <div
                                        key={item.key}
                                        className={
                                            item.key === "best-set"
                                                ? "my-exercise-stats__item my-exercise-stats__item--accent"
                                                : "my-exercise-stats__item"
                                        }
                                    >
                                        <dt className="my-exercise-stats__label">
                                            {item.label}
                                        </dt>
                                        <dd className="my-exercise-stats__value">
                                            {item.value}
                                        </dd>
                                    </div>
                                ))
                            }
                        </dl>

                        {
                            // Блок появляется только если упражнение
                            // реально использовалось в схемах или комплексах.
                            (detail.programSchemesCount > 0
                                || detail.complexesCount > 0) && (
                                <div className="my-exercise-usage">
                                    <span className="my-exercise-usage__caption">
                                        Использование упражнения
                                    </span>

                                    {
                                        detail.programSchemesCount > 0 && (
                                            <span className="my-exercise-usage__item">
                                                В схемах программ —{" "}
                                                <b>
                                                    {
                                                        detail.programSchemesCount
                                                    }{" "}
                                                    {
                                                        detail.programSchemesCount === 1
                                                            ? "раз"
                                                            : "раза"
                                                    }
                                                </b>
                                            </span>
                                        )
                                    }

                                    {
                                        detail.complexesCount > 0 && (
                                            <span className="my-exercise-usage__item">
                                                В тренировочных комплексах —{" "}
                                                <b>
                                                    {detail.complexesCount}{" "}
                                                    {
                                                        detail.complexesCount === 1
                                                            ? "раз"
                                                            : "раза"
                                                    }
                                                </b>
                                            </span>
                                        )
                                    }
                                </div>
                            )
                        }

                        {/* График 1: динамика объёма с переключателем
                            показателя и сглаженной средней (ТЗ п. 6). */}
                        <div className="my-exercise-chart-head">
                            <h2 className="my-exercise-detail__heading">
                                Динамика объёма
                            </h2>

                            <div
                                className="my-exercise-filters__row"
                                role="group"
                                aria-label="Показатель объёма"
                            >
                                {
                                    VOLUME_METRICS.map((metric) => (
                                        <button
                                            key={metric.key}
                                            type="button"
                                            className={
                                                volumeMetric === metric.key
                                                    ? "my-exercise-chip my-exercise-chip--active"
                                                    : "my-exercise-chip"
                                            }
                                            onClick={() =>
                                                setVolumeMetric(metric.key)
                                            }
                                        >
                                            {metric.label}
                                        </button>
                                    ))
                                }
                            </div>
                        </div>

                        <ExerciseVolumeChart
                            title="Динамика объёма"
                            points={volumePoints}
                            unitLabel={
                                activeMetric.unit === "sets"
                                    ? "подх."
                                    : shortUnit
                            }
                            smooth
                            area
                            color={movementColor}
                            domain={fullDomain ?? undefined}
                            windowDays={windowDays ?? undefined}
                            tooltipUnit={
                                activeMetric.unit === "sets"
                                    ? "подходов"
                                    : unitGenitive
                            }
                        />



                        {/* Личные рекорды (ТЗ п. 8). */}
                        <h2 className="my-exercise-detail__heading">
                            Личные рекорды
                        </h2>

                        <ul className="my-exercise-records">
                            {
                                records.map((record) => (
                                    <li
                                        key={record.key}
                                        className={
                                            record.entryId
                                                ? "my-exercise-records__item"
                                                : "my-exercise-records__item my-exercise-records__item--static"
                                        }
                                        role={record.entryId ? "link" : undefined}
                                        tabIndex={
                                            record.entryId ? 0 : undefined
                                        }
                                        onClick={
                                            record.entryId
                                                ? () =>
                                                    navigate(
                                                        `/diary/${record.entryId}`
                                                    )
                                                : undefined
                                        }
                                        onKeyDown={
                                            record.entryId
                                                ? (event) => {
                                                    if (
                                                        event.key === "Enter"
                                                        || event.key === " "
                                                    ) {
                                                        event.preventDefault();
                                                        navigate(
                                                            `/diary/${record.entryId}`
                                                        );
                                                    }
                                                }
                                                : undefined
                                        }
                                    >
                                        <span className="my-exercise-records__value">
                                            {record.value}
                                        </span>

                                        <span className="my-exercise-records__label">
                                            {record.label}
                                        </span>

                                        <span className="my-exercise-records__date">
                                            {
                                                record.entryId
                                                    ? (
                                                        <Link
                                                            to={`/diary/${record.entryId}`}
                                                            onClick={(event) =>
                                                                event.stopPropagation()
                                                            }
                                                        >
                                                            {
                                                                formatDate(record.date)
                                                            }
                                                        </Link>
                                                    )
                                                    : (
                                                        <span>
                                                            {
                                                                record.periodLabel
                                                            }
                                                        </span>
                                                    )
                                            }
                                        </span>

                                        <span className="my-exercise-records__variant">
                                            {record.variant}
                                        </span>
                                    </li>
                                ))
                            }
                        </ul>

                    </>
                )
            }
            </Section>
        </div>
    );
}
