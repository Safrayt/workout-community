import { Fragment } from "react";
import { Link } from "react-router-dom";

import "../../styles/components/exercise-history.css";

import type { ExerciseSetRow, ExerciseWorkout } from "../../types/exerciseStats";
import { getWorkoutEntryPath } from "../../utils/diaryPaths";
import {
    formatFullDate,
    formatLoad,
    getPace,
    type VolumeMetric,
} from "../../utils/exerciseStats";
import { formatDistance, formatTime } from "../../utils/cardio";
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

    const text =
        sets.length > BREAKDOWN_LIMIT
            ? `${sets.slice(0, BREAKDOWN_LIMIT).join(" / ")} / …`
            : sets.join(" / ");

    return rows.some((row) => row.perSide) ? `${text} на каждую сторону` : text;
}

/** «5 км за 28:10», «100 м», «1:00, 120 повторений». */
function describeCardioSet(row: ExerciseSetRow) {
    const main = row.meters ? formatDistance(row.meters) : "";
    const time = row.seconds ? formatTime(row.seconds) : "";
    const distance = main && time ? `${main} за ${time}` : main || time;

    return [distance, row.reps ? count(row.reps, REPS) : ""]
        .filter(Boolean)
        .join(", ");
}

/** «5 км · 28:10 · 5:38 мин/км» — итог тренировки или месяца. */
function describeCardioTotal(workouts: ExerciseWorkout[]) {
    const total = (key: "meters" | "seconds" | "reps") =>
        workouts.reduce((sum, item) => sum + item[key], 0);
    const meters = total("meters");
    const seconds = total("seconds");
    const reps = total("reps");

    return [
        meters ? formatDistance(meters) : "",
        reps ? count(reps, REPS) : "",
        seconds ? formatTime(seconds) : "",
        getPace(workouts) ?? "",
    ]
        .filter(Boolean)
        .join(" · ");
}

function cardioBreakdown(rows: ExerciseSetRow[]) {
    return rows
        .map((row) =>
            row.count > 1
                ? `${row.count} × ${describeCardioSet(row)}`
                : describeCardioSet(row)
        )
        .join(" / ");
}

/** «2:00», «45 секунд», «10 повторений» — растяжка, без веса. */
function describeStretch(reps: number, seconds: number) {
    const time =
        seconds >= 60 ? formatTime(seconds) : seconds ? count(seconds, SECONDS) : "";

    return [time, reps ? count(reps, REPS) : ""].filter(Boolean).join(", ");
}

function stretchBreakdown(rows: ExerciseSetRow[]) {
    return rows
        .map((row) => {
            const text = describeStretch(row.reps, row.seconds);
            const sides = row.perSide ? " на каждую сторону" : "";

            return `${row.count} × ${text}${sides}`;
        })
        .join(" / ");
}

function describeRow(
    row: ExerciseSetRow,
    apparatus: boolean,
    cardio: boolean,
    stretching: boolean
) {
    const parts = cardio
        ? [`${row.count} × ${describeCardioSet(row)}`]
        : stretching
          ? [stretchBreakdown([row])]
          : [
        [
            `${row.count} ×`,
            row.seconds ? count(row.seconds, SECONDS) : "",
            row.seconds && row.reps ? "—" : "",
            row.reps ? count(row.reps, REPS) : "",
        ]
            .filter(Boolean)
            .join(" "),
        row.perSide ? "на каждую сторону" : "",
        formatLoad(row.weightKg, apparatus),
    ].filter(Boolean);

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
    apparatus: boolean;
    cardio: boolean;
    stretching: boolean;
};

function WorkoutItem({
    workout,
    metric,
    nickname,
    apparatus,
    cardio,
    stretching,
}: WorkoutItemProps) {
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
                            {!hasResult
                                ? "Результат не записан"
                                : cardio
                                  ? describeCardioTotal([workout])
                                  : stretching
                                    ? describeStretch(workout.reps, workout.seconds)
                                  : count(workout[metric], metric === "reps" ? REPS : SECONDS)}
                        </strong>
                    </span>

                    {hasResult && (
                        <>
                            <span className="exercise-history__meta">
                                {count(workout.sets, SETS)}
                                {!cardio &&
                                    !stretching &&
                                    ` · ${workout.loads.map((load) => formatLoad(load.weightKg, apparatus)).join(", ")}`}
                            </span>
                            <span className="exercise-history__meta">
                                {cardio
                                    ? cardioBreakdown(workout.setRows)
                                    : stretching
                                      ? stretchBreakdown(workout.setRows)
                                      : breakdown(workout.setRows, metric)}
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
                                <li key={index}>{describeRow(row, apparatus, cardio, stretching)}</li>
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
function describeMonth(
    month: HistoryMonth,
    metric: VolumeMetric,
    cardio: boolean,
    stretching: boolean
) {
    if (stretching) {
        const sum = (key: "reps" | "seconds") =>
            month.workouts.reduce((total, item) => total + item[key], 0);

        return [
            count(month.workouts.length, WORKOUTS),
            describeStretch(sum("reps"), sum("seconds")),
        ]
            .filter(Boolean)
            .join(" · ");
    }

    if (cardio) {
        return [
            count(month.workouts.length, WORKOUTS),
            describeCardioTotal(month.workouts),
        ]
            .filter(Boolean)
            .join(" · ");
    }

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
    apparatus: boolean;
    cardio?: boolean;
    stretching?: boolean;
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
    apparatus,
    cardio = false,
    stretching = false,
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
                                {describeMonth(month, metric, cardio, stretching)}
                            </span>
                        </summary>

                        <ul className="exercise-history__list">
                            {month.workouts.map((workout) => (
                                <WorkoutItem
                                    key={workout.entryId}
                                    workout={workout}
                                    metric={metric}
                                    nickname={nickname}
                                    apparatus={apparatus}
                                    cardio={cardio}
                                    stretching={stretching}
                                />
                            ))}
                        </ul>
                    </details>
                </Fragment>
            ))}
        </div>
    );
}
