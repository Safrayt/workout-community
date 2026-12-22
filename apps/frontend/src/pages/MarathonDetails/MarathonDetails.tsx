import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import MarathonBar from "../../components/Marathon/MarathonBar";
import LazyMarkdownContent from "../../components/MarkdownContent/LazyMarkdownContent";
import Avatar from "../../components/ui/Avatar/Avatar";
import Button from "../../components/ui/Button/Button";
import CollapsibleSection from "../../components/ui/CollapsibleSection/CollapsibleSection";

import "../../styles/components/marathons.css";

import { deleteMarathon, getMarathon } from "../../api/marathons";
import { useAuth } from "../../context/CurrentUserContext";
import { useAsyncResource } from "../../hooks/useAsyncResource";
import type { MarathonDetails as Details } from "../../types/marathon";
import { getWorkoutEntryPath } from "../../utils/diaryPaths";
import {
    formatAmount,
    formatAmountWithUnit,
    formatDay,
    formatPeriod,
    percentOf,
    statusLabel,
    toBarSegments,
} from "../../utils/marathon";
import { getTodayDateString } from "../../utils/today";

const FEED_STEP = 10;

function Progress({ marathon }: { marathon: Details }) {
    const { total, goal, unit, parts } = marathon;
    const segments = toBarSegments(parts);
    const colorOf = (index: number) =>
        (segments[index] ?? segments[segments.length - 1]).color;

    return (
        <section className="marathon-panel">
            <div className="marathon-card__row">
                <span>
                    <span className="marathon-total">{formatAmount(total, unit)}</span>{" "}
                    <span className="marathon-muted">
                        {goal
                            ? `из ${formatAmountWithUnit(goal, unit)}`
                            : unit === "reps"
                              ? "повторений"
                              : "удержания"}
                    </span>
                </span>
                {goal !== null && (
                    <span className="marathon-percent">
                        {percentOf(total, goal)}%
                        {total > goal ? " — цель перевыполнена" : total === goal && " — цель достигнута"}
                    </span>
                )}
            </div>

            <MarathonBar marathon={marathon} />

            {parts.length === 0 ? (
                <p className="marathon-muted">Пока никто ничего не добавил.</p>
            ) : (
                <CollapsibleSection title={`Упражнения · ${parts.length}`}>
                    <ul className="marathon-rows">
                        {parts.map((part, index) => (
                            <li key={part.exerciseId}>
                                <span
                                    className="marathon-swatch"
                                    style={{ background: colorOf(index) }}
                                />
                                <span className="marathon-rows__name">{part.name}</span>
                                <strong>{formatAmount(part.amount, unit)}</strong>
                                <span className="marathon-rows__share marathon-muted">
                                    {percentOf(part.amount, total)}%
                                </span>
                            </li>
                        ))}
                    </ul>
                </CollapsibleSection>
            )}
        </section>
    );
}

function Feed({ marathon }: { marathon: Details }) {
    const [visible, setVisible] = useState(FEED_STEP);
    const { feed, unit, goal } = marathon;

    return (
        <section className="marathon-columns__feed">
            <h2>Лента марафона</h2>

            {feed.length === 0 && <p className="marathon-muted">Записей пока нет.</p>}

            <ul className="marathon-list">
                {feed.slice(0, visible).map((item) => (
                    <li key={item.entryId}>
                        <Link
                            to={getWorkoutEntryPath(item.nickname, item.entryId)}
                            className="marathon-card marathon-feed"
                        >
                            <Avatar name={item.nickname} avatarUrl={item.avatarUrl} />
                            <span className="marathon-feed__body">
                                <span>
                                    <strong>{item.nickname}</strong>{" "}
                                    <span className="marathon-muted">{formatDay(item.date)}</span>
                                </span>
                                <span>
                                    <strong className="marathon-percent">
                                        +{formatAmount(item.amount, unit)}
                                    </strong>
                                    {` · всего ${formatAmount(item.totalAfter, unit)}`}
                                    {goal && ` из ${formatAmount(goal, unit)}`}
                                </span>
                                <span className="marathon-muted">
                                    {item.exercises
                                        .map((e) => `${e.name} ${formatAmount(e.amount, unit)}`)
                                        .join(", ")}
                                </span>
                                <span className="marathon-card__open">Открыть запись →</span>
                            </span>
                        </Link>
                    </li>
                ))}
            </ul>

            {feed.length > visible && (
                <Button variant="secondary" onClick={() => setVisible(visible + FEED_STEP)}>
                    Показать ещё
                </Button>
            )}
        </section>
    );
}

