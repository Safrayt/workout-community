import { isApparatusItem } from "../../utils/apparatus";
import { useMemo, useRef, useState } from "react";

import ExerciseSearchBox from "../ExerciseSearchBox/ExerciseSearchBox";
import { useResolvedItems } from "../../hooks/useExerciseMaxes";

// Свёрнутое упражнение выглядит как на готовой странице — стили общие.
import "../../styles/components/program-scheme-content.css";
import "../../styles/components/scheme-block-exercises.css";

import { useExercises } from "../../context/ExerciseContext";
import type {
    ProgramBlock,
    ProgramBlockItem,
    ProgramSetRow,
    ProgramTargetKind,
} from "../../types/program";
import { MAX_REST_SECONDS, MAX_ROUNDS } from "../../utils/programAuto";
import { withLastRest } from "../../utils/schemeCircle";
import {
    DEFAULT_TRANSITION_REST,
    changeRowKind,
    countSets,
    createRows,
    fromGroups,
    isEmomItem,
    syncTogetherGroups,
    toGroups,
    type EditGroup,
} from "../../utils/schemeEdit";
import {
    formatRowRest,
    formatRowSummary,
    formatRowWeight,
} from "../../utils/schemeView";

import {
    ClockField,
    Field,
    MAX_NOTE_LENGTH,
    NumberField,
    ReplacePanel,
    SetFields,
    replaceExercise,
    useKindHints,
    type Replacement,
} from "./fields";
import { useIsRecord } from "./recordContext";
import SchemeCircle, { buildCircleTable } from "./SchemeCircle";

function SetRowEditor({
    row,
    number,
    maxCount,
    showRest,
    replacedRest,
    lockedInterval,
    canRemove,
    onChange,
    onKindChange,
    onCopy,
    onRemove,
    exerciseId,
}: {
    row: ProgramSetRow;
    exerciseId: string | undefined;
    number: number;
    maxCount: number;
    showRest: boolean;

    /** Что написать вместо поля отдыха, когда он задаётся не здесь. */
    replacedRest?: string;

    /** EMOM «все вместе»: интервал задаётся у первого упражнения. */
    lockedInterval: boolean;
    canRemove: boolean;
    onChange: (row: ProgramSetRow) => void;
    onKindChange: (kind: ProgramTargetKind) => void;
    onCopy: () => void;
    onRemove: () => void;
}) {
    const isEmom = row.target?.kind === "emom";

    return (
        <div className="scheme-block__row" role="group" aria-label={`Строка подходов ${number}`}>
            <Field label={isEmom ? "Интервалы" : "Подходы"}>
                <NumberField
                    label={isEmom ? "Число интервалов" : "Число подходов"}
                    value={row.count}
                    min={1}
                    max={maxCount}
                    required
                    onChange={(count) => onChange({ ...row, count: count ?? row.count })}
                />
            </Field>

            <SetFields
                row={row}
                exerciseId={exerciseId}
                lockedInterval={lockedInterval}
                onChange={onChange}
                onKindChange={onKindChange}
            />

            {
                showRest && (
                    <ClockField
                        label={isEmom ? "Пауза между интервалами" : "Отдых после подхода"}
                        value={row.rest}
                        max={MAX_REST_SECONDS}
                        zeroLabel={isEmom ? "Без паузы" : "Без отдыха"}
                        onChange={(rest) => onChange({ ...row, rest })}
                    />
                )
            }

            {
                replacedRest && (
                    <Field label="Отдых после подхода">
                        <span className="scheme-block__locked">{replacedRest}</span>
                    </Field>
                )
            }

            <div className="scheme-block__row-actions">
                <button type="button" className="scheme-block__button" onClick={onCopy}>
                    Копировать
                </button>

                {
                    canRemove && (
                        <button
                            type="button"
                            className="scheme-block__button scheme-block__button--danger"
                            onClick={onRemove}
                        >
                            Убрать строку
                        </button>
                    )
                }
            </div>
        </div>
    );
}

