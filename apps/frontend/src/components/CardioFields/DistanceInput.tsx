import { useState } from "react";

import { MAX_DISTANCE_METERS } from "../../utils/cardio";

type Unit = "m" | "km";

/**
 * Дистанция: число и единица «м» или «км». В данных всегда метры, поэтому
 * одним полем можно записать и «10 × 100 м», и «5 км».
 */
export default function DistanceInput({
    value,
    label,
    inputClassName,
    onChange,
}: {
    /** Метры; нет — поле пустое. */
    value: number | undefined;
    label: string;
    inputClassName: string;
    onChange: (meters: number | undefined) => void;
}) {
    const [unit, setUnit] = useState<Unit>(() =>
        value !== undefined && value >= 1000 && value % 100 === 0 ? "km" : "m"
    );
    // Пока в поле печатают, оно может быть недописанным («2,»).
    const [draft, setDraft] = useState<string | null>(null);

    const scale = unit === "km" ? 1000 : 1;
    const shown =
        value === undefined || value === 0
            ? ""
            : String(value / scale).replace(".", ",");

    return (
        <>
            <input
                type="text"
                inputMode="decimal"
                className={inputClassName}
                aria-label={label}
                value={draft ?? shown}
                onBlur={() => setDraft(null)}
                onChange={(event) => {
                    const raw = event.target.value.replace(/[^\d.,]/g, "");
                    setDraft(raw);

                    const meters = Math.round(
                        Number(raw.replace(",", ".")) * scale
                    );

                    onChange(
                        raw !== "" && meters > 0
                            ? Math.min(MAX_DISTANCE_METERS, meters)
                            : undefined
                    );
                }}
            />

            <select
                className={inputClassName}
                aria-label={`${label}: единица`}
                value={unit}
                onChange={(event) => {
                    const next = event.target.value as Unit;
                    const number = value === undefined ? undefined : value / scale;

                    setUnit(next);
                    setDraft(null);

                    // Число в поле остаётся тем же: «5» было метрами —
                    // стало километрами.
                    if (number !== undefined) {
                        onChange(
                            Math.min(
                                MAX_DISTANCE_METERS,
                                Math.round(number * (next === "km" ? 1000 : 1))
                            )
                        );
                    }
                }}
            >
                <option value="m">м</option>
                <option value="km">км</option>
            </select>
        </>
    );
}
