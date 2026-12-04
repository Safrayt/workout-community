import { Link } from "react-router-dom";

import Section from "../../components/ui/Section/Section";
import Button from "../../components/ui/Button/Button";
import UserExercisesGuard from "../../components/UserExercisesGuard/UserExercisesGuard";
import UserExerciseSections from "../../components/UserExerciseSections/UserExerciseSections";

import "../../styles/components/profile.css";
import "../../styles/components/user-exercises.css";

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

                        <UserExerciseSections
                            items={items}
                            nickname={user.nickname}
                        />
                    </Section>
                );
            }}
        </UserExercisesGuard>
    );
}
