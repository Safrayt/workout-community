import { Link } from "react-router-dom";

import Button from "../ui/Button/Button";
import ActionGroup from "../ui/ActionGroup/ActionGroup";
import UserExerciseCard from "../UserExerciseCard/UserExerciseCard";

import "../../styles/components/user-exercises.css";

import { useExercises } from "../../context/ExerciseContext";
import { useExerciseStats } from "../../hooks/useExerciseStats";
import { PROFILE_PREVIEW_LIMIT } from "../../constants/user";
import { getUserExercisesPath } from "../../utils/exercisePaths";
import { joinWithExercises } from "../../utils/userExercises";

type ProfileExercisesProps = {
    userId: string;
    nickname: string;
    isOwnProfile: boolean;
};

/** Несколько последних упражнений пользователя и переход ко всем. */
export default function ProfileExercises({
    userId,
    nickname,
    isOwnProfile,
}: ProfileExercisesProps) {
    const { exercises, isLoading: isBaseLoading, loadError } = useExercises();
    const stats = useExerciseStats(userId);

    if (stats.error || loadError) {
        return (
            <div className="profile-empty">
                <p>Не удалось загрузить упражнения. Попробуйте обновить страницу.</p>
            </div>
        );
    }

    if (!stats.data || isBaseLoading) {
        return (
            <div className="profile-empty">
                <p>Загружаем…</p>
            </div>
        );
    }

    const items = joinWithExercises(stats.data, exercises);

    if (items.length === 0) {
        return (
            <div className="profile-empty">
                <p>
                    {isOwnProfile
                        ? "Здесь появятся упражнения из твоих тренировочных записей."
                        : "В тренировочных записях пользователя пока нет упражнений."}
                </p>
            </div>
        );
    }

    return (
        <>
            <div className="user-exercises-grid">
                {items.slice(0, PROFILE_PREVIEW_LIMIT).map((item) => (
                    <UserExerciseCard
                        key={item.exercise.id}
                        exercise={item.exercise}
                        stats={item.stats}
                        nickname={nickname}
                    />
                ))}
            </div>

            <ActionGroup>
                <Link
                    to={getUserExercisesPath(nickname)}
                    target="_blank"
                    rel="noopener noreferrer"
                >
                    <Button variant="secondary">
                        {isOwnProfile ? "Все мои упражнения" : "Все упражнения"}
                    </Button>
                </Link>
            </ActionGroup>
        </>
    );
}
