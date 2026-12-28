import { useState } from "react";
import { Link, useParams } from "react-router-dom";

import Section from "../../components/ui/Section/Section";
import InfoSection from "../../components/ui/InfoSection/InfoSection";
import Button from "../../components/ui/Button/Button";
import ProfileStats from "../../components/ProfileStats/ProfileStats";
import ExerciseVolumeChart from "../../components/ExerciseVolumeChart/ExerciseVolumeChart";
import UserExercisesGuard from "../../components/UserExercisesGuard/UserExercisesGuard";
import PeriodSlider from "../../components/PeriodSlider/PeriodSlider";
import ExerciseRecords from "../../components/ExerciseRecords/ExerciseRecords";
import ExerciseHistory from "../../components/ExerciseHistory/ExerciseHistory";

import "../../styles/components/profile.css";
import "../../styles/components/user-exercises.css";

import {
    cardioMeasureOfExercise,
    isStretchingExercise,
    isApparatusExercise,
} from "../../utils/apparatus";
import type { ExerciseWorkout } from "../../types/exerciseStats";
import {
    movementTypeColors,
    movementTypeLabels,
} from "../../constants/movementTypes";
import {
    getCardioRecords,
    getRecords,
    getRecordsSource,
} from "../../utils/exerciseRecords";
import {
    filterByVariant,
    VARIANTS,
    type Variant,
} from "../../utils/exerciseVariants";
import { getUserExercisesPath } from "../../utils/exercisePaths";
import {
    formatCardioValue,
    getPace,
    getStretchMetric,
    getVolumeMetric,
    getVolumePoints,
    type VolumeMetric,
} from "../../utils/exerciseStats";
import { getPeriodWindow } from "../../utils/periodWindow";
import { toLocalIsoDate } from "../../utils/yearActivity";

const PERIODS = [
    { key: "month", label: "Месяц", days: 30 },
    { key: "quarter", label: "3 месяца", days: 91 },
    { key: "year", label: "Год", days: 365 },
    { key: "all", label: "Всё время", days: null },
] as const;

type PeriodKey = (typeof PERIODS)[number]["key"];

