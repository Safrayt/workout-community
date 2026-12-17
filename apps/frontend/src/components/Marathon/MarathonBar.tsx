import type { MarathonDetails } from "../../types/marathon";
import {
    formatAmountWithUnit,
    percentOf,
    toBarSegments,
} from "../../utils/marathon";

/**
 * Полоса прогресса: сегменты — упражнения. Без цели занята вся полоса, с
 * целью — набранная часть, а после перевыполнения цель остаётся отметкой.
 */
export default function MarathonBar({
    marathon,
}: {
    marathon: MarathonDetails;
}) {
    const { total, goal, unit } = marathon;
    const scale = Math.max(total, goal ?? 0);
    const label = goal
        ? `Набрано ${formatAmountWithUnit(total, unit)}, ${percentOf(total, goal)}% цели`
        : `Набрано ${formatAmountWithUnit(total, unit)}`;

    return (
        <div className="marathon-bar" role="img" aria-label={label}>
            <div className="marathon-bar__track">
                {toBarSegments(marathon.parts).map((segment) => (
                    <span
                        key={segment.key}
                        className="marathon-bar__segment"
                        title={`${segment.name}: ${formatAmountWithUnit(segment.amount, unit)}`}
                        style={{
                            width: `${(segment.amount * 100) / scale}%`,
                            background: segment.color,
                        }}
                    />
                ))}
            </div>

            {goal !== null && total > goal && (
                <span
                    className="marathon-bar__goal"
                    title="Цель"
                    style={{ left: `${(goal * 100) / scale}%` }}
                />
            )}
        </div>
    );
}
