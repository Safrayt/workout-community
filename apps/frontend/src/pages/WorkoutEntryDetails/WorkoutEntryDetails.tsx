import { useEffect, useState } from "react";
import { useParams, useNavigate, Link, Navigate } from "react-router-dom";
import { usePageMeta } from "../../hooks/usePageMeta";

import "../../styles/components/workout-entry-details.css";

import Button from "../../components/ui/Button/Button";

import WorkoutEntryForm from "../../components/WorkoutEntryForm/WorkoutEntryForm";
import WorkoutEntryHero from "../../components/WorkoutEntryHero/WorkoutEntryHero";
import WorkoutEntryQuickFacts from "../../components/WorkoutEntryQuickFacts/WorkoutEntryQuickFacts";
import WorkoutEntryContent from "../../components/WorkoutEntryContent/WorkoutEntryContent";
import WorkoutEntryGallery from "../../components/WorkoutEntryGallery/WorkoutEntryGallery";
import WorkoutEntryTags from "../../components/WorkoutEntryTags/WorkoutEntryTags";
import WorkoutEntryPlaygroundPreview from "../../components/WorkoutEntryPlaygroundPreview/WorkoutEntryPlaygroundPreview";
import WorkoutEntryActions from "../../components/WorkoutEntryActions/WorkoutEntryActions";
import WorkoutEntryNotFound from "../../components/WorkoutEntryNotFound/WorkoutEntryNotFound";
import DiaryComments from "../../components/DiaryComments/DiaryComments";
import WorkoutEntryComplexes from "../../components/WorkoutEntryComplexes/WorkoutEntryComplexes";
import WorkoutEntryProgram from "../../components/WorkoutEntryProgram/WorkoutEntryProgram";
import WorkoutEntryLibraryScheme from "../../components/WorkoutEntryLibraryScheme/WorkoutEntryLibraryScheme";
import WorkoutEntryRecordScheme from "../../components/WorkoutEntryRecordScheme/WorkoutEntryRecordScheme";

import type {
    NewWorkoutEntry,
} from "../../types/newWorkoutEntry";

import {
    useWorkoutDiary,
} from "../../context/WorkoutDiaryContext";

import {
    usePlaygrounds,
} from "../../context/PlaygroundContext";

import {
    useCurrentUser,
} from "../../context/CurrentUserContext";

import { usePrograms } from "../../context/ProgramContext";
import { buildCopyPrefill } from "../../utils/copyEntryScheme";

import {
    getWorkoutEntryById,
} from "../../utils/workoutEntries";

import { useUserDirectory } from "../../hooks/useUserDirectory";
import { getWorkoutEntryPath } from "../../utils/diaryPaths";
import {
    getPlaygroundById,
} from "../../utils/playgrounds";

