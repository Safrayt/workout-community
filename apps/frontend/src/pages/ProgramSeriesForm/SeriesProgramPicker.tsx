import { useState } from "react";

import Button from "../../components/ui/Button/Button";
import Input from "../../components/ui/Input/Input";

import type { Program } from "../../types/program";

type SeriesProgramPickerProps = {
    programs: Program[];
    selectedIds: string[];
    onChange: (ids: string[]) => void;
};

function title(program: Program) {
    return program.isPublished
        ? `${program.title} — ${program.authorNickname}`
        : `${program.title} — ${program.authorNickname} (черновик — другим не виден)`;
}

/**
 * Состав серии: выбранные программы по порядку (порядок меняется
 * кнопками «выше»/«ниже») и поиск по остальным.
 */
export default function SeriesProgramPicker({
    programs,
    selectedIds,
    onChange,
}: SeriesProgramPickerProps) {
    const [query, setQuery] = useState("");
    const byId = new Map(programs.map((program) => [program.id, program]));
    const needle = query.trim().toLowerCase();
    const available = programs.filter(
        (program) =>
            !selectedIds.includes(program.id) &&
            `${program.title} ${program.authorNickname}`
                .toLowerCase()
                .includes(needle)
    );

    function move(index: number, step: -1 | 1) {
        const next = [...selectedIds];

        [next[index], next[index + step]] = [next[index + step], next[index]];
        onChange(next);
    }

    return (
        <fieldset className="series-picker">
            <legend>Программы серии: {selectedIds.length}</legend>

            <ol className="series-picker__selected">
                {
                    selectedIds.map((id, index) => {
                        const program = byId.get(id);
                        const name = program?.title ?? `Программа ${id}`;

                        return (
                            <li key={id}>
                                <span>{program ? title(program) : name}</span>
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
                id="series-program-search"
                label="Добавить программу"
                type="search"
                placeholder="Поиск по названию или автору"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                // Enter в поиске не должен сохранять всю форму.
                onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
            />

            <ul className="series-picker__available">
                {
                    available.map((program) => (
                        <li key={program.id}>
                            <button
                                type="button"
                                onClick={() => onChange([...selectedIds, program.id])}
                            >
                                + {title(program)}
                            </button>
                        </li>
                    ))
                }
            </ul>
        </fieldset>
    );
}
