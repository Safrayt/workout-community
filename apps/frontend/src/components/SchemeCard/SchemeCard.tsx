import { useMemo } from "react";
import { Link } from "react-router-dom";

import Badge from "../ui/Badge/Badge";

import "../../styles/components/scheme-card.css";

import type { LibraryScheme } from "../../types/libraryScheme";

import { formatDate } from "../../utils/formatDate";
import { markdownToPlainText } from "../../utils/markdownPlain";
import { pluralizeRu } from "../../utils/pluralize";
import { getSchemeVolume } from "../../utils/schemeVolume";

type SchemeCardProps = {
    scheme: LibraryScheme;
};

function countLabel(count: number, forms: [string, string, string]): string {
    return `${count} ${pluralizeRu(count, forms)}`;
}

/** Объём не посчитать, если схема не собирается в шаги (редкий сбой). */
function safeVolume(scheme: LibraryScheme) {
    try {
        return getSchemeVolume(scheme.scheme);
    } catch (error: unknown) {
        console.error("Не удалось посчитать объём схемы:", error);

        return undefined;
    }
}

export default function SchemeCard({ scheme }: SchemeCardProps) {
    const description = markdownToPlainText(scheme.description);
    const volume = useMemo(() => safeVolume(scheme), [scheme]);

    const blocks = scheme.scheme.blocks.filter(
        (block) => block.items.length > 0
    );
    const exercises = blocks.reduce(
        (sum, block) => sum + block.items.length,
        0
    );

    return (
        <Link to={`/schemes/${scheme.id}`} className="scheme-card__link">
            <article className="scheme-card">
                <div className="scheme-card__top">
                    <Badge variant={scheme.isPublic ? "success" : "primary"}>
                        {scheme.isPublic ? "Публичная" : "Личная"}
                    </Badge>

                    {
                        scheme.isFavorite && (
                            <span
                                className="scheme-card__star"
                                title="В избранном"
                                aria-label="В избранном"
                            >
                                ★
                            </span>
                        )
                    }
                </div>

                <h3 className="scheme-card__name">{scheme.name}</h3>

                {
                    volume && volume.reps > 0 && (
                        <div className="scheme-card__volume">
                            <span className="scheme-card__volume-value">
                                {volume.isApproximate && "≈ "}
                                {volume.reps.toLocaleString("ru-RU")}
                            </span>
                            <span className="scheme-card__volume-label">
                                {
                                    pluralizeRu(volume.reps, [
                                        "повторение",
                                        "повторения",
                                        "повторений",
                                    ])
                                }
                                {" за схему"}
                            </span>
                        </div>
                    )
                }

                <ul className="scheme-card__facts">
                    <li>{countLabel(exercises, ["упражнение", "упражнения", "упражнений"])}</li>
                    {
                        volume && volume.sets > 0 && (
                            <li>{countLabel(volume.sets, ["подход", "подхода", "подходов"])}</li>
                        )
                    }
                    {
                        blocks.length > 1 && (
                            <li>{countLabel(blocks.length, ["комплекс", "комплекса", "комплексов"])}</li>
                        )
                    }
                </ul>

                {
                    description && (
                        <p className="scheme-card__description">{description}</p>
                    )
                }

                <div className="scheme-card__footer">
                    <span className="scheme-card__meta">
                        {scheme.authorNickname} · {formatDate(scheme.createdAt)}
                        {
                            scheme.favoritesCount > 0 &&
                                ` · ★ ${scheme.favoritesCount}`
                        }
                        {
                            scheme.usesCount > 0 &&
                                ` · выполнено ${countLabel(scheme.usesCount, ["раз", "раза", "раз"])}`
                        }
                    </span>

                    <span className="scheme-card__arrow" aria-hidden="true">
                        →
                    </span>
                </div>
            </article>
        </Link>
    );
}
