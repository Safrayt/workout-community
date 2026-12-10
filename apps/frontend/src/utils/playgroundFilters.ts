import type { Playground } from "../types/playground";
import type { PlaygroundFilterState } from "../types/playgroundFilters";

import { playgroundSizes, playgroundSurfaces } from "../constants/playgroundProperties";
import { playgroundEquipment } from "../constants/playgroundEquipment";
import { playgroundAmenityLabels } from "../constants/playgroundAmenities";

import { parseList } from "./exerciseFilters";

export function filterPlaygrounds(
    playgrounds: Playground[],
    filters: PlaygroundFilterState
) {
    return playgrounds.filter(
        (playground) =>
            matchesFilters(playground, filters)
    );
}

export function hasActivePlaygroundFilters(
    filters: PlaygroundFilterState
) {
    return (
        filters.sizes.length > 0 ||
        filters.surfaces.length > 0 ||
        filters.equipment.length > 0 ||
        filters.amenities.length > 0
    );
}

/**
 * Общее количество выбранных пунктов фильтра (по всем группам) — для
 * индикатора "Фильтры · 3" на кнопке-тоггле (раздел 16 UX-спеки).
 */
export function countActivePlaygroundFilters(
    filters: PlaygroundFilterState
) {
    return (
        filters.sizes.length +
        filters.surfaces.length +
        filters.equipment.length +
        filters.amenities.length
    );
}

function matchesFilters(
    playground: Playground,
    filters: PlaygroundFilterState
) {
    if (
        filters.sizes.length > 0 &&
        !filters.sizes.includes(playground.size)
    ) {
        return false;
    }

    if (
        filters.surfaces.length > 0 &&
        !filters.surfaces.includes(playground.surface)
    ) {
        return false;
    }

    // Внутри группы фильтры комбинируются через ИЛИ: площадка проходит,
    // если у неё есть хотя бы один из выбранных пунктов группы. Между
    // группами (size / surface / equipment / amenities) — через И.
    // См. UX-спеку "Страница «Площадки»", раздел 14.
    if (
        filters.equipment.length > 0 &&
        !filters.equipment.some(
            (item) => playground.equipment.includes(item)
        )
    ) {
        return false;
    }

    if (
        filters.amenities.length > 0 &&
        !filters.amenities.some(
            (key) => playground.amenities[key]
        )
    ) {
        return false;
    }

    return true;
}

// ---------------------------------------------------------------------
// Фильтры в адресной строке:
// ?size=small,medium&surface=rubber&equipment=widePullBar,parallettes&amenities=lighting
//
// Так выбранные фильтры переживают переход на страницу площадки и
// возврат назад, а подборку можно отправить ссылкой.
// ---------------------------------------------------------------------

const SIZE_PARAM = "size";
const SURFACE_PARAM = "surface";
const EQUIPMENT_PARAM = "equipment";
const AMENITIES_PARAM = "amenities";

const sizeKeys = Object.keys(playgroundSizes) as PlaygroundFilterState["sizes"];
const surfaceKeys = Object.keys(playgroundSurfaces) as PlaygroundFilterState["surfaces"];
const equipmentKeys = Object.keys(playgroundEquipment) as PlaygroundFilterState["equipment"];
const amenityKeys = Object.keys(playgroundAmenityLabels) as PlaygroundFilterState["amenities"];

export function parsePlaygroundFilters(
    params: URLSearchParams
): PlaygroundFilterState {
    return {
        sizes: parseList(params.get(SIZE_PARAM), sizeKeys),
        surfaces: parseList(params.get(SURFACE_PARAM), surfaceKeys),
        equipment: parseList(params.get(EQUIPMENT_PARAM), equipmentKeys),
        amenities: parseList(params.get(AMENITIES_PARAM), amenityKeys),
    };
}

/**
 * Возвращает копию params с фильтрами из filters; остальные параметры
 * адреса не трогает.
 */
export function writePlaygroundFilters(
    params: URLSearchParams,
    filters: PlaygroundFilterState
): URLSearchParams {
    const next = new URLSearchParams(params);

    const entries: [string, string[]][] = [
        [SIZE_PARAM, filters.sizes],
        [SURFACE_PARAM, filters.surfaces],
        [EQUIPMENT_PARAM, filters.equipment],
        [AMENITIES_PARAM, filters.amenities],
    ];

    for (const [name, values] of entries) {
        if (values.length > 0) {
            next.set(name, values.join(","));
        } else {
            next.delete(name);
        }
    }

    return next;
}
