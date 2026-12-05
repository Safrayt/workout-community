import { useMemo } from "react";
import { Link, useLocation, useParams } from "react-router-dom";

import { RunScreen } from "../ProgramSchemeRun/ProgramSchemeRun";

import "../../styles/components/program-scheme-run.css";

import { libraryRunIds, useLibraryScheme } from "../../hooks/useLibraryScheme";
import { usePageMeta } from "../../hooks/usePageMeta";
import { useResolvedPlan } from "../../hooks/useResolvedPlan";
import { planRun } from "../../utils/planRun";

/**
 * Прохождение схемы из раздела «Схемы» с помощником
 * (/schemes/:id/run) — тот же помощник, что у схем программ. Только для
 * вошедших. После прохождения результат можно прикрепить к записи
 * дневника: запись привязывается к схеме и попадает в её историю.
 */
export default function SchemeRun() {
    const { id } = useParams();
    const data = useLibraryScheme(id);
    const location = useLocation();

    usePageMeta(
        data.status === "ready" ? `Прохождение: ${data.scheme.name}` : undefined
    );

    const original = data.status === "ready" ? data.scheme.scheme : undefined;

    const plan = useMemo(
        () =>
            planRun(
                libraryRunIds(original?.id ?? ""),
                original,
                (location.state as { preparedScheme?: unknown } | null)
                    ?.preparedScheme
            ),
        [original, location.state]
    );
    const resolved = useResolvedPlan(plan);

    if (data.status === "loading" || resolved.isLoading) {
        return <p className="program-scheme-run__message">Загрузка…</p>;
    }

    if (data.status === "missing") {
        return (
            <div className="program-scheme-run__message">
                <p>Схема не найдена.</p>
                <Link to="/schemes">← Ко всем схемам</Link>
            </div>
        );
    }

    const { scheme: librarySchemeData } = data;
    const schemePath = `/schemes/${librarySchemeData.id}`;

    if (!plan) {
        return (
            <div className="program-scheme-run__message">
                <p>Эту схему нельзя пройти с таймерами: в ней не хватает данных.</p>
                <Link to={schemePath}>← К схеме</Link>
            </div>
        );
    }

    if (!plan.isReady) {
        return (
            <div className="program-scheme-run__message">
                <p>Настройка схемы не закончена.</p>
                <Link to={`${schemePath}/prepare`}>← Закончить настройку</Link>
            </div>
        );
    }

    return (
        <div className="program-scheme-run">
            <RunScreen
                key={librarySchemeData.id}
                ids={libraryRunIds(librarySchemeData.id)}
                programTitle={librarySchemeData.name}
                sectionName={undefined}
                scheme={resolved.scheme!}
                steps={resolved.steps}
                backTo={schemePath}
                librarySchemeId={librarySchemeData.id}
                keepsScheme
                isAdjusted={plan.isAdjusted}
                prepareTo={`${schemePath}/prepare`}
            />
        </div>
    );
}
