import type { ExerciseDirection } from "../types/exercise";

/**
 * Направления упражнений. «Калистеника» (ключ workout) — основа портала, видна всегда;
 * остальные включаются в настройках профиля (hint — подпись переключателя).
 * Ключи — те же, что ExerciseDirection в app/models_exercise.py.
 */
export const exerciseDirections: {
    key: ExerciseDirection;
    label: string;
    hint: string;
}[] = [
    { key: "workout", label: "Калистеника", hint: "" },
    {
        key: "expanders",
        label: "Эспандеры",
        hint: "Предлагать упражнения с резиновыми петлями, плечевым и кистевым эспандерами",
    },
    {
        key: "free_weights",
        label: "Свободные веса",
        hint: "Предлагать упражнения с гирями, гантелями и штангой",
    },
    {
        key: "machines",
        label: "Тренажёры",
        hint: "Предлагать тяги блока, жимы и другие упражнения на тренажёрах",
    },
    {
        key: "cardio",
        label: "Кардио",
        hint: "Предлагать бег, лыжи, скакалку и другие кардиоупражнения",
    },
    {
        key: "stretching",
        label: "Растяжка",
        hint: "Предлагать упражнения на растяжку и гибкость",
    },
];

export const exerciseDirectionKeys = exerciseDirections.map((item) => item.key);

/** Упражнения со своим весом (как BODYWEIGHT_DIRECTIONS на сервере): у них
 *  обязательны статья и оборудование, марафоны берут их по типу движения. */
export function isBodyweightDirection(direction: ExerciseDirection): boolean {
    return direction === "workout";
}

/** Направления с одним типом движения, который совпадает с направлением
 *  (как OWN_TYPE_DIRECTIONS на сервере): выбирать и фильтровать по типу
 *  там нечего. */
export function hasOwnType(
    direction: ExerciseDirection
): direction is "cardio" | "stretching" {
    return direction === "cardio" || direction === "stretching";
}
