import type { ProgramScheme } from "./program";

export type NewWorkoutEntryPhoto = {

    id: string;

    url: string;

    isMain: boolean;

};

/**
 * Что можно подставить в новую запись при переходе на страницу её
 * создания (через состояние адреса): например, итог пройденной схемы
 * программы. Остальные поля остаются как у пустой записи. Схема из
 * раздела «Схемы» передаётся своим id и названием.
 */
export type WorkoutEntryPrefill = Partial<
    Pick<
        NewWorkoutEntry,
        | "title"
        | "description"
        | "programId"
        | "programSection"
        | "programScheme"
        | "programSectionId"
        | "programSchemeId"
        | "scheme"
    >
> & {
    librarySchemeId?: string;
    librarySchemeName?: string;

    /** Несколько схем из раздела «Схемы» сразу — при копировании схемы
     *  из другой записи (utils/copyEntryScheme). */
    librarySchemes?: NewWorkoutEntryLibraryScheme[];
};

/** Заготовка после разбора (utils/diaryDraft.parseWorkoutPrefill): то,
 *  что накладывается на пустую запись. */
export type ParsedWorkoutPrefill = Partial<
    Pick<
        NewWorkoutEntry,
        | "title"
        | "description"
        | "programId"
        | "programSection"
        | "programScheme"
        | "programSectionId"
        | "programSchemeId"
        | "scheme"
        | "schemeParts"
        | "librarySchemes"
    >
>;

/** Схема из раздела «Схемы», добавленная в запись. */
export type NewWorkoutEntryLibraryScheme = {
    id: string;
    name: string;
};

/**
 * Часть схемы записи: схема программы или схема из раздела «Схемы»,
 * которую добавили целиком. Схемы добавляются друг за другом (стопкой), а
 * части помнят, какие комплексы (blockIds) от какой схемы, — чтобы заменить
 * схему программы, не трогая остальное, или убрать одну схему. Хранится
 * только в форме (и в её черновике): на сервер не уходит, у открытой на
 * правку записи частей нет. Комплексы, не входящие ни в одну часть, —
 * «свои».
 */
export type SchemePart = {
    id: string;

    kind: "program" | "library";

    /** Название схемы: им подписываются комплексы без названия. */
    name: string;

    /** Для kind = "library" — схема из раздела «Схемы». */
    librarySchemeId?: string;

    blockIds: string[];

    /** Отпечаток комплексов части в том виде, как они были добавлены:
     *  пока он совпадает, часть можно заменить без вопросов. */
    signature: string;
};

export type NewWorkoutEntry = {

    date: string;

    timeOfDay: string;

    tags: string[];

    playgroundId: string;

    /** "" — программа не указана (см. UX-документ «Раздел Программы»,
     *  п.5: указание программы в записи дневника необязательно). */
    programId: string;

    /** Раздел и схема выбираются из структуры программы: названия —
     *  снимок для показа, id указывают на элементы структуры версии
     *  (по ним потом находятся упражнения схемы). "" — не выбраны. У
     *  старых записей id пусты, а название — текст, введённый вручную. */
    programSection: string;

    programScheme: string;

    programSectionId: string;

    programSchemeId: string;

    /** Версия программы, на которой записана тренировка (только при
     *  редактировании существующей записи): разделы и схемы
     *  предлагаются именно из неё, а не из текущей версии программы. */
    programVersionId?: string;

    /** Схема тренировки — что сделано на самом деле (utils/diaryScheme).
     *  Нет — схемы у записи нет. */
    scheme?: ProgramScheme;

    /** Схемы из раздела «Схемы», по которым шла тренировка, в порядке
     *  добавления: запись попадает в историю выполнения каждой из них.
     *  Название — снимок для показа. Нет — запись ни к какой такой схеме
     *  не привязана. */
    librarySchemes?: NewWorkoutEntryLibraryScheme[];

    /** Из каких схем сложена схема записи (см. SchemePart). */
    schemeParts?: SchemePart[];

    title: string;

    description: string;

    photos: NewWorkoutEntryPhoto[];

    hideFromFeed: boolean;

    isPrivate: boolean;

};