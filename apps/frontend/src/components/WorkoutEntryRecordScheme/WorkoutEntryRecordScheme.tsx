import "../../styles/components/workout-entry-scheme.css";

import Button from "../ui/Button/Button";
import ProgramSchemeContent from "../ProgramSchemeContent/ProgramSchemeContent";

import type { ProgramScheme } from "../../types/program";

/**
 * Схема тренировки на странице записи: что человек сделал на самом деле,
 * с картой нагруженных мышц. Нет схемы — блока нет.
 */
export default function WorkoutEntryRecordScheme({
    scheme,
    onCopy,
    isCopying = false,
}: {
    scheme: ProgramScheme | undefined;

    /** Есть — под схемой показывается кнопка «Создать запись с этой схемой»
     *  (в любой записи, в том числе своей): она создаёт новую запись с такой же схемой. */
    onCopy?: () => void;

    isCopying?: boolean;
}) {
    if (!scheme) {
        return null;
    }

    return (
        <div className="workout-entry-record">
            <h3 className="workout-entry-record__title">Схема тренировки</h3>

            <ProgramSchemeContent scheme={scheme} isRecord />

            {
                onCopy && (
                    <div className="workout-entry-record__actions">
                        <Button
                            type="button"
                            variant="outline"
                            onClick={onCopy}
                            disabled={isCopying}
                        >
                            {isCopying ? "Копируем…" : "Создать запись с этой схемой"}
                        </Button>

                        <p className="workout-entry-record__hint">
                            Откроется новая запись с такой же схемой
                            {" "}и теми же программой и схемами.
                        </p>
                    </div>
                )
            }
        </div>
    );
}
