import type { ProgramScheme } from "./program";

export type TimeOfDay =
    | "morning"
    | "day"
    | "evening"
    | "night";

export type WorkoutEntryPhoto = {

    id: string;

    url: string;

    isMain?: boolean;

};

export type WorkoutEntryLibraryScheme = {

    id?: string;

    name: string;

};

export type WorkoutEntry = {

    id: string;

    userId: string;

    playgroundId?: string;

    /** Связь с программой (см. UX-документ «Раздел Программы», п.5) —
     *  версия фиксируется на сервере в момент создания записи и не
     *  меняется, даже если программа позже обновится (п.6). */
    programId?: string;

    programVersionId?: string;

    programSection?: string;

    programScheme?: string;

    /** Id раздела и схемы в структуре версии программы. Нет у старых
     *  записей, где раздел и схема вводились вручную текстом. */
    programSectionId?: string;

    programSchemeId?: string;

    date: string;

    timeOfDay?: TimeOfDay;

    tags?: string[];

    /** Схема тренировки — что сделано на самом деле. */
    scheme?: ProgramScheme;

    /** Схемы из раздела «Схемы», к которым привязана запись, в порядке
     *  добавления (id нет — если схему удалили; название остаётся). */
    librarySchemes?: WorkoutEntryLibraryScheme[];

    title: string;

    description?: string;

    photos?: WorkoutEntryPhoto[];

    /** Температура воздуха на площадке записи, °C: сервер один раз
     *  определяет её при создании записи с площадкой (по данным MET
     *  Norway, только для записей с сегодняшней датой). Нет площадки
     *  или погоду определить не удалось — не указана. */
    temperatureC?: number;

    createdAt: string;

    /** Не показывать во вкладке "Все записи" на Главной (но видна в
     *  "Подписки" и на странице своего дневника). */
    hideFromFeed?: boolean;

    /** Видна только автору (и администратору) — не показывается ни в
     *  одной вкладке Главной и не видна другим на странице дневника. */
    isPrivate?: boolean;

};