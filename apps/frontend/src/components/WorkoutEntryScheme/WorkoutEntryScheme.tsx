import Button from "../ui/Button/Button";
import Select from "../ui/Select/Select";
import { BlockListEditor } from "../ProgramStructureEditor/ProgramStructureEditor";
import { SchemeRecordContext } from "../SchemeBlockExercises/recordContext";

import "../../styles/components/scheme-block-exercises.css";
import "../../styles/components/program-structure-editor.css";
import "../../styles/components/workout-entry-scheme.css";

import { useExerciseMaxes } from "../../hooks/useExerciseMaxes";
import type { ProgramScheme } from "../../types/program";
import type { LibraryScheme } from "../../types/libraryScheme";
import {
    canUseAsTemplate,
    createDiaryScheme,
    createEmptyBlock,
    getDiarySchemeProblems,
    hasExercises,
    isUntouchedTemplate,
    schemeFromTemplate,
    schemeSignature,
} from "../../utils/diaryScheme";
import { hasPercentTargets } from "../../utils/percentMax";
import { upgradeScheme } from "../../utils/schemeEdit";

type WorkoutEntrySchemeProps = {
    scheme: ProgramScheme | undefined;

    /** Отпечаток подставленной схемы программы (см. NewWorkoutEntry). */
    schemeTemplate: string | undefined;

    /** Схема программы, выбранная в записи. */
    programScheme: ProgramScheme | undefined;

    /** Избранные схемы из раздела «Схемы» — их можно подставить в запись. */
    favoriteSchemes?: LibraryScheme[];

    /** Схема из раздела «Схемы», к которой привязана запись. */
    librarySchemeId?: string;
    librarySchemeName?: string;

    /** Выбрана схема из избранных (её нужно подставить) или выбор
     *  сброшен (undefined) — тогда схема записи остаётся как есть. */
    onPickFavoriteScheme?: (schemeId: string | undefined) => void;

    onChange: (
        scheme: ProgramScheme | undefined,
        schemeTemplate: string | undefined
    ) => void;
};

/**
 * Раздел «Схема» формы записи: что человек сделал на тренировке. Тот же
 * конструктор, что у программ, но числа — это результат (поэтому
 * разрешены нули). Схему можно составить с нуля или начать с выбранной
 * схемы программы.
 */
export default function WorkoutEntryScheme({
    scheme,
    schemeTemplate,
    programScheme,
    favoriteSchemes = [],
    librarySchemeId,
    librarySchemeName,
    onPickFavoriteScheme,
    onChange,
}: WorkoutEntrySchemeProps) {
    const source =
        programScheme && canUseAsTemplate(programScheme)
            ? programScheme
            : undefined;
    const { maxes, isLoading } = useExerciseMaxes(hasPercentTargets(source));
    // Пока максимумы грузятся, подставлять нечего.
    const template =
        source && !isLoading ? schemeFromTemplate(source, maxes) : undefined;
    const sourceName = source?.name.trim();

    const isUntouched = isUntouchedTemplate(scheme, schemeTemplate);

    const canLoad =
        template !== undefined &&
        (!scheme || schemeSignature(scheme) !== schemeSignature(template));

    function handleLoad() {
        if (!template) {
            return;
        }

        if (
            hasExercises(scheme) &&
            !isUntouched &&
            !window.confirm(
                "Заменить вашу схему схемой из программы? Всё, что вы " +
                    "заполнили в схеме записи, пропадёт."
            )
        ) {
            return;
        }

        onChange(template, schemeSignature(template));
    }

    function handleRemove() {
        if (
            hasExercises(scheme) &&
            !window.confirm("Убрать схему из записи?")
        ) {
            return;
        }

        onChange(undefined, undefined);
    }

    const loadLabel = sourceName
        ? `схему «${sourceName}» из программы`
        : "схему из программы";

    const unusableNote =
        programScheme && !source ? (
            <p className="workout-entry-form__section-lead">
                Выбранную схему программы подставить нельзя: она заполнена
                текстом или в ней нет упражнений.
            </p>
        ) : null;

    // «Схемы в избранном»: выбранная схема подставляется в запись сразу.
    // Выбранную схему, которой уже нет в избранном (запись правят позже),
    // оставляем в списке по сохранённому названию.
    const favoriteOptions = favoriteSchemes.map((item) => ({
        value: item.id,
        label: item.name,
    }));

    if (
        librarySchemeId &&
        !favoriteOptions.some((option) => option.value === librarySchemeId)
    ) {
        favoriteOptions.unshift({
            value: librarySchemeId,
            label: librarySchemeName || "Схема",
        });
    }

    const favoritePicker =
        onPickFavoriteScheme && favoriteOptions.length > 0 ? (
            <Select
                id="library-scheme"
                label="Схемы в избранном"
                emptyOptionLabel="Не выбрана"
                options={favoriteOptions}
                value={librarySchemeId ?? ""}
                onChange={(event) =>
                    onPickFavoriteScheme(event.target.value || undefined)
                }
            />
        ) : null;

    if (!scheme) {
        return (
            <>
                <p className="workout-entry-form__section-lead">
                    необязательно — что вы сделали на тренировке: упражнения,
                    подходы, повторения, вес и отдых
                </p>

                {unusableNote}

                {favoritePicker}

                <div className="workout-entry-scheme__actions">
                    {
                        source && (
                            <Button type="button" onClick={handleLoad}>
                                Подставить {loadLabel}
                            </Button>
                        )
                    }

                    <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                            onChange(
                                createDiaryScheme([createEmptyBlock()]),
                                undefined
                            )
                        }
                    >
                        Составить свою схему
                    </Button>
                </div>
            </>
        );
    }

    const editable = upgradeScheme(scheme);
    const problems = getDiarySchemeProblems(editable);

    return (
        <div className="workout-entry-scheme">
            <p className="workout-entry-form__section-lead">
                {
                    isUntouched
                        ? librarySchemeId
                            ? `Подставлена схема «${librarySchemeName || "из избранного"}». Замените план на то, что получилось на самом деле.`
                            : "Подставлена схема из программы. Замените план на то, что получилось на самом деле."
                        : "Укажите, что получилось на самом деле. Если подход не вышел, поставьте 0."
                }
            </p>

            {unusableNote}

            {favoritePicker}

            <div className="workout-entry-scheme__actions">
                {
                    canLoad && (
                        <Button
                            type="button"
                            variant="outline"
                            onClick={handleLoad}
                        >
                            Заменить на {loadLabel}
                        </Button>
                    )
                }

                <Button type="button" variant="outline" onClick={handleRemove}>
                    Убрать схему
                </Button>
            </div>

            <SchemeRecordContext.Provider value={true}>
                <BlockListEditor
                    blocks={editable.blocks}
                    onChange={(blocks) =>
                        onChange({ ...editable, blocks }, schemeTemplate)
                    }
                />
            </SchemeRecordContext.Provider>

            {
                !hasExercises(editable) ? (
                    <p className="workout-entry-form__section-lead">
                        Пока в схеме нет упражнений, она не сохранится.
                    </p>
                ) : (
                    problems.length > 0 && (
                        <div
                            className="program-structure-editor__problems"
                            role="status"
                        >
                            <p>Чтобы сохранить запись, заполните в схеме:</p>

                            <ul>
                                {
                                    problems.map((problem) => (
                                        <li key={problem}>{problem}</li>
                                    ))
                                }
                            </ul>
                        </div>
                    )
                )
            }
        </div>
    );
}
