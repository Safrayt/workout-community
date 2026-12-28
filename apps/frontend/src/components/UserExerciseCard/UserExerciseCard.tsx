import { Link } from "react-router-dom";

import Card from "../ui/Card/Card";
import Button from "../ui/Button/Button";
import ExerciseVolumeChart from "../ExerciseVolumeChart/ExerciseVolumeChart";

import "../../styles/components/exercise-card.css";
import "../../styles/components/user-exercises.css";

import {
    cardioMeasureOfExercise,
    isStretchingExercise,
    isApparatusExercise,
} from "../../utils/apparatus";
import type { Exercise } from "../../types/exercise";
import type { ExerciseStats } from "../../types/exerciseStats";

import {
    movementTypeColors,
    movementTypeLabels,
} from "../../constants/movementTypes";
import { getUserExerciseStatsPath } from "../../utils/exercisePaths";
import {
    formatFullDate,
    getStretchMetric,
    getVolumeMetric,
    getVolumePoints,
} from "../../utils/exerciseStats";

/** Сколько последних дат помещается на плашке. */
const CARD_POINTS = 6;

type UserExerciseCardProps = {
    exercise: Exercise;
    stats: ExerciseStats;
    nickname: string;
};

/** Плашка упражнения пользователя — в стиле карточки базы упражнений,
 *  но вместо фото и схемы мышц график объёма. */
export default function UserExerciseCard({
    exercise,
    stats,
    nickname,
}: UserExerciseCardProps) {
    const cardio = cardioMeasureOfExercise(exercise);
    const stretching = isStretchingExercise(exercise);
    const metric = stretching
        ? getStretchMetric(stats.workouts)
        : getVolumeMetric(stats.workouts, cardio);
    const points = getVolumePoints(stats.workouts, metric).slice(-CARD_POINTS);
    const last = stats.workouts[stats.workouts.length - 1];

    return (
        <Card
            className="exercise-card user-exercise-card"
            style={
                {
                    "--movement-color": movementTypeColors[exercise.movementType],
                } as React.CSSProperties
            }
        >
            <div className="user-exercise-card__chart">
                <ExerciseVolumeChart
                    points={points}
                    metric={metric}
                    apparatus={isApparatusExercise(exercise)}
                    plain={cardio !== undefined || stretching}
                />
            </div>

            <div className="exercise-card__body">
                <span className="exercise-card__type">
                    {movementTypeLabels[exercise.movementType]}
                </span>

                <h3 className="exercise-card__name">{exercise.name}</h3>

                <p className="exercise-card__muscles">
                    <span className="exercise-card__muscles-label">
                        Тренировок:
                    </span>{" "}
                    {stats.workouts.length}
                    <span className="exercise-card__muscles-label">
                        {" · последняя: "}
                    </span>
                    {formatFullDate(last.date)}
                </p>

                <Link
                    to={getUserExerciseStatsPath(nickname, exercise.id)}
                    className="exercise-card__link"
                >
                    <Button variant="outline">Статистика</Button>
                </Link>
            </div>
        </Card>
    );
}
