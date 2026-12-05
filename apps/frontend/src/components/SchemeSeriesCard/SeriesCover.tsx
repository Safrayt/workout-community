import type { SchemeSeries } from "../../types/schemeSeries";

/** Квадратная обложка серии; без картинки — спокойная заглушка с первой буквой. */
export default function SeriesCover({ series }: { series: SchemeSeries }) {
    return (
        <div className="series-cover">
            {
                series.coverUrl ? (
                    <img src={series.coverUrl} alt="" loading="lazy" />
                ) : (
                    <span className="series-cover__letter" aria-hidden="true">
                        {series.name.charAt(0).toUpperCase()}
                    </span>
                )
            }
        </div>
    );
}
