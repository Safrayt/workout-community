import { useEffect, useId, useMemo, useRef, useState } from "react";

import Button from "../ui/Button/Button";
import SchemeBlockExercises from "../SchemeBlockExercises/SchemeBlockExercises";
import ProgramSchemeContent from "../ProgramSchemeContent/ProgramSchemeContent";

// Кнопки и поля — те же, что в конструкторе упражнений.
import "../../styles/components/scheme-block-exercises.css";
import "../../styles/components/program-structure-editor.css";

import { generateLocalId } from "../../api/mappers/program";
import type {
    ProgramBlock,
    ProgramScheme,
    ProgramSection,
    ProgramStructure,
} from "../../types/program";
import { getAutoSchemeProblems } from "../../utils/programAuto";
import {
    convertFreeScheme,
    flattenLegacyBlock,
    isLegacyBlock,
    upgradeScheme,
} from "../../utils/schemeEdit";
import { pluralizeRu } from "../../utils/pluralize";

// =====================================================================
// Общие мелкие помощники для "добавить / удалить / переставить
// местами" внутри массива — используются на всех трёх уровнях
// вложенности (разделы, схемы, блоки).
// Явные кнопки "вверх/вниз" вместо drag-and-drop — в проекте нигде
// больше нет перетаскивания (см. ComplexForm.tsx),
// так что это осознанный выбор в пользу единообразия, а не упрощение
// от нехватки времени.
// =====================================================================

function moveItem<T>(items: T[], index: number, direction: -1 | 1): T[] {
    const targetIndex = index + direction;

    if (targetIndex < 0 || targetIndex >= items.length) {
        return items;
    }

    const next = [...items];
    [next[index], next[targetIndex]] = [next[targetIndex], next[index]];

    return next;
}

/** Стрелки и удаление — как в заголовке упражнения в конструкторе. */
function ItemActions({
    index,
    count,
    what,
    onMove,
    onRemove,
}: {
    index: number;
    count: number;

    /** «схему», «комплекс», «раздел» — для подписей кнопок. */
    what: string;
    onMove: (direction: -1 | 1) => void;
    onRemove: () => void;
}) {
    return (
        <>
            <button
                type="button"
                className="scheme-block__button"
                disabled={index === 0}
                onClick={() => onMove(-1)}
                aria-label={`Переместить ${what} выше`}
            >
                ↑
            </button>

            <button
                type="button"
                className="scheme-block__button"
                disabled={index === count - 1}
                onClick={() => onMove(1)}
                aria-label={`Переместить ${what} ниже`}
            >
                ↓
            </button>

            <button
                type="button"
                className="scheme-block__button scheme-block__button--danger"
                onClick={onRemove}
                aria-label={`Удалить ${what}`}
                title={`Удалить ${what}`}
            >
                ✕
            </button>
        </>
    );
}

/** Крестик маленький, а удаляется много — непустое сначала переспрашиваем. */
function confirmRemoval(isEmpty: boolean, question: string): boolean {
    return isEmpty || window.confirm(question);
}

/** Поле конструктора с подписью. */
function TextField({
    label,
    value,
    placeholder,
    multiline = false,
    autoFocus = false,
    onChange,
}: {
    label: string;
    value: string;
    placeholder?: string;
    multiline?: boolean;
    autoFocus?: boolean;
    onChange: (value: string) => void;
}) {
    const id = useId();
    const props = {
        id,
        value,
        placeholder,
        autoFocus,
        onChange: (
            event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
        ) => onChange(event.target.value),
    };

    return (
        <div className="scheme-block__field">
            <label className="scheme-block__label" htmlFor={id}>
                {label}
            </label>

            {
                multiline ? (
                    <textarea
                        {...props}
                        rows={2}
                        className="scheme-block__input program-structure-editor__textarea"
                    />
                ) : (
                    <input {...props} type="text" className="scheme-block__input" />
                )
            }
        </div>
    );
}

/** Необязательные поля, пока пустые, — ссылки «+ …», чтобы не занимать
 *  место; как «+ Примечание» у упражнения. */
