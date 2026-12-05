import { Link } from "react-router-dom";

import SeriesCover from "./SeriesCover";

import "../../styles/components/scheme-series.css";

import type { SchemeSeries } from "../../types/schemeSeries";
import { schemesCountLabel } from "../../utils/schemeSeries";

function SchemeSeriesCard({ series }: { series: SchemeSeries }) {
    return (
        <Link to={`/schemes/series/${series.id}`} className="series-card">
            <SeriesCover series={series} />

            <p className="series-card__kicker">Серия</p>
            <h3 className="series-card__name">{series.name}</h3>

            {
                series.summary && (
                    <p className="series-card__summary">{series.summary}</p>
                )
            }

            <p className="series-card__meta">
                {schemesCountLabel(series.schemesCount)}
                {series.label && ` · ${series.label}`}
                {series.schemesCount === 0 && " · видна только администратору"}
            </p>
        </Link>
    );
}

type SchemeSeriesGridProps = {
    series: SchemeSeries[];
};

/** Три колонки на широком экране, две на среднем, одна на телефоне. */
export default function SchemeSeriesGrid({ series }: SchemeSeriesGridProps) {
    return (
        <div className="series-grid">
            {
                series.map((item) => (
                    <SchemeSeriesCard key={item.id} series={item} />
                ))
            }
        </div>
    );
}
