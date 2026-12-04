import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import Input from "../ui/Input/Input";
import CollapsibleSection from "../ui/CollapsibleSection/CollapsibleSection";
import UserExerciseCard from "../UserExerciseCard/UserExerciseCard";

import "../../styles/components/profile.css";
import "../../styles/components/knowledge-exercises.css";
import "../../styles/components/user-exercises.css";

import { movementTypes } from "../../constants/movementTypes";
import { useOpenSections } from "../../hooks/useOpenSections";
import { matchesSearchQuery } from "../../utils/exerciseFilters";
import type { UserExercise } from "../../utils/userExercises";

type UserExerciseSectionsProps = {
    items: UserExercise[];
    nickname: string;
};

/**
 * Поиск по названию и сворачиваемые разделы по типам движения. Во время
 * поиска видны только разделы с найденным, и они раскрыты.
 */
export default function UserExerciseSections({
    items,
    nickname,
}: UserExerciseSectionsProps) {
    const [searchParams, setSearchParams] = useSearchParams();
    const [query, setQuery] = useState(() => searchParams.get("q") ?? "");
    const { isOpen, setOpen } = useOpenSections();
    const isSearching = query.trim() !== "";

    // Запрос лежит и в адресе: кнопка «Назад» со статистики его вернёт.
    function search(value: string) {
        setQuery(value);
        setSearchParams(value ? { q: value } : {}, {
            replace: true,
            preventScrollReset: true,
        });
    }

    const found = items.filter((item) =>
        matchesSearchQuery(item.exercise, query)
    );

    return (
        <>
            <div className="exercises-search">
                <div className="exercises-search__field">
                    <Input
                        id="user-exercise-search"
                        type="search"
                        placeholder="Поиск по названию"
                        aria-label="Поиск упражнения по названию"
                        autoComplete="off"
                        value={query}
                        onChange={(event) => search(event.target.value)}
                        onKeyDown={(event) => {
                            if (event.key === "Escape") {
                                search("");
                            }
                        }}
                    />

                    {query !== "" && (
                        <button
                            type="button"
                            className="exercises-search__clear"
                            aria-label="Очистить поиск"
                            onClick={() => search("")}
                        >
                            ×
                        </button>
                    )}
                </div>
            </div>

            <p className="user-exercises-found" role="status">
                {isSearching &&
                    (found.length
                        ? `Найдено: ${found.length}`
                        : "Ничего не найдено. Поиск идёт по упражнениям из тренировочных записей.")}
            </p>

            {movementTypes.map((type) => {
                const group = found.filter(
                    (item) => item.exercise.movementType === type.key
                );

                if (isSearching && group.length === 0) {
                    return null;
                }

                const open = isSearching || isOpen(type.key, group.length > 0);

                return (
                    <CollapsibleSection
                        // Другой запрос — разделы с найденным снова раскрыты.
                        key={isSearching ? `${type.key}:${query}` : type.key}
                        title={`${type.label} (${group.length})`}
                        defaultOpen={open}
                        onToggle={(next) => {
                            // Раскрытие ради поиска не запоминаем.
                            if (!isSearching && next !== open) {
                                setOpen(type.key, next);
                            }
                        }}
                    >
                        {group.length === 0 ? (
                            <div className="profile-empty">
                                <p>Пока нет упражнений этого типа.</p>
                            </div>
                        ) : (
                            <div className="user-exercises-grid">
                                {group.map((item) => (
                                    <UserExerciseCard
                                        key={item.exercise.id}
                                        exercise={item.exercise}
                                        stats={item.stats}
                                        nickname={nickname}
                                    />
                                ))}
                            </div>
                        )}
                    </CollapsibleSection>
                );
            })}
        </>
    );
}
