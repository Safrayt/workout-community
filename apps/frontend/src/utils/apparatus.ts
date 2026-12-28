import type { CardioMeasure, Exercise } from "../types/exercise";
import type { ProgramBlockItem } from "../types/program";

/**
 * Упражнения со снарядом (эспандеры, свободные веса и тренажёры). У них вес в схеме —
 * вес самого снаряда, а не добавка к своему весу: хранится так же, как
 * дополнительный («added»), но вводится одним полем и подписывается
 * «24 кг», без плюса и «помощи».
 *
 * Здесь же — кардиоупражнения (у них вместо веса дистанция или время)
 * и растяжка (только время или повторения, без веса).
 *
 * Списки заполняет ExerciseProvider: подписи строят обычные функции
 * (круги, картинка схемы, текст записи), а не только компоненты.
 */
let apparatusIds = new Set<string>();
let cardioMeasures = new Map<string, CardioMeasure>();
let stretchingIds = new Set<string>();

export function isApparatusExercise(exercise: Exercise): boolean {
    return (
        exercise.direction === "expanders" ||
        exercise.direction === "free_weights" ||
        exercise.direction === "machines"
    );
}

export function cardioMeasureOfExercise(
    exercise: Exercise | undefined
): CardioMeasure | undefined {
    return exercise?.direction === "cardio"
        ? exercise.cardioMeasure ?? "distance"
        : undefined;
}

export function isStretchingExercise(exercise: Exercise): boolean {
    return exercise.direction === "stretching";
}

export function setApparatusExercises(exercises: Exercise[]) {
    stretchingIds = new Set(
        exercises.filter(isStretchingExercise).map((exercise) => exercise.id)
    );
    apparatusIds = new Set(
        exercises.filter(isApparatusExercise).map((exercise) => exercise.id)
    );
    cardioMeasures = new Map(
        exercises.flatMap((exercise) => {
            const measure = cardioMeasureOfExercise(exercise);

            return measure ? [[exercise.id, measure] as const] : [];
        })
    );
}

export function isApparatus(exerciseId: string | undefined): boolean {
    return exerciseId !== undefined && apparatusIds.has(exerciseId);
}

export function isApparatusItem(item: ProgramBlockItem): boolean {
    return item.kind === "exercise" && isApparatus(item.exerciseId);
}

/** Что измеряет кардиоупражнение; не кардио — undefined. */
export function getCardioMeasure(
    exerciseId: string | undefined
): CardioMeasure | undefined {
    return exerciseId === undefined
        ? undefined
        : cardioMeasures.get(exerciseId);
}

export function cardioMeasureOfItem(
    item: ProgramBlockItem
): CardioMeasure | undefined {
    return item.kind === "exercise"
        ? getCardioMeasure(item.exerciseId)
        : undefined;
}

export function isStretching(exerciseId: string | undefined): boolean {
    return exerciseId !== undefined && stretchingIds.has(exerciseId);
}

export function isStretchingItem(item: ProgramBlockItem): boolean {
    return item.kind === "exercise" && isStretching(item.exerciseId);
}

/** Как записываются подходы упражнения: при смене на упражнение другой
 *  «семьи» цели начинаются заново. */
export function rowFamily(exerciseId: string | undefined): string {
    return (
        getCardioMeasure(exerciseId) ??
        (isStretching(exerciseId) ? "stretching" : "strength")
    );
}
