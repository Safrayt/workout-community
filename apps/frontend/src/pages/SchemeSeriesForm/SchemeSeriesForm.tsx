import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";

import ProgramCoverUpload from "../../components/ProgramCoverUpload/ProgramCoverUpload";
import Button from "../../components/ui/Button/Button";
import Input from "../../components/ui/Input/Input";
import Textarea from "../../components/ui/Textarea/Textarea";
import SeriesSchemePicker from "./SeriesSchemePicker";

import "../../styles/components/scheme-series.css";

import {
    deleteSchemeSeries,
    getSchemeSeries,
    saveSchemeSeries,
    syncSeriesCover,
} from "../../api/schemeSeries";
import { listSchemes } from "../../api/schemes";
import { useAsyncResource } from "../../hooks/useAsyncResource";
import type { LibraryScheme } from "../../types/libraryScheme";
import type { NewSchemeSeries, SchemeSeries } from "../../types/schemeSeries";

const EMPTY_SERIES: NewSchemeSeries = {
    name: "",
    summary: "",
    description: "",
    coverUrl: "",
    label: "",
    level: "",
    duration: "",
    isOrdered: false,
    position: 0,
    schemeIds: [],
};

function toFormValue(series: SchemeSeries): NewSchemeSeries {
    return {
        name: series.name,
        summary: series.summary ?? "",
        description: series.description ?? "",
        coverUrl: series.coverUrl ?? "",
        label: series.label ?? "",
        level: series.level ?? "",
        duration: series.duration ?? "",
        isOrdered: series.isOrdered,
        position: series.position,
        schemeIds: series.schemeIds,
    };
}

/** Все схемы, доступные администратору: свои и чужие. */
async function listAllSchemes(): Promise<LibraryScheme[]> {
    const lists = await Promise.all(
        (["mine", "others"] as const).map((category) =>
            listSchemes({ category, sort: "newest", favoritesOnly: false })
        )
    );

    return lists.flat();
}

type FormProps = {
    existing?: SchemeSeries;
    schemes: LibraryScheme[];
};

function Form({ existing, schemes }: FormProps) {
    const navigate = useNavigate();
    const [value, setValue] = useState<NewSchemeSeries>(
        existing ? toFormValue(existing) : EMPTY_SERIES
    );
    // Если серия создалась, а обложка не загрузилась, повторное
    // сохранение должно менять ту же серию, а не создавать вторую.
    const [savedId, setSavedId] = useState(existing?.id);
    const [isBusy, setIsBusy] = useState(false);
    const [problem, setProblem] = useState("");

    function change(patch: Partial<NewSchemeSeries>) {
        setValue((current) => ({ ...current, ...patch }));
    }

    async function run(action: () => Promise<void>) {
        setIsBusy(true);
        setProblem("");

        try {
            await action();
        } catch (error: unknown) {
            console.error("Не удалось сохранить серию:", error);
            setProblem(
                error instanceof Error ? error.message : "Что-то пошло не так."
            );
            setIsBusy(false);
        }
    }

    function handleSubmit(event: FormEvent) {
        event.preventDefault();

        void run(async () => {
            const saved = await saveSchemeSeries(value, savedId);

            setSavedId(saved.id);
            await syncSeriesCover(
                saved.id,
                value.coverUrl,
                Boolean(saved.coverUrl)
            );
            navigate(`/schemes/series/${saved.id}`);
        });
    }

    function handleDelete() {
        if (!savedId || !window.confirm("Удалить серию? Сами схемы останутся.")) {
            return;
        }

        void run(async () => {
            await deleteSchemeSeries(savedId);
            navigate("/schemes");
        });
    }

    return (
        <form className="series-form" onSubmit={handleSubmit}>
            <h1>{existing ? "Редактирование серии" : "Новая серия"}</h1>

            <Input
                id="series-name"
                label="Название"
                value={value.name}
                maxLength={80}
                required
                onChange={(event) => change({ name: event.target.value })}
            />
            <Input
                id="series-summary"
                label="Краткое описание (на карточке)"
                value={value.summary}
                maxLength={200}
                onChange={(event) => change({ summary: event.target.value })}
            />
            <Textarea
                id="series-description"
                label="Описание стиля и принцип подбора (на странице серии)"
                value={value.description}
                onChange={(event) => change({ description: event.target.value })}
            />

            <div>
                <p className="series-form__label">Обложка</p>
                <ProgramCoverUpload
                    coverUrl={value.coverUrl}
                    alt="Обложка серии"
                    formatHint="квадратный, 1:1"
                    onChange={(coverUrl) => change({ coverUrl })}
                />
            </div>

            <div className="series-form__row">
                <Input
                    id="series-label"
                    label="Подпись на карточке"
                    placeholder="Интенсивно"
                    value={value.label}
                    maxLength={40}
                    onChange={(event) => change({ label: event.target.value })}
                />
                <Input
                    id="series-level"
                    label="Уровень сложности"
                    placeholder="Средний"
                    value={value.level}
                    maxLength={40}
                    onChange={(event) => change({ level: event.target.value })}
                />
                <Input
                    id="series-duration"
                    label="Длительность"
                    placeholder="30–40 минут"
                    value={value.duration}
                    maxLength={40}
                    onChange={(event) => change({ duration: event.target.value })}
                />
                <Input
                    id="series-position"
                    label="Место в списке (меньше — раньше)"
                    type="number"
                    min={0}
                    max={9999}
                    value={value.position}
                    onChange={(event) =>
                        change({ position: Math.trunc(Number(event.target.value)) })
                    }
                />
            </div>

            <label className="series-form__check">
                <input
                    type="checkbox"
                    checked={value.isOrdered}
                    onChange={(event) =>
                        change({ isOrdered: event.target.checked })
                    }
                />
                Порядок прохождения важен (схемы будут пронумерованы)
            </label>

            <SeriesSchemePicker
                schemes={schemes}
                selectedIds={value.schemeIds}
                onChange={(schemeIds) => change({ schemeIds })}
            />

            {problem && <p className="series-form__problem" role="alert">{problem}</p>}

            <div className="series-form__actions">
                <Button type="submit" disabled={isBusy}>
                    {isBusy ? "Сохранение…" : "Сохранить"}
                </Button>
                <Button
                    type="button"
                    variant="secondary"
                    onClick={() => navigate(-1)}
                >
                    Отмена
                </Button>
                {
                    savedId && (
                        <Button
                            type="button"
                            variant="danger"
                            disabled={isBusy}
                            onClick={handleDelete}
                        >
                            Удалить серию
                        </Button>
                    )
                }
            </div>
        </form>
    );
}

/** Создание (/schemes/series/create) и правка серии — только администратору. */
export default function SchemeSeriesForm() {
    const { id } = useParams();
    const { data, error, isLoading } = useAsyncResource(
        `series-form/${id ?? "new"}`,
        async () => {
            const [existing, schemes] = await Promise.all([
                id ? getSchemeSeries(id) : undefined,
                listAllSchemes(),
            ]);

            return { existing, schemes };
        }
    );

    if (isLoading) {
        return <p role="status">Загрузка…</p>;
    }

    if (error || !data) {
        return <p role="alert">Не удалось загрузить данные серии.</p>;
    }

    return <Form key={id ?? "new"} {...data} />;
}