function OptionalFields({
    fields,
}: {
    fields: {
        label: string;
        value: string | undefined;
        placeholder?: string;
        multiline?: boolean;
        onChange: (value: string) => void;
    }[];
}) {
    // Открытое поле не пропадает, пока его стирают.
    const [opened, setOpened] = useState<Record<string, "link" | "typed">>({});
    const isShown = (field: (typeof fields)[number]) =>
        Boolean(field.value) || field.label in opened;
    const hidden = fields.filter((field) => !isShown(field));

    return (
        <>
            {
                fields.filter(isShown).map((field) => (
                    <TextField
                        key={field.label}
                        label={field.label}
                        value={field.value ?? ""}
                        placeholder={field.placeholder}
                        multiline={field.multiline}
                        autoFocus={opened[field.label] === "link"}
                        onChange={(value) => {
                            setOpened((current) => ({
                                ...current,
                                [field.label]: current[field.label] ?? "typed",
                            }));
                            field.onChange(value);
                        }}
                    />
                ))
            }

            {
                hidden.length > 0 && (
                    <div className="scheme-block__links">
                        {
                            hidden.map((field) => (
                                <button
                                    key={field.label}
                                    type="button"
                                    className="scheme-block__link"
                                    onClick={() =>
                                        setOpened((current) => ({
                                            ...current,
                                            [field.label]: "link",
                                        }))
                                    }
                                >
                                    + {field.label}
                                </button>
                            ))
                        }
                    </div>
                )
            }
        </>
    );
}

function AddButton({
    children,
    onClick,
}: {
    children: React.ReactNode;
    onClick: () => void;
}) {
    return (
        <button
            type="button"
            className="scheme-block__button scheme-block__button--add"
            onClick={onClick}
        >
            + {children}
        </button>
    );
}

function SchemeProblems({
    problems,
    intro,
    footer,
    ready,
}: {
    problems: string[];
    intro: string;
    footer: string;
    ready: string;
}) {
    if (problems.length === 0) {
        return <p className="program-structure-editor__ready">{ready}</p>;
    }

    return (
        <div className="program-structure-editor__problems">
            <p>{intro}</p>

            <ul>
                {
                    problems.map((problem) => (
                        <li key={problem}>{problem}</li>
                    ))
                }
            </ul>

            <p>{footer}</p>
        </div>
    );
}

// =====================================================================
// Блок (п.12-17) — в интерфейсе называется "Комплекс" (более
// привычное тренирующимся слово для той же сущности; название полей
// в коде и на бэкенде не меняем). Название обязательно, всё
// остальное свободный текст автора. Комплексы не сворачиваются — их
// и так не бывает много внутри одной схемы, в отличие от разделов и
// схем самой программы.
// =====================================================================

/** Упражнения комплекса автоматической схемы. */
function AutoBlockExercises({
    block,
    isLastBlock,
    onChange,
    onFlatten,
}: {
    block: ProgramBlock;
    isLastBlock: boolean;
    onChange: (block: ProgramBlock) => void;
    onFlatten: () => void;
}) {
    // Старый блок, который нельзя перевести в строки подходов без
    // изменения тренировки: решение — за автором.
    if (isLegacyBlock(block)) {
        return (
            <div className="program-structure-editor__problems">
                <p>
                    Этот комплекс настроен по старым правилам: в нём только
                    часть упражнений круга делается за один EMOM-интервал.
                    В новом конструкторе так нельзя. Пока вы ничего не
                    меняете, комплекс работает как раньше.
                </p>

                <p>
                    Чтобы изменить упражнения, переведите комплекс в новый
                    формат: все EMOM-упражнения в нём будут идти по очереди,
                    каждое в своём интервале.
                </p>

                <Button type="button" variant="outline" onClick={onFlatten}>
                    Перевести в новый формат
                </Button>
            </div>
        );
    }

    return (
        <SchemeBlockExercises
            block={block}
            isLastBlock={isLastBlock}
            onChange={onChange}
        />
    );
}

