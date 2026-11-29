import { useMemo, useState } from "react";
import { Link } from "react-router-dom";

import Button from "../ui/Button/Button";
import Input from "../ui/Input/Input";

import DiaryEntryPicker from "../DiaryEntryPicker/DiaryEntryPicker";
import WorkoutEntryExercisesField from "../WorkoutEntryExercisesField/WorkoutEntryExercisesField";

import "../../styles/components/complex-completion-form.css";

import type { Complex } from "../../types/complex";
import type { WorkoutEntry } from "../../types/workoutEntry";
import type { NewComplexCompletion } from "../../types/newComplexCompletion";
import type {
    NewPerformedExercise,
    PerformedExercise,
} from "../../types/performedExercise";

import { formatDate } from "../../utils/formatDate";
import { getTodayDateString } from "../../utils/today";
import { buildPerformedFromScheme } from "../../utils/performedExercises";
import { updateWorkoutEntryExercises } from "../../api/diary";
import { useExercises } from "../../context/ExerciseContext";

type ComplexCompletionFormProps = {

    complexDef: Complex;

    /** Записи дневника текущего пользователя — для шага выбора подтверждения. */
    diaryEntries: WorkoutEntry[];

    /** Начальные значения — для редактирования существующего выполнения. */
    initialValue?: Partial<NewComplexCompletion>;

    /**
     * Выполненные упражнения, уже вписанные в привязанную запись, —
     * для редактирования существующего выполнения.
     */
    initialExercises?: PerformedExercise[];

    submitLabel?: string;

    onSubmit: (data: NewComplexCompletion) => Promise<void> | void;

    onCancel: () => void;

};

/**
 * Форма «Отметить выполнение» / «Редактировать выполнение».
 *
 * Если у комплекса есть структурированная схема (autoScheme), шаг
 * результата устроен как раздел «Схема тренировки» в записи дневника:
 * схема подставляется в редактор упражнений, пользователь вписывает
 * фактические подходы. На подтверждении подходы сохраняются в
 * привязанную запись дневника — так выполнения комплексов попадают в
 * «Мои упражнения». Метрики результата (время, повторения) для
 * рейтинга вводятся как раньше.
 */
