import Section from "../ui/Section/Section";
import Input from "../ui/Input/Input";
import RichTextarea from "../ui/RichTextarea/RichTextarea";
import Select from "../ui/Select/Select";
import ActionGroup from "../ui/ActionGroup/ActionGroup";
import Button from "../ui/Button/Button";
import WorkoutEntryPhotoUpload from "../WorkoutEntryPhotoUpload/WorkoutEntryPhotoUpload";
import TagsField from "../TagsField/TagsField";
import ProgramPartSelects from "./ProgramPartSelects";
import WorkoutEntryScheme from "../WorkoutEntryScheme/WorkoutEntryScheme";

import type { ProgramScheme } from "../../types/program";
import type { LibraryScheme } from "../../types/libraryScheme";
import { listFavoriteSchemes } from "../../api/schemes";
import { useExerciseMaxes } from "../../hooks/useExerciseMaxes";
import {
    canUseAsTemplate,
    schemeFromTemplate,
} from "../../utils/diaryScheme";
import {
    addPart,
    afterManualEdit,
    findProgramPart,
    isPartUntouched,
    partMatches,
    removeLibraryLink,
    removePart,
    replacePart,
    type IncomingPart,
    type SchemeState,
} from "../../utils/schemeParts";

import "../../styles/components/checkbox-grid.css";

import { useEffect, useMemo, useRef, useState } from "react";

import type {
    ValidationError,
} from "../../validation";
import {
    validateWorkoutEntry,
} from "../../validation/workoutEntry";

import {
    getFieldError,
} from "../../utils/validation.ts";

import type {
    NewWorkoutEntry,
} from "../../types/newWorkoutEntry";

import {
    useCurrentUser,
} from "../../context/CurrentUserContext";

import {
    usePersonalTags,
} from "../../context/PersonalTagsContext";

import {
    usePlaygrounds,
} from "../../context/PlaygroundContext";

import {
    usePrograms,
} from "../../context/ProgramContext";

import PlaygroundsMap from "../Map/LazyPlaygroundsMap";
import SelectedPlaygroundPreview from "../SelectedPlaygroundPreview/SelectedPlaygroundPreview";
import FavoritePlaygroundQuickPick from "../FavoritePlaygroundQuickPick/FavoritePlaygroundQuickPick";

import {
    useFavorites,
} from "../../context/FavoriteContext";

import {
    getRecentFavoritePlaygrounds,
} from "../../utils/favorites";

import {
    getPlaygroundById,
} from "../../utils/playgrounds";

import {
    getPlaygroundMarkers,
} from "../../utils/maps";

import {
    timeOfDayOptions,
} from "../../utils/timeOfDay";

import {
    MAX_TAGS_PER_ENTRY,
} from "../../utils/workoutTags";

import {
    MAX_WORKOUT_ENTRY_PHOTOS,
} from "../../constants/workoutEntryPhotos";

import {
    getTodayDateString,
} from "../../utils/today";

import "../../styles/components/workout-entry-form.css";
import "../../styles/components/workout-entry-map-picker.css";

import type { ReactNode } from "react";

/** Сколько избранных площадок показывать для быстрого выбора. */
const FAVORITE_QUICK_PICK_LIMIT = 4;

/** Сколько разных схем из избранного можно добавить в одну запись
 *  (то же ограничение на сервере: routers/diary.py). */
const MAX_LIBRARY_SCHEMES_PER_ENTRY = 20;

type WorkoutEntryFormProps = {
    /**
     * Заголовок над формой (например, "Редактирование записи").
     * Используется только режимом редактирования — у страницы
     * создания записи свой Hero, живущий на уровне страницы (UX §5).
     */
    heading?: string;

    initialValue: NewWorkoutEntry;

    submitLabel: string;

    onSubmit: (entry: NewWorkoutEntry) => void;

    /**
     * Вызывается при каждом изменении формы (но не при открытии).
     * Страница создания по нему сохраняет черновик.
     */
    onChange?: (entry: NewWorkoutEntry) => void;

    /** Кнопка/действие "Отмена" (UX §24–25). */
    onCancel?: () => void;

    extraActions?: ReactNode;
};

/**
 * Форма записи дневника — используется и для создания (AddWorkoutEntry),
 * и для редактирования (WorkoutEntryDetails, режим edit) записи.
 *
 * Разбита на смысловые секции согласно UX-DIARY-CREATE §3, §23, §37:
 * "Когда" → "Тренировка" → "Место" → "Теги" → действия. Так форма
 * читается как последовательный рассказ о тренировке, а не как
 * длинная безликая анкета.
 */
