import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";

import ProgramSchemeContent from "../../components/ProgramSchemeContent/ProgramSchemeContent";
import Button from "../../components/ui/Button/Button";
import UserLink from "../../components/UserLink/UserLink";
import LazyMarkdownContent from "../../components/MarkdownContent/LazyMarkdownContent";

import "../../styles/components/program-scheme-details.css";
import "../../styles/components/scheme-details.css";

import {
    addSchemeFavorite,
    deleteLibraryScheme,
    getLibraryScheme,
    listSchemeUses,
    removeSchemeFavorite,
} from "../../api/schemes";
import { usePageMeta } from "../../hooks/usePageMeta";
import { useAuth } from "../../context/CurrentUserContext";
import { useExercises } from "../../context/ExerciseContext";
import { useResolvedScheme } from "../../hooks/useExerciseMaxes";
import {
    movementTypeColors,
    movementTypeLabels,
} from "../../constants/movementTypes";
import type {
    LibraryScheme,
    LibrarySchemeUse,
} from "../../types/libraryScheme";
import { downloadSchemeAsImage } from "../../utils/exportSchemeImage";
import { formatDate } from "../../utils/formatDate";
import { getWorkoutEntryPath } from "../../utils/diaryPaths";
import { pluralizeRu } from "../../utils/pluralize";
import { getAutoSchemeProblems, isAutoScheme } from "../../utils/programAuto";
import { getSchemeExercises } from "../../utils/programExercises";

type LoadResult = {
    id: string;
    scheme?: LibraryScheme;
    uses: LibrarySchemeUse[];
};

/**
 * Страница схемы из раздела «Схемы» (оформление — как у схемы программы,
 * см. pages/ProgramSchemeDetails). Открыта и гостям для публичных схем;
 * избранное, прохождение с помощником, правка и удаление — для вошедших.
 * Внизу — история: кто и когда использовал схему в своём дневнике.
 */
