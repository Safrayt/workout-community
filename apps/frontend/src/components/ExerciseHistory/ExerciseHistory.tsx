import { Fragment } from "react";
import { Link } from "react-router-dom";

import "../../styles/components/exercise-history.css";

import type { ExerciseSetRow, ExerciseWorkout } from "../../types/exerciseStats";
import { getWorkoutEntryPath } from "../../utils/diaryPaths";
import {
    formatFullDate,
    formatLoad,
    type VolumeMetric,
} from "../../utils/exerciseStats";
import { groupByMonth, type HistoryMonth } from "../../utils/historyGroups";
import { pluralizeRu } from "../../utils/pluralize";
import { getTimeOfDayName } from "../../utils/timeOfDay";

/** Сколько подходов перечисляется в свёрнутой карточке. */
const BREAKDOWN_LIMIT = 12;

const REPS: [string, string, string] = ["повторение", "повторения", "повторений"];
const SECONDS: [string, string, string] = ["секунда", "секунды", "секунд"];
const SETS: [string, string, string] = ["подход", "подхода", "подходов"];

const WORKOUTS: [string, string, string] = ["тренировка", "тренировки", "тренировок"];

const count = (value: number, forms: [string, string, string]) =>
    `${value} ${pluralizeRu(value, forms)}`;

/** «12 / 10 / 8»; секунды помечены, если это не основной показатель. */
function breakdown(rows: ExerciseSetRow[], metric: VolumeMetric) {
    const sets = rows.flatMap((row) => {
        const text = row.reps
            ? `${row.reps}${metric === "seconds" ? " повт." : ""}`
            : `${row.seconds}${metric === "reps" ? " с" : ""}`;

        return Array<string>(row.count).fill(text);
    });

    return sets.length > BREAKDOWN_LIMIT
        ? `${sets.slice(0, BREAKDOWN_LIMIT).join(" / ")} / …`
        : sets.join(" / ");
}

function describeRow(row: ExerciseSetRow) {
    const parts = [
        [
            `${row.count} ×`,
            row.seconds ? count(row.seconds, SECONDS) : "",
            row.seconds && row.reps ? "—" : "",
            row.reps ? count(row.reps, REPS) : "",
        ]
            .filter(Boolean)
            .join(" "),
        formatLoad(row.weightKg),
    ];

    if (row.rest !== undefined) {
        const minutes = Math.floor(row.rest / 60);
        const seconds = String(row.rest % 60).padStart(2, "0");

        parts.push(row.rest ? `отдых ${minutes}:${seconds}` : "без отдыха");
    }

    return parts.join(" · ");
}

type WorkoutItemProps = {
    workout: ExerciseWorkout;
    metric: VolumeMetric;
    nickname: string;
};

function WorkoutItem({ workout, metric, nickname }: WorkoutItemProps) {
    const time =
        workout.timeOfDay && getTimeOfDayName(workout.timeOfDay);
    const hasResult = workout.sets > 0;

    return (
        <li>
            <details className="exercise-history__item">
                <summary className="exercise-history__summary">
                    <span className="exercise-history__line">
                        <strong>
                            {formatFullDate(workout.date)}
                            {time && ` · ${time}`}
                        </strong>
                        <strong className="exercise-history__total">
                            {hasResult
                                ? count(workout[metric], metric === "reps" ? REPS : SECONDS)
                                : "Результат не записан"}
                        </strong>
                    </span>

                    {hasResult && (
                        <>
                            <span className="exercise-history__meta">
                                {count(workout.sets, SETS)} ·{" "}
                                {workout.loads.map((load) => formatLoad(load.weightKg)).join(", ")}
                            </span>
                            <span className="exercise-history__meta">
                                {breakdown(workout.setRows, metric)}
                            </span>
                        </>
                    )}

                    <span className="exercise-history__toggle" aria-hidden="true">
                        Подробнее
                    </span>
                </summary>

                <div className="exercise-history__details">
                    {workout.setRows.length > 0 && (
                        <ol>
                            {workout.setRows.map((row, index) => (
                                <li key={index}>{describeRow(row)}</li>
                            ))}
                        </ol>
                    )}

                    <Link to={getWorkoutEntryPath(nickname, workout.entryId)}>
                        Открыть в дневнике: {workout.title}
                    </Link>
                </div>
            </details>
        </li>
    );
}

/** «9 тренировок · 342 повторения»; без записанных результатов — только
 *  число тренировок. */
function describeMonth(month: HistoryMonth, metric: VolumeMetric) {
    const total = month.workouts.reduce((sum, item) => sum + item[metric], 0);

    return [
        count(month.workouts.length, WORKOUTS),
        total ? count(total, metric === "reps" ? REPS : SECONDS) : "",
    ]
        .filter(Boolean)
        .join(" · ");
}

type ExerciseHistoryProps = {
    /** По возрастанию даты. */
    workouts: ExerciseWorkout[];
    metric: VolumeMetric;
    nickname: string;
};

/**
 * История выполнения упражнения по месяцам, свежие сверху: раскрыт только
 * последний месяц, подходы тренировки — тоже по раскрытию. Если лет
 * несколько, перед месяцами каждого года — его заголовок.
 */
export default function ExerciseHistory({
    workouts,
    metric,
    nickname,
}: ExerciseHistoryProps) {
    const months = groupByMonth(workouts);
    const severalYears = new Set(months.map((month) => month.year)).size > 1;

    return (
        <div className="exercise-history">
            {months.map((month, index) => (
                <Fragment key={month.key}>
                    {severalYears && month.year !== months[index - 1]?.year && (
                        <h4 className="exercise-history__year">{month.year}</h4>
                    )}

                    <details className="exercise-history__month" open={index === 0}>
                        <summary className="exercise-history__month-summary">
                            <strong>{month.title}</strong>
                            <span className="exercise-history__meta">
                                {describeMonth(month, metric)}
                            </span>
                        </summary>

                        <ul className="exercise-history__list">
                            {month.workouts.map((workout) => (
                                <WorkoutItem
                                    key={workout.entryId}
                                    workout={workout}
                                    metric={metric}
                                    nickname={nickname}
                                />
                            ))}
                        </ul>
                    </details>
                </Fragment>
            ))}
        </div>
    );
}
