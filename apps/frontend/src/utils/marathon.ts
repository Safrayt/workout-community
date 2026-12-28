import { isBodyweightDirection } from "../constants/exerciseDirections";
import { pluralizeRu } from "./pluralize";

import type { Exercise, MovementType } from "../types/exercise";
import type {
    Marathon,
    MarathonPart,
    MarathonSelection,
    MarathonUnit,
} from "../types/marathon";

/** Сумма в повторениях или во времени: «6 420», «3 ч 25 мин», «12 мин 40 с». */
export function formatAmount(amount: number, unit: MarathonUnit): string {
    if (unit === "reps") {
        return amount.toLocaleString("ru-RU");
    }

    const hours = Math.floor(amount / 3600);
    const minutes = Math.floor((amount % 3600) / 60);
    const seconds = amount % 60;

    if (hours > 0) {
        return minutes > 0 ? `${hours} ч ${minutes} мин` : `${hours} ч`;
    }

    if (minutes > 0) {
        return seconds > 0 ? `${minutes} мин ${seconds} с` : `${minutes} мин`;
    }

    return `${seconds} с`;
}

/** То же с единицей: «6 420 повторений». */
export function formatAmountWithUnit(
    amount: number,
    unit: MarathonUnit
): string {
    return unit === "reps"
        ? `${formatAmount(amount, unit)} ${pluralizeRu(amount, ["повторение", "повторения", "повторений"])}`
        : formatAmount(amount, unit);
}

/** Доля в процентах; вниз, чтобы 99,9% не выглядели выполненной целью. */
export function percentOf(amount: number, whole: number): number {
    return whole > 0 ? Math.floor((amount * 100) / whole) : 0;
}

/** «2026-01-31» → дата в местном времени (без сдвига пояса). */
function parseDay(day: string): Date {
    const [year, month, date] = day.split("-").map(Number);

    return new Date(year, month - 1, date);
}

export function formatDay(day: string): string {
    return parseDay(day).toLocaleDateString("ru-RU", {
        day: "numeric",
        month: "long",
    });
}

/** «1–31 января 2027», «14 марта – 2 апреля 2027». */
export function formatPeriod(start: string, end: string): string {
    const from = parseDay(start);
    const to = parseDay(end);
    const year = to.getFullYear();

    if (from.getFullYear() !== year) {
        return `${formatDay(start)} ${from.getFullYear()} – ${formatDay(end)} ${year}`;
    }

    if (from.getMonth() !== to.getMonth()) {
        return `${formatDay(start)} – ${formatDay(end)} ${year}`;
    }

    return start === end
        ? `${formatDay(end)} ${year}`
        : `${from.getDate()}–${formatDay(end)} ${year}`;
}

export function statusLabel(marathon: Marathon, today: string): string {
    if (marathon.status === "upcoming") {
        return `начнётся ${formatDay(marathon.startDate)}`;
    }

    if (marathon.status === "wrapping") {
        return `подводим итоги, записи до ${formatDay(marathon.acceptsUntil)}`;
    }

    if (marathon.status === "finished") {
        return "марафон завершён";
    }

    const left = Math.round(
        (parseDay(marathon.endDate).getTime() - parseDay(today).getTime()) /
            86_400_000
    );

    return left <= 0
        ? "последний день"
        : `${pluralizeRu(left, ["остался", "осталось", "осталось"])} ${left} ${pluralizeRu(left, ["день", "дня", "дней"])}`;
}

export type BarSegment = {
    key: string;
    name: string;
    amount: number;
    color: string;
};

// Соседние цвета различаются и по тону, и по светлоте.
const SEGMENT_COLORS = ["#2b6cb0", "#dd6b20", "#805ad5", "#2c7a7b", "#d53f8c"];
const OTHER_COLOR = "#718096";

/** Крупнейшие упражнения отдельными сегментами, остальные — «Другие». */
export function toBarSegments(parts: MarathonPart[]): BarSegment[] {
    const limit =
        parts.length > SEGMENT_COLORS.length + 1
            ? SEGMENT_COLORS.length
            : parts.length;
    const segments = parts.slice(0, limit).map((part, index) => ({
        key: part.exerciseId,
        name: part.name,
        amount: part.amount,
        color: SEGMENT_COLORS[index] ?? OTHER_COLOR,
    }));
    const rest = parts.slice(limit);

    if (rest.length > 0) {
        segments.push({
            key: "other",
            name: "Другие",
            amount: rest.reduce((sum, part) => sum + part.amount, 0),
            color: OTHER_COLOR,
        });
    }

    return segments;
}

// --- Выбор упражнений в форме ----------------------------------------------

function idsOfType(exercises: Exercise[], type: MovementType): string[] {
    return exercises
        // Целиком тип движения берёт калистенику (как на сервере).
        .filter(
            (exercise) =>
                exercise.movementType === type &&
                isBodyweightDirection(exercise.direction)
        )
        .map((exercise) => exercise.id);
}

/** Отметить тип целиком или снять весь тип (вместе с отдельными). */
export function toggleType(
    selection: MarathonSelection,
    exercises: Exercise[],
    type: MovementType
): MarathonSelection {
    const own = new Set(idsOfType(exercises, type));
    const exerciseIds = selection.exerciseIds.filter((id) => !own.has(id));

    return selection.movementTypes.includes(type)
        ? {
              movementTypes: selection.movementTypes.filter((t) => t !== type),
              exerciseIds,
          }
        : { movementTypes: [...selection.movementTypes, type], exerciseIds };
}

/**
 * Отметить или снять одно упражнение. Все упражнения типа отмечены — это
 * выбор всего движения (новые упражнения типа тоже пойдут в зачёт).
 */
export function toggleExercise(
    selection: MarathonSelection,
    exercises: Exercise[],
    exercise: Exercise
): MarathonSelection {
    // Дополнительные направления отмечаются только поимённо.
    if (!isBodyweightDirection(exercise.direction)) {
        return {
            movementTypes: selection.movementTypes,
            exerciseIds: selection.exerciseIds.includes(exercise.id)
                ? selection.exerciseIds.filter((id) => id !== exercise.id)
                : [...selection.exerciseIds, exercise.id],
        };
    }

    const type = exercise.movementType;
    const own = idsOfType(exercises, type);
    const wasFull = selection.movementTypes.includes(type);
    const chosen = new Set(wasFull ? own : selection.exerciseIds);

    if (!chosen.delete(exercise.id)) {
        chosen.add(exercise.id);
    }

    const isFull = own.every((id) => chosen.has(id));
    const others = selection.exerciseIds.filter((id) => !own.includes(id));
    const movementTypes = selection.movementTypes.filter((t) => t !== type);

    return isFull
        ? { movementTypes: [...movementTypes, type], exerciseIds: others }
        : {
              movementTypes,
              exerciseIds: [...others, ...own.filter((id) => chosen.has(id))],
          };
}
