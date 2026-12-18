import { Link } from "react-router-dom";

import Button from "../ui/Button/Button";
import ActionGroup from "../ui/ActionGroup/ActionGroup";

import "../../styles/components/profile-training.css";

import { usePrograms } from "../../context/ProgramContext";
import { PROFILE_PREVIEW_LIMIT } from "../../constants/user";
import { useProgramStats } from "../../hooks/useProgramStats";
import { getUserProgramsPath } from "../../utils/programPaths";
import { pluralizeRu } from "../../utils/pluralize";
import {
    formatMarkPeriod,
    isProgramActive,
    recentSchemeNames,
} from "../../utils/programUsage";

const MAX_SCHEMES_SHOWN = 3;

type ProfileProgramsProps = {
    userId: string;
    nickname: string;
    isOwnProfile: boolean;
};

/**
 * Программы, по которым пользователь тренировался (отмечал их в
 * тренировочных записях дневника): несколько последних — сколько
 * тренировок, за какой период, по каким схемам — и переход ко всем.
 * Данные те же, что у страницы «Мои программы»: записи, закрытые от
 * читателя, сюда не попадают.
 */
export default function ProfilePrograms({
    userId,
    nickname,
    isOwnProfile,
}: ProfileProgramsProps) {
    const { getProgramById } = usePrograms();
    const stats = useProgramStats(userId);

    if (stats.error) {
        return (
            <div className="profile-empty">
                <p>Не удалось загрузить программы. Попробуйте обновить страницу.</p>
            </div>
        );
    }

    if (!stats.data) {
        return (
            <div className="profile-empty">
                <p>Загружаем…</p>
            </div>
        );
    }

    if (stats.data.length === 0) {
        return (
            <div className="profile-empty">
                <p>
                    {
                        isOwnProfile
                            ? "Пока нет тренировок по программам. Отметьте программу в тренировочной записи — и она появится здесь."
                            : "Пока нет тренировок по программам."
                    }
                </p>
            </div>
        );
    }

    return (
        <>
            <ul className="profile-training">
                {
                    stats.data.slice(0, PROFILE_PREVIEW_LIMIT).map((usage) => {
                        const info = getProgramById(usage.programId);
                        const isActive = isProgramActive(usage.lastDate);
                        const names = recentSchemeNames(usage);
                        const shownSchemes = names.slice(0, MAX_SCHEMES_SHOWN);
                        const hiddenSchemes = names.length - shownSchemes.length;

                        return (
                            <li key={usage.programId} className="profile-training__item">
                                <div className="profile-training__head">
                                    {
                                        info ? (
                                            <Link
                                                to={`/programs/${usage.programId}`}
                                                className="profile-training__title"
                                            >
                                                {info.title}
                                            </Link>
                                        ) : (
                                            <span className="profile-training__title">
                                                Программа недоступна
                                            </span>
                                        )
                                    }

                                    <span
                                        className={
                                            isActive
                                                ? "profile-training__badge profile-training__badge--active"
                                                : "profile-training__badge"
                                        }
                                    >
                                        {isActive ? "Идёт сейчас" : "Была ранее"}
                                    </span>
                                </div>

                                <p className="profile-training__meta">
                                    {usage.workouts}{" "}
                                    {pluralizeRu(usage.workouts, ["тренировка", "тренировки", "тренировок"])}
                                    {" · "}
                                    {formatMarkPeriod(usage.firstDate, usage.lastDate)}
                                </p>

                                {
                                    shownSchemes.length > 0 && (
                                        <p className="profile-training__meta">
                                            Схемы: {shownSchemes.join(", ")}
                                            {hiddenSchemes > 0 && ` и ещё ${hiddenSchemes}`}
                                        </p>
                                    )
                                }
                            </li>
                        );
                    })
                }
            </ul>

            <ActionGroup>
                <Link to={getUserProgramsPath(nickname)}>
                    <Button variant="secondary">
                        {isOwnProfile ? "Все мои программы" : "Все программы"}
                    </Button>
                </Link>
            </ActionGroup>
        </>
    );
}