function BlockEditor({
    block,
    index,
    count,
    isLastBlock,
    onChange,
    onFlatten,
    onMove,
    onRemove,
}: {
    block: ProgramBlock;
    index: number;
    count: number;
    isLastBlock: boolean;
    onChange: (block: ProgramBlock) => void;
    onFlatten: () => void;
    onMove: (direction: -1 | 1) => void;
    onRemove: () => void;
}) {
    return (
        <div className="program-structure-editor__block">
            <div className="program-structure-editor__header">
                <span className="program-structure-editor__block-title">
                    Комплекс {index + 1}
                </span>

                <div className="program-structure-editor__actions">
                    <ItemActions
                        index={index}
                        count={count}
                        what="комплекс"
                        onMove={onMove}
                        onRemove={onRemove}
                    />
                </div>
            </div>

            <TextField
                label="Название комплекса"
                value={block.title}
                onChange={(title) => onChange({ ...block, title })}
                placeholder="Например: Разминка, Финишер, Турник…"
            />

            <AutoBlockExercises
                block={block}
                isLastBlock={isLastBlock}
                onChange={onChange}
                onFlatten={onFlatten}
            />

            <OptionalFields
                fields={[
                    {
                        label: "Примечание к комплексу",
                        value: block.note,
                        multiline: true,
                        onChange: (note) => onChange({ ...block, note }),
                    },
                ]}
            />
        </div>
    );
}

export function BlockListEditor({
    blocks,
    onChange,
}: {
    blocks: ProgramBlock[];
    onChange: (blocks: ProgramBlock[]) => void;
}) {
    function updateBlock(index: number, block: ProgramBlock) {
        onChange(blocks.map((item, i) => (i === index ? block : item)));
    }

    function removeBlock(index: number) {
        if (
            !confirmRemoval(
                blocks[index].items.length === 0,
                "Удалить комплекс вместе с упражнениями?"
            )
        ) {
            return;
        }

        onChange(blocks.filter((_, i) => i !== index));
    }

    function moveBlock(index: number, direction: -1 | 1) {
        onChange(moveItem(blocks, index, direction));
    }

    function addBlock() {
        onChange([
            ...blocks,
            {
                id: generateLocalId("block"),
                title: "",
                items: [],
            },
        ]);
    }

    // Пустые комплексы в конце не в счёт: паузы после последнего
    // упражнения тренировки нет.
    const lastFilled = blocks.reduce(
        (last, block, index) => (block.items.length > 0 ? index : last),
        -1
    );

    return (
        <div className="program-structure-editor__blocks">
            {
                blocks.map((block, index) => (
                    <BlockEditor
                        key={block.id}
                        block={block}
                        index={index}
                        count={blocks.length}
                        isLastBlock={index >= lastFilled}
                        onChange={(updated) => updateBlock(index, updated)}
                        onFlatten={() =>
                            onChange(
                                flattenLegacyBlock(
                                    { id: "", name: "", blocks },
                                    index
                                ).blocks
                            )
                        }
                        onMove={(direction) => moveBlock(index, direction)}
                        onRemove={() => removeBlock(index)}
                    />
                ))
            }

            <AddButton onClick={addBlock}>Добавить комплекс</AddButton>
        </div>
    );
}

// =====================================================================
// Схема (п.11) — одна тренировочная последовательность из одного или
// нескольких блоков. Своё собственное состояние "свёрнута/развёрнута"
// живёт в SchemeItem, а не в SchemeEditor — так тело схемы можно не
// рендерить вовсе, пока она свёрнута.
// =====================================================================

/**
 * Схема в том виде, в котором с ней работает конструктор: старые блоки
 * переведены в строки подходов, тренировка при этом та же. Заполненная
 * схема в сохранённых данных не меняется, пока автор ничего не правит.
 * Незаполненную переводим сразу: иначе список недостающего говорил бы о
 * полях, которых в конструкторе уже нет.
 */
function useEditableScheme(
    scheme: ProgramScheme,
    onChange: (scheme: ProgramScheme) => void
) {
    const isAuto = scheme.mode === "auto";
    const editable = useMemo(
        () => (isAuto ? upgradeScheme(scheme) : scheme),
        [isAuto, scheme]
    );
    const mustSave =
        editable !== scheme && getAutoSchemeProblems(scheme).length > 0;

    useEffect(() => {
        if (mustSave) {
            onChange(editable);
        }
    });

    return { editable, problems: getAutoSchemeProblems(editable) };
}

