import { useState } from "react";
import { Link, useParams } from "react-router-dom";

import Section from "../../components/ui/Section/Section";
import InfoSection from "../../components/ui/InfoSection/InfoSection";
import Button from "../../components/ui/Button/Button";
import ProfileStats from "../../components/ProfileStats/ProfileStats";
import ExerciseVolumeChart from "../../components/ExerciseVolumeChart/ExerciseVolumeChart";
import UserExercisesGuard from "../../components/UserExercisesGuard/UserExercisesGuard";
import PeriodSlider from "../../components/PeriodSlider/PeriodSlider";

import "../../styles/components/profile.css";
import "../../styles/components/user-exercises.css";

import type { ExerciseWorkout } from "../../types/exerciseStats";
import {
    movementTypeColors,
    movementTypeLabels,
} from "../../constants/movementTypes";
import { getWorkoutEntryPath } from "../../utils/diaryPaths";
import { getUserExercisesPath } from "../../utils/exercisePaths";
import {
    formatFullDate,
    getVolumeMetric,
    getVolumePoints,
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

                const metric = getVolumeMetric(all);
                const unit = metric === "reps" ? "Повторений" : "Секунд";
                const view = getWindow(all, days, offset);
                const workouts = view
                    ? all.filter(
                          (item) => item.date >= view.from && item.date <= view.to
                      )
                    : all;
                const scaleMax = Math.max(
                    0,
                    ...getVolumePoints(all, metric).map((point) => point.value)
                );
                const points = getVolumePoints(workouts, metric);
                const total = sum(workouts.map((item) => item[metric]));
                const best = Math.max(
                    0,
                    ...workouts.map((item) =>
                        metric === "reps"
                            ? item.bestSetReps
                            : item.bestSetSeconds
                    )
                );
                const weight = Math.max(
                    0,
                    ...workouts.map((item) => item.maxAddedWeightKg ?? 0)
                );

                const tiles = [
                    { key: "workouts", value: workouts.length, label: "Тренировок" },
                    { key: "sets", value: sum(workouts.map((item) => item.sets)), label: "Подходов" },
                    { key: "total", value: total, label: `${unit} всего` },
                    { key: "best", value: best, label: `${unit} в лучшем подходе` },
                    {
                        key: "average",
                        value: points.length ? Math.round(total / points.length) : 0,
                        label: `${unit} в среднем за день`,
                    },
                    ...(weight
                        ? [{ key: "weight", value: weight, label: "Макс. доп. вес, кг" }]
                        : []),
                ];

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

                            <div className="user-exercise-stats__toolbar">
                                {back}

                                <div
                                    className="user-exercise-stats__periods"
                                    role="group"
                                    aria-label="Период статистики"
                                >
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

                            <div className="user-exercise-stats__chart">
                                <ExerciseVolumeChart
                                    // Новый отрезок дат — подсказка прежнего не остаётся.
                                    key={view ? view.from : "all"}
                                    points={points}
                                    metric={metric}
                                    scaleMax={scaleMax}
                                    emptyText={
                                        workouts.length === 0
                                            ? "За этот период тренировок с упражнением нет"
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

                            <ProfileStats items={tiles} />

                            <InfoSection title="История" className="profile-section">
                                {workouts.length === 0 ? (
                                    <p>За этот период тренировок с упражнением нет.</p>
                                ) : (
                                    <div className="user-exercise-stats__table">
                                        <table>
                                            <thead>
                                                <tr>
                                                    <th>Дата</th>
                                                    <th>Тренировка</th>
                                                    <th>Подходов</th>
                                                    <th>{unit}</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {[...workouts].reverse().map((item) => (
                                                    <tr key={item.entryId}>
                                                        <td>{formatFullDate(item.date)}</td>
                                                        <td>
                                                            <Link to={getWorkoutEntryPath(user.nickname, item.entryId)}>
                                                                {item.title}
                                                            </Link>
                                                        </td>
                                                        <td>{item.sets || "—"}</td>
                                                        <td>{item[metric] || "—"}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </InfoSection>
                        </div>
                    </Section>
                );
            }}
        </UserExercisesGuard>
    );
}
