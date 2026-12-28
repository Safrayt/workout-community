import type {
    CardioMeasure,
    ExerciseDirection,
    ExerciseEquipmentKey,
    MovementType,
    MuscleGroupKey,
} from "./exercise";

/**
 * Значение формы добавления/редактирования упражнения (текстовая
 * часть). Фото и видео в него не входят — они загружаются отдельно
 * (см. ExerciseForm и api/exercises.ts).
 */
export type NewExercise = {
    name: string;
    nameEn: string;
    otherNames: string[];

    /** Пустая строка — тип ещё не выбран (проверяется при отправке). */
    movementType: MovementType | "";
    direction: ExerciseDirection;

    /** Учитывается только у кардио. */
    cardioMeasure: CardioMeasure;

    targetMuscles: MuscleGroupKey[];
    auxiliaryMuscles: MuscleGroupKey[];

    equipment: ExerciseEquipmentKey[];
    noEquipment: boolean;
    description: string;
    advantages: string[];
    disadvantages: string[];
    technique: string[];
    features: string[];
    suitableFor: string[];
    easierExerciseIds: string[];
    harderExerciseIds: string[];
};

export const EMPTY_NEW_EXERCISE: NewExercise = {
    name: "",
    nameEn: "",
    otherNames: [],
    movementType: "",
    direction: "workout",
    cardioMeasure: "distance",
    targetMuscles: [],
    auxiliaryMuscles: [],
    equipment: [],
    noEquipment: false,
    description: "",
    advantages: [],
    disadvantages: [],
    technique: [],
    features: [],
    suitableFor: [],
    easierExerciseIds: [],
    harderExerciseIds: [],
};

/**
 * Что сделать с фото и видео при сохранении упражнения. Файлы
 * загружаются отдельными запросами уже после сохранения текста (см.
 * utils/exerciseMedia.ts).
 */
export type ExerciseMediaChanges = {
    /** Выбран новый файл — он заменит текущий. */
    photoFile: File | null;
    /** Убрать текущее фото, не загружая новое. */
    removePhoto: boolean;
    videoFile: File | null;
    removeVideo: boolean;
};

export const NO_MEDIA_CHANGES: ExerciseMediaChanges = {
    photoFile: null,
    removePhoto: false,
    videoFile: null,
    removeVideo: false,
};