/**
 * Свободная схема — из прежней версии сайта. Редактировать её текстом
 * больше нельзя: она показывается и сохраняется как есть, пока автор не
 * решит заполнить её в конструкторе.
 */
function FreeScheme({
    scheme,
    onConvert,
}: {
    scheme: ProgramScheme;
    onConvert: () => void;
}) {
    return (
        <>
            <div className="program-structure-editor__problems">
                <p>
                    Эта схема заполнена по-старому, текстом. Пока вы её не
                    переделаете, она показывается и работает как раньше.
                    Чтобы изменить схему, заполните её в конструкторе:
                    упражнения и тексты перенесутся, а подходы, повторения и
                    отдых нужно будет указать числами.
                </p>
            </div>

            <div>
                <Button type="button" variant="primary" onClick={onConvert}>
                    Заполнить в конструкторе
                </Button>
            </div>

            <div className="program-structure-editor__preview">
                <ProgramSchemeContent scheme={scheme} showMuscles={false} />
            </div>
        </>
    );
}

function SchemeEditor({
    scheme,
    original,
    onRestore,
    onChange,
}: {
    scheme: ProgramScheme;

    /** Прежняя свободная схема, пока её переделывают. */
    original?: ProgramScheme;
    onRestore: () => void;
    onChange: (scheme: ProgramScheme) => void;
}) {
    const { editable, problems } = useEditableScheme(scheme, onChange);

    return (
        <div className="program-structure-editor__scheme">
            {
                original && (
                    <>
                        <details className="program-structure-editor__original">
                            <summary>Как схема выглядела раньше</summary>

                            <div className="program-structure-editor__preview">
                                <ProgramSchemeContent
                                    scheme={original}
                                    showMuscles={false}
                                />
                            </div>
                        </details>

                        <button
                            type="button"
                            className="scheme-block__link program-structure-editor__restore"
                            onClick={onRestore}
                        >
                            Отменить переделку и вернуть прежнюю схему
                        </button>
                    </>
                )
            }

            <TextField
                label="Название схемы"
                value={scheme.name}
                onChange={(name) => onChange({ ...scheme, name })}
                placeholder="Например: Тренировка A"
            />

            <OptionalFields
                fields={[
                    {
                        label: "Описание схемы",
                        value: scheme.description,
                        multiline: true,
                        onChange: (description) =>
                            onChange({ ...scheme, description }),
                    },
                ]}
            />

            <SchemeProblems
                problems={problems}
                intro="Чтобы по схеме можно было проходить тренировку с таймерами, заполните:"
                footer="Версию с незаполненной схемой опубликовать нельзя."
                ready="Схема заполнена полностью — по ней можно проходить тренировку с таймерами."
            />

            <BlockListEditor
                blocks={editable.blocks}
                onChange={(blocks) => onChange({ ...editable, blocks })}
            />

            <OptionalFields
                fields={[
                    {
                        label: "Примечание к схеме",
                        value: scheme.note,
                        multiline: true,
                        onChange: (note) => onChange({ ...scheme, note }),
                    },
                    {
                        label: "Дополнительные материалы",
                        value: scheme.extraMaterials,
                        placeholder: "Например, ссылка на видео с пояснением",
                        onChange: (extraMaterials) =>
                            onChange({ ...scheme, extraMaterials }),
                    },
                ]}
            />
        </div>
    );
}

/** «2 комплекса · 5 упражнений». */
function describeScheme(scheme: ProgramScheme): string {
    const blocks = scheme.blocks.length;
    const items = scheme.blocks.reduce(
        (sum, block) => sum + block.items.length,
        0
    );

    return [
        `${blocks} ${pluralizeRu(blocks, ["комплекс", "комплекса", "комплексов"])}`,
        `${items} ${pluralizeRu(items, ["упражнение", "упражнения", "упражнений"])}`,
    ].join(" · ");
}

