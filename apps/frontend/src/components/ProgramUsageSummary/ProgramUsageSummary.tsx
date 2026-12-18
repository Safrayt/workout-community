import "../../styles/components/program-structure-view.css";

import { pluralizeRu } from "../../utils/pluralize";
import {
    formatMarkDate,
    type ProgramStructureUsage,
} from "../../utils/programUsage";

type ProgramUsageSummaryProps = {
    usage: ProgramStructureUsage;
};

/**
 * Сводка над структурой программы: сколько тренировок по ней у
 * пользователя, когда была последняя и сколько схем уже отмечено. Нужна,
 * чтобы сразу было видно, начата ли программа и как далеко человек
 * продвинулся. Показывается, только если тренировки по программе есть.
 */
export default function ProgramUsageSummary({
    usage,
}: ProgramUsageSummaryProps) {
    return (
        <div className="program-usage-summary">
            <p className="program-usage-summary__main">
                Ваших тренировок по программе: <strong>{usage.workouts}</strong>
                {", последняя — "}
                {formatMarkDate(usage.lastDate)}
            </p>

            {
                usage.totalSchemes > 0 && (
                    <p className="program-usage-summary__meta">
                        Схем отмечено: {usage.markedSchemes} из {usage.totalSchemes}
                    </p>
                )
            }

            {
                usage.otherWorkouts > 0 && (
                    <p className="program-usage-summary__meta">
                        Ещё {usage.otherWorkouts}{" "}
                        {pluralizeRu(usage.otherWorkouts, ["тренировка", "тренировки", "тренировок"])}
                        {" по схемам, которых нет в актуальной версии программы"}
                    </p>
                )
            }
        </div>
    );
}
