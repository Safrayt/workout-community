import { Link } from "react-router-dom";

import Button from "../../components/ui/Button/Button";

import "../../styles/components/marathons.css";

import { listMarathons } from "../../api/marathons";
import { useAuth } from "../../context/CurrentUserContext";
import { useAsyncResource } from "../../hooks/useAsyncResource";
import type { Marathon } from "../../types/marathon";
import {
    formatAmount,
    formatAmountWithUnit,
    formatPeriod,
    percentOf,
    statusLabel,
} from "../../utils/marathon";
import { pluralizeRu } from "../../utils/pluralize";
import { getTodayDateString } from "../../utils/today";

function Row({ marathon }: { marathon: Marathon }) {
    const { unit, total, goal, participantsCount, status } = marathon;

    return (
        <li>
            <Link
                to={`/marathons/${marathon.id}`}
                className={`marathon-card${status === "active" ? " marathon-card--active" : ""}`}
            >
                <span className="marathon-card__row">
                    <strong>{marathon.name}</strong>
                    <strong>
                        {goal
                            ? `${formatAmount(total, unit)} из ${formatAmountWithUnit(goal, unit)}`
                            : formatAmountWithUnit(total, unit)}
                    </strong>
                </span>
                <span className="marathon-card__row marathon-muted">
                    <span>
                        {formatPeriod(marathon.startDate, marathon.endDate)}
                        {` · ${participantsCount} ${pluralizeRu(participantsCount, ["участник", "участника", "участников"])}`}
                        {status !== "finished" &&
                            ` · ${statusLabel(marathon, getTodayDateString())}`}
                    </span>
                    <span>{goal ? `${percentOf(total, goal)}% цели` : "без цели"}</span>
                </span>
            </Link>
        </li>
    );
}

/** Раздел «Марафоны»: текущие, будущие (для администратора) и архив. */
export default function Marathons() {
    const { user } = useAuth();
    const { data, error } = useAsyncResource(
        `marathons/${user?.id ?? "guest"}`,
        listMarathons
    );

    const sections = [
        { title: "Идёт сейчас", items: data?.filter((m) => m.status === "active") },
        { title: "Подводим итоги", items: data?.filter((m) => m.status === "wrapping") },
        { title: "Запланированы", items: data?.filter((m) => m.status === "upcoming") },
        { title: "Архив", items: data?.filter((m) => m.status === "finished") },
    ];

    return (
        <div className="marathon-page">
            <div className="marathon-card__row">
                <h1 className="marathon-page__title">Марафоны</h1>
                {user?.isAdmin && (
                    <Link to="/marathons/create">
                        <Button>Создать марафон</Button>
                    </Link>
                )}
            </div>

            <p className="marathon-muted">
                Общая цель на всё сообщество. Участвовать отдельно не нужно:
                записывайте тренировки в дневник — подходы из них сами идут в зачёт.
            </p>

            {error ? (
                <p role="alert">Не удалось загрузить марафоны. Попробуйте обновить страницу.</p>
            ) : !data ? (
                <p className="marathon-muted">Загрузка марафонов…</p>
            ) : data.length === 0 ? (
                <p className="marathon-muted">Марафонов пока не было.</p>
            ) : (
                sections.map(
                    (section) =>
                        section.items &&
                        section.items.length > 0 && (
                            <section key={section.title} className="marathon-section">
                                <h2>{section.title}</h2>
                                <ul className="marathon-list">
                                    {section.items.map((marathon) => (
                                        <Row key={marathon.id} marathon={marathon} />
                                    ))}
                                </ul>
                            </section>
                        )
                )
            )}
        </div>
    );
}