function SchemeItem({
    scheme,
    index,
    count,
    defaultCollapsed,
    onChange,
    onRemove,
    onMove,
}: {
    scheme: ProgramScheme;
    index: number;
    count: number;
    defaultCollapsed: boolean;
    onChange: (scheme: ProgramScheme) => void;
    onRemove: () => void;
    onMove: (direction: -1 | 1) => void;
}) {
    const [isCollapsed, setIsCollapsed] = useState(defaultCollapsed);
    const [original, setOriginal] = useState<ProgramScheme | undefined>();

    const isFree = scheme.mode !== "auto";
    const isIncomplete =
        !isFree && getAutoSchemeProblems(upgradeScheme(scheme)).length > 0;
    const isEmpty = !scheme.name && scheme.blocks.length === 0;

    return (
        <div className="program-structure-editor__card">
            <div className="program-structure-editor__header">
                <div className="program-structure-editor__heading">
                    <span className="program-structure-editor__card-title">
                        Схема {index + 1}
                        {scheme.name && `: ${scheme.name}`}
                    </span>

                    <span className="program-structure-editor__summary">
                        {describeScheme(scheme)}

                        {
                            isFree && (
                                <span className="program-structure-editor__badge">
                                    старый формат
                                </span>
                            )
                        }

                        {
                            isIncomplete && (
                                <span className="program-structure-editor__badge program-structure-editor__badge--warning">
                                    не заполнена
                                </span>
                            )
                        }
                    </span>
                </div>

                <div className="program-structure-editor__actions">
                    <button
                        type="button"
                        className="scheme-block__button scheme-block__button--primary"
                        aria-expanded={!isCollapsed}
                        onClick={() => setIsCollapsed((current) => !current)}
                    >
                        {isCollapsed ? (isFree ? "Открыть" : "Изменить") : "Свернуть"}
                    </button>

                    <ItemActions
                        index={index}
                        count={count}
                        what="схему"
                        onMove={onMove}
                        onRemove={() => {
                            if (
                                confirmRemoval(
                                    isEmpty,
                                    `Удалить схему ${index + 1} вместе с комплексами?`
                                )
                            ) {
                                onRemove();
                            }
                        }}
                    />
                </div>
            </div>

            {
                !isCollapsed &&
                    (isFree ? (
                        <FreeScheme
                            scheme={scheme}
                            onConvert={() => {
                                setOriginal(scheme);
                                onChange(convertFreeScheme(scheme));
                            }}
                        />
                    ) : (
                        <SchemeEditor
                            scheme={scheme}
                            original={original}
                            onRestore={() => {
                                if (
                                    original &&
                                    window.confirm(
                                        "Вернуть прежнюю схему? Всё, что вы заполнили в конструкторе, пропадёт."
                                    )
                                ) {
                                    onChange(original);
                                    setOriginal(undefined);
                                }
                            }}
                            onChange={onChange}
                        />
                    ))
            }
        </div>
    );
}

function SchemeListEditor({
    schemes,
    initialSchemeIds,
    onChange,
}: {
    schemes: ProgramScheme[];
    initialSchemeIds: Set<string>;
    onChange: (schemes: ProgramScheme[]) => void;
}) {
    function updateScheme(index: number, scheme: ProgramScheme) {
        onChange(schemes.map((item, i) => (i === index ? scheme : item)));
    }

    function removeScheme(index: number) {
        onChange(schemes.filter((_, i) => i !== index));
    }

    function moveScheme(index: number, direction: -1 | 1) {
        onChange(moveItem(schemes, index, direction));
    }

    function addScheme() {
        onChange([
            ...schemes,
            {
                id: generateLocalId("scheme"),
                name: "",
                mode: "auto",
                blocks: [],
            },
        ]);
    }

    return (
        <div className="program-structure-editor__schemes">
            {
                schemes.map((scheme, index) => (
                    <SchemeItem
                        key={scheme.id}
                        scheme={scheme}
                        index={index}
                        count={schemes.length}
                        defaultCollapsed={initialSchemeIds.has(scheme.id ?? "")}
                        onChange={(updated) => updateScheme(index, updated)}
                        onRemove={() => removeScheme(index)}
                        onMove={(direction) => moveScheme(index, direction)}
                    />
                ))
            }

            <AddButton onClick={addScheme}>Добавить схему</AddButton>
        </div>
    );
}

