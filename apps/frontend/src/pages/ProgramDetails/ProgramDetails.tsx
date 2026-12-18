import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { usePageMeta } from "../../hooks/usePageMeta";
import { makeDescription } from "../../utils/pageMeta";
import { markdownToPlainText } from "../../utils/markdownPlain";

import Badge from "../../components/ui/Badge/Badge";
import Button from "../../components/ui/Button/Button";
import Avatar from "../../components/ui/Avatar/Avatar";
import ProgramQuickFacts from "../../components/ProgramQuickFacts/ProgramQuickFacts";
import ProgramStructureView from "../../components/ProgramStructureView/ProgramStructureView";
import ProgramUsageSummary from "../../components/ProgramUsageSummary/ProgramUsageSummary";
import ProgramVersionHistory from "../../components/ProgramVersionHistory/ProgramVersionHistory";
import ProgramComments from "../../components/ProgramComments/ProgramComments";
import LazyMarkdownContent from "../../components/MarkdownContent/LazyMarkdownContent";

import "../../styles/components/program-details.css";

import {
    getProgram,
    getProgramVersion,
    listProgramVersions,
} from "../../api/programs";
import type { Program, ProgramVersion, ProgramVersionSummary } from "../../types/program";

import { usePrograms } from "../../context/ProgramContext";
import { useAuth } from "../../context/CurrentUserContext";

import { useLoginRedirect } from "../../hooks/useLoginRedirect";
import { useOwnProgramStats } from "../../hooks/useProgramStats";
import { matchProgramUsage } from "../../utils/programUsage";

import {
    programCategoryLabels,
    programDifficultyLabels,
} from "../../constants/programTypes";

