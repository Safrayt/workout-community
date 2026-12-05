import { useState } from "react";
import { Link } from "react-router-dom";

import Input from "../../components/ui/Input/Input";
import SchemeSeriesGrid from "../../components/SchemeSeriesCard/SchemeSeriesGrid";

import "../../styles/components/schemes-page.css";

import { listSchemeSeries } from "../../api/schemeSeries";
import { useAuth } from "../../context/CurrentUserContext";
import { useAsyncResource } from "../../hooks/useAsyncResource";

/** Каталог всех серий с поиском. */
export default function SchemeSeriesList() {
    const { user } = useAuth();
    const [query, setQuery] = useState("");
    const { data, error } = useAsyncResource(
        `series/${user?.id ?? "guest"}`,
        listSchemeSeries
    );

    const needle = query.trim().toLowerCase();
    const found = (data ?? []).filter((series) =>
        `${series.name} ${series.summary ?? ""}`.toLowerCase().includes(needle)
    );

    return (
        <div className="schemes-page">
            <nav className="series-breadcrumbs" aria-label="Навигация">
                <Link to="/schemes">Схемы</Link> → <span>Все серии</span>
            </nav>

            <h1 className="schemes-page__title">Все серии</h1>

            <Input
                id="series-search"
                label="Поиск серии"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
            />

            {
                error ? (
                    <p className="schemes-page__error">
                        Не удалось загрузить серии. Попробуйте обновить страницу.
                    </p>
                ) : !data ? (
                    <p className="schemes-page__loading">Загрузка серий…</p>
                ) : found.length === 0 ? (
                    <p className="schemes-page__empty">Серий не найдено.</p>
                ) : (
                    <SchemeSeriesGrid series={found} />
                )
            }
        </div>
    );
}
