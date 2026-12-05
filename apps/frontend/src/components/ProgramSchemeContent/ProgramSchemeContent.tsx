import { useMemo } from "react";
import { Link } from "react-router-dom";

import "../../styles/components/program-scheme-content.css";

import MuscleMap from "../MuscleMap/MuscleMap";
import MuscleMapLegend from "../MuscleMapLegend/MuscleMapLegend";

import SchemeRounds from "./SchemeRounds";

import type { ProgramBlockItem, ProgramScheme } from "../../types/program";

import { useExercises } from "../../context/ExerciseContext";
import { useResolvedScheme } from "../../hooks/useExerciseMaxes";
import { muscleGroupLabels } from "../../constants/muscleGroups";
import { movementTypeLabels } from "../../constants/movementTypes";
import { getComplexMuscles } from "../../utils/complexMuscles";
import { getSchemeExercises } from "../../utils/programExercises";
import { isAutoScheme } from "../../utils/programAuto";
import {
    buildSchemeView,
    formatRowRest,
    formatRowSummary,
    formatRowWeight,
    formatTransitionRest,
} from "../../utils/schemeView";

type ProgramSchemeContentProps = {
    scheme: ProgramScheme;

    /** false — не показывать «Нагружаемые мышцы» (страница комплекса
     *  показывает их сама). */
    showMuscles?: boolean;

    /** Это результат из записи дневника: показываются сделанные
     *  повторения. */
    isRecord?: boolean;
};

/**
 * Содержимое страницы схемы программы — оформлено так же, как страница
 * комплекса (pages/ComplexDetails): разделы с серым заголовком и белой
 * панелью. По порядку: описание, комплексы (блоки) с упражнениями в
 * порядке автора, «Нагружаемые мышцы», примечание, дополнительные
 * материалы. Название и теги схемы показывает сама страница
 * (pages/ProgramSchemeDetails). Только отображение — никакой
 * интерпретации того, что ввёл автор (п.18 документа).
 *
 * Упражнения из базы — ссылки на их страницы в новой вкладке (страница
 * схемы остаётся открытой); свои упражнения автора — обычный текст.
 */
