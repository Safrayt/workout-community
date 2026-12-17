import { useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import MarathonExercisePicker from "../../components/Marathon/MarathonExercisePicker";
import Button from "../../components/ui/Button/Button";
import Input from "../../components/ui/Input/Input";
import MarkdownEditor from "../../components/MarkdownEditor/MarkdownEditor";

import "../../styles/components/marathons.css";

import {
    getMarathon,
    getMarathonGoalHint,
    saveMarathon,
    uploadMarathonImage,
} from "../../api/marathons";
import { useExercises } from "../../context/ExerciseContext";
import { useAsyncResource } from "../../hooks/useAsyncResource";
import type { Marathon, MarathonUnit, NewMarathon } from "../../types/marathon";
import { formatAmountWithUnit } from "../../utils/marathon";

const MAX_MARATHON_DESCRIPTION_LENGTH = 30_000;

const EMPTY: NewMarathon = {
    name: "",
    description: "",
    unit: "reps",
    startDate: "",
    endDate: "",
    movementTypes: [],
    exerciseIds: [],
    goal: null,
};

/** Цель на время вводят в минутах или часах, а хранится она в секундах. */
type GoalScale = 60 | 3600;

function Form({ existing }: { existing?: Marathon }) {
    const navigate = useNavigate();
    const { exercises } = useExercises();
    const [value, setValue] = useState<NewMarathon>(existing ?? EMPTY);
    const [scale, setScale] = useState<GoalScale>(
        existing?.goal && existing.goal % 3600 === 0 ? 3600 : 60
    );
    const [goalText, setGoalText] = useState(() => {
        if (!existing?.goal) {
            return "";
        }

        return String(
            existing.unit === "reps"
                ? existing.goal
                : existing.goal / (existing.goal % 3600 === 0 ? 3600 : 60)
        );
    });
    const [isBusy, setIsBusy] = useState(false);
    const [problem, setProblem] = useState("");

    const hasSelection =
        value.movementTypes.length > 0 || value.exerciseIds.length > 0;
    const { data: hint } = useAsyncResource(
        `goal-hint/${value.unit}/${value.movementTypes.join()}/${value.exerciseIds.join()}`,
        async () =>
            hasSelection ? getMarathonGoalHint(value.unit, value) : null
    );
    // После старта менять, что считается, нельзя.
    const isStarted = existing !== undefined && existing.status !== "upcoming";

    function change(patch: Partial<NewMarathon>) {
        setValue((current) => ({ ...current, ...patch }));
    }

    async function submit(event: FormEvent) {
        event.preventDefault();

        if (!hasSelection) {
            setProblem("Выберите, какие упражнения идут в зачёт");

            return;
        }

        setIsBusy(true);
        setProblem("");

        const goal = goalText
            ? Math.round(Number(goalText) * (value.unit === "reps" ? 1 : scale))
            : null;

        try {
            const saved = await saveMarathon({ ...value, goal }, existing?.id);

            navigate(`/marathons/${saved.id}`);
        } catch (reason) {
            setProblem(
                reason instanceof Error ? reason.message : "Не удалось сохранить"
            );
            setIsBusy(false);
        }
    }

    return (
        <form className="marathon-page marathon-page--form" onSubmit={submit}>
            <Link to="/marathons">← Все марафоны</Link>
            <h1 className="marathon-page__title">
                {existing ? "Редактирование марафона" : "Новый марафон"}
            </h1>

            <section className="marathon-panel">
                <Input
                    id="marathon-name"
                    label="Название"
                    value={value.name}
                    maxLength={80}
                    required
                    onChange={(event) => change({ name: event.target.value })}
                />
                <MarkdownEditor
                    id="marathon-description"
                    label="Описание (необязательно)"
                    kind="marathon"
                    value={value.description}
                    onChange={(description) => change({ description })}
                    onUploadImage={
                        existing &&
                        ((file) => uploadMarathonImage(existing.id, file))
                    }
                    imagesUnavailableHint="Картинки можно добавить после создания марафона — на странице его редактирования."
                    maxLength={MAX_MARATHON_DESCRIPTION_LENGTH}
                    rows={12}
                />
                <div className="marathon-dates">
                    <Input
                        id="marathon-start"
                        label="Начало"
                        type="date"
                        value={value.startDate}
                        required
                        onChange={(event) => change({ startDate: event.target.value })}
                    />
                    <Input
                        id="marathon-end"
                        label="Окончание"
                        type="date"
                        value={value.endDate}
                        min={value.startDate}
                        required
                        onChange={(event) => change({ endDate: event.target.value })}
                    />
                </div>
                <p className="marathon-muted">После окончания ещё 7 дней принимаются записи.</p>
            </section>

            <section className="marathon-panel">
                <fieldset className="marathon-units" disabled={isStarted}>
                    <legend className="marathon-picker__legend">Что считаем</legend>
                    {(
                        [
                            ["reps", "Повторения"],
                            ["seconds", "Время удержания"],
                        ] as [MarathonUnit, string][]
                    ).map(([unit, label]) => (
                        <label key={unit} className="marathon-picker__item">
                            <input
                                type="radio"
                                name="marathon-unit"
                                checked={value.unit === unit}
                                onChange={() => {
                                    change({ unit });
                                    setGoalText("");
                                }}
                            />
                            {label}
                        </label>
                    ))}
                </fieldset>

                <MarathonExercisePicker
                    exercises={exercises}
                    value={value}
                    onChange={change}
                />
            </section>

            <section className="marathon-panel">
                <div className="marathon-dates">
                    <Input
                        id="marathon-goal"
                        label={value.unit === "reps" ? "Цель, повторений (необязательно)" : "Цель (необязательно)"}
                        type="number"
                        min={value.unit === "reps" ? 1 : 0.1}
                        step={value.unit === "reps" ? 1 : "any"}
                        value={goalText}
                        onChange={(event) => setGoalText(event.target.value)}
                    />
                    {value.unit === "seconds" && (
                        <label className="marathon-scale">
                            Единица
                            <select
                                value={scale}
                                onChange={(event) =>
                                    setScale(Number(event.target.value) as GoalScale)
                                }
                            >
                                <option value={60}>минуты</option>
                                <option value={3600}>часы</option>
                            </select>
                        </label>
                    )}
                </div>
                {hasSelection && hint && (
                    <p className="marathon-hint">
                        За последние {hint.days} дней все вместе сделали по этому
                        набору{" "}
                        <strong>{formatAmountWithUnit(hint.total, value.unit)}</strong>.
                    </p>
                )}
            </section>

            {problem && <p role="alert" className="marathon-error">{problem}</p>}

            <div className="marathon-actions">
                <Button type="submit" disabled={isBusy}>
                    {existing ? "Сохранить" : "Создать марафон"}
                </Button>
                <Button type="button" variant="secondary" onClick={() => navigate(-1)}>
                    Отмена
                </Button>
            </div>
        </form>
    );
}

export default function MarathonForm() {
    const { id } = useParams();
    const { data, error } = useAsyncResource(`marathon-form/${id ?? "new"}`, async () =>
        id ? getMarathon(id) : null
    );

    if (!id) {
        return <Form />;
    }

    if (error) {
        return <p role="alert">{error.message}</p>;
    }

    if (!data) {
        return <p className="marathon-muted">Загрузка марафона…</p>;
    }

    if (data.status === "finished") {
        return <p>Итоги уже подведены — завершённый марафон не меняется.</p>;
    }

    return <Form key={data.id} existing={data} />;
}
