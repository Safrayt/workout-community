/** Серия схем — подборка ссылок на схемы (app/models_scheme_series.py). */
export type SchemeSeries = {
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
    /** Доступные смотрящему схемы в порядке серии. */
    schemeIds: string[];
    schemesCount: number;
};

export type NewSchemeSeries = {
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
    schemeIds: string[];
};