export default function WorkoutEntryDetails() {
    const { id, username } = useParams();

    const [mode, setMode] =
        useState<"view" | "edit">("view");

    const [isCopying, setIsCopying] = useState(false);

    const { programs } = usePrograms();

    const {
        entries,
        updateEntry,
        deleteEntry,
        refreshEntry,
    } = useWorkoutDiary();

    const {
        playgrounds,
    } = usePlaygrounds();

    const {
        currentUser,
    } = useCurrentUser();

    const navigate =
        useNavigate();

    const { getUserById } = useUserDirectory();

    // `entries` в контексте загружается один раз при старте
    // SPA-сессии и дальше не перезапрашивается сам по себе (см.
    // комментарий у refreshEntry в WorkoutDiaryContext) — без этого
    // здесь могла бы показываться версия записи из момента запуска
    // сессии, даже если автор с тех пор её отредактировал (типичный
    // симптом — пропавшие переносы строк в описании, которые на самом
    // деле есть на сервере, но не в устаревшем локальном кеше).
    useEffect(() => {
        if (!id) {
            return;
        }

        refreshEntry(id).catch((error: unknown) => {
            console.error("Не удалось обновить запись:", error);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [id]);

    const entry =
        id
            ? getWorkoutEntryById(
                entries,
                id
            )
            : undefined;

    usePageMeta(entry ? entry.title.trim() || "Тренировка" : undefined);

    if (!entry) {
        return (
            <WorkoutEntryNotFound />
        );
    }

    const entryId = entry.id;

    // Канонический адрес — в дневнике автора: /u/<ник автора>/diary/...
    // Если ник в адресе не совпал с ником автора (кто-то подставил
    // чужой или опечатался) — перекидываем на правильный адрес.
    const entryAuthor = getUserById(entry.userId);

    if (entryAuthor && username !== entryAuthor.nickname) {
        return (
            <Navigate
                to={getWorkoutEntryPath(
                    entryAuthor.nickname,
                    entryId
                )}
                replace
            />
        );
    }

    const isOwner =
        entry.userId === currentUser.id;

    // "← Дневник" ведёт в дневник АВТОРА записи, а не всегда в свой
    // (/diary — это дневник вошедшего пользователя): при просмотре
    // чужой записи возврат на свою страницу дневника сбивал с толку.
    const author = isOwner ? undefined : getUserById(entry.userId);

    const diaryPath = author
        ? `/u/${encodeURIComponent(author.nickname)}/diary`
        : "/diary";

    const playground =
        entry.playgroundId
            ? getPlaygroundById(
                playgrounds,
                entry.playgroundId
            )
            : undefined;

    function handleSubmit(
        updated: NewWorkoutEntry
    ) {
        updateEntry(
            entryId,
            updated
        ).then(() => {
            setMode("view");
        }).catch((error: unknown) => {
            console.error(
                "Не удалось сохранить изменения записи:",
                error
            );
            window.alert(
                "Не удалось сохранить изменения. Попробуйте ещё раз."
            );
        });
    }

    // «Создать запись с этой схемой»: новая запись с копией схемы этой записи (чужой или своей)
    // (и её связями с программой и схемами). Своя запись в дневнике
    // открывается через /diary/create/workout, как после прохождения схемы.
    async function handleCopyScheme() {
        if (!entry) {
            return;
        }

        setIsCopying(true);

        try {
            const workoutPrefill = await buildCopyPrefill(entry, programs);

            if (!workoutPrefill) {
                window.alert("В этой записи нет схемы, которую можно скопировать.");
                return;
            }

            navigate("/diary/create/workout", {
                state: { workoutPrefill },
            });
        } catch (error: unknown) {
            console.error("Не удалось скопировать схему:", error);
            window.alert("Не удалось скопировать схему. Попробуйте ещё раз.");
        } finally {
            setIsCopying(false);
        }
    }

    function handleDelete() {
        const confirmed = window.confirm(
            "Удалить эту запись? Это действие нельзя отменить."
        );

        if (!confirmed) {
            return;
        }

        deleteEntry(entryId).then(() => {
            navigate(diaryPath);
        }).catch((error: unknown) => {
            console.error(
                "Не удалось удалить запись:",
                error
            );
            window.alert(
                "Не удалось удалить запись. Попробуйте ещё раз."
            );
        });
    }

    if (mode === "edit") {
        const initialValue: NewWorkoutEntry = {
            date: entry.date,
            timeOfDay: entry.timeOfDay ?? "",
            playgroundId: entry.playgroundId ?? "",
            programId: entry.programId ?? "",
            programSection: entry.programSection ?? "",
            programScheme: entry.programScheme ?? "",
            programSectionId: entry.programSectionId ?? "",
            programSchemeId: entry.programSchemeId ?? "",
            programVersionId: entry.programVersionId,
            scheme: entry.scheme,
            // Привязки без схемы (её удалили) в форму не переносим: они
            // уже ничего не дают, а название осталось бы в истории записи.
            librarySchemes: entry.librarySchemes
                ?.filter((item) => item.id !== undefined)
                .map((item) => ({ id: item.id as string, name: item.name })),
            title: entry.title,
            description: entry.description ?? "",
            photos:
                entry.photos?.map((photo) => ({
                    id: photo.id,
                    url: photo.url,
                    isMain: photo.isMain ?? false,
                })) ?? [],
            tags: entry.tags ?? [],
            hideFromFeed: entry.hideFromFeed ?? false,
            isPrivate: entry.isPrivate ?? false,
        };

        return (
            <WorkoutEntryForm
                heading="Редактирование записи"
                initialValue={initialValue}
                submitLabel="Сохранить изменения"
                onSubmit={handleSubmit}
                onCancel={() => setMode("view")}
                extraActions={
                    <Button
                        type="button"
                        variant="danger"
                        onClick={handleDelete}
                    >
                        Удалить
                    </Button>
                }
            />
        );
    }

    return (
        <div className="workout-entry-details">

            {/* Back Navigation (UX §6) */}
            <Link
                to={diaryPath}
                className="workout-entry-details__back"
            >
                ← Дневник
            </Link>

            {/* Hero — заголовок записи (UX §7–9) */}
            <WorkoutEntryHero
                entry={entry}
            />

            {/* Quick Facts — только реально существующие сведения (UX §10) */}
            <WorkoutEntryQuickFacts
                entry={entry}
            />

            {/* Главный контент — текст записи (UX §11–13) */}
            <WorkoutEntryContent
                description={entry.description}
            />

            {/* Галерея фотографий тренировки, если они есть */}
            <WorkoutEntryGallery
                photos={entry.photos}
            />

            {/* Второстепенный блок тегов (UX §14–15) */}
            <WorkoutEntryTags
                tags={entry.tags}
            />

            {/* Схема тренировки — что сделано на самом деле */}
            <WorkoutEntryRecordScheme
                scheme={entry.scheme}
                onCopy={handleCopyScheme}
                isCopying={isCopying}
            />

            {/* Сгенерированный блок выполненных комплексов (см. UX-документ
                «Система стандартных комплексов», §23) */}
            <WorkoutEntryComplexes
                entryId={entry.id}
            />

            {/* Связанная программа тренировок и зафиксированная версия
                (см. UX-документ «Раздел Программы», п.6) */}
            <WorkoutEntryProgram
                programId={entry.programId}
                programVersionId={entry.programVersionId}
                programSection={entry.programSection}
                programScheme={entry.programScheme}
                programSectionId={entry.programSectionId}
                programSchemeId={entry.programSchemeId}
                showMuscles={!entry.scheme}
            />

            {/* Схемы из раздела «Схемы», по которым шла тренировка */}
            <WorkoutEntryLibraryScheme schemes={entry.librarySchemes} />

            {/* Компактный preview площадки (UX §16–18, §27) */}
            <WorkoutEntryPlaygroundPreview
                playgroundId={entry.playgroundId}
                playground={playground}
            />

            {/* Действия доступны только владельцу записи (UX §19, §22) */}
            <WorkoutEntryActions
                isOwner={isOwner}
                onEdit={() => setMode("edit")}
                onDelete={handleDelete}
            />

            <DiaryComments
                recordId={entry.id}
                recordType="workout"
            />

        </div>
    );
}
