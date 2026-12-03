import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import Button from "../../components/ui/Button/Button";
import ProgramSchemeContent from "../../components/ProgramSchemeContent/ProgramSchemeContent";
import SchemeBlockExercises from "../../components/SchemeBlockExercises/SchemeBlockExercises";

import "../../styles/components/program-scheme-prepare.css";

import { usePageMeta } from "../../hooks/usePageMeta";
import { useProgramScheme } from "../../hooks/useProgramScheme";
import type { ProgramBlock, ProgramScheme } from "../../types/program";
import { getAutoSchemeProblems, isAutoScheme } from "../../utils/programAuto";
import type { RunIds } from "../../utils/programRun";
import {
    flattenLegacyBlock,
    isLegacyBlock,
    upgradeScheme,
} from "../../utils/schemeEdit";
import {
    clearSavedProgramRun,
    clearSetup,
    getSetupProblems,
    isAdjustedScheme,
    readSavedProgramRun,
    readSetup,
    runnableScheme,
    writeSetup,
    type SavedRun,
} from "../../utils/schemeSetup";

/**
 * Настройка схемы под себя перед прохождением. Всё, что здесь меняется,
 * касается только копии схемы в этом браузере.
 */
export function PrepareScreen({
    ids,
    programTitle,
    original,
    schemePath,
}: {
    ids: RunIds;
    programTitle: string;
    original: ProgramScheme;
    schemePath: string;
}) {
    const navigate = useNavigate();
    const runPath = `${schemePath}/run`;

    // Схема автора в виде, с которым работают карточки упражнений.
    const base = useMemo(() => upgradeScheme(original), [original]);

    const [scheme, setScheme] = useState<ProgramScheme>(() => {
        const stored = readSetup(ids);

        return stored ? upgradeScheme(stored) : base;
    });

    // Растёт при возврате к схеме автора: карточки создаются заново.
    const [resetCount, setResetCount] = useState(0);

    const [savedRun, setSavedRun] = useState<SavedRun | undefined>(() =>
        readSavedProgramRun(ids, original)
    );

    const isAdjusted = isAdjustedScheme(scheme, original);
    const problems = getSetupProblems(scheme);
    const isUnfinished =
        savedRun !== undefined && savedRun.state.phase !== "finished";

    useEffect(() => {
        if (isAdjustedScheme(scheme, original)) {
            writeSetup(ids, scheme);
        } else {
            clearSetup(ids);
        }
        // ids — новый объект при каждой отрисовке, но значения в нём
        // постоянны: при другой схеме экран создаётся заново.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [scheme, original]);

    // Последний комплекс, в котором есть упражнения.
    const lastFilledIndex = scheme.blocks.reduce(
        (last, block, index) => (block.items.length > 0 ? index : last),
        -1
    );

    function updateBlock(next: ProgramBlock) {
        setScheme((current) => ({
            ...current,
            blocks: current.blocks.map((block) =>
                block.id === next.id ? next : block
            ),
        }));
    }

    function handleReset() {
        if (
            !window.confirm(
                "Вернуть схему в том виде, как её составил автор? Ваши изменения пропадут."
            )
        ) {
            return;
        }

        setScheme(base);
        setResetCount((count) => count + 1);
    }

    function handleDiscardRun() {
        if (
            !window.confirm(
                "Удалить сохранённое прохождение? Отмеченные в нём результаты пропадут."
            )
        ) {
            return;
        }

        clearSavedProgramRun(ids);
        setSavedRun(undefined);
    }

    function handleStart() {
        if (
            isUnfinished &&
            !window.confirm(
                "У вас есть незаконченное прохождение этой схемы. Начать новое? Отмеченные в прежнем результаты пропадут."
            )
        ) {
            return;
        }

        clearSavedProgramRun(ids);

        // Схема передаётся и вместе с переходом: на случай, если браузер
        // не даёт ничего сохранить.
        navigate(runPath, {
            state: {
                preparedScheme: runnableScheme(isAdjusted ? scheme : original),
            },
        });
    }

    return (
        <div className="program-scheme-prepare">
            <Link to={schemePath} className="program-scheme-prepare__back">
                ← К схеме
            </Link>

            <div>
                <p className="program-scheme-prepare__eyebrow">{programTitle}</p>
                <h1 className="program-scheme-prepare__title">
                    Подготовка: {original.name || "Схема"}
                </h1>
            </div>

            <p className="program-scheme-prepare__lead">
                Настройте тренировку под себя: замените упражнения, поменяйте
                подходы и повторения, укажите дополнительный вес или помощь,
                добавьте или уберите упражнения. Схема автора не изменится —
                ваши настройки сохраняются только в этом браузере.
            </p>

            {
                savedRun && (
                    <div className="program-scheme-prepare__saved" role="note">
                        <p className="program-scheme-prepare__saved-text">
                            {
                                isUnfinished
                                    ? `У вас есть незаконченное прохождение: шаг ${savedRun.state.stepIndex + 1} из ${savedRun.stepsCount}. Оно идёт по тем настройкам, с которыми было начато.`
                                    : "Сохранён итог прошлого прохождения."
                            }
                        </p>

                        <div className="program-scheme-prepare__saved-actions">
                            <Link to={runPath}>
                                <Button>
                                    {isUnfinished ? "Продолжить" : "Открыть итог"}
                                </Button>
                            </Link>

                            <Button variant="secondary" onClick={handleDiscardRun}>
                                Удалить
                            </Button>
                        </div>
                    </div>
                )
            }

            {
                isAdjusted && (
                    <div className="program-scheme-prepare__changed">
                        <span>Схема изменена под вас.</span>

                        <button
                            type="button"
                            className="program-scheme-prepare__reset"
                            onClick={handleReset}
                        >
                            Вернуть как у автора
                        </button>
                    </div>
                )
            }

            {
                scheme.blocks.map((block, blockIndex) => (
                    <section
                        key={`${resetCount}:${block.id}`}
                        className="program-scheme-prepare__block"
                    >
                        {
                            (scheme.blocks.length > 1 || block.title.trim()) && (
                                <h2 className="program-scheme-prepare__block-title">
                                    {block.title.trim() || `Комплекс ${blockIndex + 1}`}
                                </h2>
                            )
                        }

                        {
                            block.note?.trim() && (
                                <p className="program-scheme-prepare__note">
                                    {block.note}
                                </p>
                            )
                        }

                        {
                            // Старый комплекс, который без изменения порядка
                            // выполнения в карточки не перевести.
                            isLegacyBlock(block) ? (
                                <>
                                    <ProgramSchemeContent
                                        scheme={{
                                            ...scheme,
                                            blocks: [{ ...block, title: "", note: undefined }],
                                        }}
                                        showMuscles={false}
                                    />

                                    <div className="program-scheme-prepare__legacy">
                                        <p>
                                            Чтобы изменить этот комплекс, его нужно
                                            перевести в обычный круг: EMOM-упражнения,
                                            которые сейчас делаются вместе, пойдут по
                                            очереди. Без этого он пройдёт так, как
                                            составил автор.
                                        </p>

                                        <Button
                                            variant="secondary"
                                            onClick={() =>
                                                setScheme((current) =>
                                                    flattenLegacyBlock(current, blockIndex)
                                                )
                                            }
                                        >
                                            Перевести и изменить
                                        </Button>
                                    </div>
                                </>
                            ) : (
                                <SchemeBlockExercises
                                    block={block}
                                    isLastBlock={blockIndex >= lastFilledIndex}
                                    onChange={updateBlock}
                                />
                            )
                        }
                    </section>
                ))
            }

            {
                problems.length > 0 && (
                    <div className="program-scheme-prepare__problems" role="alert">
                        <p>Чтобы начать тренировку, исправьте:</p>

                        <ul>
                            {
                                problems.map((problem) => (
                                    <li key={problem}>{problem}</li>
                                ))
                            }
                        </ul>
                    </div>
                )
            }

            <div className="program-scheme-prepare__start">
                <Button
                    className="program-scheme-prepare__start-button"
                    disabled={problems.length > 0}
                    onClick={handleStart}
                >
                    Начать выполнение схемы
                </Button>

                <p className="program-scheme-prepare__hint">
                    Таймеры отдыха, подсказка, какое упражнение дальше, и
                    отметка результатов после каждого подхода.
                </p>
            </div>
        </div>
    );
}

/**
 * - /programs/:id/schemes/:schemeId/prepare — схема текущей версии;
 * - /programs/:id/versions/:versionId/schemes/:schemeId/prepare — схема
 *   конкретной версии.
 * Как и прохождение, только для вошедших пользователей.
 */
export default function ProgramSchemePrepare() {
    const { id, versionId, schemeId } = useParams();
    const data = useProgramScheme(id, versionId, schemeId);

    usePageMeta(
        data.status === "ready"
            ? `Подготовка: ${data.scheme.name || "схема"} — ${data.program.title}`
            : undefined
    );

    if (data.status === "loading") {
        return <p className="program-scheme-prepare__message">Загрузка…</p>;
    }

    const schemePath =
        versionId !== undefined
            ? `/programs/${id}/versions/${versionId}/schemes/${schemeId}`
            : `/programs/${id}/schemes/${schemeId}`;

    if (data.status === "missing") {
        return (
            <div className="program-scheme-prepare__message">
                <p>Схема не найдена.</p>
                <Link to={id ? `/programs/${id}` : "/programs"}>
                    ← К программе
                </Link>
            </div>
        );
    }

    const { program, version, scheme } = data;

    if (!isAutoScheme(scheme) || getAutoSchemeProblems(scheme).length > 0) {
        return (
            <div className="program-scheme-prepare__message">
                <p>
                    Эту схему нельзя пройти с таймерами: автор не задал для неё
                    все данные.
                </p>
                <Link to={schemePath}>← К схеме</Link>
            </div>
        );
    }

    return (
        <PrepareScreen
            key={`${program.id}/${version.id}/${scheme.id}`}
            ids={{
                programId: program.id,
                versionId: version.id,
                schemeId: scheme.id,
            }}
            programTitle={program.title}
            original={scheme}
            schemePath={schemePath}
        />
    );
}
