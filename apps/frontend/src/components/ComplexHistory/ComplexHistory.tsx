import { useEffect, useState } from "react";
import { Link } from "react-router-dom";

import { getComplexHistory, type ComplexHistoryRow } from "../../api/complexes";

import { formatDate } from "../../utils/formatDate";

/**
 * Публичная история выполнений комплекса: все пользователи, от свежих
 * к старым. Строка — дата, имя пользователя и ссылка на запись его
 * дневника, к которой привязано выполнение (сервер отдаёт ссылку,
 * только если запись видна текущему посетителю).
 */
export default function ComplexHistory({
    complexId,
}: {
    complexId: string;
}) {
    const [rows, setRows] = useState<ComplexHistoryRow[] | null>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let cancelled = false;

        getComplexHistory(complexId)
            .then((result) => {
                if (!cancelled) {
                    setRows(result);
                }
            })
            .catch((error: unknown) => {
                console.error("Не удалось загрузить историю выполнений:", error);

                if (!cancelled) {
                    setFailed(true);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [complexId]);

    if (failed) {
        return (
            <p className="complex-details__login-hint">
                Не удалось загрузить историю выполнений.
            </p>
        );
    }

    if (rows === null) {
        return <p className="complex-details__login-hint">Загружаем…</p>;
    }

    if (rows.length === 0) {
        return (
            <p className="complex-details__login-hint">
                Выполнений пока нет — станьте первым.
            </p>
        );
    }

    return (
        <ol className="complex-details__history">
            {
                rows.map((row) => (
                    <li
                        key={row.completionId}
                        className="complex-details__history-row"
                    >
                        <span className="complex-details__history-date">
                            {formatDate(row.completedDate)}
                        </span>

                        <Link
                            to={`/u/${encodeURIComponent(row.nickname)}`}
                            className="complex-details__exercise-link"
                        >
                            {row.nickname}
                        </Link>

                        {
                            row.diaryEntryId ? (
                                <Link
                                    to={`/diary/${row.diaryEntryId}`}
                                    className="complex-details__exercise-link"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    Запись в дневнике
                                </Link>
                            ) : (
                                <span className="complex-details__history-no-entry">
                                    —
                                </span>
                            )
                        }
                    </li>
                ))
            }
        </ol>
    );
}
