import { useState } from "react";

import { useResolvedItems } from "../../hooks/useExerciseMaxes";
import type { ProgramBlockItem, ProgramSetRow } from "../../types/program";
import { MAX_REST_SECONDS, MAX_ROUNDS } from "../../utils/programAuto";
import {
    changeRoundKind,
    copyRound,
    countRounds,
    equalizeRounds,
    expandRows,
    removeRound,
    repeatInAllRounds,
    setRoundSet,
} from "../../utils/schemeCircle";
import { countSets, type EditGroup } from "../../utils/schemeEdit";
import {
    buildRoundTable,
    formatRoundLabel,
    type SchemeRoundTable,
} from "../../utils/schemeRounds";
import { pluralizeRu } from "../../utils/pluralize";

import {
    ClockField,
    Field,
    MAX_NOTE_LENGTH,
    ReplacePanel,
    SetFields,
    replaceExercise,
    useKindHints,
} from "./fields";
import { useIsRecord } from "./recordContext";

/** Группа с ключами карточек (см. SchemeBlockExercises). */
export type CircleGroup = EditGroup & { keys: string[] };

/** Таблица кругов для заголовка и строк: такая же, как на готовой
 *  странице, но каждому кругу своя строка. */
export function buildCircleTable(
    items: ProgramBlockItem[],
    isTogether: boolean,
    isRecord = false
): SchemeRoundTable {
    return buildRoundTable(
        {
            exercises: items.map((item, index) => ({
                item,
                index,
                rows: item.rows ?? [],
            })),
            together: isTogether ? [items.map((_, index) => index)] : [],
        },
        { mergeSame: false, isRecord }
    );
}

/** Упражнение круга: название, замена, порядок и примечание. Подходы
 *  правятся ниже, по кругам. */
function CircleExercise({
    item,
    name,
    number,
    canMoveUp,
    canMoveDown,
    onMove,
    onRemove,
    onChange,
}: {
    item: ProgramBlockItem;
    name: string;
    number: number;
    canMoveUp: boolean;
    canMoveDown: boolean;
    onMove: (direction: -1 | 1) => void;
    onRemove: () => void;
    onChange: (item: ProgramBlockItem) => void;
}) {
    const [isReplacing, setIsReplacing] = useState(false);
    const [isNoteOpen, setIsNoteOpen] = useState(false);
    const [isRenaming, setIsRenaming] = useState(
        item.kind === "text" && !item.text
    );

    return (
        <div className="scheme-block__exercise">
            <span className="scheme-block__number">
                {String(number).padStart(2, "0")}
            </span>

            <div className="scheme-block__body">
                <div className="scheme-block__header">
                    {
                        item.kind === "text" && isRenaming ? (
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

                        {
                            item.kind === "text" && (
                                <button
                                    type="button"
                                    className="scheme-block__button"
                                    aria-expanded={isRenaming}
                                    onClick={() => setIsRenaming((value) => !value)}
                                >
                                    {isRenaming ? "Готово" : "Название"}
                                </button>
                            )
                        }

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
                            onSelect={(exercise, resetWeight) => {
                                setIsReplacing(false);
                                setIsNoteOpen(false);
                                setIsRenaming(exercise.kind === "text");
                                onChange(replaceExercise(item, exercise, resetWeight));
                            }}
                            onCancel={() => setIsReplacing(false)}
                        />
                    )
                }

                {
                    item.load || isNoteOpen ? (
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
                    ) : (
                        <div>
                            <button
                                type="button"
                                className="scheme-block__link"
                                onClick={() => setIsNoteOpen(true)}
                            >
                                + Примечание
                            </button>
                        </div>
                    )
                }
            </div>
        </div>
    );
}

/** Что делает одно упражнение в открытом круге. */
function RoundExercise({
    exerciseId,
    name,
    nextName,
    row,
    showRest,
    replacedRest,
    lockedInterval,
    canRepeat,
    onChange,
    onKindChange,
    onRepeat,
}: {
    exerciseId: string | undefined;
    name: string;

    /** Следующее упражнение круга; нет — это последнее. */
    nextName: string | undefined;

    /** Нет — в этом круге у упражнения нет подхода. */
    row: ProgramSetRow | undefined;
    showRest: boolean;
    replacedRest?: string;
    lockedInterval: boolean;
    canRepeat: boolean;
    onChange: (row: ProgramSetRow) => void;
    onKindChange: (kind: NonNullable<ProgramSetRow["target"]>["kind"]) => void;
    onRepeat: () => void;
}) {
    const restLabel =
        row?.target?.kind === "emom"
            ? "Пауза между интервалами"
            : nextName === undefined
              ? "Отдых после круга"
              : `Отдых перед «${nextName}»`;

    return (
        <div className="scheme-block__row" role="group" aria-label={name}>
            <p className="scheme-block__row-name">{name}</p>

            {
                row ? (
                    <>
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
                                    label={restLabel}
                                    value={row.rest}
                                    max={MAX_REST_SECONDS}
                                    zeroLabel={
                                        row.target?.kind === "emom"
                                            ? "Без паузы"
                                            : "Без отдыха"
                                    }
                                    onChange={(rest) => onChange({ ...row, rest })}
                                />
                            )
                        }

                        {
                            replacedRest && (
                                <Field label="Отдых после круга">
                                    <span className="scheme-block__locked">
                                        {replacedRest}
                                    </span>
                                </Field>
                            )
                        }

                        {
                            canRepeat && (
                                <div className="scheme-block__row-actions">
                                    <button
                                        type="button"
                                        className="scheme-block__button"
                                        aria-label={`${name}: повторить во всех кругах`}
                                        onClick={onRepeat}
                                    >
                                        Повторить во всех кругах
                                    </button>
                                </div>
                            )
                        }
                    </>
                ) : (
                    <p className="scheme-block__hint">
                        В этом круге у упражнения нет подхода.
                    </p>
                )
            }
        </div>
    );
}

