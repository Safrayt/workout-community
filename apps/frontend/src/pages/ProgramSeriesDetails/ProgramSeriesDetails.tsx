import { Link, useParams } from "react-router-dom";

import Button from "../../components/ui/Button/Button";
import ProgramCard from "../../components/ProgramCard/ProgramCard";
import ProgramSeriesGrid from "../../components/ProgramSeriesCard/ProgramSeriesGrid";
import SeriesCover from "../../components/SchemeSeriesCard/SeriesCover";

import "../../styles/components/programs-page.css";
import "../../styles/components/schemes-page.css";
import "../../styles/components/scheme-series.css";

import {
    getProgramSeries,
    listProgramSeries,
    listSeriesPrograms,
} from "../../api/programSeries";
import { useAuth } from "../../context/CurrentUserContext";
import { useAsyncResource } from "../../hooks/useAsyncResource";
import { useOwnProgramUsageById } from "../../hooks/useProgramStats";
import { usePageMeta } from "../../hooks/usePageMeta";
import { programSeriesFacts } from "../../utils/programSeries";

const MAX_OTHER_SERIES = 3;

export default function ProgramSeriesDetails() {
    const { id = "" } = useParams();
    const { user } = useAuth();
    const usageById = useOwnProgramUsageById();

    const { data, error, isLoading } = useAsyncResource(
        `program-series/${id}/${user?.id ?? "guest"}`,
        async () => {
            const [series, programs, all] = await Promise.all([
                getProgramSeries(id),
                listSeriesPrograms(id),
                // «Другие серии» — дополнение, без них страница тоже нужна.
                listProgramSeries().catch(() => []),
            ]);

            return {
                series,
                programs,
                others: all
                    .filter((item) => item.id !== series.id)
                    .slice(0, MAX_OTHER_SERIES),
            };
        }
    );

    usePageMeta(data?.series.name, data?.series.summary);

    if (isLoading) {
        return <p className="programs-page__loading">Загрузка серии…</p>;
    }

    if (error || !data) {
        return (
            <div className="programs-page">
                <p className="programs-page__empty">
                    Не удалось открыть серию. Возможно, её удалили.
                </p>
                <Link to="/programs">← Ко всем программам</Link>
            </div>
        );
    }

    const { series, programs, others } = data;

    return (
        <div className="programs-page">
            <nav className="series-breadcrumbs" aria-label="Навигация">
                <Link to="/programs">Программы</Link> → <span>{series.name}</span>
            </nav>

            <header className="series-hero">
                <div className="series-hero__text">
                    <p className="series-card__kicker">Серия программ</p>
                    <h1 className="programs-page__title">{series.name}</h1>

                    {
                        (series.description || series.summary) && (
                            <p className="series-hero__description">
                                {series.description || series.summary}
                            </p>
                        )
                    }

                    <ul className="series-hero__facts">
                        {
                            programSeriesFacts(series).map((fact) => (
                                <li key={fact}>{fact}</li>
                            ))
                        }
                    </ul>

                    {
                        user?.isAdmin && (
                            <Link to={`/programs/series/${series.id}/edit`}>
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
                    <h2>Программы серии</h2>
                    <span>
                        {
                            series.isOrdered
                                ? "Проходите по порядку"
                                : "Можно проходить в любом порядке"
                        }
                    </span>
                </div>

                {
                    programs.length === 0 ? (
                        <p className="programs-page__empty">
                            В серии пока нет программ.
                        </p>
                    ) : (
                        <div className="programs-page__grid">
                            {
                                programs.map((program, index) => (
                                    <div className="series-step" key={program.id}>
                                        {
                                            series.isOrdered && (
                                                <span className="series-step__number">
                                                    Шаг {index + 1}
                                                </span>
                                            )
                                        }
                                        <ProgramCard
                                            program={program}
                                            usage={usageById.get(program.id)}
                                        />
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
                            <Link to="/programs/series">Все серии</Link>
                        </div>
                        <ProgramSeriesGrid series={others} />
                    </section>
                )
            }
        </div>
    );
}