export default function SchemeDetails() {
    const { id } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const { exercises } = useExercises();
    const { user } = useAuth();

    const [result, setResult] = useState<LoadResult | undefined>(undefined);
    const [isFavoriteBusy, setIsFavoriteBusy] = useState(false);

    useEffect(() => {
        if (!id) return;

        let cancelled = false;

        Promise.all([
            getLibraryScheme(id),
            // История — дополнение: не сумели загрузить, схему всё равно
            // показываем.
            listSchemeUses(id).catch((error: unknown) => {
                console.error("Не удалось загрузить историю схемы:", error);
                return [] as LibrarySchemeUse[];
            }),
        ])
            .then(([scheme, uses]) => {
                if (!cancelled) setResult({ id, scheme, uses });
            })
            .catch((error: unknown) => {
                console.error("Не удалось загрузить схему:", error);
                if (!cancelled) setResult({ id, uses: [] });
            });

        return () => {
            cancelled = true;
        };
    }, [id, user?.id]);

    const isLoading = !id || result?.id !== id;
    const scheme = isLoading ? undefined : result?.scheme;
    const uses = isLoading ? [] : (result?.uses ?? []);

    usePageMeta(scheme ? scheme.name : undefined);

    // Картинка скачивается с теми же числами, что на странице.
    const { scheme: ownScheme } = useResolvedScheme(scheme?.scheme);

    if (isLoading) {
        return <p className="program-scheme-details__loading">Загрузка…</p>;
    }

    if (!scheme) {
        return (
            <div className="program-scheme-details__not-found">
                <p>Схема не найдена.</p>
                <Link to="/schemes">← Ко всем схемам</Link>
            </div>
        );
    }

    const isOwnerOrAdmin =
        user !== null && (user.isAdmin || user.id === scheme.authorId);

    const canRun =
        isAutoScheme(scheme.scheme) &&
        getAutoSchemeProblems(scheme.scheme).length === 0;

    const schemePath = `/schemes/${scheme.id}`;

    function patchScheme(patch: Partial<LibraryScheme>) {
        setResult((current) =>
            current?.scheme
                ? { ...current, scheme: { ...current.scheme, ...patch } }
                : current
        );
    }

    async function handleToggleFavorite() {
        if (!scheme || isFavoriteBusy) return;

        setIsFavoriteBusy(true);

        try {
            if (scheme.isFavorite) {
                await removeSchemeFavorite(scheme.id);
                patchScheme({
                    isFavorite: false,
                    favoritesCount: Math.max(0, scheme.favoritesCount - 1),
                });
            } else {
                await addSchemeFavorite(scheme.id);
                patchScheme({
                    isFavorite: true,
                    favoritesCount: scheme.favoritesCount + 1,
                });
            }
        } catch (error: unknown) {
            console.error("Не удалось изменить избранное:", error);
            window.alert("Не удалось изменить избранное. Попробуйте ещё раз.");
        } finally {
            setIsFavoriteBusy(false);
        }
    }

    async function handleDelete() {
        if (!scheme) return;

        if (
            !window.confirm(
                `Удалить схему «${scheme.name}»? Записи в дневниках, ` +
                    "к которым она была прикреплена, останутся."
            )
        ) {
            return;
        }

        try {
            await deleteLibraryScheme(scheme.id);
            navigate("/schemes");
        } catch (error: unknown) {
            console.error("Не удалось удалить схему:", error);
            window.alert(
                error instanceof Error
                    ? error.message
                    : "Не удалось удалить схему. Попробуйте ещё раз."
            );
        }
    }

    function handleDownload() {
        if (!scheme) return;

        const nameById = new Map(
            exercises.map((exercise) => [exercise.id, exercise.name])
        );
        const movementById = new Map(
            exercises.map((exercise) => [exercise.id, exercise.movementType])
        );

        downloadSchemeAsImage(
            ownScheme ?? scheme.scheme,
            scheme.name,
            undefined,
            (exerciseId) => nameById.get(exerciseId) ?? "Упражнение недоступно",
            (exerciseId) => {
                const movementType = movementById.get(exerciseId);

                return movementType ? movementTypeLabels[movementType] : undefined;
            }
        ).catch((error: unknown) => {
            console.error("Не удалось скачать схему как изображение:", error);
            window.alert("Не удалось скачать схему. Попробуйте ещё раз.");
        });
    }

    const movements = [
        ...new Set(
            getSchemeExercises(scheme.scheme, exercises).map(
                (exercise) => exercise.movementType
            )
        ),
    ];

    const description = scheme.description?.trim();

    return (
        <div className="program-scheme-details">
            <Link to="/schemes" className="program-scheme-details__back">
                ← Все схемы
            </Link>

            <div className="program-scheme-details__header">
                <div className="program-scheme-details__title-row">
                    <h1 className="program-scheme-details__name">
                        {scheme.name}
                    </h1>

                    <button
                        type="button"
                        className="program-scheme-details__download"
                        onClick={handleDownload}
                    >
                        Скачать картинкой
                    </button>
                </div>

                <div className="program-scheme-details__tags">
                    <span className="program-scheme-details__chip">
                        {scheme.isPublic ? "Публичная" : "Личная"}
                    </span>

                    {
                        movements.map((movement) => (
                            <span
                                key={movement}
                                className="program-scheme-details__chip"
                                style={
                                    {
                                        "--chip-color": movementTypeColors[movement],
                                    } as React.CSSProperties
                                }
                            >
                                <span
                                    className="program-scheme-details__dot"
                                    aria-hidden="true"
                                />

                                {movementTypeLabels[movement]}
                            </span>
                        ))
                    }
                </div>

                <p className="scheme-details__meta">
                    Автор: <UserLink username={scheme.authorNickname} /> ·{" "}
                    {formatDate(scheme.createdAt)}
                    {
                        scheme.favoritesCount > 0 &&
                            ` · в избранном у ${scheme.favoritesCount}`
                    }
                </p>

                {
                    description && (
                        <div className="scheme-details__description">
                            <LazyMarkdownContent
                                source={description}
                                preserveLineBreaks
                            />
                        </div>
                    )
                }

                {
                    user && (
                        <div className="scheme-details__actions">
                            <Button
                                type="button"
                                variant={scheme.isFavorite ? "secondary" : "outline"}
                                disabled={isFavoriteBusy}
                                onClick={handleToggleFavorite}
                            >
                                {
                                    scheme.isFavorite
                                        ? "★ Убрать из избранного"
                                        : "☆ Добавить в избранное"
                                }
                            </Button>

                            {
                                isOwnerOrAdmin && (
                                    <>
                                        <Link to={`${schemePath}/edit`}>
                                            <Button type="button" variant="outline">
                                                Редактировать
                                            </Button>
                                        </Link>

                                        <Button
                                            type="button"
                                            variant="outline"
                                            onClick={handleDelete}
                                        >
                                            Удалить
                                        </Button>
                                    </>
                                )
                            }
                        </div>
                    )
                }
            </div>

            {
                canRun && (
                    user ? (
                        <div className="program-scheme-details__run">
                            <Link to={`${schemePath}/prepare`}>
                                <Button>Подготовить схему к прохождению</Button>
                            </Link>

                            <p className="program-scheme-details__run-hint">
                                Настройте под себя упражнения, подходы и вес —
                                и пройдите схему с таймерами отдыха и отметкой
                                результатов. Потом её можно прикрепить к записи
                                в дневнике.
                            </p>
                        </div>
                    ) : (
                        <div
                            className="program-scheme-details__run-callout"
                            role="note"
                        >
                            <p className="program-scheme-details__run-callout-text">
                                Эту схему можно проходить с таймерами отдыха —
                                для этого нужно войти на сайт.
                            </p>

                            <div className="program-scheme-details__run-callout-actions">
                                <Link
                                    to="/login"
                                    state={{
                                        from: location.pathname + location.search,
                                    }}
                                >
                                    <Button>Войти</Button>
                                </Link>

                                <Link to="/register">
                                    <Button variant="secondary">
                                        Зарегистрироваться
                                    </Button>
                                </Link>
                            </div>
                        </div>
                    )
                )
            }

            <ProgramSchemeContent scheme={scheme.scheme} />

            <section className="scheme-details__history">
                <h2 className="scheme-details__history-title">
                    История выполнения
                </h2>

                {
                    uses.length === 0 ? (
                        <p className="scheme-details__history-empty">
                            Пока никто не отметил эту схему в дневнике.
                        </p>
                    ) : (
                        <>
                            <p className="scheme-details__history-count">
                                {uses.length}{" "}
                                {pluralizeRu(uses.length, [
                                    "выполнение",
                                    "выполнения",
                                    "выполнений",
                                ])}
                            </p>

                            <ul className="scheme-details__history-list">
                                {
                                    uses.map((use) => (
                                        <li
                                            key={use.entryId}
                                            className="scheme-details__history-item"
                                        >
                                            <span className="scheme-details__history-date">
                                                {formatDate(use.date)}
                                            </span>

                                            <UserLink
                                                username={use.userNickname}
                                            />

                                            <Link
                                                to={getWorkoutEntryPath(
                                                    use.userNickname,
                                                    use.entryId
                                                )}
                                                className="scheme-details__history-entry"
                                            >
                                                Запись
                                            </Link>
                                        </li>
                                    ))
                                }
                            </ul>
                        </>
                    )
                }
            </section>
        </div>
    );
}