// =====================================================================
// Структура целиком — разделы необязательны (п.10). Пока раздел один
// и без названия, он не показывается как отдельный уровень — только
// схемы напрямую; это внутреннее представление "без разделов", как
// описано в types/program.ts у ProgramSection.
// =====================================================================

function SectionItem({
    section,
    index,
    count,
    defaultCollapsed,
    initialSchemeIds,
    onChange,
    onRemove,
    onMove,
}: {
    section: ProgramSection;
    index: number;
    count: number;
    defaultCollapsed: boolean;
    initialSchemeIds: Set<string>;
    onChange: (section: ProgramSection) => void;
    onRemove: () => void;
    onMove: (direction: -1 | 1) => void;
}) {
    const [isCollapsed, setIsCollapsed] = useState(defaultCollapsed);

    return (
        <div className="program-structure-editor__section">
            <div className="program-structure-editor__header">
                <input
                    type="text"
                    className="scheme-block__input program-structure-editor__section-name"
                    aria-label={`Название раздела ${index + 1}`}
                    value={section.name ?? ""}
                    onChange={(event) =>
                        onChange({ ...section, name: event.target.value })
                    }
                    placeholder="Например: Неделя 1"
                />

                <div className="program-structure-editor__actions">
                    <button
                        type="button"
                        className="scheme-block__button scheme-block__button--primary"
                        aria-expanded={!isCollapsed}
                        onClick={() => setIsCollapsed((current) => !current)}
                    >
                        {isCollapsed ? "Открыть" : "Свернуть"}
                    </button>

                    <ItemActions
                        index={index}
                        count={count}
                        what="раздел"
                        onMove={onMove}
                        onRemove={() => {
                            if (
                                confirmRemoval(
                                    section.schemes.length === 0,
                                    "Удалить раздел вместе со схемами?"
                                )
                            ) {
                                onRemove();
                            }
                        }}
                    />
                </div>
            </div>

            {
                isCollapsed ? (
                    <span className="program-structure-editor__summary">
                        {section.schemes.length}{" "}
                        {pluralizeRu(section.schemes.length, ["схема", "схемы", "схем"])}
                    </span>
                ) : (
                    <SchemeListEditor
                        schemes={section.schemes}
                        initialSchemeIds={initialSchemeIds}
                        onChange={(schemes) =>
                            onChange({ ...section, schemes })
                        }
                    />
                )
            }
        </div>
    );
}

/**
 * Конструктор одной автоматической схемы без названия, режима и
 * примечаний — для комплексов каталога (ComplexForm): название, описание
 * и примечание у комплекса свои. Те же комплексы-блоки, упражнения,
 * цели (повторения, секунды, максимум, AMRAP, EMOM), сеты и отдых, что у
 * схем программ. Что не заполнено — показывает списком.
 */
export function AutoSchemeEditor({
    scheme,
    onChange,
    subject = "комплексу",
    subjectNominative = "Комплекс",
}: {
    scheme: ProgramScheme;
    onChange: (scheme: ProgramScheme) => void;

    /** О чём подсказки: «по комплексу» (каталог комплексов) или «по
     *  схеме» (раздел «Схемы»). */
    subject?: string;
    subjectNominative?: string;
}) {
    // У комплекса каталога и у схемы из раздела «Схемы» схема всегда
    // автоматическая.
    const { editable, problems } = useEditableScheme(scheme, onChange);

    return (
        <div className="program-structure-editor__scheme">
            <SchemeProblems
                problems={problems}
                intro={`Чтобы по ${subject} можно было тренироваться с помощником и таймерами, заполните:`}
                footer={`${subjectNominative} с неполной схемой сохранить нельзя.`}
                ready="Схема заполнена полностью — по ней можно тренироваться с помощником и таймерами."
            />

            <BlockListEditor
                blocks={editable.blocks}
                onChange={(blocks) => onChange({ ...editable, blocks })}
            />
        </div>
    );
}

type ProgramStructureEditorProps = {
    value: ProgramStructure;
    onChange: (value: ProgramStructure) => void;
};

