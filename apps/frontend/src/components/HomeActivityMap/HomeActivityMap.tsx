import { useEffect, useState } from "react";

import type { Playground } from "../../types/playground";
import type { HomeActivityMarker } from "../../types/homeActivityMarker";

import PlaygroundsMap from "../Map/LazyPlaygroundsMap";
import ActivityMapLegend from "../ActivityMapLegend/ActivityMapLegend";
import Button from "../ui/Button/Button";

import { getActivityMap } from "../../api/diary";

import { getPlaygroundById } from "../../utils/playgrounds";
import { formatTimeAgo } from "../../utils/timeAgo";
import { pluralizeRu } from "../../utils/pluralize";
import {
    EURASIA_MAP_CENTER,
    EURASIA_MAP_ZOOM,
} from "../../constants/map";

import {
    HOME_ACTIVITY_MAP_COLLAPSED_KEY,
    HOME_ACTIVITY_MARKER_COLORS,
    HOME_ACTIVITY_WINDOW_HOURS,
    NEW_YEAR_BAUBLE_COLORS,
    NEW_YEAR_NOTE_BAUBLE_COLOR,
    isNewYearSeason,
} from "../../constants/home";

import "../../styles/components/home-activity-map.css";

type HomeActivityMapProps = {
    playgrounds: Playground[];
};

/**
 * "Активность на площадках" (UX-HOME §4–11): отвечает на вопрос "где
 * сейчас появляется свежая активность сообщества?" — в отличие от
 * DiaryMap ("где тренировался я?"). Строится поверх общего
 * PlaygroundsMap, но со своей бизнес-логикой (UX-HOME §31).
 *
 * В отличие от прошлой версии, данные для карты приходят с
 * отдельного анонимизирующего эндпоинта (GET /diary/activity-map,
 * см. api/diary.ts) вместо агрегации уже загруженных records/users —
 * те приходят с бэкенда уже отфильтрованными по приватности
 * (см. list_workout_entries/list_diary_notes), а карте, наоборот,
 * нужно учитывать вообще всю активность, включая скрытую: сама карта
 * никого не называет по имени, поэтому анонимность не страдает.
 */
export default function HomeActivityMap({
    playgrounds,
}: HomeActivityMapProps) {
    const [isCollapsed, setIsCollapsed] = useState(() => {
        try {
            return (
                localStorage.getItem(
                    HOME_ACTIVITY_MAP_COLLAPSED_KEY
                ) === "true"
            );
        } catch {
            return false;
        }
    });

    useEffect(() => {
        try {
            localStorage.setItem(
                HOME_ACTIVITY_MAP_COLLAPSED_KEY,
                String(isCollapsed)
            );
        } catch {
            // localStorage может быть недоступен (приватный режим) —
            // сворачивание просто не сохранится между визитами.
        }
    }, [isCollapsed]);

    const [activityMarkers, setActivityMarkers] = useState<
        HomeActivityMarker[]
    >([]);
    const [status, setStatus] = useState<"loading" | "loaded" | "error">(
        "loading"
    );

    function load() {
        setStatus("loading");

        getActivityMap(HOME_ACTIVITY_WINDOW_HOURS)
            .then((markers) => {
                setActivityMarkers(markers);
                setStatus("loaded");
            })
            .catch((error: unknown) => {
                console.error(
                    "Не удалось загрузить карту активности:",
                    error
                );
                setStatus("error");
            });
    }

    useEffect(() => {
        load();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const isFestive = isNewYearSeason();

    const mapMarkers = activityMarkers
        .map((marker) => {
            const playground = getPlaygroundById(
                playgrounds,
                marker.playgroundId
            );

            if (!playground) {
                return undefined;
            }

            const statParts: string[] = [];

            if (marker.workoutCount > 0) {
                statParts.push(
                    `🟢 ${marker.workoutCount} ${pluralizeRu(
                        marker.workoutCount,
                        ["тренировка", "тренировки", "тренировок"]
                    )}`
                );
            }

            if (marker.noteCount > 0) {
                statParts.push(
                    `🟡 ${marker.noteCount} ${pluralizeRu(
                        marker.noteCount,
                        ["заметка", "заметки", "заметок"]
                    )}`
                );
            }

            return {
                id: playground.id,
                title: playground.name,
                latitude: playground.coordinates.latitude,
                longitude: playground.coordinates.longitude,
                url: `/playgrounds/${playground.id}`,
                locality: `Последняя публикация: ${formatTimeAgo(marker.lastActivityAt)}`,
                shortInfo: statParts.join(" · "),
                // Цвет шара зависит от id площадки, чтобы не меняться
                // при каждом заходе на страницу.
                color: isFestive
                    ? marker.hasWorkout
                        ? NEW_YEAR_BAUBLE_COLORS[
                              Number(playground.id) %
                                  NEW_YEAR_BAUBLE_COLORS.length
                          ]
                        : NEW_YEAR_NOTE_BAUBLE_COLOR
                    : marker.hasWorkout
                      ? HOME_ACTIVITY_MARKER_COLORS.workout
                      : HOME_ACTIVITY_MARKER_COLORS.note,
                shape: isFestive ? ("bauble" as const) : undefined,
            };
        })
        .filter((marker): marker is NonNullable<typeof marker> =>
            Boolean(marker)
        );

    return (
        <section className="home-activity-map">
            <button
                type="button"
                className="home-activity-map__header"
                onClick={() => setIsCollapsed((current) => !current)}
                aria-expanded={!isCollapsed}
            >
                <span className="home-activity-map__heading">
                    <span className="home-activity-map__title">
                        Активность на площадках
                    </span>

                    <span className="home-activity-map__subtitle">
                        Тренировки и заметки, опубликованные за последнюю неделю
                    </span>
                </span>

                <span
                    className="home-activity-map__chevron"
                    data-open={!isCollapsed}
                    aria-hidden="true"
                />
            </button>

            {
                !isCollapsed && (
                    <div className="home-activity-map__body">
                        <ActivityMapLegend isFestive={isFestive} />

                        {
                            status === "error" ? (
                                <div className="home-activity-map__error">
                                    <p>Не удалось загрузить карту</p>

                                    <Button onClick={load}>Повторить</Button>
                                </div>
                            ) : status === "loading" ? (
                                <div
                                    className="home-activity-map__skeleton"
                                    style={{ height: "var(--home-activity-map-height, 440px)" }}
                                    aria-hidden="true"
                                />
                            ) : mapMarkers.length === 0 ? (
                                <p className="home-activity-map__empty">
                                    За последнюю неделю новых записей на площадках не было.
                                </p>
                            ) : (
                                <PlaygroundsMap
                                    markers={mapMarkers}
                                    height="var(--home-activity-map-height, 440px)"
                                    detailsLinkLabel="Открыть площадку"
                                    initialCenter={EURASIA_MAP_CENTER}
                                    initialZoom={EURASIA_MAP_ZOOM}
                                />
                            )
                        }
                    </div>
                )
            }
        </section>
    );
}
