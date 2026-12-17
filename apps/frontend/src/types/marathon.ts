import type { MovementType } from "./exercise";

export type MarathonUnit = "reps" | "seconds";

export type MarathonStatus = "upcoming" | "active" | "wrapping" | "finished";

/** Что идёт в зачёт: типы движения целиком и отдельные упражнения. */
export type MarathonSelection = {
    movementTypes: MovementType[];
    exerciseIds: string[];
};

export type NewMarathon = MarathonSelection & {
    name: string;
    description: string;
    unit: MarathonUnit;
    startDate: string;
    endDate: string;
    /** Повторения или секунды; null — без цели. */
    goal: number | null;
};

export type Marathon = NewMarathon & {
    id: string;
    status: MarathonStatus;
    /** Последний день, когда записи ещё идут в зачёт. */
    acceptsUntil: string;
    exercisesChangedAt?: string;
    total: number;
    myTotal: number;
    participantsCount: number;
};

export type MarathonPart = {
    exerciseId: string;
    name: string;
    amount: number;
};

export type MarathonPerson = {
    userId: string;
    nickname: string;
    avatarUrl?: string;
    amount: number;
};

export type MarathonFeedItem = MarathonPerson & {
    entryId: string;
    date: string;
    totalAfter: number;
    exercises: { name: string; amount: number }[];
};

export type MarathonDetails = Marathon & {
    parts: MarathonPart[];
    participants: MarathonPerson[];
    feed: MarathonFeedItem[];
};
