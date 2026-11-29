import type { MovementType } from "./exercise";
import type { PerformedExerciseUnit } from "./performedExercise";

/**
 * Плашка упражнения в разделе «Мои упражнения». Одна плашка на пару
 * (упражнение, единица измерения) — повторения и секунды у одного и
 * того же упражнения не смешиваются. Цифры — по прямым заполнениям
 * схемы в записях; programSchemesCount/complexesCount — факт
 * использования в привязанных схемах программ и комплексов.
 */
export type MyExercise = {
    exerciseId: string;
    name: string;
    unit: PerformedExerciseUnit;

    /** Тип движения из базы упражнений; null — тип не задан. */
    movementType: MovementType | null;

    /** Сколько записей содержат это упражнение с вписанными подходами. */
    workoutsCount: number;
    totalSets: number;

    /** Сумма всех подходов (повторения или секунды — см. unit). */
    totalVolume: number;
    maxSet: number;

    /** «ГГГГ-ММ-ДД»; пустые строки — упражнение без вписанных подходов. */
    firstDate: string;
    lastDate: string;

    /** Максимальный утяжелитель (кг, со знаком плюс по смыслу). */
    maxWeightKg?: number;

    /** Максимальная помощь по модулю (кг). */
    maxAssistKg?: number;

    /** Вес последнего выполнения (со знаком). */
    lastWeightKg?: number;

    withWeightCount: number;
    withAssistCount: number;

    programSchemesCount: number;
    complexesCount: number;

    /**
     * Точки мини-графиков плашки (общий объём и прогрессия максимума),
     * по дате ascending. Пусто — подходов не вписывали.
     */
    points: MyExerciseSparkPoint[];
};

/** Одна точка мини-графика: суммарный объём и лучший подход в записи. */
export type MyExerciseSparkPoint = {
    date: string;
    total: number;
    bestSet: number;
};

/** Одно выполнение упражнения в записи дневника. */
export type MyExerciseHistoryPoint = {
    entryId: string;
    date: string;
    title: string;
    sets: number[];
    total: number;
    bestSet: number;
    weightKg?: number;

    /** Упражнение встретилось в привязанной схеме программы. */
    viaProgramScheme: boolean;

    /** Запись содержит привязанное выполнение комплекса. */
    viaComplex: boolean;
};

export type MyExerciseDetail = MyExercise & {
    /** По дате ascending — так удобнее строить график динамики. */
    history: MyExerciseHistoryPoint[];
};
