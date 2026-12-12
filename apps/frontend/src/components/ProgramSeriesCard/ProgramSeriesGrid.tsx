import { Link } from "react-router-dom";

import SeriesCover from "../SchemeSeriesCard/SeriesCover";

import "../../styles/components/scheme-series.css";

import type { ProgramSeries } from "../../types/programSeries";
import { programsCountLabel } from "../../utils/programSeries";

function ProgramSeriesCard({ series }: { series: ProgramSeries }) {
    return (
        <Link to={`/programs/series/${series.id}`} className="series-card">
            <SeriesCover series={series} />

            <p className="series-card__kicker">Серия</p>
            <h3 className="series-card__name">{series.name}</h3>

            {
                series.summary && (
                    <p className="series-card__summary">{series.summary}</p>
                )
            }

            <p className="series-card__meta">
                {programsCountLabel(series.programsCount)}
                {series.label && ` · ${series.label}`}
                {series.programsCount === 0 && " · видна только администратору"}
            </p>
        </Link>
    );
}

type ProgramSeriesGridProps = {
    series: ProgramSeries[];
};

/** Три колонки на широком экране, две на среднем, одна на телефоне. */
export default function ProgramSeriesGrid({ series }: ProgramSeriesGridProps) {
    return (
        <div className="series-grid">
            {
                series.map((item) => (
                    <ProgramSeriesCard key={item.id} series={item} />
                ))
            }
        </div>
    );
}