type SchemeCircleProps = {
    group: CircleGroup;
    names: string[];

    /** Номер первого упражнения круга в комплексе. */
    firstNumber: number;
    isTogether: boolean;

    /** Последняя группа тренировки. */
    isFinal: boolean;

    /** removed — упражнения не стало. */
    onChange: (group: CircleGroup) => void;
};

/**
 * Суперсет или круг в конструкторе — как на готовой странице: названия
 * упражнений и по строке на круг. Нажатие на строку открывает значения
 * всех упражнений этого круга.
 */
export default function SchemeCircle({
    group,
    names,
    firstNumber,
    isTogether,
    isFinal,
    onChange,
}: SchemeCircleProps) {
    const [openRound, setOpenRound] = useState<number | null>(null);

    const { items } = group;
    const isRecord = useIsRecord();
    const kindHints = useKindHints();
    const shownItems = useResolvedItems(items);
    const table = buildCircleTable(shownItems, isTogether, isRecord);
    const sets = items.map((item) => expandRows(item.rows ?? []));
    const total = countRounds(group);
    const totals = items.map(countSets);
    const isUnequal = new Set(totals).size > 1;
    const lastIndex = items.length - 1;
    const unit = table.unit;

    const update = (next: EditGroup) => onChange({ ...group, ...next });

    const swap = <T,>(list: T[], index: number, direction: -1 | 1): T[] => {
        const next = [...list];
        [next[index], next[index + direction]] = [next[index + direction], next[index]];

        return next;
    };

    return (
        <>
            {
                items.map((item, index) => (
                    <CircleExercise
                        key={group.keys[index]}
                        item={item}
                        name={names[index]}
                        number={firstNumber + index}
                        canMoveUp={index > 0}
                        canMoveDown={index < lastIndex}
                        onMove={(direction) =>
                            onChange({
                                ...group,
                                items: swap(items, index, direction),
                                keys: swap(group.keys, index, direction),
                            })
                        }
                        onRemove={() =>
                            onChange({
                                ...group,
                                items: items.filter((_, i) => i !== index),
                                keys: group.keys.filter((_, i) => i !== index),
                            })
                        }
                        onChange={(next) =>
                            update({
                                ...group,
                                items: items.map((entry, i) => (i === index ? next : entry)),
                            })
                        }
                    />
                ))
            }

            {
                // «Все вместе»: интервал общий на все упражнения и круги.
                isTogether && (
                    <div className="scheme-block__shared">
                        <ClockField
                            label="Общий интервал"
                            value={items[0].rows?.[0]?.target?.value}
                            max={3600}
                            onChange={(value) =>
                                update({
                                    ...group,
                                    items: items.map((item, index) =>
                                        index === 0
                                            ? {
                                                  ...item,
                                                  rows: (item.rows ?? []).map((row) => ({
                                                      ...row,
                                                      target: {
                                                          ...row.target!,
                                                          value: value || undefined,
                                                      },
                                                  })),
                                              }
                                            : item
                                    ),
                                })
                            }
                        />
                    </div>
                )
            }

            <div className="scheme-block__rounds">
                <p className="program-scheme-content__rounds-names">
                    {
                        names.map((name, index) => (
                            <span key={group.keys[index]}>
                                {index > 0 && (
                                    <span className="program-scheme-content__plus"> + </span>
                                )}
                                {name || "Без названия"}
                            </span>
                        ))
                    }
                </p>

                <p className="scheme-block__hint">
                    {table.legend} Нажмите на {unit}, чтобы изменить его.
                </p>

                {table.rest && <p className="scheme-block__hint">{table.rest}</p>}

                <ol className="program-scheme-content__rounds-list">
                    {
                        table.lines.map((line, round) => {
                            const isOpen = openRound === round;
                            const isLastRound = round === total - 1;

                            return (
                                <li key={line.from} className="scheme-block__round">
                                    <button
                                        type="button"
                                        className="program-scheme-content__round scheme-block__round-button"
                                        aria-expanded={isOpen}
                                        onClick={() => setOpenRound(isOpen ? null : round)}
                                    >
                                        <span className="program-scheme-content__round-number">
                                            {formatRoundLabel(line, unit)}:
                                        </span>

                                        <span className="program-scheme-content__round-body">
                                            <span className="program-scheme-content__round-values">
                                                {
                                                    line.cells.map((cell, column) => (
                                                        <span key={column}>
                                                            {column > 0 && (
                                                                <span className="program-scheme-content__plus">+</span>
                                                            )}

                                                            <span
                                                                className="program-scheme-content__round-value"
                                                                style={{ minWidth: `${table.widths[column]}ch` }}
                                                            >
                                                                {cell}
                                                            </span>
                                                        </span>
                                                    ))
                                                }
                                            </span>

                                            {
                                                line.rest && (
                                                    <span className="program-scheme-content__round-rest">
                                                        {line.rest}
                                                    </span>
                                                )
                                            }
                                        </span>

                                        <span className="scheme-block__round-action">
                                            {isOpen ? "Готово" : "Изменить"}
                                        </span>
                                    </button>

                                    {
                                        isOpen && (
                                            <div className="scheme-block__round-editor">
                                                {
                                                    items.map((member, index) => {
                                                        const row = sets[index][round];
                                                        const isLastItem = index === lastIndex;
                                                        const hideRest = isTogether && !isLastItem;
                                                        // После самого последнего круга действует
                                                        // пауза перед следующим упражнением.
                                                        const isReplaced =
                                                            isLastItem &&
                                                            isLastRound &&
                                                            group.restAfter !== undefined;
                                                        const isEmom = row?.target?.kind === "emom";

                                                        return (
                                                            <RoundExercise
                                                                key={`${group.keys[index]}:${round}`}
                                                                exerciseId={
                                                                    member.kind === "exercise"
                                                                        ? member.exerciseId
                                                                        : undefined
                                                                }
                                                                name={names[index] || "Без названия"}
                                                                nextName={
                                                                    isLastItem
                                                                        ? undefined
                                                                        : names[index + 1] || "Без названия"
                                                                }
                                                                row={row}
                                                                showRest={
                                                                    !hideRest &&
                                                                    !isReplaced &&
                                                                    // У EMOM пауза есть только у
                                                                    // схем из старого формата.
                                                                    (!isEmom || Boolean(row?.rest))
                                                                }
                                                                replacedRest={
                                                                    !hideRest && isReplaced && !isEmom
                                                                        ? isFinal
                                                                            ? "не нужен: это конец тренировки"
                                                                            : "задаётся ниже, перед следующим упражнением"
                                                                        : undefined
                                                                }
                                                                lockedInterval={isTogether}
                                                                canRepeat={total > 1}
                                                                onChange={(next) =>
                                                                    update(setRoundSet(group, index, round, next))
                                                                }
                                                                onKindChange={(kind) =>
                                                                    update(changeRoundKind(group, index, round, kind))
                                                                }
                                                                onRepeat={() =>
                                                                    update(
                                                                        repeatInAllRounds(group, index, round, isReplaced)
                                                                    )
                                                                }
                                                            />
                                                        );
                                                    })
                                                }

                                                {
                                                    [...new Set(sets.map((list) => list[round]?.target?.kind))]
                                                        .map((kind) =>
                                                            kind && kindHints[kind] ? (
                                                                <p key={kind} className="scheme-block__hint">
                                                                    {kindHints[kind]}
                                                                </p>
                                                            ) : null
                                                        )
                                                }

                                                <div className="scheme-block__links">
                                                    <button
                                                        type="button"
                                                        className="scheme-block__button"
                                                        disabled={total >= MAX_ROUNDS}
                                                        onClick={() => {
                                                            update(copyRound(group, round));
                                                            setOpenRound(round + 1);
                                                        }}
                                                    >
                                                        Копировать {unit}
                                                    </button>

                                                    {
                                                        total > 1 && (
                                                            <button
                                                                type="button"
                                                                className="scheme-block__button scheme-block__button--danger"
                                                                onClick={() => {
                                                                    update(removeRound(group, round));
                                                                    setOpenRound(null);
                                                                }}
                                                            >
                                                                Убрать {unit}
                                                            </button>
                                                        )
                                                    }
                                                </div>
                                            </div>
                                        )
                                    }
                                </li>
                            );
                        })
                    }
                </ol>

                <div>
                    <button
                        type="button"
                        className="scheme-block__button scheme-block__button--add"
                        disabled={total >= MAX_ROUNDS}
                        onClick={() => {
                            update(copyRound(group, total - 1));
                            setOpenRound(total);
                        }}
                    >
                        + Добавить {unit}
                    </button>
                </div>
            </div>

            {
                isUnequal && (
                    <div className="scheme-block__warning" role="alert">
                        <p>
                            У упражнений должно быть равное число подходов. Сейчас:{" "}
                            {
                                totals
                                    .map((count) => `${count} ${pluralizeRu(count, ["подход", "подхода", "подходов"])}`)
                                    .join(", ")
                            }.
                        </p>

                        <button
                            type="button"
                            className="scheme-block__button"
                            onClick={() => update(equalizeRounds(group))}
                        >
                            Добавить недостающие (копии последнего подхода)
                        </button>
                    </div>
                )
            }
        </>
    );
}
