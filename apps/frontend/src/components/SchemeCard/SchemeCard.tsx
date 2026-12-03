import { Link } from "react-router-dom";

import Card from "../ui/Card/Card";
import Badge from "../ui/Badge/Badge";

import "../../styles/components/scheme-card.css";

import type { LibraryScheme } from "../../types/libraryScheme";

import { formatDate } from "../../utils/formatDate";
import { markdownToPlainText } from "../../utils/markdownPlain";
import { pluralizeRu } from "../../utils/pluralize";

type SchemeCardProps = {
    scheme: LibraryScheme;
};

/** Сводка по составу схемы: «2 комплекса · 5 упражнений». */
function describeContent(scheme: LibraryScheme): string {
    const blocks = scheme.scheme.blocks.filter(
        (block) => block.items.length > 0
    );
    const exercises = blocks.reduce(
        (sum, block) => sum + block.items.length,
        0
    );

    return [
        `${blocks.length} ${pluralizeRu(blocks.length, ["комплекс", "комплекса", "комплексов"])}`,
        `${exercises} ${pluralizeRu(exercises, ["упражнение", "упражнения", "упражнений"])}`,
    ].join(" · ");
}

export default function SchemeCard({ scheme }: SchemeCardProps) {
    const description = markdownToPlainText(scheme.description);

    return (
        <Link to={`/schemes/${scheme.id}`} className="scheme-card__link">
            <Card className="scheme-card">
                <div className="scheme-card__header">
                    <h3 className="scheme-card__name">{scheme.name}</h3>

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

                <div className="scheme-card__badges">
                    <Badge variant={scheme.isPublic ? "success" : "primary"}>
                        {scheme.isPublic ? "Публичная" : "Личная"}
                    </Badge>
                </div>

                <p className="scheme-card__content">{describeContent(scheme)}</p>

                {
                    description && (
                        <p className="scheme-card__description">{description}</p>
                    )
                }

                <p className="scheme-card__meta">
                    {scheme.authorNickname} · {formatDate(scheme.createdAt)}
                    {
                        scheme.favoritesCount > 0 &&
                            ` · ★ ${scheme.favoritesCount}`
                    }
                    {
                        scheme.usesCount > 0 &&
                            ` · выполнено ${scheme.usesCount} ${pluralizeRu(scheme.usesCount, ["раз", "раза", "раз"])}`
                    }
                </p>
            </Card>
        </Link>
    );
}
