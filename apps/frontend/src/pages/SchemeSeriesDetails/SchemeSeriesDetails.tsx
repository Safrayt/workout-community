import { Link, useParams } from "react-router-dom";

import Button from "../../components/ui/Button/Button";
import SchemeCard from "../../components/SchemeCard/SchemeCard";
import SchemeSeriesGrid from "../../components/SchemeSeriesCard/SchemeSeriesGrid";
import SeriesCover from "../../components/SchemeSeriesCard/SeriesCover";

import "../../styles/components/schemes-page.css";
import "../../styles/components/scheme-series.css";

import {
    getSchemeSeries,
    listSchemeSeries,
    listSeriesSchemes,
} from "../../api/schemeSeries";
import { useAuth } from "../../context/CurrentUserContext";
import { useAsyncResource } from "../../hooks/useAsyncResource";
import { usePageMeta } from "../../hooks/usePageMeta";
import { seriesFacts } from "../../utils/schemeSeries";

const MAX_OTHER_SERIES = 3;

export default function SchemeSeriesDetails() {
    const { id = "" } = useParams();
    const { user } = useAuth();

    const { data, error, isLoading } = useAsyncResource(
        `series/${id}/${user?.id ?? "guest"}`,
        async () => {
            const [series, schemes, all] = await Promise.all([
                getSchemeSeries(id),
                listSeriesSchemes(id),
                // «Другие серии» — дополнение, без них страница тоже нужна.
                listSchemeSeries().catch(() => []),
            ]);

            return {
                series,
                schemes,
                others: all
                    .filter((item) => item.id !== series.id)
                    .slice(0, MAX_OTHER_SERIES),
            };
        }
    );

    usePageMeta(data?.series.name, data?.series.summary);

    if (isLoading) {
        return <p className="schemes-page__loading">Загрузка серии…</p>;
    }

    if (error || !data) {
        return (
            <div className="schemes-page">
                <p className="schemes-page__error">
                    Не удалось открыть серию. Возможно, её удалили.
                </p>
                <Link to="/schemes">← Ко всем схемам</Link>
            </div>
        );
    }

    const { series, schemes, others } = data;

    return (
        <div className="schemes-page">
            <nav className="series-breadcrumbs" aria-label="Навигация">
                <Link to="/schemes">Схемы</Link> → <span>{series.name}</span>
            </nav>

            <header className="series-hero">
                <div className="series-hero__text">
                    <p className="series-card__kicker">
                        Серия тренировочных схем
                    </p>
                    <h1 className="schemes-page__title">{series.name}</h1>

                    {
                        (series.description || series.summary) && (
                            <p className="series-hero__description">
                                {series.description || series.summary}
                            </p>
                        )
                    }

                    <ul className="series-hero__facts">
                        {
                            seriesFacts(series).map((fact) => (
                                <li key={fact}>{fact}</li>
                            ))
                        }
                    </ul>

                    {
                        user?.isAdmin && (
                            <Link to={`/schemes/series/${series.id}/edit`}>
                                <Button type="button" variant="outline">
                                    Редактировать серию
                                </Button>
                            </Link>
                        )
                    }
                </div>

                <SeriesCover series={series} />
            </header>

            <section>
                <div className="schemes-page__section-header">
                    <h2>Схемы серии</h2>
                    <span>
                        {
                            series.isOrdered
                                ? "Проходите по порядку"
                                : "Можно проходить в любом порядке"
                        }
                    </span>
                </div>

                {
                    schemes.length === 0 ? (
                        <p className="schemes-page__empty">
                            В серии пока нет схем.
                        </p>
                    ) : (
                        <div className="schemes-page__grid">
                            {
                                schemes.map((scheme, index) => (
                                    <div className="series-step" key={scheme.id}>
                                        {
                                            series.isOrdered && (
                                                <span className="series-step__number">
                                                    Шаг {index + 1}
                                                </span>
                                            )
                                        }
                                        <SchemeCard scheme={scheme} />
                                    </div>
                                ))
                            }
                        </div>
                    )
                }
            </section>

            {
                others.length > 0 && (
                    <section>
                        <div className="schemes-page__section-header">
                            <h2>Другие серии</h2>
                            <Link to="/schemes/series">Все серии</Link>
                        </div>
                        <SchemeSeriesGrid series={others} />
                    </section>
                )
            }
        </div>
    );
}
