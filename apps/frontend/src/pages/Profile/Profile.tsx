import { useEffect, useState } from "react";
import type { CSSProperties } from "react";
import { Link, useParams } from "react-router-dom";

import Section from "../../components/ui/Section/Section";
import InfoSection from "../../components/ui/InfoSection/InfoSection";
import Button from "../../components/ui/Button/Button";
import ActionGroup from "../../components/ui/ActionGroup/ActionGroup";

import ProfileHeader from "../../components/ProfileHeader/ProfileHeader";
import ProfileStats from "../../components/ProfileStats/ProfileStats";
import ProfileActivity from "../../components/ProfileActivity/ProfileActivity";
import ProfileMuscleLoad from "../../components/ProfileMuscleLoad/ProfileMuscleLoad";
import ProfilePrograms from "../../components/ProfilePrograms/ProfilePrograms";
import ProfileComplexes from "../../components/ProfileComplexes/ProfileComplexes";
import AchievementCard from "../../components/AchievementCard/AchievementCard";
import WorkoutEntryCard from "../../components/WorkoutEntryCard/WorkoutEntryCard";
import DiaryNoteCard from "../../components/DiaryNoteCard/DiaryNoteCard";
import { useComments } from "../../context/CommentContext";
import {
    countCommentsByRecord,
    getRecordCommentsCount,
} from "../../utils/comments";
import EventSummary from "../../components/EventSummary/EventSummary";
import SubscriptionsList from "../../components/SubscriptionsList/SubscriptionsList";
import FavoritePlaygroundsSection from "../../components/FavoritePlaygroundsSection/FavoritePlaygroundsSection";
import RecoveryKeyNotice from "../../components/RecoveryKeyNotice/RecoveryKeyNotice";

import "../../styles/components/profile.css";

// Стили превью «Моих упражнений» (profile-my-exercise*).
import "../../styles/components/my-exercises.css";

import {
    useCurrentUser,
} from "../../context/CurrentUserContext";

import { useUserDirectory } from "../../hooks/useUserDirectory";

import {
    useWorkoutDiary,
} from "../../context/WorkoutDiaryContext";

import {
    useDiaryNotes,
} from "../../context/DiaryNotesContext";

import {
    useEvents,
} from "../../context/EventContext";

import {
    useRegistration,
} from "../../context/RegistrationContext";

import {
    usePlaygrounds,
} from "../../context/PlaygroundContext";

import {
    usePersonalTags,
} from "../../context/PersonalTagsContext";

import {
    useSubscriptions,
} from "../../context/SubscriptionContext";

import {
    getUserWorkoutEntries,
} from "../../utils/workoutEntries";

import { listMyExercises } from "../../api/diary";
import type { MyExercise } from "../../types/myExercise";
import type { MovementType } from "../../types/exercise";
import {
    movementTypeColors,
    movementTypeLabels,
} from "../../constants/movementTypes";
import {
    myExerciseStatsPath,
    unitShortLabel,
} from "../../utils/myExercises";

import {
    getCreatedEvents,
} from "../../utils/events";

import {
    getAttendedEventsCount,
} from "../../utils/eventRegistrations";

import {
    getVisitedPlaygroundsCount,
    getCreatedPlaygrounds,
} from "../../utils/playgrounds";

import { useAchievementsProgress } from "../../hooks/useAchievementsProgress";

import {
    buildDiaryRecords,
} from "../../utils/diaryRecords";

import {
    getFollowingIds,
} from "../../utils/subscriptions";

import { PROFILE_PREVIEW_LIMIT, SUBSCRIPTIONS_PREVIEW_LIMIT } from "../../constants/user";
import { MAX_PERSONAL_TAGS } from "../../constants/personalTags";

/**
 * Профиль — карточка участника сообщества, идентифицированного
 * username, а не анкета человека с реальными данными
 * (UX-PROFILE §1, §49). Поэтому имя, фамилия и город
 * намеренно не показываются на этом экране (UX-PROFILE §44).
 *
 * Обслуживает два маршрута:
 * - /profile — всегда собственный профиль текущего пользователя;
 * - /u/:username — публичный профиль любого пользователя
 *   (UX-PROFILE §4, §29, §30). Если открыт свой же username,
 *   ведёт себя как собственный профиль (виден блок "Настройки" и
 *   т.д.) — отдельный редирект не нужен.
 */