export default function MarathonDetails() {
    const { id = "" } = useParams();
    const navigate = useNavigate();
    const { user } = useAuth();
    const [problem, setProblem] = useState("");
    const { data: marathon, error } = useAsyncResource(
        `marathon/${id}/${user?.id ?? "guest"}`,
        () => getMarathon(id)
    );

    if (error) {
        return (
            <div className="marathon-page">
                <p role="alert">{error.message}</p>
                <Link to="/marathons">← Все марафоны</Link>
            </div>
        );
    }

    if (!marathon) {
        return <p className="marathon-muted">Загрузка марафона…</p>;
    }

    async function remove() {
        if (!window.confirm("Удалить марафон и его итоги? Записи дневников останутся.")) {
            return;
        }

        try {
            await deleteMarathon(id);
            navigate("/marathons");
        } catch (reason) {
            setProblem(reason instanceof Error ? reason.message : "Не удалось удалить");
        }
    }

    const { unit, total, participants } = marathon;
    const named = participants.reduce((sum, person) => sum + person.amount, 0);

    return (
        <div className="marathon-page">
            <Link to="/marathons">← Все марафоны</Link>

            <header className="marathon-page__header">
                <h1 className="marathon-page__title">{marathon.name}</h1>
                <p className="marathon-muted">
                    {unit === "seconds" && "На удержание · "}
                    {formatPeriod(marathon.startDate, marathon.endDate)} ·{" "}
                    {statusLabel(marathon, getTodayDateString())}
                </p>
                {marathon.description && (
                    <div className="marathon-page__description">
                        <LazyMarkdownContent
                            source={marathon.description}
                            preserveLineBreaks
                        />
                    </div>
                )}
                {marathon.exercisesChangedAt && (
                    <p className="marathon-muted">
                        Состав упражнений изменён{" "}
                        {new Date(marathon.exercisesChangedAt).toLocaleDateString("ru-RU", {
                            day: "numeric",
                            month: "long",
                        })}
                        .
                    </p>
                )}
            </header>

            {user?.isAdmin && (
                <div className="marathon-actions">
                    {marathon.status !== "finished" && (
                        <Link to={`/marathons/${marathon.id}/edit`}>
                            <Button variant="secondary">Редактировать</Button>
                        </Link>
                    )}
                    <Button variant="danger" onClick={remove}>
                        Удалить
                    </Button>
                </div>
            )}
            {problem && <p role="alert">{problem}</p>}

            {(marathon.status === "active" || marathon.status === "wrapping") && (
                <div
                    className={`marathon-notice${marathon.status === "wrapping" ? " marathon-notice--wrapping" : ""}`}
                >
                    <span>
                        {marathon.status === "wrapping"
                            ? `Подводим итоги. Записи тренировок за ${formatPeriod(marathon.startDate, marathon.endDate)} принимаются до ${formatDay(marathon.acceptsUntil)}.`
                            : "В зачёт идут подходы из схем тренировок в дневнике."}
                    </span>
                    <Link to="/diary/create/workout">
                        <Button>Добавить запись</Button>
                    </Link>
                </div>
            )}

            <Progress marathon={marathon} />

            <div className="marathon-columns">
                <section className="marathon-panel marathon-columns__people">
                    <h2>Участники · {participants.length}</h2>
                    <p className="marathon-muted">По алфавиту, без мест</p>
                    <ul className="marathon-rows">
                        {participants.map((person) => (
                            <li key={person.userId}>
                                <Link
                                    className="marathon-rows__name"
                                    to={`/u/${encodeURIComponent(person.nickname)}`}
                                >
                                    {person.nickname}
                                </Link>
                                <strong>{formatAmount(person.amount, unit)}</strong>
                            </li>
                        ))}
                    </ul>
                    {total > named && (
                        <p className="marathon-muted">
                            Ещё {formatAmountWithUnit(total - named, unit)} — из скрытых
                            записей, без имён.
                        </p>
                    )}
                </section>

                <Feed marathon={marathon} />
            </div>
        </div>
    );
}
