import type { CardioMeasure } from "../types/exercise";
import type { ProgramItemTarget, ProgramTargetKind } from "../types/program";

import { pluralizeRu } from "./pluralize";

// Пределы совпадают с серверными (app/models_program.py).
export const MAX_CARDIO_SECONDS = 36000;
export const MAX_CARDIO_REPS = 9999;
export const MAX_DISTANCE_METERS = 1_000_000;

/** Типы подхода кардио: время и то, что измеряет упражнение. */
export function cardioKinds(
    measure: CardioMeasure
): { value: ProgramTargetKind; label: string }[] {
    return [
        { value: "seconds", label: "Время" },
        measure === "reps"
            ? { value: "reps", label: "Повторения" }
            : { value: "distance", label: "Дистанция" },
    ];
}

export function defaultCardioKind(measure: CardioMeasure): ProgramTargetKind {
    return measure === "reps" ? "seconds" : "distance";
}

/** 400 → «400 м», 5000 → «5 км», 1500 → «1,5 км». */
export function formatDistance(meters: number): string {
    if (meters < 1000) {
        return `${meters} м`;
    }

    return `${String(Math.round(meters / 10) / 100).replace(".", ",")} км`;
}

/** 90 → «1:30». */
export function formatTime(seconds: number): string {
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function formatCardioReps(reps: number): string {
    return `${reps} ${pluralizeRu(reps, ["повторение", "повторения", "повторений"])}`;
}

/** Темп в минутах на километр: «5:30 мин/км». */
export function formatPace(seconds: number, meters: number): string {
    return `${formatTime(Math.round((seconds * 1000) / meters))} мин/км`;
}

/**
 * Второе, необязательное значение цели: метры или повторения у «времени»,
 * секунды у «дистанции» и «повторений».
 */
export function targetExtra(
    target: ProgramItemTarget | undefined,
    measure: CardioMeasure
): number | undefined {
    if (target?.kind !== "seconds") {
        return target?.duration;
    }

    return measure === "reps" ? target.reps : target.distance;
}

/** Цель с новым вторым значением (0 и пусто — без него). */
export function withTargetExtra(
    target: ProgramItemTarget,
    measure: CardioMeasure,
    extra: number | undefined
): ProgramItemTarget {
    const value = extra || undefined;

    if (target.kind !== "seconds") {
        return { ...target, duration: value };
    }

    return measure === "reps"
        ? { ...target, withReps: value ? true : undefined, reps: value }
        : { ...target, distance: value };
}

/** «5 км», «30:00», «100 м за 0:15», «1:00, 120 повторений». */
export function formatCardioResult(
    kind: ProgramTargetKind,
    measure: CardioMeasure,
    value: number,
    extra: number | undefined
): string {
    if (kind === "seconds") {
        const second = !extra
            ? ""
            : measure === "reps"
              ? `, ${formatCardioReps(extra)}`
              : `, ${formatDistance(extra)}`;

        return `${formatTime(value)}${second}`;
    }

    const main =
        kind === "distance" ? formatDistance(value) : formatCardioReps(value);

    return extra ? `${main} за ${formatTime(extra)}` : main;
}
