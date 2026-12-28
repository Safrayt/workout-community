import {
    createContext,
    useContext,
    useEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import {
    Link,
    useLocation,
    useNavigate,
    useParams,
} from "react-router-dom";

import Button from "../../components/ui/Button/Button";
import Switch from "../../components/ui/Switch/Switch";
import ComplexRunResult from "../../components/ComplexRunResult/ComplexRunResult";

import "../../styles/components/program-scheme-run.css";

import { useExercises } from "../../context/ExerciseContext";
import { usePageMeta } from "../../hooks/usePageMeta";
import { useProgramScheme } from "../../hooks/useProgramScheme";
import { useResolvedPlan } from "../../hooks/useResolvedPlan";
import { buildActualScheme } from "../../utils/actualScheme";
import { useWakeLock } from "../../hooks/useWakeLock";
import { useRunPhotoPreference } from "../../hooks/useRunPhotoPreference";
import type { Complex } from "../../types/complex";
import type { Exercise } from "../../types/exercise";
import {
    buildRunResultFields,
    pickManualFields,
    validateManualResult,
    type ManualResultFields,
} from "../../utils/complexRunResult";
import type { WorkoutEntryPrefill } from "../../types/newWorkoutEntry";
import type { ProgramBlockItem, ProgramScheme } from "../../types/program";
import {
    MAX_RESULT,
    buildRunDescription,
    completeWork,
    finishFirstSide,
    isTwoSidedStep,
    createRun,
    extendRest,
    formatClock,
    goToNextStep,
    parseRunState,
    resultUnit,
    restRemainingSeconds,
    runStorageKey,
    setStepReps,
    setStepWeight,
    formatSignedWeight,
    weightOf,
    setStepResult,
    maxStepResult,
    setStepExtra,
    stepExtra,
    startTimedWork,
    isTimedKind,
    isRepsOnlyTimedKind,
    advanceEmom,
    emomContinues,
    emomPanel,
    emomRepsFor,
    computeRunTotals,
    describeStepName,
    setTogetherReps,
    setEmomReps,
    type EmomPanelEntry,
    totalRestSeconds,
    visibleRunSteps,
    type RunIds,
    type RunState,
    type RunStep,
} from "../../utils/programRun";
import {
    describeAutoBlock,
    formatDuration,
    formatTarget,
} from "../../utils/programAuto";
import { pluralizeRu } from "../../utils/pluralize";
import { renderRichText } from "../../utils/richText";
import { planRun } from "../../utils/planRun";

import {
    cardioMeasureOfItem,
    isApparatusItem,
    isStretchingItem,
} from "../../utils/apparatus";
import CardioResult from "../../components/CardioFields/CardioResult";
import WeightControl from "./WeightControl";
import { playSignal, unlockSignal } from "../../utils/runSignal";

/** Прибавка к отдыху по кнопке «+30 секунд». */
const EXTRA_REST_SECONDS = 30;

function readSavedRun(ids: RunIds, stepsCount: number): RunState | null {
    try {
        const raw = window.localStorage.getItem(runStorageKey(ids));

        return raw ? parseRunState(JSON.parse(raw), ids, stepsCount) : null;
    } catch {
        return null;
    }
}

function writeSavedRun(state: RunState): void {
    try {
        window.localStorage.setItem(runStorageKey(state), JSON.stringify(state));
    } catch {
        // Хранилище недоступно или переполнено — прохождение всё равно
        // работает, просто не восстановится после закрытия вкладки.
    }
}

function clearSavedRun(ids: RunIds): void {
    try {
        window.localStorage.removeItem(runStorageKey(ids));
    } catch {
        // См. writeSavedRun.
    }
}

/** Второе значение кардио-подходов и его правка: нужны и на отдыхе, и в
 *  конце. */
const CardioExtraContext = createContext<{
    extras?: Record<number, number>;
    onExtra: (step: RunStep, value: number) => void;
}>({ onExtra: () => {} });

/** Текущее время, обновляемое несколько раз в секунду, пока active. */
function useNow(active: boolean): number {
    const [now, setNow] = useState(() => Date.now());

    useEffect(() => {
        if (!active) {
            return;
        }

        setNow(Date.now());

        const timer = window.setInterval(() => setNow(Date.now()), 250);

        return () => window.clearInterval(timer);
    }, [active]);

    return now;
}

/** Цель шага с весом: «10 повторений, +10 кг». */
function describeStepGoal(step: RunStep, weight: number): string {
    return [
        formatTarget(step.item.target),
        formatSignedWeight(weight, isApparatusItem(step.item)),
    ]
        .filter(Boolean)
        .join(", ");
}

/** Название упражнения и его вес — для списков EMOM. */
function withWeight(name: string, weight: number, apparatus: boolean): string {
    return [name, formatSignedWeight(weight, apparatus)].filter(Boolean).join(", ");
}

/** Вес упражнения в шаге с учётом того, что человек отметил. */
type WeightOf = (step: RunStep, groupKey?: string) => number;

/** Кнопка и правка веса упражнения в шаге. */
type RenderWeight = (step: RunStep, groupKey?: string) => React.ReactNode;

/** Где мы в схеме: комплекс · сет · подход. */
function describePosition(step: RunStep): string {
    const parts: string[] = [];

    if (step.blocksCount > 1) {
        parts.push(step.blockTitle.trim() || `Комплекс ${step.blockIndex + 1}`);
    }

    if (step.showSet) {
        parts.push(`сет ${step.setNumber} из ${step.setsCount}`);
    }

    if (step.rounds > 1) {
        parts.push(
            `${step.roundsAreCircles ? "круг" : "подход"} ${step.round} из ${step.rounds}`
        );
    }

    return parts.join(" · ");
}

/** Подпись кнопки, когда отдыха нет или он закончился: что начнётся
 *  дальше — круг, сет или комплекс. */
function describeNextStart(step: RunStep, nextStep: RunStep): string {
    switch (step.restKind) {
        case "between-rounds":
            return step.roundsAreCircles
                ? "Начать следующий круг"
                : "Начать следующий подход";

        case "between-sets":
            return nextStep.showSet
                ? "Начать следующий сет"
                : "Начать следующее упражнение";

        case "between-blocks":
            return "Начать следующий комплекс";

        default:
            return "Начать следующий подход";
    }
}

/** Сколько подходов на экране: «Подход 3 из 12» или «Подходы 3–5 из 12». */
function describeStepRange(chunk: RunStep[], total: number): string {
    const first = chunk[0].index + 1;
    const last = chunk[chunk.length - 1].index + 1;

    return first === last
        ? `Подход ${first} из ${total}`
        : `Подходы ${first}–${last} из ${total}`;
}

// =====================================================================
// Результат шага: сколько повторений или секунд человек сделал
// =====================================================================

function Stepper({
    value,
    ariaLabel,
    onChange,
}: {
    value: number;
    ariaLabel: string;
    onChange: (value: number) => void;
}) {
    return (
        <div className="program-scheme-run__stepper">
            <button
                type="button"
                className="program-scheme-run__stepper-button"
                aria-label="Меньше"
                onClick={() => onChange(Math.max(0, value - 1))}
            >
                −
            </button>

            <input
                type="number"
                inputMode="numeric"
                min={0}
                max={MAX_RESULT}
                className="program-scheme-run__stepper-input"
                aria-label={ariaLabel}
                value={value}
                onChange={(event) => onChange(Number(event.target.value) || 0)}
            />

            <button
                type="button"
                className="program-scheme-run__stepper-button"
                aria-label="Больше"
                onClick={() => onChange(Math.min(MAX_RESULT, value + 1))}
            >
                +
            </button>
        </div>
    );
}

type TogetherRows = {
    groupKey: string;
    name: string;
    weight?: React.ReactNode;
    value: number;
}[];

/**
 * Результат подхода: сколько повторений или секунд. У упражнения на
 * время, где автор включил «Считать повторения», — ещё и сколько
 * повторений сделано за это время.
 */
function ResultField({
    step,
    value,
    repsValue,
    label,
    onChange,
    onRepsChange,
    togetherRows,
    onTogetherRepsChange,
    weight,
}: {
    step: RunStep;
    value: number;
    repsValue: number;
    label: string;
    onChange: (value: number) => void;
    onRepsChange: (value: number) => void;

    /** EMOM «все вместе»: повторения каждого упражнения интервала. */
    togetherRows?: TogetherRows;
    onTogetherRepsChange?: (groupKey: string, value: number) => void;

    /** Фактический вес подхода; у «все вместе» — в строках. */
    weight?: React.ReactNode;
}) {
    // У AMRAP и EMOM время известно (таймер) — спрашиваем только
    // повторения.
    const isAmrap = isRepsOnlyTimedKind(step.targetKind);
    const { extras, onExtra } = useContext(CardioExtraContext);
    const cardio = cardioMeasureOfItem(step.item);

    if (cardio) {
        return (
            <div className="program-scheme-run__result">
                <p className="program-scheme-run__result-label">{label}</p>

                <CardioResult
                    kind={step.targetKind}
                    measure={cardio}
                    value={value}
                    extra={stepExtra(step, extras)}
                    onValue={onChange}
                    onExtra={(next) => onExtra(step, next)}
                />
            </div>
        );
    }

    return (
        <div className="program-scheme-run__result">
            <p className="program-scheme-run__result-label">{label}</p>

            {
                // У AMRAP время известно (таймер) — спрашиваем только
                // повторения.
                !isAmrap && (
                    <>
                        <Stepper
                            value={value}
                            ariaLabel={
                                isTimedKind(step.targetKind) ||
                                step.item.target?.unit === "seconds"
                                    ? "Сколько секунд выполнялось"
                                    : "Сколько повторений сделано"
                            }
                            onChange={onChange}
                        />

                        <p className="program-scheme-run__result-unit">
                            {resultUnit(step.targetKind, value, step.item.target?.unit)}
                        </p>
                    </>
                )
            }

            {
                togetherRows && onTogetherRepsChange && (
                    <>
                        {
                            togetherRows.map((row) => (
                                <div
                                    key={row.groupKey}
                                    className="program-scheme-run__emom-row"
                                >
                                    <p className="program-scheme-run__emom-name">
                                        {row.name}
                                    </p>

                                    <Stepper
                                        value={row.value}
                                        ariaLabel={`Сколько повторений: ${row.name}`}
                                        onChange={(next) =>
                                            onTogetherRepsChange(
                                                row.groupKey,
                                                next
                                            )
                                        }
                                    />

                                    <p className="program-scheme-run__result-unit">
                                        {resultUnit("reps", row.value)}
                                    </p>

                                    {row.weight}
                                </div>
                            ))
                        }
                    </>
                )
            }

            {
                step.trackReps && !togetherRows && (
                    <>
                        {
                            !isAmrap && (
                                <p className="program-scheme-run__result-label">
                                    Сколько повторений сделали за это время
                                </p>
                            )
                        }

                        <Stepper
                            value={repsValue}
                            ariaLabel="Сколько повторений сделано за это время"
                            onChange={onRepsChange}
                        />

                        <p className="program-scheme-run__result-unit">
                            {resultUnit("reps", repsValue)}
                        </p>
                    </>
                )
            }

            {weight}
        </div>
    );
}

/**
 * Результаты шагов, которые человек видит на отдыхе и в конце: один
 * шаг или упражнения круга (сета), которые делались подряд без отдыха, —
 * у каждого своё поле результата.
 */
function ChunkResults({
    chunk,
    state,
    labelOf,
    onResult,
    onReps,
    togetherRowsOf,
    onTogetherReps,
    renderWeight,
}: {
    chunk: RunStep[];
    state: RunState;

    /** Подпись поля результата; isChunk — упражнений несколько. */
    labelOf: (step: RunStep, isChunk: boolean) => string;
    onResult: (step: RunStep, value: number) => void;
    onReps: (step: RunStep, value: number) => void;
    togetherRowsOf: (step: RunStep) => TogetherRows | undefined;
    onTogetherReps: (step: RunStep, groupKey: string, value: number) => void;
    renderWeight: RenderWeight;
}) {
    const isChunk = chunk.length > 1;

    return (
        <div
            className={
                isChunk
                    ? "program-scheme-run__lap-results"
                    : "program-scheme-run__lap-results program-scheme-run__lap-results--single"
            }
        >
            {
                chunk.map((item) => (
                    <div key={item.index} className="program-scheme-run__lap-result">
                        <ResultField
                            step={item}
                            value={state.results[item.index] ?? item.targetValue}
                            repsValue={
                                state.repsResults[item.index] ?? item.targetReps
                            }
                            label={labelOf(item, isChunk)}
                            onChange={(value) => onResult(item, value)}
                            onRepsChange={(value) => onReps(item, value)}
                            togetherRows={togetherRowsOf(item)}
                            onTogetherRepsChange={(groupKey, value) =>
                                onTogetherReps(item, groupKey, value)
                            }
                            weight={!item.together && renderWeight(item)}
                        />
                    </div>
                ))
            }
        </div>
    );
}

// =====================================================================
// Экран перед стартом
// =====================================================================

function IntroScreen({
    scheme,
    programTitle,
    steps,
    saved,
    isAdjusted,
    prepareTo,
    showPhoto,
    onShowPhotoChange,
    onStart,
    onResume,
}: {
    scheme: ProgramScheme;
    programTitle: string;
    steps: RunStep[];
    saved: RunState | null;
    isAdjusted: boolean;

    /** Страница настройки схемы; у комплексов её нет. */
    prepareTo?: string;

    /** Показывать ли фото упражнений во время прохождения. */
    showPhoto: boolean;
    onShowPhotoChange: (value: boolean) => void;
    onStart: () => void;
    onResume: () => void;
}) {
    const restMinutes = Math.round(totalRestSeconds(steps) / 60);

    return (
        <div className="program-scheme-run__panel">
            <p className="program-scheme-run__eyebrow">{programTitle}</p>
            <h1 className="program-scheme-run__title">
                {scheme.name || "Схема"}
            </h1>

            <p className="program-scheme-run__lead">
                Приложение будет вести вас по схеме: покажет упражнение,
                включит таймер отдыха, а после каждого подхода вы отметите,
                сколько сделали. Экран не будет гаснуть, пока вы тренируетесь.
            </p>

            {
                prepareTo && (
                    <p className="program-scheme-run__hint">
                        {isAdjusted ? "Схема с вашими изменениями. " : ""}
                        <Link to={prepareTo}>Изменить настройки</Link>
                    </p>
                )
            }

            <ul className="program-scheme-run__facts">
                <li>Всего подходов: {steps.length}</li>
                {
                    restMinutes > 0 && (
                        <li>Отдых суммарно: около {restMinutes} мин</li>
                    )
                }
            </ul>

            <div className="program-scheme-run__overview">
                {
                    scheme.blocks
                        .filter((block) => block.items.length > 0)
                        .map((block, index) => (
                            <div key={block.id}>
                                <p className="program-scheme-run__overview-title">
                                    {block.title.trim() || `Комплекс ${index + 1}`}
                                </p>

                                {
                                    describeAutoBlock(block).map((line) => (
                                        <p
                                            key={line}
                                            className="program-scheme-run__overview-line"
                                        >
                                            {line}
                                        </p>
                                    ))
                                }
                            </div>
                        ))
                }
            </div>

            <Switch
                id="program-scheme-run-show-photo"
                checked={showPhoto}
                onChange={onShowPhotoChange}
                label="Показывать фото упражнений"
                description="Можно переключить и во время прохождения"
            />

            <div className="program-scheme-run__actions">
                {
                    saved && (
                        <Button
                            className="program-scheme-run__big-button"
                            onClick={onResume}
                        >
                            {
                                saved.phase === "finished"
                                    ? "Открыть итог прошлого прохождения"
                                    : `Продолжить — шаг ${saved.stepIndex + 1} из ${steps.length}`
                            }
                        </Button>
                    )
                }

                <Button
                    className="program-scheme-run__big-button"
                    variant={saved ? "secondary" : "primary"}
                    onClick={onStart}
                >
                    {saved ? "Начать заново" : "Начать"}
                </Button>
            </div>
        </div>
    );
}

// =====================================================================
// Рабочий экран: упражнение, цель, секундомер
// =====================================================================

/** Сколько секунд показывается фото, если упражнений несколько. */
const PHOTO_SECONDS = 5;

/**
 * Фото упражнения. Если упражнений несколько (EMOM «все вместе»), фото
 * сменяют друг друга по кругу через PHOTO_SECONDS секунд. Видео в
 * помощнике не показывается.
 */
function ExercisePhoto({ exercises }: { exercises: Exercise[] }) {
    const withPhoto = exercises.filter((exercise) => exercise.photoUrl);
    const several = withPhoto.length > 1;

    const [index, setIndex] = useState(0);

    const current = withPhoto.length > 0
        ? withPhoto[index % withPhoto.length]
        : undefined;

    useEffect(() => {
        if (!several) {
            return;
        }

        const timer = window.setTimeout(
            () => setIndex((value) => value + 1),
            PHOTO_SECONDS * 1000
        );

        return () => window.clearTimeout(timer);
    }, [several, index]);

    if (!current) {
        return null;
    }

    return (
        <>
            <img
                className="program-scheme-run__media"
                src={current.photoUrl}
                alt={current.name}
            />

            {
                several && (
                    <p className="program-scheme-run__media-caption">
                        {current.name}
                    </p>
                )
            }
        </>
    );
}

function WorkScreen({
    step,
    nextStep,
    name,
    exercises,
    showPhoto,
    state,
    now,
    nameOf,
    onStartTimer,
    onEmomReps,
    onDone,
    onSideDone,
    emomEntries,
    weightOf,
    renderWeight,
}: {
    step: RunStep;
    nextStep: RunStep | undefined;
    name: string;
    /** Упражнения шага: у EMOM «все вместе» их несколько. */
    exercises: Exercise[];

    /** Показывать ли фото упражнения (настройка человека). */
    showPhoto: boolean;
    state: RunState;
    now: number;
    nameOf: (item: ProgramBlockItem) => string;
    onStartTimer: () => void;
    onEmomReps: (groupKey: string, value: number) => void;
    onDone: () => void;

    /** Первая сторона подхода «на каждую сторону» сделана. */
    onSideDone: () => void;

    /** Упражнения EMOM-сета для окошек повторений. */
    emomEntries: EmomPanelEntry[];
    weightOf: WeightOf;
    renderWeight: RenderWeight;
}) {
    const position = describePosition(step);
    const isTimed = isTimedKind(step.targetKind);
    const isAmrap = step.targetKind === "amrap";
    const isEmom = step.targetKind === "emom";

    // EMOM: следующий подход (или следующее упражнение сета) начнётся
    // сам.
    const continuesToNext = emomContinues(step, nextStep);
    const timerStarted = state.workStartedAt !== undefined;
    const elapsed = timerStarted
        ? Math.max(0, Math.floor((now - state.workStartedAt!) / 1000))
        : 0;
    const remaining = step.targetValue - elapsed;

    // «На каждую сторону»: какая сторона сейчас.
    const twoSided = isTwoSidedStep(step);
    const secondSide = state.firstSide?.stepIndex === step.index;

    return (
        <div className="program-scheme-run__panel">
            {
                position && (
                    <p className="program-scheme-run__eyebrow">{position}</p>
                )
            }

            <h1 className="program-scheme-run__exercise">{name}</h1>

            {
                twoSided && (
                    <p className="program-scheme-run__side" role="status">
                        {secondSide ? "Вторая сторона" : "Первая сторона"}
                    </p>
                )
            }

            {
                // Вес — выше фото: его нужно подготовить до подхода.
                // У «все вместе» вес указан у каждого упражнения ниже.
                !step.together && renderWeight(step)
            }

            {
                showPhoto && (
                    <ExercisePhoto key={step.index} exercises={exercises} />
                )
            }

            {
                isTimed && timerStarted ? (
                    <div className="program-scheme-run__target">
                        <p
                            className={
                                remaining > 0
                                    ? "program-scheme-run__clock"
                                    : "program-scheme-run__clock program-scheme-run__clock--over"
                            }
                            aria-live="off"
                        >
                            {
                                remaining > 0
                                    ? formatClock(remaining)
                                    : isAmrap || isEmom
                                      ? formatClock(0)
                                      : `+${formatClock(-remaining)}`
                            }
                        </p>

                        <p className="program-scheme-run__target-note">
                            {
                                isEmom
                                    ? continuesToNext && nextStep
                                        ? nextStep.groupKey === step.groupKey
                                            ? "Когда таймер дойдёт до нуля, следующий подход начнётся сам"
                                            : `Когда таймер дойдёт до нуля, начнётся: ${describeStepName(nextStep, nameOf)}`
                                        : "Это последний интервал: на нуле таймера он закончится"
                                    : isAmrap
                                      ? remaining > 0
                                          ? "Сделайте как можно больше повторений"
                                          : "Время вышло — нажмите «Готово»"
                                      : remaining > 0
                                      ? `Цель: ${formatTarget(step.item.target)}`
                                      : twoSided && !secondSide
                                        ? "Время вышло — пора менять сторону"
                                        : "Цель выполнена — можно продолжать дольше"
                            }
                        </p>
                    </div>
                ) : (
                    <div className="program-scheme-run__target">
                        <p className="program-scheme-run__target-value">
                            {formatTarget(step.item.target)}
                        </p>

                        <p className="program-scheme-run__target-note">
                            {
                                step.targetKind === "percent_max"
                                    ? "Вашего максимума здесь ещё нет — сделайте, сколько получится, и впишите результат"
                                    : step.targetKind === "max"
                                    ? "Сделайте свой максимум"
                                    : isEmom
                                      ? "Каждый подход — отсчёт с этого времени, таймер перезапускается сам"
                                      : isAmrap
                                        ? "Сделайте как можно больше повторений за это время"
                                        : "Ориентир — сделайте столько, сколько получится"
                            }
                        </p>
                    </div>
                )
            }

            {
                // EMOM: окошки с повторениями — и до старта, и во время
                // выполнения; по одному на каждое упражнение сета. На
                // нуле таймера значение упражнения запоминается как
                // результат его подхода.
                isEmom && (
                    <div className="program-scheme-run__result">
                        <p className="program-scheme-run__result-label">
                            {
                                timerStarted
                                    ? "Повторения — запомнятся на нуле таймера"
                                    : step.together
                                      ? "Сколько повторений каждого упражнения вы планируете сделать за интервал"
                                      : emomEntries.length > 1
                                      ? "Сколько повторений вы планируете делать в каждом упражнении"
                                      : "Сколько повторений вы планируете делать в каждом подходе"
                            }
                        </p>

                        {
                            emomEntries.map((emomEntry) => {
                                const reps = emomRepsFor(
                                    state,
                                    emomEntry.groupKey,
                                    emomEntry.reps
                                );

                                // «Все вместе» — делаются сразу все.
                                const current =
                                    !step.together &&
                                    emomEntry.groupKey === step.groupKey;
                                const exerciseName = nameOf(emomEntry.item);

                                return (
                                    <div
                                        key={emomEntry.groupKey}
                                        className={
                                            current
                                                ? "program-scheme-run__emom-row program-scheme-run__emom-row--current"
                                                : step.together
                                                  ? "program-scheme-run__emom-row"
                                                  : "program-scheme-run__emom-row program-scheme-run__emom-row--dim"
                                        }
                                        aria-current={current ? "true" : undefined}
                                    >
                                        {
                                            emomEntries.length > 1 && (
                                                <p className="program-scheme-run__emom-name">
                                                    {exerciseName}
                                                    {
                                                        current && timerStarted
                                                            ? " — сейчас"
                                                            : ""
                                                    }
                                                </p>
                                            )
                                        }

                                        <Stepper
                                            value={reps}
                                            ariaLabel={`Сколько повторений: ${exerciseName}`}
                                            onChange={(value) =>
                                                onEmomReps(
                                                    emomEntry.groupKey,
                                                    value
                                                )
                                            }
                                        />

                                        <p className="program-scheme-run__result-unit">
                                            {resultUnit("reps", reps)}
                                        </p>

                                        {
                                            // «Все вместе»: вес у каждого свой.
                                            step.together &&
                                                renderWeight(step, emomEntry.groupKey)
                                        }
                                    </div>
                                );
                            })
                        }
                    </div>
                )
            }

            {
                step.item.load && (
                    <p className="program-scheme-run__note">{step.item.load}</p>
                )
            }

            {
                isTimed && !timerStarted ? (
                    <Button
                        className="program-scheme-run__big-button"
                        onClick={onStartTimer}
                    >
                        Старт
                    </Button>
                ) : isEmom ? (
                    // Подходы EMOM заканчиваются сами; кнопка — на случай,
                    // если нужно остановиться раньше.
                    <Button variant="secondary" onClick={onDone}>
                        Закончить досрочно
                    </Button>
                ) : (
                    <Button
                        className="program-scheme-run__big-button"
                        onClick={
                            twoSided && !secondSide ? onSideDone : onDone
                        }
                    >
                        {
                            twoSided && !secondSide
                                ? "Другая сторона"
                                : "Готово"
                        }
                    </Button>
                )
            }

            <p className="program-scheme-run__next">
                {
                    nextStep
                        ? `Дальше: ${describeStepName(nextStep, nameOf)}, ${describeStepGoal(nextStep, nextStep.together ? 0 : weightOf(nextStep))}`
                        : "Это последний подход"
                }
            </p>
        </div>
    );
}

// =====================================================================
// Рабочий экран для упражнений подряд: круг или сет без отдыха между
// упражнениями показывается целиком, с одной кнопкой «Готово»
// =====================================================================

function ChunkWorkScreen({
    chunk,
    nextStep,
    showPhoto,
    nameOf,
    exerciseOf,
    weightOf,
    renderWeight,
    onDone,
}: {
    chunk: RunStep[];
    nextStep: RunStep | undefined;
    showPhoto: boolean;
    nameOf: (item: ProgramBlockItem) => string;
    exerciseOf: (item: ProgramBlockItem) => Exercise | undefined;
    weightOf: WeightOf;
    renderWeight: RenderWeight;
    onDone: () => void;
}) {
    const position = describePosition(chunk[0]);

    return (
        <div className="program-scheme-run__panel">
            {
                position && (
                    <p className="program-scheme-run__eyebrow">{position}</p>
                )
            }

            <h1 className="program-scheme-run__title">
                {chunk.length}{" "}
                {pluralizeRu(chunk.length, ["упражнение", "упражнения", "упражнений"])}{" "}
                подряд, без отдыха
            </h1>

            <ol className="program-scheme-run__lap-list">
                {
                    chunk.map((item) => {
                        const exercise = exerciseOf(item.item);

                        return (
                            <li key={item.index} className="program-scheme-run__lap-item">
                                <p className="program-scheme-run__lap-name">
                                    {nameOf(item.item)}
                                </p>

                                <p className="program-scheme-run__lap-target">
                                    {formatTarget(item.item.target)}
                                </p>

                                {
                                    item.targetKind === "percent_max" ? (
                                        <p className="program-scheme-run__target-note">
                                            Вашего максимума здесь ещё нет — сделайте, сколько получится, и впишите результат
                                        </p>
                                    ) : item.targetKind === "max" ? (
                                        <p className="program-scheme-run__target-note">
                                            Сделайте свой максимум
                                        </p>
                                    ) : null
                                }

                                {renderWeight(item)}

                                {
                                    showPhoto && exercise && (
                                        <ExercisePhoto
                                            key={item.index}
                                            exercises={[exercise]}
                                        />
                                    )
                                }

                                {
                                    item.item.load && (
                                        <p className="program-scheme-run__note">
                                            {item.item.load}
                                        </p>
                                    )
                                }
                            </li>
                        );
                    })
                }
            </ol>

            <Button className="program-scheme-run__big-button" onClick={onDone}>
                Готово
            </Button>

            <p className="program-scheme-run__hint">
                После «Готово» можно будет поправить, сколько вы сделали в каждом
                упражнении, — пока идёт отдых.
            </p>

            <p className="program-scheme-run__next">
                {
                    nextStep
                        ? `Дальше: ${describeStepName(nextStep, nameOf)}, ${describeStepGoal(nextStep, nextStep.together ? 0 : weightOf(nextStep))}`
                        : "Это последние упражнения схемы"
                }
            </p>
        </div>
    );
}

// =====================================================================
// Отдых: таймер и отметка результата только что сделанного подхода
// (или нескольких упражнений подряд)
// =====================================================================

function RestScreen({
    chunk,
    nextStep,
    state,
    now,
    nameOf,
    onResult,
    onReps,
    togetherRowsOf,
    onTogetherReps,
    onExtend,
    onNext,
    weightOf,
    renderWeight,
}: {
    /** Что только что сделано: один шаг или упражнения круга подряд; у
     *  последнего — отдых. */
    chunk: RunStep[];
    nextStep: RunStep;
    state: RunState;
    now: number;
    nameOf: (item: ProgramBlockItem) => string;
    onResult: (step: RunStep, value: number) => void;
    onReps: (step: RunStep, value: number) => void;
    togetherRowsOf: (step: RunStep) => TogetherRows | undefined;
    onTogetherReps: (step: RunStep, groupKey: string, value: number) => void;
    onExtend: () => void;
    onNext: () => void;
    weightOf: WeightOf;
    renderWeight: RenderWeight;
}) {
    const step = chunk[chunk.length - 1];
    const hasTimer = state.restEndsAt !== undefined;
    const remaining = restRemainingSeconds(state, now);
    const isOver = hasTimer && remaining <= 0;
    const chunkPosition = chunk.length > 1 ? describePosition(step) : "";

    return (
        <div className="program-scheme-run__panel">
            <p className="program-scheme-run__eyebrow">
                {
                    [
                        hasTimer
                            ? "Отдых"
                            : chunk.length > 1
                              ? "Отметьте результаты"
                              : "Отметьте результат",
                        chunkPosition,
                    ]
                        .filter(Boolean)
                        .join(" · ")
                }
            </p>

            {
                hasTimer && (
                    <>
                        <p
                            className={
                                isOver
                                    ? "program-scheme-run__clock program-scheme-run__clock--over"
                                    : "program-scheme-run__clock"
                            }
                            aria-live="off"
                        >
                            {isOver ? "0:00" : formatClock(remaining)}
                        </p>

                        <p className="program-scheme-run__target-note">
                            {
                                isOver
                                    ? "Отдых закончен — пора продолжать"
                                    : `Отдых по плану: ${formatDuration(step.restAfter ?? 0)}`
                            }
                        </p>
                    </>
                )
            }

            <ChunkResults
                chunk={chunk}
                state={state}
                labelOf={(item, isChunk) =>
                    `Сколько вы сделали: ${
                        isChunk
                            ? describeStepName(item, nameOf)
                            : [describeStepName(item, nameOf), describePosition(item)]
                                  .filter(Boolean)
                                  .join(" — ")
                    }`
                }
                onResult={onResult}
                onReps={onReps}
                togetherRowsOf={togetherRowsOf}
                onTogetherReps={onTogetherReps}
                renderWeight={renderWeight}
            />

            <div className="program-scheme-run__next-card">
                <p className="program-scheme-run__next-label">Дальше</p>
                <p className="program-scheme-run__next-name">
                    {describeStepName(nextStep, nameOf)}
                </p>
                <p className="program-scheme-run__next-meta">
                    {
                        [
                            describePosition(nextStep),
                            describeStepGoal(
                                nextStep,
                                nextStep.together ? 0 : weightOf(nextStep)
                            ),
                            ...(nextStep.together ?? []).map((entry) => {
                                const weight = weightOf(nextStep, entry.groupKey);

                                return (
                                    weight !== 0 &&
                                    withWeight(nameOf(entry.item), weight, isApparatusItem(entry.item))
                                );
                            }),
                        ]
                            .filter(Boolean)
                            .join(" · ")
                    }
                </p>
            </div>

            <div className="program-scheme-run__actions">
                <Button
                    className="program-scheme-run__big-button"
                    onClick={onNext}
                >
                    {
                        !hasTimer || isOver
                            ? describeNextStart(step, nextStep)
                            : "Пропустить отдых"
                    }
                </Button>

                {
                    hasTimer && !isOver && (
                        <Button
                            className="program-scheme-run__big-button"
                            variant="secondary"
                            onClick={onExtend}
                        >
                            +{EXTRA_REST_SECONDS} секунд
                        </Button>
                    )
                }
            </div>
        </div>
    );
}

// =====================================================================
// Конец: результат последнего подхода и итог
// =====================================================================

function FinishScreen({
    chunk,
    state,
    nameOf,
    description,
    backTo,
    onResult,
    onReps,
    togetherRowsOf,
    onTogetherReps,
    onCreateEntry,
    onRestart,
    onClose,
    extra,
    createEntryHint,
    renderWeight,
}: {
    /** Последний шаг схемы или упражнения последнего круга, которые
     *  делались подряд без отдыха. */
    chunk: RunStep[];
    state: RunState;
    nameOf: (item: ProgramBlockItem) => string;
    renderWeight: RenderWeight;

    /** Блок под итогом тренировки (результат комплекса). */
    extra?: React.ReactNode;

    /** Пояснение под кнопкой «Сделать запись в дневнике». */
    createEntryHint?: string;
    togetherRowsOf: (step: RunStep) => TogetherRows | undefined;
    onTogetherReps: (step: RunStep, groupKey: string, value: number) => void;

    /** Текст итога тренировки. */
    description: string;
    backTo: string;
    onResult: (step: RunStep, value: number) => void;
    onReps: (step: RunStep, value: number) => void;
    onCreateEntry: () => void;
    onRestart: () => void;
    onClose: () => void;
}) {

    return (
        <div className="program-scheme-run__panel">
            <p className="program-scheme-run__eyebrow">Схема выполнена</p>
            <h1 className="program-scheme-run__title">Отличная работа!</h1>

            <ChunkResults
                chunk={chunk}
                state={state}
                labelOf={(item, isChunk) =>
                    isChunk
                        ? `Сколько вы сделали: ${describeStepName(item, nameOf)}`
                        : `Последний подход — сколько вы сделали: ${describeStepName(item, nameOf)}`
                }
                onResult={onResult}
                onReps={onReps}
                togetherRowsOf={togetherRowsOf}
                onTogetherReps={onTogetherReps}
                renderWeight={renderWeight}
            />

            <h2 className="program-scheme-run__subtitle">Итог тренировки</h2>

            <div className="program-scheme-run__description">
                {renderRichText(description)}
            </div>

            {extra}

            <div className="program-scheme-run__actions">
                <Button
                    className="program-scheme-run__big-button"
                    onClick={onCreateEntry}
                >
                    Сделать запись в дневнике
                </Button>

                {
                    createEntryHint && (
                        <p className="program-scheme-run__hint">
                            {createEntryHint}
                        </p>
                    )
                }

                <Link to={backTo} onClick={onClose}>
                    <Button
                        className="program-scheme-run__big-button"
                        variant="secondary"
                    >
                        Вернуться к схеме
                    </Button>
                </Link>

                <Button
                    className="program-scheme-run__big-button"
                    variant="secondary"
                    onClick={onRestart}
                >
                    Пройти заново
                </Button>
            </div>
        </div>
    );
}

// =====================================================================
// Само прохождение (монтируется, когда схема загружена и годится)
// =====================================================================

/**
 * Прохождение схемы. Используется и для схем программ, и для комплексов
 * каталога (pages/ComplexRun): у комплекса programTitle — его название,
 * isComplex включает «комплексные» тексты, а запись дневника не
 * привязывается к программе.
 */
export function RunScreen({
    ids,
    programTitle,
    sectionId,
    sectionName,
    scheme,
    steps,
    backTo,
    complexDef,
    librarySchemeId,
    keepsScheme = false,
    isAdjusted = false,
    prepareTo,
}: {
    ids: RunIds;
    programTitle: string;

    /** Id раздела программы, в котором лежит схема (для записи дневника). */
    sectionId?: string;

    sectionName: string | undefined;
    scheme: ProgramScheme;
    steps: RunStep[];
    backTo: string;

    /** Комплекс каталога, если проходится он, а не схема программы. */
    complexDef?: Complex;

    /** Id схемы из раздела «Схемы», если проходится она: запись
     *  дневника привязывается к ней, а не к программе; programTitle —
     *  название схемы. */
    librarySchemeId?: string;

    /** Сохранять схему вместе с прохождением: человек мог настроить её
     *  под себя, и продолжать нужно по той же. */
    keepsScheme?: boolean;
    isAdjusted?: boolean;
    prepareTo?: string;
}) {
    const isComplex = complexDef !== undefined;
    const isLibraryScheme = librarySchemeId !== undefined;

    // Результат комплекса: показатели, которые помощник не считает
    // (человек вводит их на экране завершения), и что в них не так.
    const [manualResult, setManualResult] = useState<ManualResultFields>({});
    const [resultError, setResultError] = useState<string | null>(null);

    const navigate = useNavigate();
    const { exercises } = useExercises();

    // Незавершённое прохождение этой схемы: предлагаем продолжить.
    const [saved, setSaved] = useState<RunState | null>(() =>
        readSavedRun(ids, steps.length)
    );
    const [state, setState] = useState<RunState | null>(null);

    // Для каких шагов и фаз сигнал уже прозвучал (чтобы не повторять и
    // не сигналить при возвращении на уже закончившийся отдых).
    const signalledRef = useRef<string>("");

    const now = useNow(state !== null && state.phase !== "finished");

    useWakeLock(state !== null);

    const [showPhoto, setShowPhoto] = useRunPhotoPreference();

    // Прогресс сохраняется при каждом изменении.
    useEffect(() => {
        if (state) {
            writeSavedRun(state);
        }
    }, [state]);

    const exerciseById = useMemo(
        () => new Map(exercises.map((exercise) => [exercise.id, exercise])),
        [exercises]
    );

    function exerciseOf(item: ProgramBlockItem): Exercise | undefined {
        return item.kind === "exercise"
            ? exerciseById.get(item.exerciseId)
            : undefined;
    }

    // EMOM «все вместе»: повторения каждого упражнения интервала —
    // для правки на экране отдыха и в конце.
    function togetherRowsOf(target: RunStep): TogetherRows | undefined {
        return target.together?.map((entry) => ({
            groupKey: entry.groupKey,
            name: nameOf(entry.item),
            weight: renderWeight(target, entry.groupKey),
            value:
                state?.togetherReps?.[target.index]?.[entry.groupKey] ??
                entry.reps,
        }));
    }

    const currentWeight: WeightOf = (target, groupKey) =>
        weightOf(state ?? {}, steps, target.index, groupKey);

    const renderWeight: RenderWeight = (target, groupKey = target.groupKey) => {
        // У кардио и растяжки веса нет.
        if (cardioMeasureOfItem(target.item) || isStretchingItem(target.item)) {
            return null;
        }

        const entry = target.together?.find(
            (item) => item.groupKey === groupKey
        );

        return (
            <WeightControl
                // У другого подхода — своя кнопка, снова свёрнутая.
                key={`${target.index}:${groupKey}`}
                value={currentWeight(target, groupKey)}
                planned={(entry ? entry.weight : target.weight) ?? 0}
                exerciseName={nameOf((entry ?? target).item)}
                apparatus={isApparatusItem((entry ?? target).item)}
                onChange={(value) =>
                    update((current) =>
                        setStepWeight(current, steps, target.index, value, groupKey)
                    )
                }
            />
        );
    };

    function nameOf(item: ProgramBlockItem): string {
        return item.kind === "exercise"
            ? exerciseById.get(item.exerciseId)?.name ?? "Упражнение"
            : item.text;
    }

    const step = state ? steps[state.stepIndex] : undefined;

    // Сигнал: закончился отдых или выполнено время упражнения на время.
    const restOver =
        state?.phase === "rest" &&
        state.restEndsAt !== undefined &&
        now >= state.restEndsAt;

    const timedOver =
        state?.phase === "work" &&
        step !== undefined &&
        isTimedKind(step.targetKind) &&
        step.targetKind !== "emom" &&
        state.workStartedAt !== undefined &&
        (now - state.workStartedAt) / 1000 >= step.targetValue;

    useEffect(() => {
        if (!state || (!restOver && !timedOver)) {
            return;
        }

        const key = `${state.stepIndex}:${state.phase}`;

        if (signalledRef.current !== key) {
            signalledRef.current = key;
            playSignal();
        }
    }, [state, restOver, timedOver]);

    // EMOM: на нуле таймера подход записывается, и следующий начинается
    // сам (или упражнение заканчивается). Сигнал — на каждом нуле.
    useEffect(() => {
        if (!state || state.phase !== "work") {
            return;
        }

        const advanced = advanceEmom(state, steps, now);

        if (advanced !== state) {
            playSignal();
            setState(advanced);
        }
    }, [now, state, steps]);

    function update(change: (current: RunState) => RunState) {
        setState((current) => (current ? change(current) : current));
    }

    function newRun(): RunState {
        const run = createRun(ids, Date.now());

        return keepsScheme ? { ...run, scheme } : run;
    }

    function handleStart() {
        unlockSignal();
        clearSavedRun(ids);
        setSaved(null);
        signalledRef.current = "";
        setManualResult({});
        setResultError(null);
        setState(newRun());
    }

    function handleResume() {
        if (!saved) {
            return;
        }

        unlockSignal();

        // Если отдых успел закончиться, пока вкладка была закрыта, —
        // сигнал для него уже не нужен.
        signalledRef.current = `${saved.stepIndex}:${saved.phase}`;

        // EMOM нельзя «догонять»: пока вкладка была закрыта, интервалы
        // не выполнялись — подход начнётся заново по «Старту».
        const resumed =
            saved.phase === "work" &&
            steps[saved.stepIndex]?.targetKind === "emom"
                ? { ...saved, workStartedAt: undefined }
                : saved;

        setState(resumed);
        setSaved(null);
    }

    function handleAbort() {
        if (
            !window.confirm(
                "Прервать прохождение? Отмеченные результаты будут потеряны."
            )
        ) {
            return;
        }

        clearSavedRun(ids);
        navigate(backTo);
    }

    /**
     * Переход к созданию записи в дневнике с получившейся схемой и
     * выбранными программой, разделом и схемой программы. Описание
     * остаётся пустым — для впечатлений. Сохранённое прохождение
     * не стираем: если человек откажется заменять свой черновик записи,
     * итог можно будет открыть снова.
     */
    function handleCreateEntry() {
        if (!state) {
            return;
        }

        const actual = buildActualScheme(scheme, state);
        const sectionLabel = sectionName?.trim();
        const schemeLabel = scheme.name.trim();

        const workoutPrefill: WorkoutEntryPrefill = {
            title: isComplex || isLibraryScheme
                ? programTitle
                : // «Программа — раздел — схема»; раздела нет — без него.
                  [programTitle, sectionLabel, schemeLabel]
                      .filter(Boolean)
                      .join(" — "),
            // У комплекса каталога блоки без названия называем его
            // именем: иначе в записи будет непонятно, что это.
            scheme: isComplex
                ? {
                      ...actual,
                      blocks: actual.blocks.map((block) => ({
                          ...block,
                          title: block.title.trim() || programTitle,
                      })),
                  }
                : actual,
            // Схема из раздела «Схемы»: запись привязывается к ней.
            ...(isLibraryScheme
                ? {
                      librarySchemeId,
                      librarySchemeName: programTitle,
                  }
                : {}),
            // Комплекс каталога и схема из раздела «Схемы» — не программа:
            // к ней запись не привязываем.
            ...(isComplex || isLibraryScheme
                ? {}
                : {
                      programId: ids.programId,
                      programSection: sectionLabel ?? "",
                      programScheme: schemeLabel,
                      programSectionId: sectionId ?? "",
                      programSchemeId: ids.schemeId,
                  }),
        };

        // Результат комплекса ждёт новой записи: форма записи после
        // сохранения привяжет к ней выполнение (AddWorkoutEntry).
        let complexCompletion: object | undefined;

        if (complexDef) {
            const problem = validateManualResult(
                complexDef.resultMetrics,
                manualResult
            );

            if (problem) {
                setResultError(problem);
                return;
            }

            // Выполнение привязывается к записи всегда — даже если вносить
            // в него нечего: иначе запись не подтверждала бы комплекс.
            complexCompletion = {
                complexId: complexDef.id,
                complexName: complexDef.name,
                ...buildRunResultFields(
                    complexDef.resultMetrics,
                    computeRunTotals(steps, state, Date.now())
                ),
                ...pickManualFields(complexDef.resultMetrics, manualResult),
            };
        }

        navigate("/diary/create/workout", {
            state: {
                workoutPrefill,
                ...(complexCompletion ? { complexCompletion } : {}),
            },
        });
    }

    function handleRestart() {
        clearSavedRun(ids);
        signalledRef.current = "";
        setManualResult({});
        setResultError(null);
        setState(newRun());
    }

    if (!state || !step) {
        return (
            <IntroScreen
                scheme={scheme}
                programTitle={isComplex ? "Комплекс" : programTitle}
                steps={steps}
                saved={saved}
                isAdjusted={isAdjusted}
                prepareTo={prepareTo}
                showPhoto={showPhoto}
                onShowPhotoChange={setShowPhoto}
                onStart={handleStart}
                onResume={handleResume}
            />
        );
    }

    // Упражнения без отдыха между ними идут одной пачкой: на экране все
    // сразу (см. visibleRunSteps). После пачки — отдых и следующий шаг.
    const chunk = visibleRunSteps(steps, state);
    const nextStep = steps[chunk[chunk.length - 1].index + 1];
    const doneSteps = state.stepIndex + (state.phase === "work" ? 0 : 1);
    const progress = Math.round((doneSteps / steps.length) * 100);

    // Текст итога на экране завершения. В запись дневника попадает не
    // он, а получившаяся схема.
    const finishDescription =
        state.phase === "finished"
            ? buildRunDescription({
                  programTitle,
                  isComplex,
                  isLibraryScheme,
                  isAdjusted,
                  sectionName,
                  schemeName: scheme.name,
                  steps,
                  results: state.results,
                  repsResults: state.repsResults,
                  togetherReps: state.togetherReps,
                  weights: state.weights,
                  extras: state.extras,
                  togetherWeights: state.togetherWeights,
                  nameOf,
                  minutes: Math.max(
                      1,
                      Math.round((now - state.startedAt) / 60000)
                  ),
              })
            : "";

    return (
        <CardioExtraContext.Provider
            value={{
                extras: state.extras,
                onExtra: (target, value) =>
                    update((current) =>
                        setStepExtra(current, target.index, value)
                    ),
            }}
        >
            <div className="program-scheme-run__session">
                <div className="program-scheme-run__topbar">
                    <span>
                        {
                            state.phase === "finished"
                                ? `Выполнено подходов: ${steps.length}`
                                : describeStepRange(chunk, steps.length)
                        }
                    </span>

                    {
                        state.phase !== "finished" && (
                            <span className="program-scheme-run__topbar-actions">
                                <button
                                    type="button"
                                    className="program-scheme-run__abort"
                                    aria-pressed={showPhoto}
                                    onClick={() => setShowPhoto(!showPhoto)}
                                >
                                    {showPhoto ? "Скрыть фото" : "Показать фото"}
                                </button>

                                <button
                                    type="button"
                                    className="program-scheme-run__abort"
                                    onClick={handleAbort}
                                >
                                    Прервать
                                </button>
                            </span>
                        )
                    }
                </div>

                <div
                    className="program-scheme-run__progress"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={progress}
                    aria-label="Прогресс прохождения схемы"
                >
                    <div
                        className="program-scheme-run__progress-bar"
                        style={{ width: `${progress}%` }}
                    />
                </div>

                {
                    state.phase === "work" && chunk.length > 1 && (
                        <ChunkWorkScreen
                            chunk={chunk}
                            nextStep={nextStep}
                            showPhoto={showPhoto}
                            nameOf={nameOf}
                            exerciseOf={exerciseOf}
                            weightOf={currentWeight}
                            renderWeight={renderWeight}
                            onDone={() => {
                                unlockSignal();
                                update((current) =>
                                    completeWork(current, steps, Date.now())
                                );
                            }}
                        />
                    )
                }

                {
                    state.phase === "work" && chunk.length === 1 && (
                        <WorkScreen
                            step={step}
                            nextStep={nextStep}
                            name={describeStepName(step, nameOf)}
                            exercises={(step.together
                                ? step.together.map((entry) =>
                                      exerciseOf(entry.item)
                                  )
                                : [exerciseOf(step.item)]
                            ).filter(
                                (exercise): exercise is Exercise =>
                                    exercise !== undefined
                            )}
                            showPhoto={showPhoto}
                            state={state}
                            now={now}
                            nameOf={nameOf}
                            onSideDone={() => {
                                unlockSignal();
                                // Для второй стороны сигнал нужен заново.
                                signalledRef.current = "";
                                update((current) =>
                                    finishFirstSide(current, steps, Date.now())
                                );
                            }}
                            onStartTimer={() => {
                                unlockSignal();
                                update((current) =>
                                    startTimedWork(current, Date.now())
                                );
                            }}
                            emomEntries={emomPanel(steps, step)}
                            weightOf={currentWeight}
                            renderWeight={renderWeight}
                            onEmomReps={(groupKey, value) =>
                                update((current) =>
                                    setEmomReps(current, groupKey, value)
                                )
                            }
                            onDone={() => {
                                unlockSignal();
                                update((current) =>
                                    completeWork(current, steps, Date.now())
                                );
                            }}
                        />
                    )
                }

                {
                    state.phase === "rest" && nextStep && (
                        <RestScreen
                            weightOf={currentWeight}
                            renderWeight={renderWeight}
                            chunk={chunk}
                            nextStep={nextStep}
                            state={state}
                            now={now}
                            nameOf={nameOf}
                            onResult={(target, value) =>
                                update((current) =>
                                    setStepResult(
                                        current,
                                        target.index,
                                        value,
                                        maxStepResult(target.targetKind)
                                    )
                                )
                            }
                            onReps={(target, value) =>
                                update((current) =>
                                    setStepReps(current, target.index, value)
                                )
                            }
                            togetherRowsOf={togetherRowsOf}
                            onTogetherReps={(target, groupKey, value) =>
                                update((current) =>
                                    setTogetherReps(
                                        current,
                                        target.index,
                                        groupKey,
                                        value
                                    )
                                )
                            }
                            onExtend={() =>
                                update((current) =>
                                    extendRest(current, EXTRA_REST_SECONDS, Date.now())
                                )
                            }
                            onNext={() =>
                                update((current) => goToNextStep(current, steps))
                            }
                        />
                    )
                }

                {
                    state.phase === "finished" && (
                        <FinishScreen
                            renderWeight={renderWeight}
                            chunk={chunk}
                            state={state}
                            nameOf={nameOf}
                            description={finishDescription}
                            backTo={backTo}
                            extra={
                                complexDef ? (
                                    <ComplexRunResult
                                        manual={manualResult}
                                        onManualChange={setManualResult}
                                        error={resultError}
                                        onErrorChange={setResultError}
                                        complexDef={complexDef}
                                        fields={buildRunResultFields(
                                            complexDef.resultMetrics,
                                            computeRunTotals(steps, state, now)
                                        )}
                                        scheme={buildActualScheme(scheme, state)}
                                    />
                                ) : undefined
                            }
                            createEntryHint={
                                complexDef
                                    ? "В новую запись попадёт получившаяся схема тренировки, а результат комплекса добавится к ней автоматически. Перед сохранением схему можно поправить."
                                    : isLibraryScheme
                                      ? "В запись попадёт получившаяся схема тренировки, а сама схема прикрепится к записи и появится в её истории выполнения. Перед сохранением всё можно поправить."
                                      : "В запись попадут получившаяся схема тренировки и выбранная программа. Перед сохранением всё можно поправить."
                            }
                            onResult={(target, value) =>
                                update((current) =>
                                    setStepResult(
                                        current,
                                        target.index,
                                        value,
                                        maxStepResult(target.targetKind)
                                    )
                                )
                            }
                            onReps={(target, value) =>
                                update((current) =>
                                    setStepReps(current, target.index, value)
                                )
                            }
                            togetherRowsOf={togetherRowsOf}
                            onTogetherReps={(target, groupKey, value) =>
                                update((current) =>
                                    setTogetherReps(
                                        current,
                                        target.index,
                                        groupKey,
                                        value
                                    )
                                )
                            }
                            onCreateEntry={handleCreateEntry}
                            onRestart={handleRestart}
                            onClose={() => clearSavedRun(ids)}
                        />
                    )
                }
            </div>
        </CardioExtraContext.Provider>
    );
}

/**
 * Прохождение автоматической схемы программы с таймерами:
 * - /programs/:id/schemes/:schemeId/run — схема текущей версии;
 * - /programs/:id/versions/:versionId/schemes/:schemeId/run — схема
 *   конкретной версии.
 * Страница только для вошедших пользователей. Ход прохождения хранится
 * в браузере: можно закрыть вкладку и вернуться.
 */
export default function ProgramSchemeRun() {
    const { id, versionId, schemeId } = useParams();
    const data = useProgramScheme(id, versionId, schemeId);
    const location = useLocation();

    usePageMeta(
        data.status === "ready"
            ? `Прохождение: ${data.scheme.name || "схема"} — ${data.program.title}`
            : undefined
    );

    const programId = data.status === "ready" ? data.program.id : "";
    const loadedVersionId = data.status === "ready" ? data.version.id : "";
    const original = data.status === "ready" ? data.scheme : undefined;

    // По какой схеме идти: начатое прохождение — по той, с которой его
    // начали, новое — по настроенной под себя (utils/schemeSetup), иначе
    // по схеме автора. Выбирается один раз после загрузки: пока идёт
    // тренировка, схема под ногами не меняется.
    const plan = useMemo(
        () =>
            planRun(
                {
                    programId,
                    versionId: loadedVersionId,
                    schemeId: original?.id ?? "",
                },
                original,
                (location.state as { preparedScheme?: unknown } | null)
                    ?.preparedScheme
            ),
        [programId, loadedVersionId, original, location.state]
    );
    const resolved = useResolvedPlan(plan);

    if (data.status === "loading" || resolved.isLoading) {
        return <p className="program-scheme-run__message">Загрузка…</p>;
    }

    const schemePath =
        versionId !== undefined
            ? `/programs/${id}/versions/${versionId}/schemes/${schemeId}`
            : `/programs/${id}/schemes/${schemeId}`;

    if (data.status === "missing") {
        return (
            <div className="program-scheme-run__message">
                <p>Схема не найдена.</p>
                <Link to={id ? `/programs/${id}` : "/programs"}>
                    ← К программе
                </Link>
            </div>
        );
    }

    const { program, version, section } = data;

    if (!plan) {
        return (
            <div className="program-scheme-run__message">
                <p>
                    Эту схему нельзя пройти с таймерами: автор не задал для неё
                    все данные.
                </p>
                <Link to={schemePath}>← К схеме</Link>
            </div>
        );
    }

    if (!plan.isReady) {
        return (
            <div className="program-scheme-run__message">
                <p>Настройка схемы не закончена.</p>
                <Link to={`${schemePath}/prepare`}>← Закончить настройку</Link>
            </div>
        );
    }

    const scheme = resolved.scheme!;
    const { steps } = resolved;
    const { isAdjusted } = plan;

    return (
        <div className="program-scheme-run">
            <RunScreen
                // Новая схема или версия — новое прохождение с нуля.
                key={`${program.id}/${version.id}/${scheme.id}`}
                ids={{
                    programId: program.id,
                    versionId: version.id,
                    schemeId: scheme.id,
                }}
                programTitle={program.title}
                sectionId={section.id}
                sectionName={section.name}
                scheme={scheme}
                steps={steps}
                backTo={schemePath}
                keepsScheme
                isAdjusted={isAdjusted}
                prepareTo={`${schemePath}/prepare`}
            />
        </div>
    );
}
