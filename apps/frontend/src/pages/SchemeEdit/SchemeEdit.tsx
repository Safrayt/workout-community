import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import SchemeForm from "../../components/SchemeForm/SchemeForm";

import "../../styles/components/scheme-form.css";

import {
    getLibraryScheme,
    updateLibraryScheme,
    uploadSchemeImage,
} from "../../api/schemes";
import { useAuth } from "../../context/CurrentUserContext";
import type {
    LibraryScheme,
    NewLibraryScheme,
} from "../../types/libraryScheme";

type LoadResult = { id: string; scheme?: LibraryScheme };

export default function SchemeEdit() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { user } = useAuth();

    const [result, setResult] = useState<LoadResult | undefined>(undefined);
    const [isSubmitting, setIsSubmitting] = useState(false);

    useEffect(() => {
        if (!id) return;

        let cancelled = false;

        getLibraryScheme(id)
            .then((scheme) => {
                if (!cancelled) setResult({ id, scheme });
            })
            .catch((error: unknown) => {
                console.error("Не удалось загрузить схему:", error);
                if (!cancelled) setResult({ id });
            });

        return () => {
            cancelled = true;
        };
    }, [id]);

    const isLoading = !id || result?.id !== id;
    const scheme = isLoading ? undefined : result?.scheme;

    if (isLoading) {
        return <p className="scheme-form-page__message">Загрузка…</p>;
    }

    const canEdit =
        scheme !== undefined &&
        user !== null &&
        (user.isAdmin || user.id === scheme.authorId);

    if (!scheme || !canEdit) {
        return (
            <div className="scheme-form-page">
                <p className="scheme-form-page__message">
                    {
                        scheme
                            ? "Изменять схему может только её автор."
                            : "Схема не найдена."
                    }
                </p>
                <Link to={scheme ? `/schemes/${scheme.id}` : "/schemes"}>
                    ← {scheme ? scheme.name : "Ко всем схемам"}
                </Link>
            </div>
        );
    }

    async function handleSubmit(next: NewLibraryScheme) {
        if (!scheme) return;

        setIsSubmitting(true);

        try {
            await updateLibraryScheme(scheme.id, next);
            navigate(`/schemes/${scheme.id}`);
        } catch (error: unknown) {
            console.error("Не удалось сохранить схему:", error);

            window.alert(
                error instanceof Error
                    ? error.message
                    : "Не удалось сохранить схему. Попробуйте ещё раз."
            );
            setIsSubmitting(false);
        }
    }

    return (
        <div className="scheme-form-page">
            <h1 className="scheme-form-page__title">Редактирование схемы</h1>

            <SchemeForm
                initialValue={{
                    name: scheme.name,
                    description: scheme.description ?? "",
                    isPublic: scheme.isPublic,
                    scheme: scheme.scheme,
                }}
                submitLabel="Сохранить"
                isSubmitting={isSubmitting}
                onSubmit={handleSubmit}
                onUploadDescriptionImage={(file) =>
                    uploadSchemeImage(scheme.id, file)
                }
                onCancel={() => navigate(`/schemes/${scheme.id}`)}
            />
        </div>
    );
}
