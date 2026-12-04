import type { ReactNode } from "react";
import { Link, useParams } from "react-router-dom";

import Section from "../ui/Section/Section";
import Button from "../ui/Button/Button";

import "../../styles/components/profile.css";

import { useCurrentUser } from "../../context/CurrentUserContext";
import { useUserDirectoryContext } from "../../context/UserDirectoryContext";
import { useExercises } from "../../context/ExerciseContext";
import { useExerciseStats } from "../../hooks/useExerciseStats";
import type { User } from "../../types/user";
import type { Exercise } from "../../types/exercise";
import type { ExerciseStats } from "../../types/exerciseStats";

type Loaded = {
    user: User;
    isOwn: boolean;
    exercises: Exercise[];
    stats: ExerciseStats[];
};

type GuardProps = {
    title: string;
    children: (loaded: Loaded) => ReactNode;
};

function Message({ title, text }: { title: string; text: string }) {
    return (
        <Section title={title}>
            <div className="profile-empty">
                <p>{text}</p>

                <Link to="/profile">
                    <Button variant="secondary">В мой профиль</Button>
                </Link>
            </div>
        </Section>
    );
}

function WithStats({
    title,
    user,
    isOwn,
    children,
}: GuardProps & { user: User; isOwn: boolean }) {
    const { exercises, isLoading, loadError } = useExercises();
    const stats = useExerciseStats(user.id);

    if (!isOwn && !user.privacySettings.diaryVisible) {
        return (
            <Message
                title={title}
                text="Пользователь закрыл свой дневник от посторонних."
            />
        );
    }

    if (stats.error || loadError) {
        return (
            <Message
                title={title}
                text="Не удалось загрузить упражнения. Попробуйте обновить страницу."
            />
        );
    }

    if (!stats.data || isLoading) {
        return (
            <Section title={title}>
                <p role="status">Загружаем…</p>
            </Section>
        );
    }

    return <>{children({ user, isOwn, exercises, stats: stats.data })}</>;
}

/** Общая часть страниц «Мои упражнения»: пользователь из адреса,
 *  приватность дневника и загрузка данных. */
export default function UserExercisesGuard({ title, children }: GuardProps) {
    const { username = "" } = useParams();
    const { currentUser } = useCurrentUser();
    const { getUserByUsername, isLoading } = useUserDirectoryContext();

    const user = getUserByUsername(username);

    if (!user) {
        return isLoading ? (
            <Section title={title}>
                <p role="status">Загружаем…</p>
            </Section>
        ) : (
            <Message title={title} text={`Пользователь @${username} не найден.`} />
        );
    }

    return (
        <WithStats title={title} user={user} isOwn={user.id === currentUser.id}>
            {children}
        </WithStats>
    );
}
