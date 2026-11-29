import { useMemo, useState } from "react";

import FormSection from "../ui/FormSection/FormSection";
import Input from "../ui/Input/Input";
import Textarea from "../ui/Textarea/Textarea";
import TagBadge from "../ui/TagBadge/TagBadge";
import ActionGroup from "../ui/ActionGroup/ActionGroup";
import Button from "../ui/Button/Button";
import SchemeBuilder from "../SchemeBuilder/SchemeBuilder";
import { AutoSchemeEditor } from "../ProgramStructureEditor/ProgramStructureEditor";
import ComplexSchemeView from "../ComplexSchemeView/ComplexSchemeView";

import "../../styles/components/complex-form.css";

import type { ValidationError } from "../../validation";
import { validateComplex } from "../../validation/complex";
import { getFieldError } from "../../utils/validation.ts";

import { complexTypeFilterOptions } from "../../constants/complexTypes";
import { movementTypeLabels } from "../../constants/movementTypes";
import { useExercises } from "../../context/ExerciseContext";
import type { MovementType } from "../../types/complex";
import type { NewComplex } from "../../types/newComplex";

type ComplexFormProps = {
    initialValue: NewComplex;

    submitLabel: string;

    /** true при редактировании — id уже существующей записи не меняется. */
    isEditing?: boolean;

    onSubmit: (complex: NewComplex) => void;

    onCancel: () => void;

    /**
     * Прежний текст схемы у комплекса, заведённого до структурированной
     * схемы (при редактировании) — подсказка, что собрать из блоков.
     */
    legacySchemeText?: string;
};

/**
 * Форма каталога комплексов — доступна только администратору (см.
 * app/RequireAdmin.tsx и страницы ComplexCreate/ComplexEdit). Схема
 * полей зеркалит app/models_complex.py: Complex/ComplexCreate — если
 * там появится новое поле, здесь тоже нужно завести для него ввод.
 *
 * Комплекс — шаблон тренировочной схемы: показатели результата убраны,
 * раздела «Показатели результата» больше нет.
 */