export default function Profile() {
    const { username } = useParams();

    const { comments } = useComments();
    const commentCounts = countCommentsByRecord(comments);

    const {
        currentUser,
    } = useCurrentUser();

    const { getUserByUsername } = useUserDirectory();

    const user = username
        ? getUserByUsername(username)
        : currentUser;

    const isOwnProfile = user?.id === currentUser.id;

    // До трёх последних упражнений для превью в разделе «Мои упражнения».
    const [myExercises, setMyExercises] = useState<MyExercise[] | null>(null);

    useEffect(() => {
        if (!isOwnProfile) {
            return;
        }

        let cancelled = false;

        listMyExercises()
            .then((items) => {
                if (!cancelled) {
                    setMyExercises(items.slice(0, 3));
                }
            })
            .catch((error: unknown) => {
                console.error(
                    "Не удалось загрузить мои упражнения:",
                    error
                );
            });

        return () => {
            cancelled = true;
        };
    }, [isOwnProfile]);

    const canViewDiary =
        isOwnProfile ||
        Boolean(user?.privacySettings.diaryVisible);

    const canViewAchievements =
        isOwnProfile ||
        Boolean(user?.privacySettings.achievementsVisible);

    // Прогресс по достижениям считает сервер (в него входят записи
    // дневника, которых на клиенте у чужого профиля нет). Хук стоит
    // до раннего return ниже.
    const {
        progress: achievementsProgress,
        error: achievementsError,
        isLoading: isAchievementsLoading,
    } = useAchievementsProgress(user?.id, canViewAchievements);

    const canViewSubscriptions =
        isOwnProfile ||
        Boolean(user?.privacySettings.subscriptionsVisible);

    const {
        entries,
    } = useWorkoutDiary();

    const {
        notes,
    } = useDiaryNotes();

    const {
        events,
    } = useEvents();

    const {
        registrations,
    } = useRegistration();

    const {
        playgrounds,
    } = usePlaygrounds();

    const {
        tags,
    } = usePersonalTags();

    const {
        subscriptions,
    } = useSubscriptions();

    if (!user) {
        return (
            <Section title="Профиль">
                <div className="profile-empty">
                    <p>
                        Пользователь @{username} не найден.
                    </p>

                    <Link to="/">
                        <Button variant="secondary">
                            На главную
                        </Button>
                    </Link>
                </div>
            </Section>
        );
    }

    const userEntries = getUserWorkoutEntries(
        entries,
        user.id
    );

    const userNotes = notes.filter(
        (note) => note.userId === user.id
    );

    const diaryRecords = buildDiaryRecords(
        userEntries,
        userNotes
    );

    const createdEvents = getCreatedEvents(
        events,
        user.id
    );

    const visitedPlaygroundsCount = getVisitedPlaygroundsCount(
        [
            ...userEntries.map((entry) => entry.playgroundId),
            ...userNotes.map((note) => note.playgroundId),
        ]
    );

    const unlockedAchievements = (achievementsProgress ?? []).filter(
        (item) => item.unlocked
    );

    const userTagsCount = tags.filter(
        (tag) => tag.userId === user.id
    ).length;

    const followingIds = getFollowingIds(
        subscriptions,
        user.id
    );

    const createdPlaygroundsCount = getCreatedPlaygrounds(
        playgrounds,
        user.id
    ).length;

    const attendedEventsCount = getAttendedEventsCount(
        registrations,
        events,
        user.id
    );

    const statsItems = [
        {
            key: "workouts",
            value: userEntries.length,
            label: "Тренировок записано",
        },
        {
            key: "playgrounds",
            value: visitedPlaygroundsCount,
            label: "Площадок использовано",
        },
        {
            key: "achievements",
            value: unlockedAchievements.length,
            label: "Достижений получено",
        },
        {
            key: "attended-events",
            value: attendedEventsCount,
            label: "Событий посещено",
        },
        {
            key: "created-playgrounds",
            value: createdPlaygroundsCount,
            label: "Площадок добавлено",
        },
        {
            key: "events",
            value: createdEvents.length,
            label: "Событий создано",
        },
    ];

    return (
        <Section title="Профиль">
            {isOwnProfile && <RecoveryKeyNotice />}

            <ProfileHeader
                userId={user.id}
                username={user.nickname}
                avatarUrl={user.avatarUrl}
                about={user.bio}
                createdAt={user.createdAt}
                isOwnProfile={isOwnProfile}
            />

            <InfoSection
                title="Активность за год"
                className="profile-section"
            >
                {
                    canViewDiary ? (
                        <ProfileActivity
                            workoutDates={userEntries.map((entry) => entry.date)}
                            noteDates={userNotes.map((note) => note.date)}
                        />
                    ) : (
                        <div className="profile-empty">
                            <p>
                                Пользователь закрыл свой дневник от посторонних.
                            </p>
                        </div>
                    )
                }
            </InfoSection>

            <ProfileStats items={statsItems} />

            <InfoSection
                title="Нагруженные мышцы"
                className="profile-section"
            >
                {
                    canViewDiary ? (
                        <ProfileMuscleLoad
                            userId={user.id}
                            isOwnProfile={isOwnProfile}
                        />
                    ) : (
                        <div className="profile-empty">
                            <p>
                                Пользователь закрыл свой дневник от посторонних.
                            </p>
                        </div>
                    )
                }
            </InfoSection>

            <InfoSection
                title="Программы тренировок"
                className="profile-section"
            >
                {
                    canViewDiary ? (
                        <ProfilePrograms
                            entries={userEntries}
                            isOwnProfile={isOwnProfile}
                        />
                    ) : (
                        <div className="profile-empty">
                            <p>
                                Пользователь закрыл свой дневник от посторонних.
                            </p>
                        </div>
                    )
                }
            </InfoSection>

            {
                // Выполнения комплексов — личная история: только в своём
                // профиле.
                isOwnProfile && (
                    <InfoSection
                        title="Комплексы"
                        className="profile-section"
                    >
                        <ProfileComplexes />
                    </InfoSection>
                )
            }

            {
                // Мои упражнения — личная аналитика по записям дневника.
                // В профиле — до трёх последних упражнений в компактном
                // виде и кнопка ко всему списку. На сервере эндпоинты
                // отдают тоже только свои данные.
                isOwnProfile && (
                    <InfoSection
                        title="Мои упражнения"
                        className="profile-section"
                    >
                        {
                            myExercises === null ? (
                                <div className="profile-empty">
                                    <p>Загружаем…</p>
                                </div>
                            ) : myExercises.length === 0 ? (
                                <div className="profile-empty">
                                    <p>
                                        Здесь появятся упражнения из твоих
                                        тренировочных записей.
                                    </p>

                                    <Link to="/diary/create/workout">
                                        <Button variant="primary">
                                            Записать тренировку
                                        </Button>
                                    </Link>
                                </div>
                            ) : (
                                <>
                                    <ul className="profile-my-exercises">
                                        {
                                            myExercises.map((item) => (
                                                <li
                                                    key={`${item.exerciseId}-${item.unit}`}
                                                >
                                                    <Link
                                                        className="profile-my-exercise"
                                                        style={
                                                            {
                                                                "--movement-color":
                                                                    item.movementType
                                                                        ? movementTypeColors[
                                                                            item.movementType as MovementType
                                                                        ]
                                                                        : "var(--color-primary)",
                                                            } as CSSProperties
                                                        }
                                                        to={myExerciseStatsPath(item)}
                                                    >
                                                        <span className="profile-my-exercise__main">
                                                            <b className="profile-my-exercise__name">
                                                                {item.name}
                                                            </b>

                                                            <span className="profile-my-exercise__meta">
                                                                Всего{" "}
                                                                {
                                                                    item.totalVolume
                                                                }{" "}
                                                                {
                                                                    unitShortLabel(
                                                                        item.unit
                                                                    )
                                                                }
                                                                {" · "}
                                                                {
                                                                    item.workoutsCount
                                                                }{" "}
                                                                {
                                                                    item.workoutsCount === 1
                                                                        ? "тренировка"
                                                                        : "тренировок"
                                                                }
                                                            </span>
                                                        </span>

                                                        {
                                                            item.movementType && (
                                                                <span className="profile-my-exercise__type">
                                                                    {
                                                                        movementTypeLabels[
                                                                            item.movementType as MovementType
                                                                        ]
                                                                    }
                                                                </span>
                                                            )
                                                        }

                                                        <span
                                                            className="profile-my-exercise__arrow"
                                                            aria-hidden="true"
                                                        >
                                                            →
                                                        </span>
                                                    </Link>
                                                </li>
                                            ))
                                        }
                                    </ul>

                                    <ActionGroup>
                                        <Link to="/profile/exercises">
                                            <Button variant="secondary">
                                                Все мои упражнения
                                            </Button>
                                        </Link>
                                    </ActionGroup>
                                </>
                            )
                        }
                    </InfoSection>
                )
            }

            <InfoSection
                title="Последние записи"
                className="profile-section"
            >
                {
                    !canViewDiary ? (
                        <div className="profile-empty">
                            <p>
                                Пользователь закрыл свой дневник от посторонних.
                            </p>
                        </div>
                    ) : diaryRecords.length === 0 ? (
                        <div className="profile-empty">
                            <p>
                                {
                                    isOwnProfile
                                        ? "Твой дневник пока пуст."
                                        : "У пользователя ещё нет тренировочных записей."
                                }
                            </p>

                            {
                                isOwnProfile && (
                                    <Link to="/diary/create">
                                        <Button variant="secondary">
                                            Записать тренировку
                                        </Button>
                                    </Link>
                                )
                            }
                        </div>
                    ) : (
                        <>
                            <div className="profile-diary-preview">
                                {
                                    diaryRecords
                                        .slice(0, PROFILE_PREVIEW_LIMIT)
                                        .map((record) =>
                                            record.type === "workout" ? (
                                                <WorkoutEntryCard
                                                    key={`workout-${record.data.id}`}
                                                    entry={record.data}
                                                    commentsCount={getRecordCommentsCount(commentCounts, record.data.id, record.type)}
                                                />
                                            ) : (
                                                <DiaryNoteCard
                                                    key={`note-${record.data.id}`}
                                                    note={record.data}
                                                    commentsCount={getRecordCommentsCount(commentCounts, record.data.id, record.type)}
                                                />
                                            )
                                        )
                                }
                            </div>

                            <ActionGroup direction="row">
                                <Link to={isOwnProfile ? "/diary" : `/u/${user.nickname}/diary`}>
                                    <Button variant="secondary">
                                        Смотреть дневник
                                    </Button>
                                </Link>

                                {
                                    isOwnProfile && (
                                        <Link to="/diary/create">
                                            <Button variant="primary">
                                                Добавить запись
                                            </Button>
                                        </Link>
                                    )
                                }
                            </ActionGroup>
                        </>
                    )
                }
            </InfoSection>

            <InfoSection
                title="Достижения"
                className="profile-section"
            >
                {
                    !canViewAchievements ? (
                        <div className="profile-empty">
                            <p>
                                Пользователь закрыл свои достижения от посторонних.
                            </p>
                        </div>
                    ) : isAchievementsLoading ? (
                        <div className="profile-empty">
                            <p>
                                Загружаю достижения…
                            </p>
                        </div>
                    ) : achievementsError ? (
                        <div className="profile-empty">
                            <p>
                                {achievementsError}
                            </p>
                        </div>
                    ) : unlockedAchievements.length === 0 ? (
                        <div className="profile-empty">
                            <p>
                                {
                                    isOwnProfile
                                        ? "Продолжайте тренироваться, чтобы получать новые достижения."
                                        : "Достижений пока нет."
                                }
                            </p>
                        </div>
                    ) : (
                        <>
                            <ul className="profile-achievements-preview">
                                {
                                    unlockedAchievements
                                        .slice(0, PROFILE_PREVIEW_LIMIT)
                                        .map((item) => (
                                            <AchievementCard
                                                key={item.achievement.id}
                                                achievement={item.achievement}
                                            />
                                        ))
                                }
                            </ul>

                            <ActionGroup>
                                <Link to={isOwnProfile ? "/achievements" : `/u/${user.nickname}/achievements`}>
                                    <Button variant="secondary">
                                        Все достижения
                                    </Button>
                                </Link>
                            </ActionGroup>
                        </>
                    )
                }
            </InfoSection>

            <InfoSection
                title={isOwnProfile ? "Мои события" : "События"}
                className="profile-section"
            >
                {
                    createdEvents.length === 0 ? (
                        <div className="profile-empty">
                            <p>
                                {
                                    isOwnProfile
                                        ? "Ты ещё не создавал общих тренировок."
                                        : "Пользователь пока не создавал событий."
                                }
                            </p>

                            {
                                isOwnProfile && (
                                    <Link to="/events/create">
                                        <Button variant="secondary">
                                            Создать событие
                                        </Button>
                                    </Link>
                                )
                            }
                        </div>
                    ) : (
                        <>
                            <div className="profile-events-preview">
                                {
                                    createdEvents
                                        .slice(0, PROFILE_PREVIEW_LIMIT)
                                        .map((event) => (
                                            <EventSummary
                                                key={event.id}
                                                event={event}
                                                registrations={registrations}
                                            />
                                        ))
                                }
                            </div>

                            <ActionGroup>
                                <Link to={isOwnProfile ? "/profile/events" : `/u/${user.nickname}/events`}>
                                    <Button variant="secondary">
                                        Все события
                                    </Button>
                                </Link>
                            </ActionGroup>
                        </>
                    )
                }
            </InfoSection>

            {
                // Избранное — личные данные, сервер отдаёт его только
                // самому пользователю, поэтому в чужом профиле раздела нет.
                isOwnProfile && (
                    <InfoSection
                        title="Избранные площадки"
                        className="profile-section"
                    >
                        <FavoritePlaygroundsSection />
                    </InfoSection>
                )
            }

            <InfoSection
                title="Подписки"
                className="profile-section"
            >
                {
                    !canViewSubscriptions ? (
                        <div className="profile-empty">
                            <p>
                                Пользователь закрыл список подписок от посторонних.
                            </p>
                        </div>
                    ) : followingIds.length === 0 ? (
                        <div className="profile-empty">
                            <p>
                                {
                                    isOwnProfile
                                        ? "Ты пока ни на кого не подписан."
                                        : "Пользователь пока ни на кого не подписан."
                                }
                            </p>
                        </div>
                    ) : (
                        <>
                            <SubscriptionsList
                                userIds={followingIds.slice(0, SUBSCRIPTIONS_PREVIEW_LIMIT)}
                            />

                            {
                                followingIds.length > SUBSCRIPTIONS_PREVIEW_LIMIT && (
                                    <ActionGroup>
                                        <Link to={isOwnProfile ? "/profile/subscriptions" : `/u/${user.nickname}/subscriptions`}>
                                            <Button variant="secondary">
                                                Все подписки
                                            </Button>
                                        </Link>
                                    </ActionGroup>
                                )
                            }
                        </>
                    )
                }
            </InfoSection>

            {
                isOwnProfile && (
                    <InfoSection
                        title="Настройки"
                        className="profile-section"
                    >
                        <div className="profile-account-actions">
                            <Link
                                to="/profile/tags"
                                className="profile-account-actions__item"
                            >
                                <span>Мои теги</span>

                                <span className="profile-account-actions__value">
                                    {userTagsCount} / {MAX_PERSONAL_TAGS}
                                </span>
                            </Link>

                            <Link
                                to="/profile/settings"
                                className="profile-account-actions__item"
                            >
                                <span>Настройки аккаунта</span>
                            </Link>

                            <button
                                type="button"
                                className="profile-account-actions__item profile-account-actions__item--soon"
                                disabled
                            >
                                <span>Выйти</span>
                                <span className="profile-account-actions__soon">Скоро</span>
                            </button>
                        </div>
                    </InfoSection>
                )
            }
        </Section>
    );
}
