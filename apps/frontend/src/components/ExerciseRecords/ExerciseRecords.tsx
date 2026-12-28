import { Link } from "react-router-dom";

import "../../styles/components/exercise-records.css";

import { getWorkoutEntryPath } from "../../utils/diaryPaths";
import { formatFullDate } from "../../utils/exerciseStats";
import type { ExerciseRecord } from "../../utils/exerciseRecords";

type ExerciseRecordsProps = {
    records: ExerciseRecord[];
    nickname: string;
};

/** Карточки личных рекордов; каждая ведёт к записи, где он поставлен. */
export default function ExerciseRecords({
    records,
    nickname,
}: ExerciseRecordsProps) {
    return (
        <ul className="exercise-records">
            {records.map((record) => (
                <li key={record.key}>
                    <Link
                        to={getWorkoutEntryPath(nickname, record.entryId)}
                        className="exercise-records__card"
                    >
                        <span className="exercise-records__value">{record.text ?? record.value}</span>
                        <span>{record.label}</span>
                        <span className="exercise-records__meta">
                            {formatFullDate(record.date)}
                            {record.load && ` · ${record.load}`}
                        </span>
                    </Link>
                </li>
            ))}
        </ul>
    );
}
