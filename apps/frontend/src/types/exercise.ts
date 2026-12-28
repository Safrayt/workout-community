import type { PlaygroundEquipment } from "./playground";

/**
 * Мышечные группы карты мышц (см. constants/muscleGroups.ts). Ключ
 * один и тот же в данных упражнений, в фильтрах, в адресной строке
 * (?muscles=lats,biceps) и в фигурах силуэта (constants/muscleMapShapes.ts).
 */
export type MuscleGroupKey =
    | "pecMajor"
    | "upperChest"
    | "frontDelts"
    | "sideDelts"
    | "rearDelts"
    | "biceps"
    | "triceps"
    | "forearms"
    | "upperTrapezius"
    | "lowerTrapezius"
    | "lats"
    | "spinalErectors"
    | "abs"
    | "obliques"
    | "iliacus"
    | "glutes"
    | "quads"
    | "hamstrings"
    | "calves";

/**
 * Оборудование, которое считается имеющимся на любой площадке и потому
 * в форме площадки не отмечается: упражнения с ним подходят к каждой
 * площадке. Сейчас — только вертикальный столб (дерево, фонарный столб
 * и т. п.). Должно совпадать с UNIVERSAL_EQUIPMENT в
 * app/models_exercise.py.
 */
export type UniversalEquipment = "verticalPost";

/**
 * Оборудование упражнения: то же, что у площадок (PlaygroundEquipment),
 * плюс универсальное. Должно совпадать с ExerciseEquipment в
 * app/models_exercise.py.
 */
export type ExerciseEquipmentKey = PlaygroundEquipment | UniversalEquipment;

/** Тип движения (см. constants/movementTypes.ts). */
export type MovementType =
    | "pull"
    | "push"
    | "abduction"
    | "crunch"
    | "kneeDominant"
    | "hipDominant"
    | "ankleExtension"
    | "grip"
    | "cardio"
    | "stretching";

/** Направление (см. constants/exerciseDirections.ts). */
export type ExerciseDirection =
    | "workout"
    | "expanders"
    | "free_weights"
    | "machines"
    | "cardio"
    | "stretching";

/** Что у кардио-упражнения измеряют помимо времени: дистанцию (бег,
 *  лыжи) или повторения (скакалка). */
export type CardioMeasure = "distance" | "reps";

export type Exercise = {
    id: string;
    name: string;

    /** Название на английском — показывается под заголовком страницы. */
    nameEn?: string;

    /**
     * Другие устоявшиеся названия упражнения (синонимы): строка на
     * странице под оборудованием; по ним же работает поиск по списку,
     * а на странице они помогают находить упражнение в поисковиках.
     * Пусто — строки на странице нет.
     */
    otherNames: string[];

    movementType: MovementType;
    direction: ExerciseDirection;

    /** Только у кардио (у остальных не используется). */
    cardioMeasure?: CardioMeasure;

    /** Мышцы, на которые упражнение нацелено в первую очередь. */
    targetMuscles: MuscleGroupKey[];

    /** Мышцы, которые работают в помощь (синергисты и стабилизаторы). */
    auxiliaryMuscles: MuscleGroupKey[];

    /**
     * Что нужно для выполнения: достаточно любого из перечисленных
     * пунктов. Пусто и noEquipment=false — оборудование не указано.
     */
    equipment: ExerciseEquipmentKey[];

    /** Упражнение выполняется без оборудования (тогда equipment пуст). */
    noEquipment: boolean;

    /** Блок "Что это такое?": одно-два предложения о сути упражнения. */
    description: string;

    /** Блок "Преимущества". */
    advantages?: string[];

    /** Блок "Недостатки". */
    disadvantages?: string[];

    /** Блок "Техника выполнения": шаги по порядку (нумеруются сами). */
    technique: string[];

    /** Блок "Особенности": на что обратить внимание, как усложнить/облегчить. */
    features?: string[];

    /** Блок "Для кого подходит". */
    suitableFor?: string[];

    /**
     * Менее сложные упражнения из базы (id по порядку): что делать, когда
     * это упражнение пока слишком трудное. Пусто — раздела на странице нет.
     */
    easierExerciseIds: string[];

    /**
     * Более сложные упражнения из базы (id по порядку): к чему переходить,
     * когда это упражнение стало лёгким. Пусто — раздела на странице нет.
     */
    harderExerciseIds: string[];

    /**
     * Видео выполнения (вертикальное): путь от корня сайта, файл лежит в
     * public/exercises/videos/. На странице упражнения появляется
     * переключатель "Видео / Мышцы". Рекомендуется mp4 (H.264), до
     * 720×1280, 5–20 секунд.
     */
    videoUrl?: string;

    /**
     * Фото выполнения: путь от корня сайта, файл лежит в
     * public/exercises/. Если не задано, на карточке показывается
     * только схема мышц.
     */
    photoUrl?: string;
};