/** Строки свёрнутого упражнения — в том же виде, что на странице. */
function RowsPreview({
    rows,
    hideLastRest,
    apparatus,
}: {
    apparatus: boolean;
    rows: ProgramSetRow[];
    hideLastRest: boolean;
}) {
    const isRecord = useIsRecord();
    const hasWeight = rows.some((row) => row.weightKind);

    return (
        <ul className="program-scheme-content__set-rows">
            {
                rows.map((row, index) => (
                    <li key={index} className="program-scheme-content__set-row">
                        <span className="program-scheme-content__set-summary">
                            {formatRowSummary(row, isRecord)}
                            {
                                (isRecord
                                    ? row.target?.value === undefined
                                    : !row.target?.value) && " — не заполнено"
                            }
                        </span>

                        {
                            hasWeight && (
                                <span className="program-scheme-content__set-weight">
                                    {formatRowWeight(row, apparatus) || "без веса"}
                                </span>
                            )
                        }

                        <span className="program-scheme-content__set-rest">
                            {hideLastRest && index === rows.length - 1 ? "" : formatRowRest(row)}
                        </span>
                    </li>
                ))
            }
        </ul>
    );
}

function ExerciseCard({
    item,
    name,
    number,
    isOpen,
    isFinal,
    canMoveUp,
    canMoveDown,
    onToggle,
    onMove,
    onRemove,
    onChange,
}: {
    item: ProgramBlockItem;
    name: string;
    number: number;
    isOpen: boolean;

    /** Последняя группа тренировки. */
    isFinal: boolean;
    canMoveUp: boolean;
    canMoveDown: boolean;
    onToggle: () => void;
    onMove: (direction: -1 | 1) => void;
    onRemove: () => void;
    onChange: (item: ProgramBlockItem) => void;
}) {
    const rows = item.rows ?? [];
    const [shownItem] = useResolvedItems([item]);
    const [isNoteOpen, setIsNoteOpen] = useState(false);
    const [isReplacing, setIsReplacing] = useState(false);

    const replaceWith = (exercise: Replacement, resetWeight: boolean) => {
        setIsReplacing(false);
        setIsNoteOpen(false);
        onChange(replaceExercise(item, exercise, resetWeight));

        // Название своего упражнения вписывают в раскрытой карточке.
        if (exercise.kind === "text" && !isOpen) {
            onToggle();
        }
    };

    const setRows = (next: ProgramSetRow[]) => onChange({ ...item, rows: next });
    const total = countSets(item);

    // Вместо паузы последнего одиночного подхода действует пауза перед
    // следующим упражнением — своё поле ей не нужно.
    const isRestReplaced = (rowIndex: number) =>
        item.restAfter !== undefined &&
        rowIndex === rows.length - 1 &&
        rows[rowIndex].count === 1;

    const hint = useKindHints()[rows[0]?.target?.kind ?? "reps"];

    return (
        <div className="scheme-block__exercise">
            <span className="scheme-block__number">
                {String(number).padStart(2, "0")}
            </span>

            <div className="scheme-block__body">
                <div className="scheme-block__header">
                    {
                        item.kind === "text" && isOpen ? (
                            <input
                                className="scheme-block__input scheme-block__name-input"
                                aria-label={`Название упражнения ${number}`}
                                placeholder="Своё упражнение, например: Ходьба на руках"
                                value={item.text}
                                onChange={(event) =>
                                    onChange({ ...item, text: event.target.value })
                                }
                            />
                        ) : (
                            <span className="scheme-block__name">
                                {name || "Без названия"}
                            </span>
                        )
                    }

                    <div className="scheme-block__header-actions">
                        <button
                            type="button"
                            className="scheme-block__button"
                            aria-label={`Заменить упражнение ${number}`}
                            aria-expanded={isReplacing}
                            onClick={() => setIsReplacing((value) => !value)}
                        >
                            Заменить
                        </button>

                        <button
                            type="button"
                            className="scheme-block__button scheme-block__button--primary"
                            aria-expanded={isOpen}
                            onClick={onToggle}
                        >
                            {isOpen ? "Готово" : "Изменить"}
                        </button>

                        <button
                            type="button"
                            className="scheme-block__button"
                            aria-label="Переместить выше"
                            disabled={!canMoveUp}
                            onClick={() => onMove(-1)}
                        >
                            ↑
                        </button>

                        <button
                            type="button"
                            className="scheme-block__button"
                            aria-label="Переместить ниже"
                            disabled={!canMoveDown}
                            onClick={() => onMove(1)}
                        >
                            ↓
                        </button>

                        <button
                            type="button"
                            className="scheme-block__button scheme-block__button--danger"
                            aria-label={`Удалить упражнение ${number}`}
                            onClick={onRemove}
                        >
                            ✕
                        </button>
                    </div>
                </div>

                {
                    isReplacing && (
                        <ReplacePanel
                            item={item}
                            name={name}
                            onSelect={replaceWith}
                            onCancel={() => setIsReplacing(false)}
                        />
                    )
                }

                {
                    isOpen ? (
                        <>
                            {
                                rows.map((row, rowIndex) => (
                                    <SetRowEditor
                                        key={rowIndex}
                                        row={row}
                                        exerciseId={item.kind === "exercise" ? item.exerciseId : undefined}
                                        number={rowIndex + 1}
                                        maxCount={MAX_ROUNDS - total + row.count}
                                        showRest={
                                            !isRestReplaced(rowIndex) &&
                                            // У EMOM пауза есть только у схем из
                                            // старого формата.
                                            (row.target?.kind !== "emom" || Boolean(row.rest))
                                        }
                                        replacedRest={
                                            isRestReplaced(rowIndex) &&
                                            row.target?.kind !== "emom"
                                                ? isFinal
                                                    ? "не нужен: это конец тренировки"
                                                    : "задаётся ниже, перед следующим упражнением"
                                                : undefined
                                        }
                                        lockedInterval={false}
                                        canRemove={rows.length > 1}
                                        onChange={(next) =>
                                            setRows(rows.map((entry, i) => (i === rowIndex ? next : entry)))
                                        }
                                        onKindChange={(kind) =>
                                            setRows(changeRowKind(rows, rowIndex, kind))
                                        }
                                        onCopy={() => {
                                            if (total + row.count > MAX_ROUNDS) return;

                                            setRows([
                                                ...rows.slice(0, rowIndex + 1),
                                                { ...row },
                                                ...rows.slice(rowIndex + 1),
                                            ]);
                                        }}
                                        onRemove={() =>
                                            setRows(rows.filter((_, i) => i !== rowIndex))
                                        }
                                    />
                                ))
                            }

                            {hint && <p className="scheme-block__hint">{hint}</p>}

                            <div className="scheme-block__links">
                                <button
                                    type="button"
                                    className="scheme-block__button scheme-block__button--add"
                                    disabled={total >= MAX_ROUNDS}
                                    onClick={() => {
                                        const last = rows[rows.length - 1];

                                        setRows(
                                            last
                                                ? [...rows, { ...last, count: 1 }]
                                                : createRows(
                                                      item.kind === "exercise"
                                                          ? item.exerciseId
                                                          : undefined
                                                  )
                                        );
                                    }}
                                >
                                    + Добавить строку подходов
                                </button>

                                {
                                    !item.load && !isNoteOpen && (
                                        <button
                                            type="button"
                                            className="scheme-block__link"
                                            onClick={() => setIsNoteOpen(true)}
                                        >
                                            + Примечание
                                        </button>
                                    )
                                }
                            </div>

                            {
                                (item.load || isNoteOpen) && (
                                    <input
                                        className="scheme-block__input"
                                        aria-label={`Примечание к упражнению ${number}`}
                                        placeholder="Например: хват чуть шире плеч"
                                        maxLength={MAX_NOTE_LENGTH}
                                        value={item.load ?? ""}
                                        onChange={(event) => {
                                            // Поле не должно пропасть, пока его стирают.
                                            setIsNoteOpen(true);
                                            onChange({ ...item, load: event.target.value });
                                        }}
                                    />
                                )
                            }
                        </>
                    ) : (
                        <>
                            <RowsPreview
                            apparatus={isApparatusItem(item)}
                                rows={shownItem.rows ?? []}
                                hideLastRest={rows[rows.length - 1]?.count === 1}
                            />

                            {
                                item.load && (
                                    <p className="program-scheme-content__description">
                                        {item.load}
                                    </p>
                                )
                            }
                        </>
                    )
                }
            </div>
        </div>
    );
}