export default function ProgramStructureEditor({
    value,
    onChange,
}: ProgramStructureEditorProps) {
    // Зафиксированный на момент первого рендера снимок id разделов и
    // схем — то, что уже было в структуре при открытии страницы,
    // должно открываться свёрнутым (см. UX-замечание: раскрытое сразу
    // всё сбивает ориентирование на длинных программах). Раздел или
    // схема, которых не было в этом снимке (только что добавлены
    // кнопкой "Добавить..."), наоборот, разворачиваются сразу — иначе
    // непонятно, куда делось только что созданное поле для ввода.
    const initialSectionIdsRef = useRef<Set<string>>(
        new Set(value.sections.map((section) => section.id ?? ""))
    );
    const initialSchemeIdsRef = useRef<Set<string>>(
        new Set(
            value.sections.flatMap((section) =>
                section.schemes.map((scheme) => scheme.id ?? "")
            )
        )
    );

    const sections =
        value.sections.length > 0
            ? value.sections
            : [{ id: generateLocalId("section"), schemes: [] }];

    const usesSections = sections.length > 1 || Boolean(sections[0]?.name);

    function updateSections(nextSections: ProgramSection[]) {
        onChange({ sections: nextSections });
    }

    function updateSection(index: number, section: ProgramSection) {
        updateSections(
            sections.map((item, i) => (i === index ? section : item))
        );
    }

    function enableSections() {
        // Даём первому (единственному) разделу имя по умолчанию — до
        // этого он был "безымянным" и представлял собой всю
        // программу целиком (см. комментарий выше).
        updateSections([
            { ...sections[0], name: sections[0].name || "Раздел 1" },
            { id: generateLocalId("section"), name: "Раздел 2", schemes: [] },
        ]);
    }

    function disableSections() {
        // Возможно только когда раздел остался ровно один — иначе
        // непонятно, в каком порядке объединять их схемы, и это
        // выглядело бы как случайная потеря структуры автора.
        updateSections([{ ...sections[0], name: undefined }]);
    }

    function removeSection(index: number) {
        const next = sections.filter((_, i) => i !== index);
        updateSections(next.length > 0 ? next : [
            { id: generateLocalId("section"), schemes: [] },
        ]);
    }

    function moveSection(index: number, direction: -1 | 1) {
        updateSections(moveItem(sections, index, direction));
    }

    function addSection() {
        updateSections([
            ...sections,
            {
                id: generateLocalId("section"),
                name: `Раздел ${sections.length + 1}`,
                schemes: [],
            },
        ]);
    }

    if (!usesSections) {
        return (
            <div className="program-structure-editor">
                <SchemeListEditor
                    schemes={sections[0].schemes}
                    initialSchemeIds={initialSchemeIdsRef.current}
                    onChange={(schemes) =>
                        updateSection(0, { ...sections[0], schemes })
                    }
                />

                <p className="program-structure-editor__hint">
                    Если программа рассчитана на несколько недель или циклов,
                    можно разбить её на разделы.
                </p>

                <button
                    type="button"
                    className="scheme-block__link program-structure-editor__restore"
                    onClick={enableSections}
                >
                    Разбить на разделы
                </button>
            </div>
        );
    }

    return (
        <div className="program-structure-editor">
            {
                sections.map((section, index) => (
                    <SectionItem
                        key={section.id}
                        section={section}
                        index={index}
                        count={sections.length}
                        defaultCollapsed={initialSectionIdsRef.current.has(
                            section.id ?? ""
                        )}
                        initialSchemeIds={initialSchemeIdsRef.current}
                        onChange={(updated) => updateSection(index, updated)}
                        onRemove={() => removeSection(index)}
                        onMove={(direction) => moveSection(index, direction)}
                    />
                ))
            }

            <div className="program-structure-editor__section-actions">
                <AddButton onClick={addSection}>Добавить раздел</AddButton>

                {
                    sections.length === 1 && (
                        <button
                            type="button"
                            className="scheme-block__link"
                            onClick={disableSections}
                        >
                            Убрать разделы
                        </button>
                    )
                }
            </div>
        </div>
    );
}