export default function ComplexForm({
    initialValue,
    submitLabel,
    isEditing = false,
    onSubmit,
    onCancel,
    legacySchemeText,
}: ComplexFormProps) {
    const [errors, setErrors] = useState<ValidationError[]>([]);
    const [complex, setComplex] = useState<NewComplex>(initialValue);

    const { getExerciseById } = useExercises();

    // Типы движения комплекса — типы движения упражнений схемы (в
    // порядке первого появления). Администратор их не выбирает: сервер
    // выводит их сам, здесь они только показываются как подсказка.
    const derivedMovements = useMemo(() => {
        const result: MovementType[] = [];

        const exerciseIds = complex.autoScheme
            ? complex.autoScheme.blocks.flatMap((block) =>
                  block.items.flatMap((item) =>
                      item.kind === "exercise" ? [item.exerciseId] : []
                  )
              )
            : complex.scheme.flatMap((block) =>
                  block.items.map((item) => item.exerciseId)
              );

        for (const exerciseId of exerciseIds) {
            const movementType = getExerciseById(exerciseId)?.movementType;

            if (movementType && !result.includes(movementType)) {
                result.push(movementType);
            }
        }

        return result;
    }, [complex.autoScheme, complex.scheme, getExerciseById]);

    // Переход со старого конструктора на новый (как у программ): схема
    // собирается заново, а старая при сохранении заменяется.
    function switchToAutoScheme() {
        const confirmed = window.confirm(
            "Перейти на новый конструктор схемы?\n\n" +
                "Схему придётся собрать заново: старая останется только до " +
                "сохранения, после него она заменяется новой."
        );

        if (!confirmed) return;

        updateField("autoScheme", {
            id: "complex-scheme",
            name: complex.name,
            mode: "auto",
            blocks: [],
        });
    }

    function updateField<K extends keyof NewComplex>(
        field: K,
        value: NewComplex[K]
    ) {
        setComplex((current) => ({ ...current, [field]: value }));
        setErrors((current) => current.filter((error) => error.field !== field));
    }

    function toggleType(value: MovementType | string) {
        setComplex((current) => {
            const list = current.types as unknown as string[];
            const stringValue = value as unknown as string;

            return {
                ...current,
                types: (list.includes(stringValue)
                    ? list.filter((item) => item !== stringValue)
                    : [...list, stringValue]) as NewComplex["types"],
            };
        });
    }

    function handleSubmit(event: React.FormEvent) {
        event.preventDefault();

        const result = validateComplex(complex, { isEditing });

        if (!result.valid) {
            setErrors(result.errors);
            return;
        }

        setErrors([]);
        onSubmit(complex);
    }

    return (
        <form className="complex-form" onSubmit={handleSubmit}>
            <FormSection title="Основное">
                <Input
                    id="complex-id"
                    label="id (используется в ссылке, менять после создания нельзя)"
                    value={complex.id}
                    onChange={(event) => updateField("id", event.target.value)}
                    placeholder="hannibal-scheme-steel"
                    disabled={isEditing}
                    error={getFieldError(errors, "id")}
                />

                <Input
                    id="complex-name"
                    label="Название"
                    value={complex.name}
                    onChange={(event) => updateField("name", event.target.value)}
                    error={getFieldError(errors, "name")}
                />

                <Textarea
                    id="complex-description"
                    label="Описание"
                    value={complex.description}
                    onChange={(event) =>
                        updateField("description", event.target.value)
                    }
                    rows={4}
                />
            </FormSection>

            <FormSection title="Формат тренировки">
                <div className="complex-form__tag-row">
                    {
                        complexTypeFilterOptions.map((option) => (
                            <TagBadge
                                key={option.value}
                                label={option.label}
                                active={complex.types.includes(option.value)}
                                onClick={() => toggleType(option.value)}
                            />
                        ))
                    }
                </div>
                {
                    getFieldError(errors, "types") && (
                        <small className="complex-form__error">
                            {getFieldError(errors, "types")}
                        </small>
                    )
                }
            </FormSection>

            <FormSection title="Тип движения">
                <p className="complex-form__hint">
                    Определяется автоматически по упражнениям схемы — выбирать его
                    не нужно. По нему комплекс находится в фильтре каталога.
                </p>
                <p className="complex-form__movements">
                    {
                        derivedMovements.length > 0
                            ? derivedMovements
                                .map((movement) => movementTypeLabels[movement])
                                .join(" · ")
                            : "Появится, когда в схему добавят упражнения."
                    }
                </p>
            </FormSection>

            <FormSection title="Схема комплекса">
                {
                    complex.autoScheme ? (
                        <>
                            <AutoSchemeEditor
                                scheme={complex.autoScheme}
                                onChange={(autoScheme) =>
                                    updateField("autoScheme", autoScheme)
                                }
                            />

                            {
                                getFieldError(errors, "scheme") && (
                                    <small className="complex-form__error">
                                        Схема заполнена не полностью — смотрите
                                        список выше.
                                    </small>
                                )
                            }
                        </>
                    ) : (
                        <>
                            {
                                legacySchemeText && (
                                    <p className="complex-form__legacy">
                                        Раньше схема была записана текстом: <em>{legacySchemeText}</em>.
                                        Соберите её заново из блоков и упражнений базы.
                                    </p>
                                )
                            }

                            <p className="complex-form__hint">
                                Это прежний конструктор схем: по такому
                                комплексу нет помощника с таймерами.
                            </p>

                            <Button
                                type="button"
                                variant="outline"
                                onClick={switchToAutoScheme}
                            >
                                Перейти на новый конструктор (с помощником)
                            </Button>

                            <SchemeBuilder
                                value={complex.scheme}
                                onChange={(scheme) => updateField("scheme", scheme)}
                                errors={errors
                                    .filter((error) => error.field === "scheme")
                                    .map((error) => error.message)}
                            />
                        </>
                    )
                }

                <Textarea
                    id="complex-scheme-note"
                    label="Пояснение к схеме (необязательно)"
                    value={complex.schemeNote}
                    onChange={(event) => updateField("schemeNote", event.target.value)}
                    placeholder="Например: отдыхать внутри минуты можно, но время не останавливается."
                    rows={2}
                />

                {
                    !complex.autoScheme &&
                    complex.scheme.some((block) => block.items.length > 0) && (
                        <div className="complex-form__preview">
                            <h4 className="complex-form__preview-title">
                                Так схема будет выглядеть на странице комплекса
                            </h4>

                            <ComplexSchemeView
                                scheme={complex.scheme.filter((block) => block.items.length > 0)}
                                note={complex.schemeNote}
                                linkExercises={false}
                            />
                        </div>
                    )
                }
            </FormSection>

            <FormSection title="Дополнительно">
                <Textarea
                    id="complex-instructions"
                    label="Инструкция по выполнению (необязательно)"
                    value={complex.instructions}
                    onChange={(event) =>
                        updateField("instructions", event.target.value)
                    }
                    rows={3}
                />

                <Textarea
                    id="complex-restrictions"
                    label="Обратить внимание: ограничения, противопоказания (необязательно)"
                    value={complex.restrictions}
                    onChange={(event) =>
                        updateField("restrictions", event.target.value)
                    }
                    rows={3}
                />
            </FormSection>

            <ActionGroup>
                <Button type="submit" variant="primary">
                    {submitLabel}
                </Button>

                <Button type="button" variant="outline" onClick={onCancel}>
                    Отмена
                </Button>
            </ActionGroup>
        </form>
    );
}
