/** Серия программ — подборка ссылок на программы (app/models_program_series.py). */
export type ProgramSeries = {
    id: string;
    name: string;
    summary?: string;
    description?: string;
    coverUrl?: string;
    label?: string;
    level?: string;
    duration?: string;
    /** Важен ли порядок прохождения. */
    isOrdered: boolean;
    /** Место в списке серий: меньше — раньше. */
    position: number;
    /** Доступные смотрящему программы в порядке серии. */
    programIds: string[];
    programsCount: number;
};

export type NewProgramSeries = {
    name: string;
    summary: string;
    description: string;
    /** Адрес сохранённой обложки, data URL новой или "" — без обложки. */
    coverUrl: string;
    label: string;
    level: string;
    duration: string;
    isOrdered: boolean;
    position: number;
    programIds: string[];
};
