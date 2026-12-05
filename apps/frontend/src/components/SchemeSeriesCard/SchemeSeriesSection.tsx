import { Link } from "react-router-dom";

import Button from "../ui/Button/Button";
import SchemeSeriesGrid from "./SchemeSeriesGrid";

import { listSchemeSeries } from "../../api/schemeSeries";
import { useAuth } from "../../context/CurrentUserContext";
import { useAsyncResource } from "../../hooks/useAsyncResource";

/** Сколько серий показывает каталог схем; остальные — на «Все серии». */
const MAX_SERIES_ON_CATALOG = 6;

/**
 * Блок «Серии» над каталогом схем. Пока серий нет, посетители его не
 * видят, а администратор видит кнопку создания.
 */
export default function SchemeSeriesSection() {
    const { user } = useAuth();
    const isAdmin = Boolean(user?.isAdmin);
    const { data, error } = useAsyncResource(
        `series/${user?.id ?? "guest"}`,
        listSchemeSeries
    );

    // Серии — дополнение к каталогу: пока грузятся или не загрузились,
    // каталог схем работает как обычно.
    if (error) {
        return (
            <p className="schemes-page__error">Не удалось загрузить серии.</p>
        );
    }

    if (!data || (data.length === 0 && !isAdmin)) {
        return null;
    }

    return (
        <section className="series-section" aria-labelledby="series-title">
            <div className="schemes-page__section-header">
                <h2 id="series-title">Серии</h2>

                <div className="series-section__actions">
                    {
                        data.length > MAX_SERIES_ON_CATALOG && (
                            <Link to="/schemes/series">
                                Все серии ({data.length})
                            </Link>
                        )
                    }

                    {
                        isAdmin && (
                            <Link to="/schemes/series/create">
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
                    <p className="schemes-page__empty">
                        Серий пока нет. Этот блок видите только вы.
                    </p>
                ) : (
                    <SchemeSeriesGrid
                        series={data.slice(0, MAX_SERIES_ON_CATALOG)}
                    />
                )
            }
        </section>
    );
}
