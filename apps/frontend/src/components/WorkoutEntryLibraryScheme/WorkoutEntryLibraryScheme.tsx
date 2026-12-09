import { Link } from "react-router-dom";

import "../../styles/components/workout-entry-program.css";

import type { WorkoutEntryLibraryScheme as LibraryScheme } from "../../types/workoutEntry";

type WorkoutEntryLibrarySchemeProps = {
    schemes?: LibraryScheme[];
};

/**
 * Схемы из раздела «Схемы», по которым шла тренировка, в порядке
 * добавления в запись (оформление — как у блока «Используемая
 * программа»). Если схему потом удалили, остаётся название без ссылки.
 */
export default function WorkoutEntryLibraryScheme({
    schemes,
}: WorkoutEntryLibrarySchemeProps) {
    if (!schemes || schemes.length === 0) {
        return null;
    }

    return (
        <div className="workout-entry-program">
            <h3 className="workout-entry-program__title">
                {schemes.length > 1 ? "Используемые схемы" : "Используемая схема"}
            </h3>

            {
                schemes.map((scheme, index) => (
                    <div
                        key={scheme.id ?? `${index}-${scheme.name}`}
                        className="workout-entry-program__item"
                    >
                        <div className="workout-entry-program__info">
                            <span className="workout-entry-program__name">
                                {scheme.name || "Схема"}
                            </span>

                            {
                                !scheme.id && (
                                    <span className="workout-entry-program__details">
                                        Схема удалена автором
                                    </span>
                                )
                            }
                        </div>

                        {
                            scheme.id && (
                                <Link
                                    to={`/schemes/${scheme.id}`}
                                    className="workout-entry-program__link"
                                >
                                    Открыть схему
                                </Link>
                            )
                        }
                    </div>
                ))
            }
        </div>
    );
}
