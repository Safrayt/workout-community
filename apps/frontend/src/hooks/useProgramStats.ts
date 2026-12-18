import { useMemo } from "react";

import { getProgramStats } from "../api/diary";
import { useAuth } from "../context/CurrentUserContext";

import { useAsyncResource } from "./useAsyncResource";

/**
 * Тренировки пользователя по программам. Нет пользователя (гость) —
 * запрос не отправляется. Закрытый дневник — ошибка 403.
 */
export function useProgramStats(userId: string | undefined) {
    return useAsyncResource(`program-stats:${userId ?? ""}`, () =>
        userId ? getProgramStats(userId) : Promise.resolve([])
    );
}

/**
 * Тренировки по программам вошедшего пользователя. Ошибка загрузки
 * (например, сеть) не должна ломать страницу программы: отметки просто
 * не показываются.
 */
export function useOwnProgramStats() {
    const { user } = useAuth();

    return useProgramStats(user?.id);
}

/**
 * Те же тренировки по программам, разложенные по id программы — для
 * карточек в каталоге: одна загрузка на страницу, а не на каждую карточку.
 */
export function useOwnProgramUsageById() {
    const { data } = useOwnProgramStats();

    return useMemo(
        () => new Map((data ?? []).map((item) => [item.programId, item])),
        [data]
    );
}
