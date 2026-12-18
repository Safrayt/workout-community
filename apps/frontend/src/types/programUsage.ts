/** Сколько раз в записях дневника отмечена одна схема программы. */
export type ProgramSchemeUsage = {
    /** Пусто у старых записей, где название схемы было набрано вручную. */
    schemeId?: string;
    sectionId?: string;

    /** Название схемы на момент последней записи. */
    name: string;
    count: number;

    /** «ГГГГ-ММ-ДД». */
    firstDate: string;
    lastDate: string;

    /** Последняя запись со схемой: при одинаковых датах позже созданная. */
    lastEntryId: number;
};

/** Тренировки пользователя по одной программе. */
export type ProgramUsage = {
    programId: string;

    /** Записей, где отмечена программа (со схемой или без). */
    workouts: number;
    firstDate: string;
    lastDate: string;

    schemes: ProgramSchemeUsage[];
};
