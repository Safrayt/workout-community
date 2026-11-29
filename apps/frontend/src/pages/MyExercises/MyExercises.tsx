import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import Section from "../../components/ui/Section/Section";
import Button from "../../components/ui/Button/Button";
import ActionGroup from "../../components/ui/ActionGroup/ActionGroup";
import MyExerciseCard from "../../components/MyExerciseCard/MyExerciseCard";

import { listMyExercises } from "../../api/diary";
import type { MyExercise } from "../../types/myExercise";
import type { MovementType } from "../../types/exercise";

import {
    movementTypeColors,
    movementTypeKeys,
    movementTypeLabels,
} from "../../constants/movementTypes";

import "../../styles/components/my-exercises.css";

/**
 * Ключ localStorage: какие секции (типы движения) свёрнуты. Храним
 * массив ключей секций — просто и переживает перезаходы.
 */
const COLLAPSED_STORAGE_KEY = "my-exercises-collapsed-v1";

/** Ключ секции для плашек без типа движения. */
const UNTYPED_KEY = "untyped";

// Ключи секций — просто строки (тип движения из API либо UNTYPED_KEY),
// чтобы не городить типизацию поверх movementTypeKeys: string[].
function sectionKey(item: MyExercise): string {
    return item.movementType ?? UNTYPED_KEY;
}

function sectionTitle(key: string): string {
    return key === UNTYPED_KEY
        ? "Без типа"
        : (movementTypeLabels[key as MovementType] ?? key);
}

function sectionColor(key: string): string {
    return key === UNTYPED_KEY
        ? "var(--color-primary)"
        : (movementTypeColors[key as MovementType] ?? "var(--color-primary)");
}

/**
 * Раскладывает плашки по секциям типов движения в каноническом
 * порядке из constants/movementTypes.ts; плашки без типа — последней
 * секцией. Внутри секции порядок сервера сохраняется (недавно
 * выполняемые выше).
 */
function groupByMovementType(items: MyExercise[]): {
    key: string;
    items: MyExercise[];
}[] {
    const groups = new Map<string, MyExercise[]>();

    for (const item of items) {
        const key = sectionKey(item);

        if (!groups.has(key)) {
            groups.set(key, []);
        }

        groups.get(key)!.push(item);
    }

    const orderedKeys: string[] = [
        ...movementTypeKeys.filter((type) => groups.has(type)),
        ...(groups.has(UNTYPED_KEY) ? [UNTYPED_KEY] : []),
    ];

    return orderedKeys.map((key) => ({
        key,
        items: groups.get(key)!,
    }));
}

function readCollapsed(): Set<string> {
    try {
        const raw = localStorage.getItem(COLLAPSED_STORAGE_KEY);

        if (!raw) {
            return new Set();
        }

        const parsed: unknown = JSON.parse(raw);

        if (!Array.isArray(parsed)) {
            return new Set();
        }

        return new Set(
            parsed.filter((value): value is string =>
                typeof value === "string"
            )
        );
    } catch {
        return new Set();
    }
}

/**
 * «Мои упражнения» — упражнения из базы, которые пользователь
 * выполнял в тренировочных записях (схема вписана прямо в записи,
 * прикреплена из программы тренировок или пришла из выполненного
 * комплекса). Плашки сгруппированы по типам движения в сворачиваемые
 * секции; плашка ведёт на страницу детальной статистики.
 */
