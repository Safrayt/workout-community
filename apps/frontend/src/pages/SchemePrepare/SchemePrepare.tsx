import { Link, useParams } from "react-router-dom";

import { PrepareScreen } from "../ProgramSchemePrepare/ProgramSchemePrepare";

import "../../styles/components/program-scheme-prepare.css";

import { libraryRunIds, useLibraryScheme } from "../../hooks/useLibraryScheme";
import { usePageMeta } from "../../hooks/usePageMeta";
import { getAutoSchemeProblems, isAutoScheme } from "../../utils/programAuto";

/**
 * Настройка схемы из раздела «Схемы» под себя перед прохождением
 * (/schemes/:id/prepare) — тот же экран, что у схем программ. Только для
 * вошедших пользователей.
 */
export default function SchemePrepare() {
    const { id } = useParams();
    const data = useLibraryScheme(id);

    usePageMeta(
        data.status === "ready" ? `Подготовка: ${data.scheme.name}` : undefined
    );

    if (data.status === "loading") {
        return <p className="program-scheme-prepare__message">Загрузка…</p>;
    }

    if (data.status === "missing") {
        return (
            <div className="program-scheme-prepare__message">
                <p>Схема не найдена.</p>
                <Link to="/schemes">← Ко всем схемам</Link>
            </div>
        );
    }

    const { scheme } = data;
    const schemePath = `/schemes/${scheme.id}`;

    if (
        !isAutoScheme(scheme.scheme) ||
        getAutoSchemeProblems(scheme.scheme).length > 0
    ) {
        return (
            <div className="program-scheme-prepare__message">
                <p>Эту схему нельзя пройти с таймерами: в ней не хватает данных.</p>
                <Link to={schemePath}>← К схеме</Link>
            </div>
        );
    }

    return (
        <PrepareScreen
            key={scheme.id}
            ids={libraryRunIds(scheme.id)}
            programTitle={scheme.name}
            original={scheme.scheme}
            schemePath={schemePath}
        />
    );
}
