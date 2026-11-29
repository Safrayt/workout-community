import type { CSSProperties } from "react";
import { Link, useNavigate } from "react-router-dom";

import Sparkline from "../Sparkline/Sparkline";

import type { MyExercise } from "../../types/myExercise";
import type { MovementType } from "../../types/exercise";

import {
    movementTypeColors,
    movementTypeLabels,
} from "../../constants/movementTypes";

import { myExerciseStatsPath } from "../../utils/myExercises";
import { formatDate } from "../../utils/formatDate";

/** Единица в родительном падеже для подписей карточки. */
function unitGenitiveOf(unit: MyExercise["unit"]): string {
    return unit === "seconds" ? "секунд" : "повторений";
}

/** «Сегодня» / «Вчера» / «Недавно» (в пределах недели) — для бейджа. */
function recentBadge(isoDate: string): string | null {
    const date = new Date(isoDate);
    const today = new Date();

    const dayMs = 86400000;
    const startOfToday = new Date(
        today.getFullYear(),
        today.getMonth(),
        today.getDate()
    ).getTime();
    const startOfDate = new Date(
        date.getFullYear(),
        date.getMonth(),
        date.getDate()
    ).getTime();

    const diff = Math.round((startOfToday - startOfDate) / dayMs);

    if (diff <= 0) {
        return "Сегодня";
    }

    if (diff === 1) {
        return "Вчера";
    }

    if (diff <= 7) {
        return "Недавно";
    }

    return null;
}

/**
 * Плашка упражнения в разделе «Мои упражнения». Макет: заголовок с
 * типом движения, сводка (всего / тренировок), график динамики
 * объёма, лучшие результаты, варианты выполнения, дата последней
 * тренировки и переход к детальной статистике.
 */
export default function MyExerciseCard({
    exercise,
}: {
    exercise: MyExercise;
}) {
    const navigate = useNavigate();

    const movementType = exercise.movementType as MovementType | null;
    const color =
        (movementType && movementTypeColors[movementType]) ||
        "var(--color-primary)";

    const statsPath = myExerciseStatsPath(exercise);
    const unitGenitive = unitGenitiveOf(exercise.unit);

    const badge = exercise.lastDate ? recentBadge(exercise.lastDate) : null;

    const hasWeight = Boolean(exercise.maxWeightKg);
    const hasAssist = Boolean(exercise.maxAssistKg);

    // Тренировки одной даты суммируются — как на странице статистики:
    // график показывает динамику дневного объёма, а не отдельных
    // тренировок.
    const volumeByDate = new Map<string, number>();

    for (const point of exercise.points) {
        volumeByDate.set(
            point.date,
            (volumeByDate.get(point.date) ?? 0) + point.total
        );
    }

    const volumeValues = [...volumeByDate.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([, total]) => total);

    function handleCardClick() {
        navigate(statsPath);
    }

    return (
        <article
            className="my-exercise-card"
            style={{ "--movement-color": color } as CSSProperties}
            onClick={handleCardClick}
        >
            {/* Заголовок: название и тип движения. */}
            <header className="my-exercise-card__head">
                <h3 className="my-exercise-card__name">
                    {exercise.name}
                </h3>

                <span className="my-exercise-card__type">
                    {
                        movementType
                            ? movementTypeLabels[movementType]
                            : "Без типа"
                    }
                </span>
            </header>

            {/* Сводка: суммарный объём и число тренировок. */}
            <div className="my-exercise-card__summary">
                <div className="my-exercise-card__summary-item">
                    <span className="my-exercise-card__summary-label">
                        Всего {unitGenitive}
                    </span>
                    <b className="my-exercise-card__summary-value">
                        {exercise.totalVolume}
                    </b>
                </div>

                <div className="my-exercise-card__summary-item my-exercise-card__summary-item--right">
                    <span className="my-exercise-card__summary-label">
                        Тренировок
                    </span>
                    <b className="my-exercise-card__summary-value">
                        {exercise.workoutsCount}
                    </b>
                </div>
            </div>

            {/* График динамики объёма. */}
            <div className="my-exercise-card__chart-head">
                <span className="my-exercise-card__section-title">
                    Динамика объёма
                </span>

                {
                    exercise.points.length > 0 && (
                        <span className="my-exercise-card__hint">
                            Последние{" "}
                            {exercise.points.length}{" "}
                            тренировок
                        </span>
                    )
                }
            </div>

            <div className="my-exercise-card__charts">
                <Sparkline values={volumeValues} color={color} />
            </div>

            {/* Лучшие результаты. */}
            <div className="my-exercise-card__best">
                <div>
                    <b className="my-exercise-card__best-value">
                        {exercise.maxSet}
                    </b>
                    <span className="my-exercise-card__best-label">
                        {unitGenitive} за подход
                    </span>
                </div>

                {
                    hasWeight && (
                        <div>
                            <b className="my-exercise-card__best-value">
                                +{exercise.maxWeightKg} кг
                            </b>
                            <span className="my-exercise-card__best-label">
                                Максимальное отягощение
                            </span>
                        </div>
                    )
                }
            </div>

            {/* Варианты выполнения — только те, что реально использовались. */}
            {
                (hasWeight || hasAssist) && (
                    <div className="my-exercise-card__variants">
                        <span className="my-exercise-card__section-title">
                            Варианты выполнения
                        </span>

                        {
                            hasWeight && (
                                <div className="my-exercise-card__variant-row">
                                    <span>С дополнительным весом</span>
                                    <b>+{exercise.maxWeightKg} кг</b>
                                </div>
                            )
                        }

                        {
                            hasAssist && (
                                <div className="my-exercise-card__variant-row">
                                    <span>С помощью</span>
                                    <b>−{exercise.maxAssistKg} кг</b>
                                </div>
                            )
                        }
                    </div>
                )
            }

            {/* Дата последней тренировки. */}
            {
                exercise.lastDate && (
                    <div className="my-exercise-card__last">
                        <span className="my-exercise-card__section-title">
                            Последняя тренировка
                        </span>

                        <span className="my-exercise-card__last-date">
                            {formatDate(exercise.lastDate)}
                        </span>

                        {
                            badge && (
                                <span className="my-exercise-card__last-badge">
                                    {badge}
                                </span>
                            )
                        }
                    </div>
                )
            }

            <Link
                to={statsPath}
                className="my-exercise-card__cta"
                onClick={(event) => event.stopPropagation()}
            >
                Перейти к статистике →
            </Link>
        </article>
    );
}
