import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import Select from "../../components/ui/Select/Select";
import Input from "../../components/ui/Input/Input";
import Button from "../../components/ui/Button/Button";
import ProgramCard from "../../components/ProgramCard/ProgramCard";
import ProgramSeriesSection from "../../components/ProgramSeriesCard/ProgramSeriesSection";

import "../../styles/components/programs-page.css";

import { useAuth } from "../../context/CurrentUserContext";
import { usePrograms } from "../../context/ProgramContext";
import { useOwnProgramUsageById } from "../../hooks/useProgramStats";

import {
    programCategoryFilterOptions,
    programDifficultyFilterOptions,
} from "../../constants/programTypes";
import type { ProgramCategory, ProgramDifficulty } from "../../types/program";

type SortOption = "newest" | "popularity";

const sortOptions = [
    { value: "newest", label: "По дате создания" },
    { value: "popularity", label: "По популярности" },
];

export default function Programs() {
    const { user } = useAuth();
    const { programs, isLoading } = usePrograms();
    const usageById = useOwnProgramUsageById();

    const [difficultyFilter, setDifficultyFilter] = useState<
        ProgramDifficulty | ""
    >("");
    // При открытии страницы выбрано «Все» (пустое значение) — показываем
    // и публичные, и личные программы.
    const [categoryFilter, setCategoryFilter] = useState<ProgramCategory | "">(
        ""
    );
    const [favoritesOnly, setFavoritesOnly] = useState(false);
    const [searchQuery, setSearchQuery] = useState("");
    const [sortBy, setSortBy] = useState<SortOption>("newest");

    // Гость «Избранные» выбрать не может (чекбокса для него нет), но после
    // выхода из аккаунта значение могло остаться.
    const effectiveFavorites = user ? favoritesOnly : false;

    const filteredPrograms = useMemo(() => {
        const normalizedQuery = searchQuery.trim().toLowerCase();

        return programs
            .filter((program) => {
                if (difficultyFilter && program.difficulty !== difficultyFilter) {
                    return false;
                }

                if (categoryFilter && program.category !== categoryFilter) {
                    return false;
                }

                if (effectiveFavorites && !program.isFavoritedByViewer) {
                    return false;
                }

                if (normalizedQuery) {
                    const matchesTitle = program.title
                        .toLowerCase()
                        .includes(normalizedQuery);
                    const matchesAuthor = program.authorNickname
                        .toLowerCase()
                        .includes(normalizedQuery);

                    if (!matchesTitle && !matchesAuthor) {
                        return false;
                    }
                }

                return true;
            })
            .sort((a, b) => {
                if (sortBy === "popularity") {
                    return b.favoritesCount - a.favoritesCount;
                }

                return (
                    new Date(b.createdAt).getTime() -
                    new Date(a.createdAt).getTime()
                );
            });
    }, [
        programs,
        categoryFilter,
        difficultyFilter,
        effectiveFavorites,
        searchQuery,
        sortBy,
    ]);

    return (
        <div className="programs-page">
            <div className="programs-page__header">
                <h1 className="programs-page__title">Программы тренировок</h1>

                <Link to="/programs/create">
                    <Button type="button" variant="primary">
                        Создать программу
                    </Button>
                </Link>
            </div>

            <ProgramSeriesSection />

            <Input
                id="program-search"
                label="Поиск по названию или автору"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Например: турники или nickname"
            />

            <div className="programs-page__filters">
                <Select
                    id="program-category-filter"
                    label="Категория"
                    value={categoryFilter}
                    onChange={(event) =>
                        setCategoryFilter(
                            event.target.value as ProgramCategory | ""
                        )
                    }
                    options={programCategoryFilterOptions}
                    emptyOptionLabel="Все"
                />

                <Select
                    id="program-difficulty-filter"
                    label="Сложность"
                    value={difficultyFilter}
                    onChange={(event) =>
                        setDifficultyFilter(
                            event.target.value as ProgramDifficulty | ""
                        )
                    }
                    options={programDifficultyFilterOptions}
                    emptyOptionLabel="Любая"
                />

                <Select
                    id="program-sort"
                    label="Сортировка"
                    value={sortBy}
                    onChange={(event) =>
                        setSortBy(event.target.value as SortOption)
                    }
                    options={sortOptions}
                    hideEmptyOption
                />

                {
                    user && (
                        <label className="programs-page__favorites">
                            <input
                                type="checkbox"
                                checked={favoritesOnly}
                                onChange={(event) =>
                                    setFavoritesOnly(event.target.checked)
                                }
                            />
                            Избранные
                        </label>
                    )
                }
            </div>

            {
                isLoading ? (
                    <p className="programs-page__loading">Загрузка каталога…</p>
                ) : filteredPrograms.length === 0 ? (
                    <p className="programs-page__empty">
                        По выбранным фильтрам программ не найдено.
                    </p>
                ) : (
                    <div className="programs-page__grid">
                        {
                            filteredPrograms.map((program) => (
                                <ProgramCard
                                    key={program.id}
                                    program={program}
                                    usage={usageById.get(program.id)}
                                />
                            ))
                        }
                    </div>
                )
            }
        </div>
    );
}