export default function WorkoutEntryForm({
    heading,
    initialValue,
    submitLabel,
    onSubmit,
    onChange,
    onCancel,
    extraActions,
}: WorkoutEntryFormProps) {
    const [errors, setErrors] =
        useState<ValidationError[]>([]);

    const [submitError, setSubmitError] =
        useState<string | null>(null);

    const [
        entry,
        setEntry,
    ] = useState<NewWorkoutEntry>(
        initialValue
    );

    // Сообщаем странице о каждом изменении формы — она сохраняет черновик.
    // Актуальный onChange держим в ref, чтобы эффект срабатывал только
    // от изменения данных, а не от новой функции на каждом рендере. Первый
    // рендер пропускаем: начальное значение — не правка пользователя.
    const onChangeRef = useRef(onChange);
    const isFirstRenderRef = useRef(true);

    useEffect(() => {
        onChangeRef.current = onChange;
    });

    useEffect(() => {
        if (isFirstRenderRef.current) {
            isFirstRenderRef.current = false;
            return;
        }

        onChangeRef.current?.(entry);
    }, [entry]);

    const {
        currentUser,
    } = useCurrentUser();

    const {
        registerUsedTags,
        tags: personalTags,
    } = usePersonalTags();

    const {
        playgrounds,
    } = usePlaygrounds();

    const { programs } = usePrograms();

    const { favorites } = useFavorites();

    // Выбранная в записи схема программы — из неё можно взять схему записи.
    const [selectedProgramScheme, setSelectedProgramScheme] =
        useState<ProgramScheme>();

    // Избранные схемы из раздела «Схемы» — для подстановки в схему записи.
    // Не загрузились — раздел «Схема» просто работает без этого выбора.
    const [favoriteSchemes, setFavoriteSchemes] = useState<LibraryScheme[]>([]);
    // Для схем с «% от максимума»: при подстановке доли становятся числами.
    const { maxes } = useExerciseMaxes(true);

    useEffect(() => {
        let cancelled = false;

        listFavoriteSchemes()
            .then((schemes) => {
                if (!cancelled) setFavoriteSchemes(schemes);
            })
            .catch((error: unknown) => {
                console.error("Не удалось загрузить избранные схемы:", error);
            });

        return () => {
            cancelled = true;
        };
    }, []);

    // Площадка, к которой нужно приблизить карту, и номер запроса:
    // номер растёт при каждом нажатии, поэтому повторное нажатие на
    // ту же площадку (после того как карту увели в сторону) снова
    // возвращает к ней.
    const [focusPlaygroundId, setFocusPlaygroundId] =
        useState<string>();
    const [focusRequestId, setFocusRequestId] = useState(0);

    // Быстрый выбор: 4 последние добавленные в избранное площадки.
    const quickPickPlaygrounds = getRecentFavoritePlaygrounds(
        playgrounds,
        favorites,
        currentUser.id,
        FAVORITE_QUICK_PICK_LIMIT
    );

    function handleQuickPick(playgroundId: string) {
        // Повторное нажатие на уже выбранную площадку отменяет выбор.
        if (entry.playgroundId === playgroundId) {
            updateField("playgroundId", "");
            setFocusPlaygroundId(undefined);

            return;
        }

        updateField("playgroundId", playgroundId);
        setFocusPlaygroundId(playgroundId);
        setFocusRequestId((current) => current + 1);
    }

    const favoritePrograms = programs.filter(
        (program) => program.isFavoritedByViewer
    );

    // Если у уже существующей записи указана программа, которую с тех
    // пор убрали из избранного — не прячем её из списка молча (иначе
    // при редактировании старой записи выбор выглядел бы пустым и его
    // случайно можно было бы стереть), а просто добавляем отдельно.
    const selectedProgramOutsideFavorites =
        entry.programId &&
        !favoritePrograms.some((program) => program.id === entry.programId)
            ? programs.find((program) => program.id === entry.programId)
            : undefined;

    const programOptions = [
        ...favoritePrograms,
        ...(selectedProgramOutsideFavorites ? [selectedProgramOutsideFavorites] : []),
    ].map((program) => ({
        value: program.id,
        label: program.title,
    }));

    // Раздел и схему предлагаем из структуры той версии программы, на
    // которой записана тренировка: у существующей записи с прежней
    // программой — из её сохранённой версии (запись не «переезжает» на
    // новую), иначе — из текущей опубликованной версии выбранной программы.
    const programVersionIdForParts =
        entry.programId &&
        entry.programId === initialValue.programId &&
        initialValue.programVersionId
            ? initialValue.programVersionId
            : programs.find((program) => program.id === entry.programId)
                  ?.currentVersionId;

    // Метки считаем один раз на набор площадок: новый массив при
    // каждом рендере формы заставлял бы карту заново пересобирать
    // содержимое всех попапов после любого нажатия клавиши в форме.
    const playgroundMarkers = useMemo(
        () => getPlaygroundMarkers(playgrounds),
        [playgrounds]
    );

    const selectedPlayground =
        entry.playgroundId
            ? getPlaygroundById(
                playgrounds,
                entry.playgroundId
            )
            : undefined;

    // Источник — личный справочник тегов (PersonalTagsContext), а
    // не только теги, реально встречающиеся в записях. Иначе тег,
    // созданный на странице "Мои теги" без единого использования,
    // не появился бы здесь для выбора.
    const existingTags =
        personalTags
            .filter((tag) => tag.userId === currentUser.id)
            .map((tag) => tag.name)
            .sort((a, b) => a.localeCompare(b, "ru"));

    function updateField<K extends keyof NewWorkoutEntry>(
        field: K,
        value: NewWorkoutEntry[K]
    ) {
        setEntry(
            (current) => ({
                ...current,
                [field]: value,
            })
        );

        setErrors(
            (current) =>
                current.filter(
                    (error) =>
                        error.field !== field
                )
        );
    }

    /** Применяет изменение схемы записи к состоянию формы. */
    function updateSchemeState(change: (current: SchemeState) => SchemeState) {
        setEntry((current) => ({ ...current, ...change(current) }));
        setErrors((current) =>
            current.filter((error) => error.field !== "scheme")
        );
    }

    /** Комплексы схемы с новыми id — в том виде, в каком они лягут в запись. */
    function incomingPart(
        kind: IncomingPart["kind"],
        source: ProgramScheme,
        librarySchemeId?: string
    ): IncomingPart {
        return {
            kind,
            name: source.name.trim(),
            librarySchemeId,
            blocks: schemeFromTemplate(source, maxes).blocks,
        };
    }

    /**
     * Человек выбрал другую схему программы (или сбросил выбор). Схема
     * программы — одна из частей схемы записи: её заменяем (свою правку в
     * ней — только с согласия), а остальные схемы и свои комплексы не
     * трогаем. Если схемы программы в записи ещё не было, она встаёт в
     * начало.
     */
    function followProgramScheme(selected: ProgramScheme | undefined) {
        const programPart = findProgramPart(entry.schemeParts);

        if (!selected || !canUseAsTemplate(selected)) {
            // Подставленное из прежней схемы больше не к месту.
            if (programPart && isPartUntouched(entry.scheme, programPart)) {
                updateSchemeState((current) =>
                    removePart(current, programPart.id)
                );
            }

            return;
        }

        const incoming = incomingPart("program", selected);

        if (!programPart) {
            updateSchemeState((current) => addPart(current, incoming, "start"));

            return;
        }

        if (partMatches(entry.scheme, programPart, incoming.blocks)) {
            return;
        }

        if (
            !isPartUntouched(entry.scheme, programPart) &&
            !window.confirm(
                "Заменить схему программы в записи выбранной схемой? " +
                    "Всё, что вы заполнили в ней, пропадёт. Остальные " +
                    "схемы в записи не изменятся.\n\n" +
                    "«Отмена» — оставить как есть."
            )
        ) {
            return;
        }

        updateSchemeState((current) =>
            replacePart(current, programPart.id, incoming)
        );
    }

    /**
     * Человек выбрал схему из избранных схем: её комплексы добавляются в
     * конец схемы записи, а запись привязывается к этой схеме (попадает в
     * историю её выполнения). Ничего из того, что уже есть в схеме записи,
     * не заменяется.
     */
    function addFavoriteScheme(schemeId: string) {
        const picked = favoriteSchemes.find((item) => item.id === schemeId);

        if (!picked) {
            return;
        }

        if (!canUseAsTemplate(picked.scheme)) {
            window.alert(
                "Эту схему подставить нельзя: в ней нет упражнений."
            );
            return;
        }

        const alreadyLinked = entry.librarySchemes?.some(
            (item) => item.id === picked.id
        );

        if (
            !alreadyLinked &&
            (entry.librarySchemes?.length ?? 0) >= MAX_LIBRARY_SCHEMES_PER_ENTRY
        ) {
            window.alert(
                "В запись можно добавить не больше " +
                    `${MAX_LIBRARY_SCHEMES_PER_ENTRY} разных схем из избранного.`
            );
            return;
        }

        const incoming: IncomingPart = {
            ...incomingPart("library", picked.scheme, picked.id),
            // Название — как в каталоге, а не то, что внутри схемы.
            name: picked.name,
        };

        updateSchemeState((current) => addPart(current, incoming, "end"));
    }

    function handleSubmit() {
        const result =
            validateWorkoutEntry(entry);

        if (!result.valid) {
            setErrors(
                result.errors
            );

            return;
        }

        setErrors([]);

        // Форма не должна очищаться при ошибке сохранения — все
        // введённые данные остаются на месте (UX §27).
        try {
            setSubmitError(null);
            onSubmit(entry);

            // Теги, введённые прямо здесь (минуя "Мои теги"),
            // всё равно должны попасть в личный справочник тегов
            // пользователя (UX-PERSONAL-TAGS §39, §47).
            registerUsedTags(
                currentUser.id,
                entry.tags
            );
        } catch {
            setSubmitError(
                "Не удалось сохранить запись. Попробуйте ещё раз."
            );
        }
    }

    return (
        <div className="workout-entry-form">

            {
                heading && (
                    <h1 className="workout-entry-form__heading">
                        {heading}
                    </h1>
                )
            }

            <Section title="Когда">
                <Input
                    id="date"
                    label="Дата"
                    type="date"
                    className="input__field--date"
                    max={getTodayDateString()}
                    value={entry.date}
                    error={
                        getFieldError(
                            errors,
                            "date"
                        )
                    }
                    onChange={(e) =>
                        updateField(
                            "date",
                            e.target.value
                        )
                    }
                />

                <Select
                    id="timeOfDay"
                    label="Время суток"
                    emptyOptionLabel="Не указано"
                    options={timeOfDayOptions}
                    value={entry.timeOfDay}
                    onChange={(e) =>
                        updateField(
                            "timeOfDay",
                            e.target.value
                        )
                    }
                />
            </Section>

            <Section title="Тренировка">
                <Input
                    id="title"
                    label="Название"
                    placeholder="Например, Утренняя тренировка"
                    value={entry.title}
                    error={
                        getFieldError(
                            errors,
                            "title"
                        )
                    }
                    onChange={(e) =>
                        updateField(
                            "title",
                            e.target.value
                        )
                    }
                />

                <RichTextarea
                    id="description"
                    label="Что делал?"
                    placeholder="Расскажи, как прошла тренировка"
                    value={entry.description}
                    onChange={(value) =>
                        updateField(
                            "description",
                            value
                        )
                    }
                />

                <div className="input">
                    <label className="input__label">
                        Фотографии (необязательно)
                    </label>

                    <WorkoutEntryPhotoUpload
                        photos={entry.photos}
                        maxPhotos={MAX_WORKOUT_ENTRY_PHOTOS}
                        error={
                            getFieldError(
                                errors,
                                "photos"
                            )
                        }
                        onChange={(photos) =>
                            updateField(
                                "photos",
                                photos
                            )
                        }
                    />
                </div>
            </Section>

            <Section title="Программа тренировок">
                <p className="workout-entry-form__section-lead">
                    необязательно
                </p>

                <Select
                    id="programId"
                    label="Программы в избранном"
                    emptyOptionLabel="Не указана"
                    options={programOptions}
                    value={entry.programId}
                    onChange={(e) => {
                        updateField("programId", e.target.value);
                        // Раздел и схема принадлежат конкретной программе
                        // (UX-документ «Раздел Программы», п.5): при смене
                        // или сбросе программы выбор очищаем.
                        updateField("programSection", "");
                        updateField("programScheme", "");
                        updateField("programSectionId", "");
                        updateField("programSchemeId", "");
                        setSelectedProgramScheme(undefined);
                        followProgramScheme(undefined);
                    }}
                />

                {
                    entry.programId && (
                        <ProgramPartSelects
                            programId={entry.programId}
                            versionId={programVersionIdForParts}
                            sectionId={entry.programSectionId ?? ""}
                            schemeId={entry.programSchemeId ?? ""}
                            legacySection={entry.programSection ?? ""}
                            legacyScheme={entry.programScheme ?? ""}
                            onChange={(patch, scheme) => {
                                setEntry((current) => ({
                                    ...current,
                                    ...patch,
                                }));
                                followProgramScheme(scheme);
                            }}
                            onSelectedScheme={setSelectedProgramScheme}
                        />
                    )
                }
            </Section>

            <Section title="Схема">
                <WorkoutEntryScheme
                    scheme={entry.scheme}
                    schemeParts={entry.schemeParts}
                    librarySchemes={entry.librarySchemes}
                    programScheme={
                        entry.programId && entry.programSchemeId
                            ? selectedProgramScheme
                            : undefined
                    }
                    favoriteSchemes={favoriteSchemes}
                    onAddFavoriteScheme={addFavoriteScheme}
                    onApplyProgramScheme={() =>
                        followProgramScheme(selectedProgramScheme)
                    }
                    onRemovePart={(partId) =>
                        updateSchemeState((current) =>
                            removePart(current, partId)
                        )
                    }
                    onRemoveLibraryLink={(schemeId) =>
                        updateSchemeState((current) =>
                            removeLibraryLink(current, schemeId)
                        )
                    }
                    onClear={() =>
                        updateSchemeState(() => ({
                            scheme: undefined,
                            schemeParts: undefined,
                            librarySchemes: undefined,
                        }))
                    }
                    // Правка в конструкторе: части подстраиваются под
                    // оставшиеся комплексы.
                    onChange={(scheme) =>
                        updateSchemeState((current) =>
                            afterManualEdit(current, scheme)
                        )
                    }
                />
            </Section>

            <Section title="Где тренировался?">
                <p className="workout-entry-form__section-lead">
                    Площадка (необязательно)
                </p>

                <div className="workout-entry-map">
                    <PlaygroundsMap
                        markers={playgroundMarkers}
                        height="var(--workout-entry-map-height, 350px)"
                        showDetailsLink={false}
                        selectedLatitude={
                            selectedPlayground?.coordinates.latitude
                        }
                        selectedLongitude={
                            selectedPlayground?.coordinates.longitude
                        }
                        focusMarkerId={focusPlaygroundId}
                        focusRequestId={focusRequestId}
                        onMarkerClick={(marker) =>
                            updateField(
                                "playgroundId",
                                marker.id
                            )
                        }
                    />
                </div>

                <FavoritePlaygroundQuickPick
                    playgrounds={quickPickPlaygrounds}
                    selectedPlaygroundId={entry.playgroundId}
                    onSelect={(playground) =>
                        handleQuickPick(playground.id)
                    }
                />

                {
                    selectedPlayground ? (
                        <div className="workout-entry-selected-playground">
                            <SelectedPlaygroundPreview
                                playground={selectedPlayground}
                            />

                            <Button
                                type="button"
                                variant="outline"
                                onClick={() =>
                                    updateField(
                                        "playgroundId",
                                        ""
                                    )
                                }
                            >
                                Убрать
                            </Button>
                        </div>
                    ) : (
                        <p className="workout-entry-selected-playground__hint">
                            Нажмите на площадку на карте или выберите
                            из избранного, чтобы выбрать её
                        </p>
                    )
                }
            </Section>

            <Section title="Теги">
                <TagsField
                    tags={entry.tags}
                    existingTags={existingTags}
                    maxTags={MAX_TAGS_PER_ENTRY}
                    onChange={(tags) =>
                        updateField("tags", tags)
                    }
                />
            </Section>

            <Section title="Приватность">
                <div className="checkbox-grid">
                    <label className="checkbox-option">
                        <input
                            type="checkbox"
                            checked={entry.hideFromFeed}
                            onChange={(event) =>
                                updateField("hideFromFeed", event.target.checked)
                            }
                        />
                        Не публиковать в общей ленте
                    </label>

                    <label className="checkbox-option">
                        <input
                            type="checkbox"
                            checked={entry.isPrivate}
                            onChange={(event) =>
                                updateField("isPrivate", event.target.checked)
                            }
                        />
                        Запись видна только мне
                    </label>
                </div>

                {
                    entry.isPrivate && (
                        <p className="workout-entry-form__privacy-hint">
                            Эту запись не увидит никто, кроме вас — ни в
                            ленте, ни на странице вашего дневника.
                        </p>
                    )
                }
            </Section>

            {
                submitError && (
                    <p className="workout-entry-form__submit-error">
                        {submitError}
                    </p>
                )
            }

            {
                getFieldError(errors, "scheme") && (
                    <p className="workout-entry-form__submit-error" role="alert">
                        {getFieldError(errors, "scheme")}
                    </p>
                )
            }

            <div className="workout-entry-form__actions">
                <ActionGroup>
                    <Button
                        onClick={handleSubmit}
                    >
                        {submitLabel}
                    </Button>

                    {
                        onCancel && (
                            <Button
                                type="button"
                                variant="secondary"
                                onClick={onCancel}
                            >
                                Отмена
                            </Button>
                        )
                    }

                    {extraActions}
                </ActionGroup>
            </div>

        </div>
    );
}
