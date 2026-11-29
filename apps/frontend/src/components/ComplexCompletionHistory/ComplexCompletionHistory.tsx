import { Link } from "react-router-dom";

import Button from "../ui/Button/Button";
import type { Complex } from "../../types/complex";
import type { ComplexCompletion } from "../../types/complexCompletion";

import { formatDate } from "../../utils/formatDate";

type ComplexCompletionHistoryProps = {

    complexDef: Complex;

    /** Выполнения — сервер отдаёт их по убыванию даты (новые выше). */
    completions: ComplexCompletion[];

    onEdit: (completion: ComplexCompletion) => void;

    onDelete: (completion: ComplexCompletion) => void;

};

/**
 * Список выполнений комплекса: дата, ссылка на запись дневника, к
 * которой привязано выполнение, и действия с выполнением. Показатели
 * результата убраны: комплекс — шаблон схемы, а не соревнование.
 */
export default function ComplexCompletionHistory({
    complexDef,
    completions,
    onEdit,
    onDelete,
}: ComplexCompletionHistoryProps) {
    if (completions.length === 0) {
        return (
            <p className="complex-completion-history__empty">
                Выполнений пока нет.{" "}
                {complexDef.name} — отличный повод добавить первое!
            </p>
        );
    }

    return (
        <ul className="complex-completion-history">
            {
                completions.map((completion) => (
                    <li
                        key={completion.id}
                        className="complex-completion-history__item"
                    >
                        <div className="complex-completion-history__row">
                            <span className="complex-completion-history__date">
                                {formatDate(completion.completedDate)}
                            </span>

                            {
                                completion.diaryEntryId && (
                                    <Link
                                        to={`/diary/${completion.diaryEntryId}`}
                                        className="complex-completion-history__entry"
                                        target="_blank"
                                        rel="noopener noreferrer"
                                    >
                                        Запись в дневнике
                                    </Link>
                                )
                            }

                            {
                                completion.viaAssistant && (
                                    <span className="complex-completion-history__badge">
                                        с помощником
                                    </span>
                                )
                            }
                        </div>

                        <div className="complex-completion-history__actions">
                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => onEdit(completion)}
                            >
                                Изменить
                            </Button>

                            <Button
                                type="button"
                                variant="outline"
                                onClick={() => onDelete(completion)}
                            >
                                Удалить
                            </Button>
                        </div>
                    </li>
                ))
            }
        </ul>
    );
}
