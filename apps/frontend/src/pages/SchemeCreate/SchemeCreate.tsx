import { useState } from "react";
import { useNavigate } from "react-router-dom";

import SchemeForm from "../../components/SchemeForm/SchemeForm";

import "../../styles/components/scheme-form.css";

import { createLibraryScheme } from "../../api/schemes";
import { EMPTY_NEW_LIBRARY_SCHEME } from "../../constants/schemeForm";
import type { NewLibraryScheme } from "../../types/libraryScheme";

export default function SchemeCreate() {
    const navigate = useNavigate();
    const [isSubmitting, setIsSubmitting] = useState(false);

    async function handleSubmit(scheme: NewLibraryScheme) {
        setIsSubmitting(true);

        try {
            const created = await createLibraryScheme(scheme);
            navigate(`/schemes/${created.id}`);
        } catch (error: unknown) {
            console.error("Не удалось создать схему:", error);

            window.alert(
                error instanceof Error
                    ? error.message
                    : "Не удалось создать схему. Попробуйте ещё раз."
            );
            setIsSubmitting(false);
        }
    }

    return (
        <div className="scheme-form-page">
            <h1 className="scheme-form-page__title">Новая схема</h1>

            <SchemeForm
                initialValue={EMPTY_NEW_LIBRARY_SCHEME}
                submitLabel="Создать"
                isSubmitting={isSubmitting}
                onSubmit={handleSubmit}
                onCancel={() => navigate("/schemes")}
            />
        </div>
    );
}
