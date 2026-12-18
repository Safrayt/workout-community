import { Link } from "react-router-dom";

import Card from "../ui/Card/Card";
import Button from "../ui/Button/Button";
import Badge from "../ui/Badge/Badge";
import Avatar from "../ui/Avatar/Avatar";

import "../../styles/components/program-card.css";
import "../../styles/components/user-programs.css";

import type { Program, ProgramStructure } from "../../types/program";
import type { ProgramUsage } from "../../types/programUsage";

import {
    programCategoryLabels,
    programDifficultyLabels,
} from "../../constants/programTypes";
import { pluralizeRu } from "../../utils/pluralize";
import {
    formatMarkDate,
    formatMarkPeriod,
    isProgramActive,
    matchProgramUsage,
} from "../../utils/programUsage";

type UserProgramCardProps = {
    usage: ProgramUsage;

    /** Нет — программу удалили или она недоступна смотрящему. */
    program?: Program;

    /** Структура актуальной версии; нет — схемы показываются как были записаны. */
    structure?: ProgramStructure;
};

function countLabel(count: number): string {
    return `${count} ${pluralizeRu(count, ["раз", "раза", "раз"])}`;
}

/**
 * Плашка программы в разделе «Мои программы»: как карточка каталога, но
 * вместо описания — тренировки пользователя: сколько их было, за какой
 * период, сколько схем программы отмечено и сколько раз каждая.
 */
export default function UserProgramCard({
    usage,
    program,
    structure,
}: UserProgramCardProps) {
    const matched = structure ? matchProgramUsage(structure, usage) : undefined;
    const isActive = isProgramActive(usage.lastDate);

    // Схемы без структуры версии: как записаны в дневнике.
    const fallbackSchemes = [...usage.schemes].sort(
        (a, b) =>
            b.lastDate.localeCompare(a.lastDate) || b.lastEntryId - a.lastEntryId
    );

    return (
        <Card className="program-card user-program-card">
            {
                program?.coverUrl && (
                    <img
                        src={program.coverUrl}
                        alt=""
                        className="program-card__cover"
                    />
                )
            }

            <div className="program-card__header">
                <h3 className="program-card__title">
                    {program ? program.title : "Программа недоступна"}
                </h3>
            </div>

            <div className="program-card__badges">
                <Badge variant={isActive ? "success" : "primary"}>
                    {isActive ? "Идёт сейчас" : "Была ранее"}
                </Badge>

                {
                    program && (
                        <Badge
                            variant={
                                program.category === "public" ? "success" : "primary"
                            }
                        >
                            {programCategoryLabels[program.category]}
                        </Badge>
                    )
                }

                {
                    program?.difficulty && (
                        <Badge variant="primary">
                            {programDifficultyLabels[program.difficulty]}
                        </Badge>
                    )
                }
            </div>

            {
                program && (
                    <div className="program-card__author">
                        <Avatar
                            name={program.authorNickname}
                            avatarUrl={program.authorAvatarUrl}
                            size="sm"
                        />
                        <span>{program.authorNickname}</span>
                    </div>
                )
            }

            <div className="program-card__stats">
                <span>Тренировок: {usage.workouts}</span>
                <span className="user-program-card__period">
                    {formatMarkPeriod(usage.firstDate, usage.lastDate)}
                </span>
            </div>

            {
                matched && matched.totalSchemes > 0 && (
                    <div className="user-program-card__progress-block">
                        <span className="user-program-card__progress-label">
                            Схем отмечено: {matched.markedSchemes} из {matched.totalSchemes}
                        </span>

                        <progress
                            className="user-program-card__progress"
                            max={matched.totalSchemes}
                            value={matched.markedSchemes}
                        />
                    </div>
                )
            }

            {
                (matched || fallbackSchemes.length > 0) && (
                    <details className="user-program-card__details">
                        <summary className="user-program-card__summary">
                            Схемы
                        </summary>

                        {
                            structure && matched ? (
                                <div className="user-program-card__sections">
                                    {
                                        structure.sections.map((section) =>
                                            section.schemes.length === 0 ? null : (
                                                <div key={section.id}>
                                                    {
                                                        section.name && (
                                                            <p className="user-program-card__section">
                                                                {section.name}
                                                                {" · "}
                                                                {matched.markedBySection.get(section.id) ?? 0}
                                                                {" из "}
                                                                {section.schemes.length}
                                                            </p>
                                                        )
                                                    }

                                                    <ul className="user-program-card__schemes">
                                                        {
                                                            section.schemes.map((scheme) => {
                                                                const mark = matched.marks.get(scheme.id);

                                                                return (
                                                                    <li
                                                                        key={scheme.id}
                                                                        className={
                                                                            mark
                                                                                ? "user-program-card__scheme"
                                                                                : "user-program-card__scheme user-program-card__scheme--empty"
                                                                        }
                                                                    >
                                                                        <Link
                                                                            to={`/programs/${usage.programId}/schemes/${scheme.id}`}
                                                                            className="user-program-card__scheme-name"
                                                                        >
                                                                            {scheme.name || "Схема"}
                                                                        </Link>

                                                                        <span className="user-program-card__scheme-mark">
                                                                            {
                                                                                mark
                                                                                    ? `${countLabel(mark.count)} · ${formatMarkDate(mark.lastDate)}`
                                                                                    : "не отмечена"
                                                                            }
                                                                        </span>
                                                                    </li>
                                                                );
                                                            })
                                                        }
                                                    </ul>
                                                </div>
                                            )
                                        )
                                    }

                                    {
                                        matched.otherWorkouts > 0 && (
                                            <p className="user-program-card__other">
                                                Ещё {matched.otherWorkouts}{" "}
                                                {pluralizeRu(matched.otherWorkouts, ["тренировка", "тренировки", "тренировок"])}
                                                {" по схемам, которых нет в актуальной версии программы"}
                                            </p>
                                        )
                                    }
                                </div>
                            ) : (
                                <ul className="user-program-card__schemes">
                                    {
                                        fallbackSchemes.map((group) => (
                                            <li
                                                key={`${group.schemeId ?? ""}:${group.name}`}
                                                className="user-program-card__scheme"
                                            >
                                                <span className="user-program-card__scheme-name">
                                                    {group.name || "Схема"}
                                                </span>

                                                <span className="user-program-card__scheme-mark">
                                                    {countLabel(group.count)} · {formatMarkDate(group.lastDate)}
                                                </span>
                                            </li>
                                        ))
                                    }
                                </ul>
                            )
                        }
                    </details>
                )
            }

            {
                program && (
                    <Link
                        to={`/programs/${program.id}`}
                        className="program-card__link"
                    >
                        <Button variant="outline">Подробнее</Button>
                    </Link>
                )
            }
        </Card>
    );
}
