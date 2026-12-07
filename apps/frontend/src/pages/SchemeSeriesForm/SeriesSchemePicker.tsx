import { useState } from "react";

import Button from "../../components/ui/Button/Button";
import Input from "../../components/ui/Input/Input";

import type { LibraryScheme } from "../../types/libraryScheme";

type SeriesSchemePickerProps = {
    schemes: LibraryScheme[];
    selectedIds: string[];
    onChange: (ids: string[]) => void;
};

function title(scheme: LibraryScheme) {
    return scheme.isPublic
        ? scheme.name
        : `${scheme.name} (личная — гостям не видна)`;
}

/** Состав серии: выбранные схемы по порядку и поиск по остальным. */
export default function SeriesSchemePicker({
    schemes,
    selectedIds,
    onChange,
}: SeriesSchemePickerProps) {
    const [query, setQuery] = useState("");
    const byId = new Map(schemes.map((scheme) => [scheme.id, scheme]));
    const needle = query.trim().toLowerCase();
    const available = schemes.filter(
        (scheme) =>
            !selectedIds.includes(scheme.id) &&
            scheme.name.toLowerCase().includes(needle)
    );

    function move(index: number, step: -1 | 1) {
        const next = [...selectedIds];

        [next[index], next[index + step]] = [next[index + step], next[index]];
        onChange(next);
    }

    return (
        <fieldset className="series-picker">
            <legend>Схемы серии: {selectedIds.length}</legend>

            <ol className="series-picker__selected">
                {
                    selectedIds.map((id, index) => {
                        const scheme = byId.get(id);
                        const name = scheme?.name ?? `Схема ${id}`;

                        return (
                            <li key={id}>
                                <span>{scheme ? title(scheme) : name}</span>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    aria-label={`Выше: ${name}`}
                                    disabled={index === 0}
                                    onClick={() => move(index, -1)}
                                >
                                    ↑
                                </Button>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    aria-label={`Ниже: ${name}`}
                                    disabled={index === selectedIds.length - 1}
                                    onClick={() => move(index, 1)}
                                >
                                    ↓
                                </Button>
                                <Button
                                    type="button"
                                    variant="secondary"
                                    aria-label={`Убрать: ${name}`}
                                    onClick={() =>
                                        onChange(selectedIds.filter((item) => item !== id))
                                    }
                                >
                                    ×
                                </Button>
                            </li>
                        );
                    })
                }
            </ol>

            <Input
                id="series-scheme-search"
                label="Добавить схему"
                type="search"
                placeholder="Поиск по названию"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                // Enter в поиске не должен сохранять всю форму.
                onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
            />

            <ul className="series-picker__available">
                {
                    available.map((scheme) => (
                        <li key={scheme.id}>
                            <button
                                type="button"
                                onClick={() => onChange([...selectedIds, scheme.id])}
                            >
                                + {title(scheme)}
                            </button>
                        </li>
                    ))
                }
            </ul>
        </fieldset>
    );
}