export default function ProgramDetails() {
    const { id } = useParams();
    // Страницу программы видят и гости — пользователя может не быть.
    const { user } = useAuth();
    const goToLogin = useLoginRedirect();
    const { toggleFavorite } = usePrograms();

    const [program, setProgram] = useState<Program | undefined>(undefined);
    const [currentVersion, setCurrentVersion] = useState<
        ProgramVersion | undefined
    >(undefined);
    const [versions, setVersions] = useState<ProgramVersionSummary[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [notFound, setNotFound] = useState(false);

    // Отметки из дневника вошедшего пользователя. Не загрузились или
    // записей по этой программе нет — страница такая же, как у гостя.
    const { data: ownStats } = useOwnProgramStats();
    const usage = useMemo(() => {
        const programUsage = ownStats?.find(
            (item) => item.programId === id
        );

        return programUsage && currentVersion
            ? matchProgramUsage(currentVersion.structure, programUsage)
            : undefined;
    }, [ownStats, id, currentVersion]);

    useEffect(() => {
        if (!id) return;

        let cancelled = false;

        setIsLoading(true);
        setNotFound(false);

        getProgram(id)
            .then(async (loadedProgram) => {
                if (cancelled) return;

                setProgram(loadedProgram);

                const tasks: Promise<void>[] = [];

                if (loadedProgram.isPublished && loadedProgram.currentVersionId) {
                    tasks.push(
                        getProgramVersion(
                            id,
                            loadedProgram.currentVersionId
                        ).then((version) => {
                            if (!cancelled) setCurrentVersion(version);
                        })
                    );

                    tasks.push(
                        listProgramVersions(id).then((list) => {
                            if (!cancelled) setVersions(list);
                        })
                    );
                }

                await Promise.all(tasks);
            })
            .catch((error: unknown) => {
                console.error("Не удалось загрузить программу:", error);
                if (!cancelled) setNotFound(true);
            })
            .finally(() => {
                if (!cancelled) setIsLoading(false);
            });

        return () => {
            cancelled = true;
        };
    }, [id]);

    async function handleToggleFavorite() {
        if (!program) return;

        // Избранное — личное: гостя ведём на вход (и возвращаем сюда).
        // Проверка здесь, а не в toggleFavorite: иначе после "успешного"
        // вызова страница всё равно переключила бы кнопку.
        if (!user) {
            goToLogin();

            return;
        }

        try {
            await toggleFavorite(program);

            setProgram({
                ...program,
                isFavoritedByViewer: !program.isFavoritedByViewer,
                favoritesCount: program.isFavoritedByViewer
                    ? program.favoritesCount - 1
                    : program.favoritesCount + 1,
            });
        } catch (error: unknown) {
            console.error("Не удалось изменить избранное:", error);
        }
    }

    // Заголовок вкладки и описание для поиска — по самой программе.
    usePageMeta(
        program?.title,
        program
            ? makeDescription(markdownToPlainText(program.description)) ||
                  `Программа тренировок «${program.title}».`
            : undefined
    );

    if (isLoading) {
        return <p className="program-details__loading">Загрузка…</p>;
    }

    if (notFound || !program) {
        return (
            <div className="program-details__not-found">
                <p>Программа не найдена.</p>
                <Link to="/programs">← Ко всем программам</Link>
            </div>
        );
    }

    const isAuthor = user !== null && program.authorId === user.id;
    const canManage = isAuthor || user?.isAdmin === true;

    return (
        <div className="program-details">
            <Link to="/programs" className="program-details__back">
                ← Программы
            </Link>

            <div className="program-details__header">
                <h1 className="program-details__title">{program.title}</h1>

                <Badge
                    variant={
                        program.category === "public" ? "success" : "primary"
                    }
                >
                    {programCategoryLabels[program.category]}
                </Badge>

                {
                    program.difficulty && (
                        <Badge variant="primary">
                            {programDifficultyLabels[program.difficulty]}
                        </Badge>
                    )
                }

                {
                    canManage && (
                        <Link
                            to={`/programs/${program.id}/edit`}
                            className="program-details__edit-link"
                        >
                            Редактировать
                        </Link>
                    )
                }
            </div>

            <div className="program-details__author">
                <Avatar
                    name={program.authorNickname}
                    avatarUrl={program.authorAvatarUrl}
                    size="sm"
                />
                <span>{program.authorNickname}</span>
            </div>

            {
                !program.isPublished && (
                    <p className="program-details__draft-notice">
                        {
                            isAuthor
                                ? "Это черновик — его видите только вы. Опубликуйте версию, чтобы программа появилась в каталоге."
                                : "Эта программа ещё не опубликована."
                        }
                    </p>
                )
            }

            {
                // Описание — Markdown, как текст статьи: заголовки,
                // выделение, ссылки, картинки, карусели. Старые описания
                // простым текстом показываются как раньше (переносы
                // строк сохраняются).
                program.description && (
                    <div className="program-details__description">
                        <LazyMarkdownContent
                            source={program.description}
                            preserveLineBreaks
                        />
                    </div>
                )
            }

            <ProgramQuickFacts program={program} currentVersion={currentVersion} />

            <div className="program-details__actions">
                <Button
                    type="button"
                    variant={program.isFavoritedByViewer ? "primary" : "outline"}
                    onClick={handleToggleFavorite}
                >
                    {
                        program.isFavoritedByViewer
                            ? "В избранном"
                            : "Добавить в избранное"
                    }
                </Button>
            </div>

            {
                currentVersion && (
                    <section className="program-details__section">
                        <h2 className="program-details__section-title">
                            Структура программы
                        </h2>

                        {usage && <ProgramUsageSummary usage={usage} />}

                        <ProgramStructureView
                            structure={currentVersion.structure}
                            schemeLinkBase={`/programs/${program.id}`}
                            usage={usage}
                        />
                    </section>
                )
            }

            {
                versions.length > 0 && (
                    <ProgramVersionHistory
                        programId={program.id}
                        versions={versions}
                        currentVersionId={program.currentVersionId}
                        maxVisible={1}
                    />
                )
            }

            <ProgramComments programId={program.id} />
        </div>
    );
}