export default function ProgramSchemeContent({
    scheme: source,
    showMuscles = true,
    isRecord = false,
}: ProgramSchemeContentProps) {
    const { exercises, isLoading } = useExercises();
    // «% от максимума» — с числами того, кто смотрит.
    const { scheme } = useResolvedScheme(source);

    const exerciseById = useMemo(
        () => new Map(exercises.map((exercise) => [exercise.id, exercise])),
        [exercises]
    );

    // Мышцы схемы — объединение мышц её упражнений из базы (свои
    // упражнения текстом в расчёт не входят: у них нет данных о мышцах).
    const muscles = getComplexMuscles(getSchemeExercises(scheme, exercises));
    const hasMuscles = muscles.target.length > 0 || muscles.auxiliary.length > 0;

    // Автоматическая схема: вместо свободного текста («Схема», «Отдых»)
    // у каждого упражнения строки подходов с весом и отдыхом.
    const isAuto = isAutoScheme(scheme);
    const view = isAuto ? buildSchemeView(scheme) : undefined;

    // Название упражнения: из базы — ссылка, своё — обычный текст.
    const renderName = (item: ProgramBlockItem) => {
        if (item.kind === "text") {
            return item.text;
        }

        const exercise = exerciseById.get(item.exerciseId);

        return exercise ? (
            <Link
                to={`/knowledge/exercises/${exercise.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="program-scheme-content__link"
            >
                {exercise.name}
            </Link>
        ) : (
            <span className="program-scheme-content__note-inline">
                {isLoading ? "…" : "Упражнение недоступно"}
            </span>
        );
    };

    return (
        <>
            {
                scheme.description && (
                    <section className="program-scheme-content__section">
                        <h2 className="program-scheme-content__section-title">
                            Описание
                        </h2>

                        <p className="program-scheme-content__panel program-scheme-content__text">
                            {scheme.description}
                        </p>
                    </section>
                )
            }

            {
                scheme.blocks.length === 0 && (
                    <p className="program-scheme-content__empty">
                        Автор пока не добавил в схему ни одного комплекса.
                    </p>
                )
            }

            {
                scheme.blocks.map((block, blockIndex) => {
                    // Номер упражнения → суперсет или круг, который с него
                    // начинается, и строки подходов.
                    const groupStarts = new Map(
                        view?.[blockIndex].map((group) => [
                            group.exercises[0]?.index,
                            group,
                        ])
                    );
                    const entryByIndex = new Map(
                        view?.[blockIndex].flatMap((group) =>
                            group.exercises.map(
                                (entry) => [entry.index, entry] as const
                            )
                        )
                    );

                    return (
                    <section
                        key={block.id}
                        className="program-scheme-content__section"
                    >
                        <h2 className="program-scheme-content__section-title">
                            {block.title || `Комплекс ${blockIndex + 1}`}
                        </h2>

                        <div className="program-scheme-content__panel">
                            {
                                block.items.length > 0 ? (
                                    <ol className="program-scheme-content__rows">
                                        {
                                            block.items.map((item, index) => {
                                                const exercise =
                                                    item.kind === "exercise"
                                                        ? exerciseById.get(item.exerciseId)
                                                        : undefined;

                                                const group = groupStarts.get(index);
                                                const entry = entryByIndex.get(index);

                                                // Суперсет или круг показывается одним
                                                // элементом списка — по кругам.
                                                if (group && group.exercises.length > 1) {
                                                    return (
                                                        <li
                                                            key={index}
                                                            className="program-scheme-content__item"
                                                        >
                                                            <SchemeRounds
                                                                group={group}
                                                                renderName={renderName}
                                                                isRecord={isRecord}
                                                            />
                                                        </li>
                                                    );
                                                }

                                                if (isAuto && !group) {
                                                    return null;
                                                }

                                                const rows = entry?.rows;
                                                // Колонка веса нужна, только если он есть хотя бы в одной строке.
                                                const hasWeight = rows?.some((row) => row.weightKind);

                                                return (
                                                    <li
                                                        key={index}
                                                        className="program-scheme-content__item"
                                                    >
                                                        <div className="program-scheme-content__row">
                                                            <div className="program-scheme-content__number">
                                                                {String(index + 1).padStart(2, "0")}
                                                            </div>

                                                            <div className="program-scheme-content__body">
                                                                <p className="program-scheme-content__name">
                                                                    {renderName(item)}

                                                                    {
                                                                        exercise && (
                                                                            <span className="program-scheme-content__exercise-type">
                                                                                {movementTypeLabels[exercise.movementType]}
                                                                            </span>
                                                                        )
                                                                    }
                                                                </p>

                                                                {
                                                                    rows && rows.length > 0 && (
                                                                        <ul className="program-scheme-content__set-rows">
                                                                            {
                                                                                rows.map((row, rowIndex) => (
                                                                                    <li
                                                                                        key={rowIndex}
                                                                                        className="program-scheme-content__set-row"
                                                                                    >
                                                                                        <span className="program-scheme-content__set-summary">
                                                                                            {formatRowSummary(row, isRecord)}
                                                                                        </span>
                                                                                        {
                                                                                            hasWeight && (
                                                                                                <span className="program-scheme-content__set-weight">
                                                                                                    {formatRowWeight(row) || "без веса"}
                                                                                                </span>
                                                                                            )
                                                                                        }
                                                                                        <span className="program-scheme-content__set-rest">
                                                                                            {formatRowRest(row)}
                                                                                        </span>
                                                                                    </li>
                                                                                ))
                                                                            }
                                                                        </ul>
                                                                    )
                                                                }

                                                                {
                                                                    item.load && (
                                                                        <p className="program-scheme-content__description">
                                                                            {item.load}
                                                                        </p>
                                                                    )
                                                                }
                                                            </div>
                                                        </div>

                                                        {
                                                            entry?.transitionRest !== undefined && (
                                                                <p className="program-scheme-content__transition">
                                                                    {formatTransitionRest(entry.transitionRest)}
                                                                </p>
                                                            )
                                                        }
                                                    </li>
                                                );
                                            })
                                        }
                                    </ol>
                                ) : (
                                    <p className="program-scheme-content__note">
                                        В комплексе пока нет упражнений.
                                    </p>
                                )
                            }

                            {
                                !isAuto && block.scheme && (
                                    <p className="program-scheme-content__block-scheme">
                                        {block.scheme}
                                    </p>
                                )
                            }

                            {
                                block.note && (
                                    <p className="program-scheme-content__note">
                                        Примечание: {block.note}
                                    </p>
                                )
                            }

                            {
                                !isAuto && block.rest && (
                                    <p className="program-scheme-content__note">
                                        Отдых: {block.rest}
                                    </p>
                                )
                            }
                        </div>
                    </section>
                    );
                })
            }

            {
                showMuscles && hasMuscles && (
                    <section className="program-scheme-content__section">
                        <h2 className="program-scheme-content__section-title">
                            Нагружаемые мышцы
                        </h2>

                        <div className="program-scheme-content__panel program-scheme-content__muscles">
                            <div className="program-scheme-content__map">
                                <MuscleMap
                                    targetMuscles={muscles.target}
                                    auxiliaryMuscles={muscles.auxiliary}
                                />
                            </div>

                            <div className="program-scheme-content__muscles-text">
                                <MuscleMapLegend
                                    items={
                                        muscles.auxiliary.length > 0
                                            ? ["target", "auxiliary"]
                                            : ["target"]
                                    }
                                />

                                <p>
                                    <strong>Целевые:</strong>{" "}
                                    {muscles.target.map((key) => muscleGroupLabels[key]).join(", ") || "—"}
                                </p>

                                {
                                    muscles.auxiliary.length > 0 && (
                                        <p>
                                            <strong>Вспомогательные:</strong>{" "}
                                            {muscles.auxiliary.map((key) => muscleGroupLabels[key]).join(", ")}
                                        </p>
                                    )
                                }

                                <p className="program-scheme-content__note">
                                    Складывается из мышц упражнений схемы, выбранных из базы.
                                </p>
                            </div>
                        </div>
                    </section>
                )
            }

            {
                scheme.note && (
                    <section className="program-scheme-content__section">
                        <h2 className="program-scheme-content__section-title">
                            Примечание
                        </h2>

                        <p className="program-scheme-content__panel program-scheme-content__text">
                            {scheme.note}
                        </p>
                    </section>
                )
            }

            {
                scheme.extraMaterials && (
                    <section className="program-scheme-content__section">
                        <h2 className="program-scheme-content__section-title">
                            Дополнительные материалы
                        </h2>

                        <p className="program-scheme-content__panel program-scheme-content__text">
                            {scheme.extraMaterials}
                        </p>
                    </section>
                )
            }
        </>
    );
}
