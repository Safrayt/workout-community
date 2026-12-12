import { useState } from "react";
import { Link } from "react-router-dom";

import Input from "../../components/ui/Input/Input";
import ProgramSeriesGrid from "../../components/ProgramSeriesCard/ProgramSeriesGrid";

import "../../styles/components/programs-page.css";
import "../../styles/components/schemes-page.css";

import { listProgramSeries } from "../../api/programSeries";
import { useAuth } from "../../context/CurrentUserContext";
import { useAsyncResource } from "../../hooks/useAsyncResource";

/** Каталог всех серий программ с поиском. */
export default function ProgramSeriesList() {
    const { user } = useAuth();
    const [query, setQuery] = useState("");
    const { data, error } = useAsyncResource(
        `program-series/${user?.id ?? "guest"}`,
        listProgramSeries
    );

    const needle = query.trim().toLowerCase();
    const found = (data ?? []).filter((series) =>
        `${series.name} ${series.summary ?? ""}`.toLowerCase().includes(needle)
    );

    return (
        <div className="programs-page">
            <nav className="series-breadcrumbs" aria-label="Навигация">
                <Link to="/programs">Программы</Link> → <span>Все серии</span>
            </nav>

            <h1 className="programs-page__title">Все серии</h1>

            <Input
                id="program-series-search"
                label="Поиск серии"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
            />

            {
                error ? (
                    <p className="programs-page__empty">
                        Не удалось загрузить серии. Попробуйте обновить страницу.
                    </p>
                ) : !data ? (
                    <p className="programs-page__loading">Загрузка серий…</p>
                ) : found.length === 0 ? (
                    <p className="programs-page__empty">Серий не найдено.</p>
                ) : (
                    <ProgramSeriesGrid series={found} />
                )
            }
        </div>
    );
}
