import type { ExerciseWorkout } from "../types/exerciseStats";

const MONTHS = [
    "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
    "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
];

export type HistoryMonth = {
    /** «ГГГГ-ММ» */
    key: string;
    year: string;
    title: string;
    /** Свежие сверху. */
    workouts: ExerciseWorkout[];
};

/** Тренировки по месяцам, свежие месяцы сверху. workouts — по возрастанию
 *  даты. */
export function groupByMonth(workouts: ExerciseWorkout[]): HistoryMonth[] {
    const months: HistoryMonth[] = [];

    [...workouts].reverse().forEach((workout) => {
        const key = workout.date.slice(0, 7);
        let month = months[months.length - 1];

        if (month?.key !== key) {
            const [year, number] = key.split("-");

            month = {
                key,
                year,
                title: `${MONTHS[Number(number) - 1]} ${year}`,
                workouts: [],
            };
            months.push(month);
        }

        month.workouts.push(workout);
    });

    return months;
}