/** Окно выбранного периода; для «Всё время» и пустой истории — null. */
function getWindow(
    workouts: ExerciseWorkout[],
    days: number | null,
    offset: number
) {
    if (!days || workouts.length === 0) {
        return null;
    }

    const today = toLocalIsoDate(new Date());
    // Тренировки по возрастанию даты; запись может быть и будущим числом.
    const last = workouts[workouts.length - 1].date;

    return getPeriodWindow(
        days,
        offset,
        workouts[0].date,
        last > today ? last : today
    );
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** /u/:username/exercises/:exerciseId — статистика одного упражнения. */
export default function UserExerciseStats() {
    const { exerciseId } = useParams();
    const [period, setPeriod] = useState<PeriodKey>("all");
    // На сколько дней окно периода отодвинуто в прошлое. При смене периода
    // сохраняется: окно заканчивается той же датой.
    const [offset, setOffset] = useState(0);
    const days = PERIODS.find((item) => item.key === period)?.days ?? null;
    // Действует на всю страницу: сводку, график, рекорды и историю.
    const [variant, setVariant] = useState<Variant>("all");
    // Кардио: что показывать на графике и в сводке; null — по умолчанию.
    const [chosenMetric, setChosenMetric] = useState<VolumeMetric | null>(null);

    return (
        <UserExercisesGuard title="Статистика упражнения">
            {({ user, exercises, stats }) => {
                const exercise = exercises.find((item) => item.id === exerciseId);
                const all =
                    stats.find((item) => item.exerciseId === exerciseId)
                        ?.workouts ?? [];
                const back = (
                    <Link
                        to={getUserExercisesPath(user.nickname)}
                        className="user-exercises-back"
                    >
                        <Button variant="outline">Все упражнения</Button>
                    </Link>
                );

                if (!exercise || all.length === 0) {
                    return (
                        <Section title="Статистика упражнения">
                            {back}
                            <p>Этого упражнения нет в тренировочных записях.</p>
                        </Section>
                    );
                }

                const cardio = cardioMeasureOfExercise(exercise);
                const stretching = isStretchingExercise(exercise);
                // Кардио и растяжка: без веса и вариантов, время — «мин:сек».
                const plain = cardio !== undefined || stretching;
                const metric =
                    (plain && chosenMetric) ||
                    (stretching
                        ? getStretchMetric(all)
                        : getVolumeMetric(all, cardio));
                // Какие показатели предлагать на выбор.
                const measures: { key: VolumeMetric; label: string }[] = cardio
                    ? [
                          cardio === "reps"
                              ? { key: "reps", label: "Повторы" }
                              : { key: "meters", label: "Дистанция" },
                          { key: "seconds", label: "Время" },
                      ]
                    : // Переключать есть что, только если записано и то, и другое.
                      stretching &&
                        all.some((item) => item.seconds > 0) &&
                        all.some((item) => item.reps > 0)
                      ? [
                            { key: "seconds", label: "Время" },
                            { key: "reps", label: "Повторения" },
                        ]
                      : [];
                const apparatus = isApparatusExercise(exercise);
                const unit = metric === "reps" ? "Повторений" : "Секунд";
                const view = getWindow(all, days, offset);
                const selected = filterByVariant(all, variant);
                const workouts = view
                    ? selected.filter(
                          (item) => item.date >= view.from && item.date <= view.to
                      )
                    : selected;
                const scaleMax = Math.max(
                    0,
                    ...getVolumePoints(selected, metric).map((point) => point.value)
                );
                const points = getVolumePoints(workouts, metric);
                const total = sum(workouts.map((item) => item[metric]));
                const best = Math.max(
                    0,
                    ...workouts.map((item) =>
                        metric === "reps"
                            ? item.bestSetReps
                            : metric === "meters"
                              ? item.bestSetMeters
                              : item.bestSetSeconds
                    )
                );
                // Неизвестный результат — «—», а не ноль.
                const known = workouts.filter((item) => item[metric] > 0).length;
                const tiles = [
                    { key: "workouts", value: workouts.length, label: "Тренировок" },
                    { key: "total", value: known ? total : "—", label: `${unit} всего` },
                    {
                        key: "average",
                        value: known ? Math.round(total / known) : "—",
                        label: `${unit} в среднем за тренировку`,
                    },
                    { key: "best", value: best || "—", label: `${unit} в лучшем подходе` },
                ];

                const format = (value: number) =>
                    formatCardioValue(value, metric);
                const name =
                    metric === "meters"
                        ? "Дистанция"
                        : metric === "seconds"
                          ? "Время"
                          : "Повторений";
                const pace = cardio === "distance" ? getPace(workouts) : undefined;
                const cardioTiles = [
                    { key: "workouts", value: workouts.length, label: "Тренировок" },
                    { key: "total", value: known ? format(total) : "—", label: `${name}: всего` },
                    {
                        key: "average",
                        value: known ? format(Math.round(total / known)) : "—",
                        label: `${name}: в среднем за тренировку`,
                    },
                    { key: "best", value: best ? format(best) : "—", label: `${name}: лучший подход` },
                    ...(pace
                        ? [{ key: "pace", value: pace.replace(" мин/км", ""), label: "Средний темп, мин/км" }]
                        : []),
                ];

                // Рекорды — за всё время: период и прокрутка на них не влияют.
                const source = getRecordsSource(all, variant, apparatus);
                // У растяжки личных рекордов нет.
                const records = stretching
                    ? []
                    : cardio
                      ? getCardioRecords(all, cardio)
                      : getRecords(source.workouts, metric, apparatus);
                // У кардио вариантов (свой вес, утяжеление) нет.
                const recordsVariant = plain
                    ? undefined
                    : VARIANTS.find(
                          (item) =>
                              item.key === source.variant && item.key !== "all"
                      )?.label.toLowerCase();

                return (
                    <Section title={exercise.name}>
                        <div
                            className="user-exercise-stats"
                            style={
                                {
                                    "--movement-color":
                                        movementTypeColors[exercise.movementType],
                                } as React.CSSProperties
                            }
                        >
                            <p>
                                {movementTypeLabels[exercise.movementType]} ·{" "}
                                {user.nickname} ·{" "}
                                <Link to={`/knowledge/exercises/${exercise.id}`}>
                                    описание упражнения
                                </Link>
                            </p>

                            {back}

                            <div className="user-exercise-stats__toolbar">
                                <div
                                    className="user-exercise-stats__filter"
                                    role="group"
                                    aria-label="Период"
                                >
                                    <span className="user-exercise-stats__filter-label">
                                        Период
                                    </span>
                                    <div className="user-exercise-stats__options">
                                        {PERIODS.map((item) => (
                                            <Button
                                                key={item.key}
                                                type="button"
                                                variant={item.key === period ? "primary" : "outline"}
                                                aria-pressed={item.key === period}
                                                onClick={() => setPeriod(item.key)}
                                            >
                                                {item.label}
                                            </Button>
                                        ))}
                                    </div>
                                </div>

                                {!apparatus && !plain && (
                                    <div
                                        className="user-exercise-stats__filter"
                                        role="group"
                                        aria-label="Вариант выполнения"
                                    >
                                        <span className="user-exercise-stats__filter-label">
                                            Вариант выполнения
                                        </span>
                                        <div className="user-exercise-stats__options">
                                            {VARIANTS.map((item) => (
                                                <Button
                                                    key={item.key}
                                                    type="button"
                                                    variant={item.key === variant ? "primary" : "outline"}
                                                    aria-pressed={item.key === variant}
                                                    disabled={
                                                        item.key !== "all" &&
                                                        filterByVariant(all, item.key).length === 0
                                                    }
                                                    onClick={() => setVariant(item.key)}
                                                >
                                                    {item.label}
                                                </Button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {measures.length > 0 && (
                                <div
                                    className="user-exercise-stats__toolbar"
                                >
                                    <div
                                        className="user-exercise-stats__filter"
                                        role="group"
                                        aria-label="Показатель"
                                    >
                                        <span className="user-exercise-stats__filter-label">
                                            Показатель
                                        </span>
                                        <div className="user-exercise-stats__options">
                                            {measures.map((item) => (
                                                <Button
                                                    key={item.key}
                                                    type="button"
                                                    variant={item.key === metric ? "primary" : "outline"}
                                                    aria-pressed={item.key === metric}
                                                    onClick={() => setChosenMetric(item.key)}
                                                >
                                                    {item.label}
                                                </Button>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            )}

                            <ProfileStats items={plain ? cardioTiles : tiles} />

                            <div className="user-exercise-stats__chart">
                                <ExerciseVolumeChart
                                    // Новый отрезок дат — подсказка прежнего не остаётся.
                                    key={`${variant}:${metric}:${view ? view.from : "all"}`}
                                    points={points}
                                    metric={metric}
                                    apparatus={apparatus}
                                    plain={plain}
                                    scaleMax={scaleMax}
                                    emptyText={
                                        workouts.length === 0
                                            ? "За этот период таких тренировок нет"
                                            : undefined
                                    }
                                />
                            </div>

                            {view && days && (
                                <PeriodSlider
                                    window={view}
                                    days={days}
                                    onChange={setOffset}
                                />
                            )}

                            {records.length > 0 && (
                                <InfoSection
                                    title={`Личные рекорды за всё время${recordsVariant ? ` · ${recordsVariant}` : ""}`}
                                    className="profile-section"
                                >
                                    <ExerciseRecords records={records} nickname={user.nickname} />
                                </InfoSection>
                            )}

                            <InfoSection title="История" className="profile-section">
                                {workouts.length === 0 ? (
                                    <p>За этот период таких тренировок нет.</p>
                                ) : (
                                    <ExerciseHistory
                                        // Новый отбор — список снова с начала.
                                        key={`${variant}:${period}:${offset}`}
                                        workouts={workouts}
                                        metric={metric}
                                        apparatus={apparatus}
                                        cardio={cardio !== undefined}
                                        stretching={stretching}
                                        nickname={user.nickname}
                                    />
                                )}
                            </InfoSection>
                        </div>
                    </Section>
                );
            }}
        </UserExercisesGuard>
    );
}
