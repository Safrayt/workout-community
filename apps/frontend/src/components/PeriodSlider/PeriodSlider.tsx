import Button from "../ui/Button/Button";

import "../../styles/components/period-slider.css";

import { formatFullDate } from "../../utils/exerciseStats";
import type { PeriodWindow } from "../../utils/periodWindow";

type PeriodSliderProps = {
    window: PeriodWindow;
    /** Длина окна в днях — на столько сдвигают кнопки. */
    days: number;
    onChange: (offset: number) => void;
};

/** Прокрутка окна периода по оси дат: ползунок и шаг на целый период. */
export default function PeriodSlider({
    window: period,
    days,
    onChange,
}: PeriodSliderProps) {
    const { from, to, offset, maxOffset } = period;
    const range = `${formatFullDate(from)} — ${formatFullDate(to)}`;

    return (
        <div className="period-slider">
            <input
                type="range"
                className="period-slider__range"
                min={0}
                max={maxOffset}
                // Слева прошлое, справа настоящее.
                value={maxOffset - offset}
                disabled={maxOffset === 0}
                aria-label="Прокрутка по датам"
                aria-valuetext={range}
                onChange={(event) =>
                    onChange(maxOffset - Number(event.target.value))
                }
            />

            <div className="period-slider__controls">
                <Button
                    type="button"
                    variant="outline"
                    aria-label="Предыдущий период"
                    disabled={offset >= maxOffset}
                    onClick={() => onChange(offset + days)}
                >
                    ←
                </Button>

                <span className="period-slider__dates" aria-live="polite">
                    {range}
                </span>

                <Button
                    type="button"
                    variant="outline"
                    aria-label="Следующий период"
                    disabled={offset === 0}
                    onClick={() => onChange(offset - days)}
                >
                    →
                </Button>
            </div>

            {offset > 0 && (
                <button
                    type="button"
                    className="period-slider__reset"
                    onClick={() => onChange(0)}
                >
                    Вернуться к последним датам
                </button>
            )}
        </div>
    );
}
