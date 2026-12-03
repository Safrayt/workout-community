import { Link } from "react-router-dom";

import "../../styles/components/workout-entry-program.css";

type WorkoutEntryLibrarySchemeProps = {
    schemeId?: string;
    schemeName?: string;
};

/**
 * Схема из раздела «Схемы», по которой шла тренировка (оформление — как у
 * блока «Используемая программа»). Если схему потом удалили, остаётся
 * название без ссылки.
 */
export default function WorkoutEntryLibraryScheme({
    schemeId,
    schemeName,
}: WorkoutEntryLibrarySchemeProps) {
    if (!schemeId && !schemeName) {
        return null;
    }

    return (
        <div className="workout-entry-program">
            <h3 className="workout-entry-program__title">Используемая схема</h3>

            <div className="workout-entry-program__item">
                <div className="workout-entry-program__info">
                    <span className="workout-entry-program__name">
                        {schemeName || "Схема"}
                    </span>

                    {
                        !schemeId && (
                            <span className="workout-entry-program__details">
                                Схема удалена автором
                            </span>
                        )
                    }
                </div>

                {
                    schemeId && (
                        <Link
                            to={`/schemes/${schemeId}`}
                            className="workout-entry-program__link"
                        >
                            Открыть схему
                        </Link>
                    )
                }
            </div>
        </div>
    );
}
