import { Link } from "react-router-dom";

import Section from "../../components/ui/Section/Section";
import InfoSection from "../../components/ui/InfoSection/InfoSection";
import Button from "../../components/ui/Button/Button";
import UserExerciseCard from "../../components/UserExerciseCard/UserExerciseCard";
import UserExercisesGuard from "../../components/UserExercisesGuard/UserExercisesGuard";

import "../../styles/components/profile.css";
import "../../styles/components/user-exercises.css";

import { movementTypes } from "../../constants/movementTypes";
import { joinWithExercises } from "../../utils/userExercises";

/** /u/:username/exercises — все упражнения из тренировочных записей
 *  пользователя, по типам движения. */
export default function UserExercises() {
    return (
        <UserExercisesGuard title="Упражнения">
            {({ user, isOwn, exercises, stats }) => {
                const items = joinWithExercises(stats, exercises);

                return (
                    <Section
                        title={
                            isOwn
                                ? "Мои упражнения"
                                : `Упражнения — ${user.nickname}`
                        }
                    >
                        <Link
                            to={isOwn ? "/profile" : `/u/${encodeURIComponent(user.nickname)}`}
                            className="user-exercises-back"
                        >
                            <Button variant="outline">К профилю</Button>
                        </Link>

                        {movementTypes.map((type) => {
                            const group = items.filter(
                                (item) => item.exercise.movementType === type.key
                            );

                            return (
                                <InfoSection
                                    key={type.key}
                                    title={`${type.label} (${group.length})`}
                                    className="profile-section"
                                >
                                    {group.length === 0 ? (
                                        <div className="profile-empty">
                                            <p>Пока нет упражнений этого типа.</p>
                                        </div>
                                    ) : (
                                        <div className="user-exercises-grid">
                                            {group.map((item) => (
                                                <UserExerciseCard
                                                    key={item.exercise.id}
                                                    exercise={item.exercise}
                                                    stats={item.stats}
                                                    nickname={user.nickname}
                                                />
                                            ))}
                                        </div>
                                    )}
                                </InfoSection>
                            );
                        })}
                    </Section>
                );
            }}
        </UserExercisesGuard>
    );
}
