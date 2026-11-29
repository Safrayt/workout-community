import Button from "../ui/Button/Button";

/**
 * Действия с выполнениями комплекса: отметить выполнение и своя
 * история. Раньше здесь ещё был «лучший результат» по метрикам — с
 * уходом показателей результата он убран: комплексы это шаблоны схем,
 * а не соревновательный формат.
 */
export default function ComplexBestResult({
    onMarkCompletion,
    onShowHistory,
}: {
    onMarkCompletion: () => void;
    onShowHistory: () => void;
}) {
    return (
        <div className="complex-best-result">
            <h2 className="complex-details__section-title">Выполнение</h2>

            <div className="complex-best-result__actions">
                <Button variant="primary" onClick={onMarkCompletion}>
                    Отметить выполнение
                </Button>

                <Button variant="secondary" onClick={onShowHistory}>
                    История выполнений
                </Button>
            </div>
        </div>
    );
}
