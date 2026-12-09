import Button from "../ui/Button/Button";
import Select from "../ui/Select/Select";
import { BlockListEditor } from "../ProgramStructureEditor/ProgramStructureEditor";
import { SchemeRecordContext } from "../SchemeBlockExercises/recordContext";

import "../../styles/components/scheme-block-exercises.css";
import "../../styles/components/program-structure-editor.css";
import "../../styles/components/workout-entry-scheme.css";

import { useExerciseMaxes } from "../../hooks/useExerciseMaxes";
import type {
    NewWorkoutEntryLibraryScheme,
    SchemePart,
} from "../../types/newWorkoutEntry";
import type { ProgramScheme } from "../../types/program";
import type { LibraryScheme } from "../../types/libraryScheme";
import {
    canUseAsTemplate,
    createDiaryScheme,
    createEmptyBlock,
    getDiarySchemeProblems,
    hasExercises,
    schemeFromTemplate,
} from "../../utils/diaryScheme";
import { hasPercentTargets } from "../../utils/percentMax";
import { upgradeScheme } from "../../utils/schemeEdit";
import {
    findProgramPart,
    isPartUntouched,
    partMatches,
    unmappedLibrarySchemes,
} from "../../utils/schemeParts";

type WorkoutEntrySchemeProps = {
    scheme: ProgramScheme | undefined;

    /** Из каких схем сложена схема записи (см. SchemePart). */
    schemeParts?: SchemePart[];

    /** Схемы из раздела «Схемы», к которым привязана запись. */
    librarySchemes?: NewWorkoutEntryLibraryScheme[];

    /** Схема программы, выбранная в записи. */
    programScheme: ProgramScheme | undefined;

    /** Избранные схемы из раздела «Схемы» — их можно добавить в запись. */
    favoriteSchemes?: LibraryScheme[];

    /** Выбрана схема из избранных: её комплексы добавляются в конец схемы
     *  записи, ничего не заменяя. */
    onAddFavoriteScheme?: (schemeId: string) => void;

    /** Добавить схему программы или заменить ею прежнюю схему программы
     *  в записи (остальное остаётся). */
    onApplyProgramScheme: () => void;

    onRemovePart: (partId: string) => void;

    /** Снять привязку к схеме, чьих комплексов в форме не отметить. */
    onRemoveLibraryLink: (schemeId: string) => void;

    /** Убрать схему записи целиком вместе со всеми привязками. */
    onClear: () => void;

    /** Правка схемы в конструкторе. */
    onChange: (scheme: ProgramScheme) => void;
};

const PART_KIND_LABEL: Record<SchemePart["kind"], string> = {
    program: "Схема программы",
    library: "Из избранных схем",
};

/**
 * Раздел «Схема» формы записи: что человек сделал на тренировке. Тот же
 * конструктор, что у программ, но числа — это результат (поэтому
 * разрешены нули). Схему можно составить с нуля, а можно собрать из
 * готовых: схема программы и схемы из избранного добавляются друг за
 * другом и ничего не заменяют.
 */