export default function ComplexCompletionForm({
    complexDef,
    diaryEntries,
    initialValue,
    initialExercises,
    submitLabel = "Подтвердить выполнение",
    onSubmit,
    onCancel,
}: ComplexCompletionFormProps) {
    const [completedDate, setCompletedDate] = useState(
        initialValue?.completedDate ?? getTodayDateString()
    );
    const [diaryEntryId, setDiaryEntryId] = useState<string | undefined>(
        initialValue?.diaryEntryId
    );

    // Выполненные упражнения: при создании — из схемы комплекса
    // (считаем, что всё выполнено по плану, числа правятся ниже);
    // при редактировании — то, что уже вписано в запись.
    const { getExerciseById } = useExercises();

    const [exercises, setExercises] = useState<NewPerformedExercise[]>(() => {
        const base: PerformedExercise[] = initialExercises
            ? initialExercises
            : complexDef.autoScheme
                ? buildPerformedFromScheme(
                      complexDef.autoScheme,
                      (exerciseId) => getExerciseById(exerciseId)?.name
                  )
                : [];

        // Редактор строк (WorkoutEntryExercisesField) работает с
        // NewPerformedExercise — той же формой плюс служебный key.
        return base.map((exercise) => ({
            key: crypto.randomUUID(),
            ...exercise,
        }));
    });

    const [step, setStep] = useState<"result" | "diary" | "confirm">("result");
    const [error, setError] = useState<string | undefined>(undefined);
    const [isSubmitting, setIsSubmitting] = useState(false);

    const hasScheme = complexDef.autoScheme !== undefined;

    // Комплекс должен быть привязан к конкретной тренировке — поэтому
    // на выбор доступны только записи дневника той же даты, что и дата
    // выполнения. Если дата меняется и ранее выбранная запись ей больше
    // не соответствует, выбор сбрасывается.
    const entriesForDate = useMemo(
        () => diaryEntries.filter((entry) => entry.date === completedDate),
        [diaryEntries, completedDate]
    );

    function handleDateChange(newDate: string) {
        setCompletedDate(newDate);

        const stillValid = diaryEntries.some(
            (entry) => entry.id === diaryEntryId && entry.date === newDate
        );

        if (!stillValid) {
            setDiaryEntryId(undefined);
        }
    }

    function collectData(): NewComplexCompletion {
        return {
            complexId: complexDef.id,
            diaryEntryId,
            completedDate,
        };
    }

    function handleNextFromResult() {
        setError(undefined);
        setStep("diary");
    }

    async function handleConfirm() {
        if (!diaryEntryId) {
            setError(
                "Нужно выбрать запись дневника — комплекс не может быть подтверждён без неё."
            );
            setStep("diary");
            return;
        }

        setIsSubmitting(true);
        setError(undefined);

        try {
            // Сначала выполнение — потом подходы в запись: если запись
            // не обновится, выполнение всё равно останется валидным.
            await onSubmit(collectData());

            // Вписанные подходы сохраняем в привязанную запись: без
            // этого статистика «Моих упражнений» их не увидит. Для
            // комплексов без структурированной схемы список пуст —
            // ничего не меняем.
            if (hasScheme && exercises.length > 0) {
                // Ключи — служебные, в запись они не идут.
                const performed: PerformedExercise[] = exercises.map(
                    ({ key, ...exercise }) => exercise
                );

                await updateWorkoutEntryExercises(diaryEntryId, performed);
            }
        } catch (submitError: unknown) {
            console.error("Не удалось сохранить выполнение комплекса:", submitError);
            setError("Не удалось сохранить выполнение. Попробуйте ещё раз.");
        } finally {
            setIsSubmitting(false);
        }
    }

    const selectedDiaryEntry = diaryEntries.find((entry) => entry.id === diaryEntryId);

    return (
        <div className="complex-completion-form">
            {
                step === "result" && (
                    <>
                        <h3 className="complex-completion-form__title">{complexDef.name}</h3>

                        {
                            // Схема комплекса — как раздел «Схема
                            // тренировки» в записи дневника: подставили
                            // план, человек вписывает фактические числа.
                            hasScheme && (
                                <>
                                    <p className="complex-completion-form__hint">
                                        Схема подставлена ниже: отметьте,
                                        сколько получилось по каждому
                                        упражнению. По этим данным считается
                                        статистика ваших упражнений.
                                    </p>

                                    <WorkoutEntryExercisesField
                                        value={exercises}
                                        onChange={setExercises}
                                    />
                                </>
                            )
                        }

                        <Input
                            id="completion-date"
                            label="Дата выполнения"
                            type="date"
                            max={getTodayDateString()}
                            value={completedDate}
                            onChange={(event) => handleDateChange(event.target.value)}
                        />

                        {
                            error && (
                                <p className="complex-completion-form__error">{error}</p>
                            )
                        }

                        <div className="complex-completion-form__actions">
                            <Button type="button" variant="outline" onClick={onCancel}>
                                Отмена
                            </Button>

                            <Button type="button" onClick={handleNextFromResult}>
                                Далее
                            </Button>
                        </div>
                    </>
                )
            }

            {
                step === "diary" && (
                    <>
                        <h3 className="complex-completion-form__title">
                            Запись дневника
                        </h3>

                        <p className="complex-completion-form__hint">
                            Комплекс подтверждается записью дневника за{" "}
                            {formatDate(completedDate)}. Если нужна другая дата,{" "}
                            <button
                                type="button"
                                className="complex-completion-form__link-button"
                                onClick={() => setStep("result")}
                            >
                                измени её
                            </button>
                            .
                        </p>

                        {
                            entriesForDate.length === 0 ? (
                                <div className="complex-completion-form__no-entries">
                                    <p>
                                        На {formatDate(completedDate)} нет ни одной записи
                                        дневника.
                                    </p>
                                    <p>
                                        Комплекс можно отметить только вместе с записью
                                        тренировки в дневнике — сначала добавь её, а потом
                                        вернись сюда.
                                    </p>
                                    <Link
                                        to="/diary/create/workout"
                                        className="complex-completion-form__add-entry-link"
                                    >
                                        + Добавить запись дневника
                                    </Link>
                                </div>
                            ) : (
                                <DiaryEntryPicker
                                    entries={entriesForDate}
                                    selectedEntryId={diaryEntryId}
                                    onSelect={setDiaryEntryId}
                                />
                            )
                        }

                        {
                            error && (
                                <p className="complex-completion-form__error">{error}</p>
                            )
                        }

                        <div className="complex-completion-form__actions">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setStep("result")}
                            >
                                Назад
                            </Button>

                            <Button
                                type="button"
                                onClick={() => {
                                    setError(undefined);
                                    setStep("confirm");
                                }}
                                disabled={!diaryEntryId}
                            >
                                Далее
                            </Button>
                        </div>
                    </>
                )
            }

            {
                step === "confirm" && (
                    <>
                        <h3 className="complex-completion-form__title">Результат</h3>

                        <div className="complex-completion-form__summary">
                            <p className="complex-completion-form__summary-name">
                                {complexDef.name}
                            </p>

                            {
                                selectedDiaryEntry && (
                                    <p className="complex-completion-form__summary-diary">
                                        Запись дневника: {formatDate(selectedDiaryEntry.date)} ·{" "}
                                        {selectedDiaryEntry.title}
                                    </p>
                                )
                            }
                        </div>

                        {
                            error && (
                                <p className="complex-completion-form__error">{error}</p>
                            )
                        }

                        <div className="complex-completion-form__actions">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => setStep("diary")}
                                disabled={isSubmitting}
                            >
                                Назад
                            </Button>

                            <Button
                                type="button"
                                onClick={handleConfirm}
                                disabled={isSubmitting || !diaryEntryId}
                            >
                                {submitLabel}
                            </Button>
                        </div>
                    </>
                )
            }
        </div>
    );
}
