import { isBodyweightDirection } from "../constants/exerciseDirections";
import type { Exercise } from "../types/exercise";
import type { NewExercise } from "../types/newExercise";

/**
 * Пункт, с которого может начинаться строка в тексте, вставленном из
 * поста или заметки: маркеры списка ("●", "•", "-", "–", "—", "*") или
 * номер ("1.", "2)"). При разборе такой префикс отбрасывается — иначе
 * в базе оказывались бы пункты вида "● Подходит для начинающих", а
 * шаги техники дублировали бы нумерацию, которую сайт ставит сам.
 */
const LIST_MARKER = /^\s*(?:[●•▪◦·*\-–—]|\d+[.)])\s*/u;

/** Текст из поля "по одному пункту на строку" → список пунктов. */
export function linesToItems(text: string): string[] {
    return text
        .split(/\r?\n/)
        .map((line) => line.replace(LIST_MARKER, "").trim())
        .filter((line) => line !== "");
}

/** Список пунктов → текст для поля "по одному пункту на строку". */
export function itemsToLines(items: string[]): string {
    return items.join("\n");
}

/** Упражнение с сервера → значение формы редактирования. */
export function exerciseToFormValue(exercise: Exercise): NewExercise {
    return {
        name: exercise.name,
        nameEn: exercise.nameEn ?? "",
        otherNames: exercise.otherNames,
        movementType: exercise.movementType,
        direction: exercise.direction,
        cardioMeasure: exercise.cardioMeasure ?? "distance",
        targetMuscles: exercise.targetMuscles,
        auxiliaryMuscles: exercise.auxiliaryMuscles,
        equipment: exercise.equipment,
        noEquipment: exercise.noEquipment,
        description: exercise.description,
        advantages: exercise.advantages ?? [],
        disadvantages: exercise.disadvantages ?? [],
        technique: exercise.technique,
        features: exercise.features ?? [],
        suitableFor: exercise.suitableFor ?? [],
        easierExerciseIds: exercise.easierExerciseIds,
        harderExerciseIds: exercise.harderExerciseIds,
    };
}

// Пределы совпадают с серверными (app/models_exercise.py): сервер всё
// равно проверит, но человеку лучше увидеть ошибку у нужного поля.
const MAX_NAME_LENGTH = 120;
const MAX_DESCRIPTION_LENGTH = 2000;
const MAX_ITEM_LENGTH = 500;
const MAX_LIST_ITEMS = 20;

/** Должно совпадать с MAX_RELATED_EXERCISES в app/models_exercise.py. */
const MAX_RELATED_EXERCISES = 10;

/** Должно совпадать с MAX_OTHER_NAMES в app/models_exercise.py. */
const MAX_OTHER_NAMES = 10;

export type ExerciseFormErrors = Partial<
    Record<
        | "name"
        | "nameEn"
        | "otherNames"
        | "movementType"
        | "targetMuscles"
        | "equipment"
        | "description"
        | "advantages"
        | "disadvantages"
        | "technique"
        | "features"
        | "suitableFor"
        | "easierExercises"
        | "harderExercises",
        string
    >
>;

function checkListLimits(items: string[]): string | undefined {
    if (items.length > MAX_LIST_ITEMS) {
        return `Не больше ${MAX_LIST_ITEMS} пунктов.`;
    }

    if (items.some((item) => item.length > MAX_ITEM_LENGTH)) {
        return `Каждый пункт не длиннее ${MAX_ITEM_LENGTH} символов.`;
    }

    return undefined;
}

/**
 * Проверка перед отправкой — те же обязательные поля, что требует
 * сервер (app/models_exercise.py), чтобы человек увидел ошибку сразу
 * у нужного поля, а не общее сообщение после отправки.
 */
export function validateExerciseForm(value: NewExercise): ExerciseFormErrors {
    const errors: ExerciseFormErrors = {};

    if (value.name.trim() === "") {
        errors.name = "Укажите название упражнения.";
    } else if (value.name.trim().length > MAX_NAME_LENGTH) {
        errors.name = `Название не длиннее ${MAX_NAME_LENGTH} символов.`;
    }

    if (value.nameEn.trim().length > MAX_NAME_LENGTH) {
        errors.nameEn = `Название не длиннее ${MAX_NAME_LENGTH} символов.`;
    }

    if (value.otherNames.length > MAX_OTHER_NAMES) {
        errors.otherNames = `Не больше ${MAX_OTHER_NAMES} названий.`;
    } else if (value.otherNames.some((name) => name.length > MAX_NAME_LENGTH)) {
        errors.otherNames = `Каждое название не длиннее ${MAX_NAME_LENGTH} символов.`;
    }

    if (value.movementType === "") {
        errors.movementType = "Выберите тип движения.";
    }

    if (value.targetMuscles.length === 0) {
        errors.targetMuscles = "Выберите хотя бы одну целевую мышцу.";
    }

    // Оборудование, описание и техника обязательны только для калистеники
    // (как на сервере).
    const isWorkout = isBodyweightDirection(value.direction);

    if (!isWorkout) {
        // оборудование не спрашиваем
    } else if (value.noEquipment && value.equipment.length > 0) {
        errors.equipment =
            "Нельзя одновременно выбрать оборудование и «Без оборудования».";
    } else if (!value.noEquipment && value.equipment.length === 0) {
        errors.equipment =
            "Выберите оборудование или отметьте «Без оборудования».";
    }

    if (isWorkout && value.description.trim() === "") {
        errors.description = "Заполните блок «Что это такое?».";
    } else if (value.description.trim().length > MAX_DESCRIPTION_LENGTH) {
        errors.description = `Не длиннее ${MAX_DESCRIPTION_LENGTH} символов.`;
    }

    if (isWorkout && value.technique.length === 0) {
        errors.technique = "Добавьте хотя бы один шаг техники выполнения.";
    } else {
        errors.technique = checkListLimits(value.technique);
    }

    errors.advantages = checkListLimits(value.advantages);
    errors.disadvantages = checkListLimits(value.disadvantages);
    errors.features = checkListLimits(value.features);
    errors.suitableFor = checkListLimits(value.suitableFor);

    // Менее и более сложные упражнения. Что они есть в базе и не ведут на
    // само упражнение, проверяет сервер (здесь нет id редактируемого).
    if (value.easierExerciseIds.length > MAX_RELATED_EXERCISES) {
        errors.easierExercises = `Не больше ${MAX_RELATED_EXERCISES} упражнений.`;
    }

    if (value.harderExerciseIds.length > MAX_RELATED_EXERCISES) {
        errors.harderExercises = `Не больше ${MAX_RELATED_EXERCISES} упражнений.`;
    }

    if (
        value.easierExerciseIds.some((id) =>
            value.harderExerciseIds.includes(id)
        )
    ) {
        errors.harderExercises =
            "Одно и то же упражнение не может быть одновременно менее сложным и более сложным.";
    }

    // Без ключей со значением undefined: так проверка "есть ли ошибки" —
    // это просто Object.keys(errors).length.
    for (const key of Object.keys(errors) as (keyof ExerciseFormErrors)[]) {
        if (errors[key] === undefined) {
            delete errors[key];
        }
    }

    return errors;
}