export default function WorkoutEntryScheme({
    scheme,
    schemeParts,
    librarySchemes,
    programScheme,
    favoriteSchemes = [],
    onAddFavoriteScheme,
    onApplyProgramScheme,
    onRemovePart,
    onRemoveLibraryLink,
    onClear,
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

    const parts = schemeParts ?? [];
    const programPart = findProgramPart(parts);
    const unmapped = unmappedLibrarySchemes({ schemeParts, librarySchemes });

    const canApplyProgram =
        template !== undefined &&
        (!programPart ||
            !partMatches(scheme, programPart, template.blocks));

    function handleRemovePart(part: SchemePart) {
        if (
            !isPartUntouched(scheme, part) &&
            !window.confirm(
                `Убрать схему «${part.name || "без названия"}» из записи? ` +
                    "Правки, которые вы в ней сделали, пропадут."
            )
        ) {
            return;
        }

        onRemovePart(part.id);
    }

    function handleClear() {
        if (
            hasExercises(scheme) &&
            !window.confirm("Убрать всю схему из записи?")
        ) {
            return;
        }

        onClear();
    }

    const programLabel = sourceName
        ? `схему «${sourceName}» из программы`
        : "схему из программы";

    const unusableNote =
        programScheme && !source ? (
            <p className="workout-entry-form__section-lead">
                Выбранную схему программы подставить нельзя: она заполнена
                текстом или в ней нет упражнений.
            </p>
        ) : null;

    // «Добавить схему из избранного»: выбранная схема сразу добавляется в
    // конец, а список остаётся готовым к следующему выбору.
    const favoritePicker =
        onAddFavoriteScheme && favoriteSchemes.length > 0 ? (
            <Select
                id="library-scheme"
                label="Добавить схему из избранного"
                emptyOptionLabel="Выберите схему"
                options={favoriteSchemes.map((item) => ({
                    value: item.id,
                    label: item.name,
                }))}
                value=""
                onChange={(event) => {
                    if (event.target.value) {
                        onAddFavoriteScheme(event.target.value);
                    }
                }}
            />
        ) : null;

    const programButton =
        canApplyProgram && (
            <Button type="button" variant="outline" onClick={onApplyProgramScheme}>
                {
                    programPart
                        ? `Заменить на ${programLabel}`
                        : `Добавить ${programLabel}`
                }
            </Button>
        );

    if (!scheme) {
        return (
            <>
                <p className="workout-entry-form__section-lead">
                    необязательно — что вы сделали на тренировке: упражнения,
                    подходы, повторения, вес и отдых. Схемы можно добавлять
                    друг за другом: схема программы, затем схемы из
                    избранного
                </p>

                {unusableNote}

                {favoritePicker}

                <div className="workout-entry-scheme__actions">
                    {
                        programButton && (
                            <Button type="button" onClick={onApplyProgramScheme}>
                                Добавить {programLabel}
                            </Button>
                        )
                    }

                    <Button
                        type="button"
                        variant="outline"
                        onClick={() =>
                            onChange(createDiaryScheme([createEmptyBlock()]))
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
    const hasPlan = parts.some((part) => isPartUntouched(scheme, part));

    return (
        <div className="workout-entry-scheme">
            <p className="workout-entry-form__section-lead">
                {
                    hasPlan
                        ? "Добавленные схемы подставлены как план. Замените план на то, что получилось на самом деле: если подход не вышел, поставьте 0."
                        : "Укажите, что получилось на самом деле. Если подход не вышел, поставьте 0."
                }
            </p>

            {unusableNote}

            {
                (parts.length > 0 || unmapped.length > 0) && (
                    <ul className="workout-entry-scheme__parts">
                        {
                            parts.map((part) => (
                                <li
                                    key={part.id}
                                    className="workout-entry-scheme__part"
                                >
                                    <span className="workout-entry-scheme__part-info">
                                        <span className="workout-entry-scheme__part-kind">
                                            {PART_KIND_LABEL[part.kind]}
                                        </span>

                                        <span className="workout-entry-scheme__part-name">
                                            {part.name || "Схема"}
                                        </span>
                                    </span>

                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={() => handleRemovePart(part)}
                                    >
                                        Убрать
                                    </Button>
                                </li>
                            ))
                        }

                        {
                            unmapped.map((item) => (
                                <li
                                    key={item.id}
                                    className="workout-entry-scheme__part"
                                >
                                    <span className="workout-entry-scheme__part-info">
                                        <span className="workout-entry-scheme__part-kind">
                                            Запись в истории схемы
                                        </span>

                                        <span className="workout-entry-scheme__part-name">
                                            {item.name || "Схема"}
                                        </span>
                                    </span>

                                    <Button
                                        type="button"
                                        variant="outline"
                                        onClick={() => onRemoveLibraryLink(item.id)}
                                    >
                                        Снять привязку
                                    </Button>
                                </li>
                            ))
                        }
                    </ul>
                )
            }

            {favoritePicker}

            <div className="workout-entry-scheme__actions">
                {programButton}

                <Button type="button" variant="outline" onClick={handleClear}>
                    Убрать всю схему
                </Button>
            </div>

            <SchemeRecordContext.Provider value={true}>
                <BlockListEditor
                    blocks={editable.blocks}
                    onChange={(blocks) => onChange({ ...editable, blocks })}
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
