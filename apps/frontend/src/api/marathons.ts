import { apiFetch } from "./client";
import { resolveMediaUrl } from "./media";

import type { MovementType } from "../types/exercise";
import type {
    Marathon,
    MarathonDetails,
    MarathonSelection,
    MarathonStatus,
    MarathonUnit,
    NewMarathon,
} from "../types/marathon";

type ApiMarathon = {
    id: number;
    name: string;
    description: string;
    unit: MarathonUnit;
    start_date: string;
    end_date: string;
    accepts_until: string;
    status: MarathonStatus;
    movement_types: MovementType[];
    exercise_ids: string[];
    goal: number | null;
    exercises_changed_at: string | null;
    total: number;
    my_total: number;
    participants_count: number;
};

type ApiPerson = {
    user_id: number;
    nickname: string;
    avatar_url: string | null;
    amount: number;
};

type ApiDetails = ApiMarathon & {
    parts: { exercise_id: string; name: string; amount: number }[];
    participants: ApiPerson[];
    feed: (ApiPerson & {
        entry_id: number;
        date: string;
        total_after: number;
        exercises: { name: string; amount: number }[];
    })[];
};

function mapMarathon(api: ApiMarathon): Marathon {
    return {
        id: String(api.id),
        name: api.name,
        description: api.description,
        unit: api.unit,
        startDate: api.start_date,
        endDate: api.end_date,
        acceptsUntil: api.accepts_until,
        status: api.status,
        movementTypes: api.movement_types,
        exerciseIds: api.exercise_ids,
        goal: api.goal,
        exercisesChangedAt: api.exercises_changed_at ?? undefined,
        total: api.total,
        myTotal: api.my_total,
        participantsCount: api.participants_count,
    };
}

function mapPerson(api: ApiPerson) {
    return {
        userId: String(api.user_id),
        nickname: api.nickname,
        avatarUrl: resolveMediaUrl(api.avatar_url),
        amount: api.amount,
    };
}

function mapDetails(api: ApiDetails): MarathonDetails {
    return {
        ...mapMarathon(api),
        parts: api.parts.map((part) => ({
            exerciseId: part.exercise_id,
            name: part.name,
            amount: part.amount,
        })),
        participants: api.participants.map(mapPerson),
        feed: api.feed.map((item) => ({
            ...mapPerson(item),
            entryId: String(item.entry_id),
            date: item.date,
            totalAfter: item.total_after,
            exercises: item.exercises,
        })),
    };
}

export async function listMarathons(): Promise<Marathon[]> {
    return (await apiFetch<ApiMarathon[]>("/marathons")).map(mapMarathon);
}

export async function getMarathon(id: string): Promise<MarathonDetails> {
    return mapDetails(await apiFetch<ApiDetails>(`/marathons/${id}`));
}

/** Марафон для главной страницы; null — сейчас никакой не идёт. */
export async function getCurrentMarathon(): Promise<MarathonDetails | null> {
    const marathon = await apiFetch<ApiDetails | null>("/marathons/current");

    return marathon && mapDetails(marathon);
}

/** Создаёт (без id) или сохраняет марафон. */
export async function saveMarathon(
    marathon: NewMarathon,
    id?: string
): Promise<Marathon> {
    return mapMarathon(
        await apiFetch<ApiMarathon>(id ? `/marathons/${id}` : "/marathons", {
            method: id ? "PUT" : "POST",
            body: {
                name: marathon.name,
                description: marathon.description,
                unit: marathon.unit,
                start_date: marathon.startDate,
                end_date: marathon.endDate,
                movement_types: marathon.movementTypes,
                exercise_ids: marathon.exerciseIds,
                goal: marathon.goal,
            },
        })
    );
}

export async function deleteMarathon(id: string): Promise<void> {
    await apiFetch<void>(`/marathons/${id}`, { method: "DELETE" });
}

/** Картинка для описания марафона; возвращает адрес для текста. */
export async function uploadMarathonImage(
    id: string,
    file: File
): Promise<string> {
    const formData = new FormData();

    formData.append("file", file);

    const response = await apiFetch<{ url: string }>(`/marathons/${id}/images`, {
        method: "POST",
        body: formData,
    });

    return response.url;
}

/** Сколько все вместе сделали по этому набору за последние дни. */
export async function getMarathonGoalHint(
    unit: MarathonUnit,
    selection: MarathonSelection
): Promise<{ days: number; total: number }> {
    return apiFetch("/marathons/goal-hint", {
        method: "POST",
        body: {
            unit,
            movement_types: selection.movementTypes,
            exercise_ids: selection.exerciseIds,
        },
    });
}