/** Ключи карточек для интерфейса: у упражнений нет своих id, а раскрытие
 *  должно оставаться за упражнением при перестановках. */
let lastKey = 0;
const nextKey = () => `exercise-${(lastKey += 1)}`;

type KeyedGroup = EditGroup & { keys: string[] };

type SchemeBlockExercisesProps = {
    block: ProgramBlock;

    /** Последний блок схемы с упражнениями: после его последней группы
     *  паузы нет. */
    isLastBlock: boolean;

    onChange: (block: ProgramBlock) => void;
};

/**
 * Упражнения одного блока автоматической схемы: строки подходов с весом и
 * отдыхом, суперсеты и круги, паузы между упражнениями. Ничего не знает
 * о программе или комплексе, где находится схема.
 */
export default function SchemeBlockExercises({
    block,
    isLastBlock,
    onChange,
}: SchemeBlockExercisesProps) {
    const { exercises } = useExercises();
    const nameById = useMemo(
        () => new Map(exercises.map((exercise) => [exercise.id, exercise.name])),
        [exercises]
    );

    const keysRef = useRef<string[]>([]);

    while (keysRef.current.length < block.items.length) {
        keysRef.current.push(nextKey());
    }

    const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());

    const groups: KeyedGroup[] = [];
    let offset = 0;

    toGroups(block.items).forEach((group) => {
        groups.push({
            ...group,
            keys: keysRef.current.slice(offset, offset + group.items.length),
        });
        offset += group.items.length;
    });

    function apply(next: KeyedGroup[], patch?: Partial<ProgramBlock>) {
        keysRef.current = next.flatMap((group) => group.keys);

        // После последнего упражнения тренировки поле паузы не показывается,
        // но значение нужно: оно пригодится, когда после него что-то
        // добавят (а EMOM без него считается незаполненным).
        const filled = next.map((group, index) =>
            isLastBlock &&
            index === next.length - 1 &&
            group.restAfter === undefined
                ? { ...group, restAfter: DEFAULT_TRANSITION_REST }
                : group
        );

        onChange(
            syncTogetherGroups({ ...block, ...patch, items: fromGroups(filled) })
        );
    }

    function updateGroup(index: number, group: KeyedGroup) {
        apply(groups.map((entry, i) => (i === index ? group : entry)));
    }

    function swap<T>(list: T[], index: number, direction: -1 | 1): T[] {
        const next = [...list];
        [next[index], next[index + direction]] = [next[index + direction], next[index]];

        return next;
    }

    function addExercise(item: ProgramBlockItem) {
        const key = nextKey();

        setOpenKeys((current) => new Set(current).add(key));
        apply([
            ...groups,
            {
                items: [
                    {
                        ...item,
                        rows: createRows(
                            item.kind === "exercise" ? item.exerciseId : undefined
                        ),
                    },
                ],
                restAfter: DEFAULT_TRANSITION_REST,
                keys: [key],
            },
        ]);
    }

    function mergeWithPrevious(index: number) {
        const previous = groups[index - 1];
        const current = groups[index];

        apply([
            ...groups.slice(0, index - 1),
            {
                items: [
                    ...previous.items.slice(0, -1),
                    withLastRest(previous.items[previous.items.length - 1]),
                    ...current.items,
                ],
                keys: [...previous.keys, ...current.keys],
                restAfter: current.restAfter,
            },
            ...groups.slice(index + 1),
        ]);
    }

    function splitGroup(index: number) {
        const group = groups[index];

        apply([
            ...groups.slice(0, index),
            ...group.items.map((item, i) => ({
                items: [item],
                keys: [group.keys[i]],
                restAfter: group.restAfter,
            })),
            ...groups.slice(index + 1),
        ]);
    }

    let number = 0;

    return (
        <div className="scheme-block">
            {
                groups.map((group, groupIndex) => {
                    const isGroup = group.items.length > 1;
                    const isAllEmom = isGroup && group.items.every(isEmomItem);
                    const isTogether = isAllEmom && block.emomTogether === true;
                    const isFinal = isLastBlock && groupIndex === groups.length - 1;
                    const names = group.items.map((item) =>
                        item.kind === "exercise"
                            ? nameById.get(item.exerciseId) ?? `Не найдено: ${item.exerciseId}`
                            : item.text
                    );
                    const firstNumber = number + 1;
                    number += group.items.length;
                    // Состояние круга переживает перестановки внутри него.
                    const groupKey = [...group.keys].sort()[0];

                    return (
                        <div key={groupKey} className="scheme-block__group-wrapper">
                            {
                                groupIndex > 0 && (
                                    <button
                                        type="button"
                                        className="scheme-block__link scheme-block__merge"
                                        onClick={() => mergeWithPrevious(groupIndex)}
                                    >
                                        ⇅ Объединить с предыдущим в суперсет или круг
                                    </button>
                                )
                            }

                            <div className={isGroup ? "scheme-block__group scheme-block__group--superset" : "scheme-block__group"}>
                                {
                                    isGroup && (
                                        <div className="scheme-block__group-header">
                                            <div>
                                                <p className="program-scheme-content__rounds-title">
                                                    {buildCircleTable(group.items, isTogether).title}
                                                </p>

                                                <span>
                                                    {
                                                        isTogether
                                                            ? "Все упражнения делаются в одном интервале"
                                                            : "Чередуйте по одному подходу каждого упражнения"
                                                    }
                                                </span>
                                            </div>

                                            <div className="scheme-block__header-actions">
                                                <button
                                                    type="button"
                                                    className="scheme-block__button"
                                                    onClick={() => splitGroup(groupIndex)}
                                                >
                                                    Разъединить
                                                </button>

                                                <button
                                                    type="button"
                                                    className="scheme-block__button"
                                                    aria-label="Переместить всю группу выше"
                                                    disabled={groupIndex === 0}
                                                    onClick={() => apply(swap(groups, groupIndex, -1))}
                                                >
                                                    ↑
                                                </button>

                                                <button
                                                    type="button"
                                                    className="scheme-block__button"
                                                    aria-label="Переместить всю группу ниже"
                                                    disabled={groupIndex === groups.length - 1}
                                                    onClick={() => apply(swap(groups, groupIndex, 1))}
                                                >
                                                    ↓
                                                </button>
                                            </div>

                                            {
                                                isAllEmom && (
                                                    <label className="scheme-block__check">
                                                        <input
                                                            type="checkbox"
                                                            checked={isTogether}
                                                            onChange={(event) =>
                                                                apply(groups, {
                                                                    emomTogether: event.target.checked || undefined,
                                                                })
                                                            }
                                                        />
                                                        Делать все вместе за один интервал
                                                    </label>
                                                )
                                            }
                                        </div>
                                    )
                                }

                                {
                                    isGroup ? (
                                        <SchemeCircle
                                            group={group}
                                            names={names}
                                            firstNumber={firstNumber}
                                            isTogether={isTogether}
                                            isFinal={isFinal}
                                            onChange={(next) => updateGroup(groupIndex, next)}
                                        />
                                    ) : (
                                        <ExerciseCard
                                            key={group.keys[0]}
                                            item={group.items[0]}
                                            number={firstNumber}
                                            name={names[0]}
                                            isOpen={openKeys.has(group.keys[0])}
                                            isFinal={isFinal}
                                            canMoveUp={groupIndex > 0}
                                            canMoveDown={groupIndex < groups.length - 1}
                                            onToggle={() =>
                                                setOpenKeys((current) => {
                                                    const next = new Set(current);
                                                    const key = group.keys[0];

                                                    if (!next.delete(key)) next.add(key);

                                                    return next;
                                                })
                                            }
                                            onMove={(direction) => apply(swap(groups, groupIndex, direction))}
                                            onRemove={() =>
                                                apply(groups.filter((_, i) => i !== groupIndex))
                                            }
                                            onChange={(next) =>
                                                // Пауза группы хранится отдельно от упражнения.
                                                updateGroup(groupIndex, { ...group, items: [next] })
                                            }
                                        />
                                    )
                                }

                                {
                                    // После самого последнего упражнения паузы нет.
                                    !isFinal && (
                                        <div className="scheme-block__transition">
                                            <ClockField
                                                label="Отдых перед следующим упражнением"
                                                value={group.restAfter}
                                                max={MAX_REST_SECONDS}
                                                zeroLabel="Без отдыха"
                                                onChange={(restAfter) =>
                                                    updateGroup(groupIndex, { ...group, restAfter })
                                                }
                                            />

                                            {
                                                group.restAfter === undefined && (
                                                    <span className="scheme-block__hint">
                                                        Не задано — будет как отдых после последнего подхода
                                                    </span>
                                                )
                                            }
                                        </div>
                                    )
                                }
                            </div>
                        </div>
                    );
                })
            }

            <div className="scheme-block__add">
                <ExerciseSearchBox
                    onSelect={(exercise) =>
                        addExercise({ kind: "exercise", exerciseId: exercise.id })
                    }
                    emptyText="В базе нет упражнений."
                    keepFocusAfterSelect={false}
                />

                <div>
                    <button
                        type="button"
                        className="scheme-block__button scheme-block__button--add"
                        onClick={() => addExercise({ kind: "text", text: "" })}
                    >
                        + Добавить своё упражнение (нет в базе)
                    </button>
                </div>
            </div>
        </div>
    );
}