export default function MyExercises() {
    const [items, setItems] = useState<MyExercise[] | null>(null);
    const [failed, setFailed] = useState(false);

    // Поиск по названию упражнения на странице.
    const [query, setQuery] = useState("");

    // Свёрнутые секции: ключ — тип движения (или UNTYPED_KEY).
    const [collapsed, setCollapsed] = useState<Set<string>>(readCollapsed);

    useEffect(() => {
        let cancelled = false;

        listMyExercises()
            .then((result) => {
                if (!cancelled) {
                    setItems(result);
                }
            })
            .catch((error: unknown) => {
                console.error("Не удалось загрузить мои упражнения:", error);

                if (!cancelled) {
                    setFailed(true);
                }
            });

        return () => {
            cancelled = true;
        };
    }, []);

    function toggleSection(key: string) {
        setCollapsed((prev) => {
            const next = new Set(prev);

            if (next.has(key)) {
                next.delete(key);
            } else {
                next.add(key);
            }

            try {
                localStorage.setItem(
                    COLLAPSED_STORAGE_KEY,
                    JSON.stringify([...next])
                );
            } catch {
                // localStorage может быть недоступен (приватный режим) —
                // сворачивание просто не запомнится.
            }

            return next;
        });
    }

    // Поиск по названию: регистронезависимый, по подстроке.
    const queryTrimmed = query.trim().toLowerCase();

    const filteredItems =
        items === null
            ? []
            : queryTrimmed
                ? items.filter((item) =>
                    item.name.toLowerCase().includes(queryTrimmed)
                )
                : items;

    const groups =
        filteredItems.length === 0 ? [] : groupByMovementType(filteredItems);

    return (
        <Section title="Мои упражнения">
            <p className="my-exercise-detail__subtitle">
                <Link to="/profile">
                    ← К моему профилю
                </Link>
            </p>

            {
                items !== null && items.length > 0 && (
                    <input
                        type="search"
                        className="my-exercises-search"
                        placeholder="Поиск по названию упражнения"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                        aria-label="Поиск упражнения по названию"
                    />
                )
            }

            {
                failed ? (
                    <div className="my-exercises-empty">
                        <p>
                            Не удалось загрузить список. Попробуйте обновить
                            страницу.
                        </p>
                    </div>
                ) : items === null ? (
                    <div className="my-exercises-empty">
                        <p>Загружаем…</p>
                    </div>
                ) : items.length === 0 ? (
                    <div className="my-exercises-empty">
                        <p>
                            Здесь появятся упражнения, которые вы выполняли в
                            тренировочных записях: вписанные в схему записи,
                            из прикреплённых схем программ и комплексов.
                        </p>

                        <ActionGroup>
                            <Link to="/diary/create/workout">
                                <Button variant="primary">
                                    Записать тренировку
                                </Button>
                            </Link>
                        </ActionGroup>
                    </div>
                ) : filteredItems.length === 0 ? (
                    <div className="my-exercises-empty">
                        <p>
                            По запросу «{query.trim()}» ничего не найдено.
                        </p>
                    </div>
                ) : (
                    <div className="my-exercises-groups">
                        {
                            groups.map((group) => {
                                const isCollapsed = collapsed.has(group.key);

                                return (
                                    <section
                                        key={group.key}
                                        className="my-exercises-group"
                                    >
                                        <h2 className="my-exercises-group__header">
                                            <button
                                                type="button"
                                                className="my-exercises-group__toggle"
                                                aria-expanded={!isCollapsed}
                                                onClick={() =>
                                                    toggleSection(group.key)
                                                }
                                            >
                                                <span
                                                    className="my-exercises-group__dot"
                                                    style={{
                                                        background:
                                                            sectionColor(
                                                                group.key
                                                            ),
                                                    }}
                                                />

                                                <span className="my-exercises-group__title">
                                                    {
                                                        sectionTitle(
                                                            group.key
                                                        )
                                                    }
                                                </span>

                                                <span className="my-exercises-group__count">
                                                    {group.items.length}
                                                </span>

                                                <span
                                                    className={
                                                        isCollapsed
                                                            ? "my-exercises-group__chevron"
                                                            : "my-exercises-group__chevron my-exercises-group__chevron--open"
                                                    }
                                                    aria-hidden="true"
                                                >
                                                    ▾
                                                </span>
                                            </button>
                                        </h2>

                                        {
                                            !isCollapsed && (
                                                <div className="my-exercises-group__body">
                                                    <ul className="my-exercises-grid">
                                                        {
                                                            group.items.map(
                                                                (item) => (
                                                                    <li
                                                                        key={`${item.exerciseId}-${item.unit}`}
                                                                    >
                                                                        <MyExerciseCard
                                                                            exercise={item}
                                                                        />
                                                                    </li>
                                                                )
                                                            )
                                                        }
                                                    </ul>
                                                </div>
                                            )
                                        }
                                    </section>
                                );
                            })
                        }
                    </div>
                )
            }
        </Section>
    );
}
