import { Link } from "react-router-dom";

import Button from "../ui/Button/Button";
import ProgramSeriesGrid from "./ProgramSeriesGrid";

import "../../styles/components/schemes-page.css";

import { listProgramSeries } from "../../api/programSeries";
import { useAuth } from "../../context/CurrentUserContext";
import { useAsyncResource } from "../../hooks/useAsyncResource";

/** Сколько серий показывает каталог программ; остальные — на «Все серии». */
const MAX_SERIES_ON_CATALOG = 6;

/**
 * Блок «Серии» над каталогом программ. Пока серий нет, посетители его
 * не видят, а администратор видит кнопку создания.
 */
export default function ProgramSeriesSection() {
    const { user } = useAuth();
    const isAdmin = Boolean(user?.isAdmin);
    const { data, error } = useAsyncResource(
        `program-series/${user?.id ?? "guest"}`,
        listProgramSeries
    );

    // Серии — дополнение к каталогу: пока грузятся или не загрузились,
    // каталог программ работает как обычно.
    if (error) {
        return (
            <p className="programs-page__empty">Не удалось загрузить серии.</p>
        );
    }

    if (!data || (data.length === 0 && !isAdmin)) {
        return null;
    }

    return (
        <section className="series-section" aria-labelledby="program-series-title">
            <div className="schemes-page__section-header">
                <h2 id="program-series-title">Серии</h2>

                <div className="series-section__actions">
                    {
                        data.length > MAX_SERIES_ON_CATALOG && (
                            <Link to="/programs/series">
                                Все серии ({data.length})
                            </Link>
                        )
                    }

                    {
                        isAdmin && (
                            <Link to="/programs/series/create">
                                <Button type="button" variant="outline">
                                    Новая серия
                                </Button>
                            </Link>
                        )
                    }
                </div>
            </div>

            {
                data.length === 0 ? (
                    <p className="programs-page__empty">
                        Серий пока нет. Этот блок видите только вы.
                    </p>
                ) : (
                    <ProgramSeriesGrid
                        series={data.slice(0, MAX_SERIES_ON_CATALOG)}
                    />
                )
            }
        </section>
    );
}
