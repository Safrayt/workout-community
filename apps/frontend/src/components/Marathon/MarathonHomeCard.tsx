import { Link } from "react-router-dom";

import MarathonBar from "./MarathonBar";

import "../../styles/components/marathons.css";

import { getCurrentMarathon } from "../../api/marathons";
import { useAuth } from "../../context/CurrentUserContext";
import { useAsyncResource } from "../../hooks/useAsyncResource";
import {
    formatAmount,
    formatAmountWithUnit,
    statusLabel,
} from "../../utils/marathon";
import { getTodayDateString } from "../../utils/today";

/** Карточка марафона на главной. Нет марафона — ничего не показывает. */
export default function MarathonHomeCard() {
    const { user } = useAuth();
    const { data: marathon } = useAsyncResource(
        `marathon-current/${user?.id ?? "guest"}`,
        async () => (user ? getCurrentMarathon() : null)
    );

    if (!marathon) {
        return null;
    }

    const { unit, goal, total } = marathon;

    return (
        <Link to={`/marathons/${marathon.id}`} className="marathon-card marathon-card--home">
            <span className="marathon-card__row">
                <span className="marathon-card__title">
                    Марафон «{marathon.name}»
                </span>
                <span className="marathon-muted">
                    {statusLabel(marathon, getTodayDateString())}
                </span>
            </span>

            <MarathonBar marathon={marathon} />

            <span className="marathon-card__row">
                <span>
                    <strong>{formatAmount(total, unit)}</strong>
                    {goal
                        ? ` из ${formatAmountWithUnit(goal, unit)}`
                        : unit === "reps" && " повторений"}
                    {" · ваш вклад "}
                    <strong>{formatAmount(marathon.myTotal, unit)}</strong>
                </span>
                <span className="marathon-card__open">Открыть →</span>
            </span>
        </Link>
    );
}
