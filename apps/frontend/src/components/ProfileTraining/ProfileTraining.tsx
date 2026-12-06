import { useState } from "react";

import InfoSection from "../ui/InfoSection/InfoSection";
import ProfileMuscleLoad from "../ProfileMuscleLoad/ProfileMuscleLoad";
import ProfileVolume from "../ProfileVolume/ProfileVolume";

import { useExercises } from "../../context/ExerciseContext";
import { useExerciseStats } from "../../hooks/useExerciseStats";
import {
    getTrainingDays,
    type TrainingSelection,
} from "../../utils/trainingVolume";
import { joinWithExercises } from "../../utils/userExercises";

type ProfileTrainingProps = {
    userId: string;
    isOwnProfile: boolean;
    canViewDiary: boolean;
};

const VOLUME_TITLE = "Тренировочный объём";
const MUSCLES_TITLE = "Нагруженные мышцы";

function Sections({ message }: { message: string }) {
    return (
        <>
            {[VOLUME_TITLE, MUSCLES_TITLE].map((title) => (
                <InfoSection key={title} title={title} className="profile-section">
                    <div className="profile-empty">
                        <p>{message}</p>
                    </div>
                </InfoSection>
            ))}
        </>
    );
}

function TrainingSections({
    userId,
    isOwnProfile,
}: Omit<ProfileTrainingProps, "canViewDiary">) {
    const { exercises, isLoading: isBaseLoading, loadError } = useExercises();
    const stats = useExerciseStats(userId);
    const [selection, setSelection] = useState<TrainingSelection | null>(null);

    if (stats.error || loadError) {
        return (
            <Sections message="Не удалось загрузить тренировки. Попробуйте обновить страницу." />
        );
    }

    if (!stats.data || isBaseLoading) {
        return <Sections message="Загружаем…" />;
    }

    const days = getTrainingDays(joinWithExercises(stats.data, exercises));

    if (days.length === 0) {
        return (
            <Sections
                message={
                    isOwnProfile
                        ? "Здесь появятся объём и карта мышц, когда в тренировочных записях будут упражнения."
                        : "В тренировочных записях пользователя пока нет упражнений."
                }
            />
        );
    }

    // Пока ничего не выбрано — последний тренировочный день целиком.
    const day =
        days.find((item) => item.date === selection?.date) ??
        days[days.length - 1];
    const type = day.date === selection?.date ? selection.type : undefined;

    return (
        <>
            <InfoSection title={VOLUME_TITLE} className="profile-section">
                <ProfileVolume
                    days={days}
                    selection={{ date: day.date, type }}
                    onSelect={setSelection}
                />
            </InfoSection>

            <InfoSection title={MUSCLES_TITLE} className="profile-section">
                <ProfileMuscleLoad
                    day={day}
                    type={type}
                    onSelectWholeDay={() => setSelection({ date: day.date })}
                />
            </InfoSection>
        </>
    );
}

/**
 * Два связанных раздела профиля: график тренировочного объёма и карта
 * мышц того, что на нём выбрано.
 */
export default function ProfileTraining({
    canViewDiary,
    ...props
}: ProfileTrainingProps) {
    return canViewDiary ? (
        <TrainingSections {...props} />
    ) : (
        <Sections message="Пользователь закрыл свой дневник от посторонних." />
    );
}
