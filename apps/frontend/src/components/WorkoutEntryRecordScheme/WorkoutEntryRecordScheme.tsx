import "../../styles/components/workout-entry-scheme.css";

import ProgramSchemeContent from "../ProgramSchemeContent/ProgramSchemeContent";

import type { ProgramScheme } from "../../types/program";

/**
 * Схема тренировки на странице записи: что человек сделал на самом деле,
 * с картой нагруженных мышц. Нет схемы — блока нет.
 */
export default function WorkoutEntryRecordScheme({
    scheme,
}: {
    scheme: ProgramScheme | undefined;
}) {
    if (!scheme) {
        return null;
    }

    return (
        <div className="workout-entry-record">
            <h3 className="workout-entry-record__title">Схема тренировки</h3>

            <ProgramSchemeContent scheme={scheme} isRecord />
        </div>
    );
}
