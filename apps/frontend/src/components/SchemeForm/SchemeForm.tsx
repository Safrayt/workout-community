import { useState } from "react";

import FormSection from "../ui/FormSection/FormSection";
import Input from "../ui/Input/Input";
import MarkdownEditor from "../MarkdownEditor/MarkdownEditor";
import Switch from "../ui/Switch/Switch";
import ActionGroup from "../ui/ActionGroup/ActionGroup";
import Button from "../ui/Button/Button";
import { AutoSchemeEditor } from "../ProgramStructureEditor/ProgramStructureEditor";

import "../../styles/components/scheme-form.css";

import { useAuth } from "../../context/CurrentUserContext";

import type { NewLibraryScheme } from "../../types/libraryScheme";

import {
    MAX_SCHEME_DESCRIPTION_LENGTH,
    MAX_SCHEME_NAME_LENGTH,
} from "../../constants/schemeForm";
import { hasExercises } from "../../utils/diaryScheme";
import { getAutoSchemeProblems } from "../../utils/programAuto";
import { upgradeScheme } from "../../utils/schemeEdit";

type SchemeFormProps = {
    initialValue: NewLibraryScheme;
    submitLabel: string;
    isSubmitting?: boolean;
    onSubmit: (scheme: NewLibraryScheme) => void;
    onCancel: () => void;

    /** Загружает картинку для описания (есть только у уже созданной
     *  схемы: картинки привязаны к ней). */
    onUploadDescriptionImage?: (file: File) => Promise<string>;
};

type FormErrors = {
    name?: string;
    description?: string;
    scheme?: string;
};

/**
 * Форма схемы из раздела «Схемы»: название, описание и тот же
 * конструктор схемы, что у программ и комплексов. Тумблер «Публичная
 * схема» есть только у администратора — все остальные схемы личные
 * (сервер это тоже проверяет, см. routers/schemes.py).
 */
export default function SchemeForm({
    initialValue,
    submitLabel,
    isSubmitting = false,
    onSubmit,
    onCancel,
    onUploadDescriptionImage,
}: SchemeFormProps) {
    const { user } = useAuth();
    const isAdmin = user?.isAdmin === true;

    const [value, setValue] = useState<NewLibraryScheme>(initialValue);
    const [errors, setErrors] = useState<FormErrors>({});

    function update<K extends keyof NewLibraryScheme>(
        field: K,
        next: NewLibraryScheme[K]
    ) {
        setValue((current) => ({ ...current, [field]: next }));
        setErrors((current) => ({ ...current, [field]: undefined }));
    }

    function handleSubmit(event: React.FormEvent) {
        event.preventDefault();

        const next: FormErrors = {};
        const name = value.name.trim();

        if (!name) {
            next.name = "Укажите название схемы";
        } else if (name.length > MAX_SCHEME_NAME_LENGTH) {
            next.name = `Название не длиннее ${MAX_SCHEME_NAME_LENGTH} символов`;
        }

        if (value.description.trim().length > MAX_SCHEME_DESCRIPTION_LENGTH) {
            next.description = `Описание не длиннее ${MAX_SCHEME_DESCRIPTION_LENGTH} символов`;
        }

        const scheme = upgradeScheme({
            ...value.scheme,
            blocks: value.scheme.blocks.filter(
                (block) => block.items.length > 0
            ),
        });

        if (!hasExercises(scheme)) {
            next.scheme = "Добавьте в схему хотя бы одно упражнение";
        } else if (getAutoSchemeProblems(scheme).length > 0) {
            next.scheme =
                "Схема заполнена не полностью — смотрите список над конструктором.";
        }

        setErrors(next);

        if (Object.keys(next).length > 0) {
            return;
        }

        onSubmit({
            ...value,
            name,
            description: value.description.trim(),
            // Не-администратор публичную схему не делает.
            isPublic: isAdmin && value.isPublic,
            scheme: { ...scheme, name },
        });
    }

    return (
        <form className="scheme-form" onSubmit={handleSubmit}>
            <FormSection title="Основное">
                <Input
                    id="scheme-name"
                    label="Название"
                    placeholder="Например, Круговая на турнике"
                    value={value.name}
                    error={errors.name}
                    onChange={(event) => update("name", event.target.value)}
                />

                <MarkdownEditor
                    id="scheme-description"
                    label="Описание (необязательно)"
                    kind="scheme"
                    value={value.description}
                    error={errors.description}
                    onChange={(description) => update("description", description)}
                    onUploadImage={onUploadDescriptionImage}
                    imagesUnavailableHint="Картинки можно добавить после создания схемы — на странице её редактирования."
                    maxLength={MAX_SCHEME_DESCRIPTION_LENGTH}
                    rows={10}
                />

                {
                    isAdmin && (
                        <Switch
                            id="scheme-public"
                            label="Публичная схема"
                            description="Публичные схемы — «официальные» схемы портала: их видят все, в том числе гости, они показываются на странице «Схемы» первыми. Остальные схемы личные: их видят только вошедшие пользователи."
                            checked={value.isPublic}
                            onChange={(checked) => update("isPublic", checked)}
                        />
                    )
                }
            </FormSection>

            <FormSection title="Схема">
                <AutoSchemeEditor
                    scheme={value.scheme}
                    onChange={(scheme) => update("scheme", scheme)}
                    subject="схеме"
                    subjectNominative="Схему"
                />

                {
                    errors.scheme && (
                        <small className="scheme-form__error">
                            {errors.scheme}
                        </small>
                    )
                }
            </FormSection>

            <ActionGroup>
                <Button type="submit" variant="primary" disabled={isSubmitting}>
                    {submitLabel}
                </Button>

                <Button type="button" variant="outline" onClick={onCancel}>
                    Отмена
                </Button>
            </ActionGroup>
        </form>
    );
}
