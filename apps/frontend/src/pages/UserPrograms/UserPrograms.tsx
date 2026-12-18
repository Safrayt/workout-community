import { Link } from "react-router-dom";

import Section from "../../components/ui/Section/Section";
import Button from "../../components/ui/Button/Button";
import UserProgramsGuard from "../../components/UserProgramsGuard/UserProgramsGuard";
import UserProgramCard from "../../components/UserProgramCard/UserProgramCard";

import "../../styles/components/profile.css";
import "../../styles/components/user-exercises.css";
import "../../styles/components/user-programs.css";

import { usePrograms } from "../../context/ProgramContext";
import { useProgramStructures } from "../../hooks/useProgramStructures";
import type { Program } from "../../types/program";
import type { ProgramUsage } from "../../types/programUsage";

type ListProps = {
    usage: ProgramUsage[];
    isOwn: boolean;
};

function ProgramsList({ usage, isOwn }: ListProps) {
    const { getProgramById, isLoading: isCatalogLoading } = usePrograms();

    const programs = usage
        .map((item) => getProgramById(item.programId))
        .filter((program): program is Program => program !== undefined);

    const structures = useProgramStructures(programs);

    if (usage.length === 0) {
        return (
            <div className="profile-empty">
                <p>
                    {
                        isOwn
                            ? "Пока нет тренировок по программам. Отметьте программу в тренировочной записи — и она появится здесь."
                            : "Пока нет тренировок по программам."
                    }
                </p>
            </div>
        );
    }

    if (isCatalogLoading || structures.isLoading) {
        return <p role="status">Загружаем…</p>;
    }

    return (
        <div className="user-programs-grid">
            {
                usage.map((item) => (
                    <UserProgramCard
                        key={item.programId}
                        usage={item}
                        program={getProgramById(item.programId)}
                        structure={structures.data?.get(item.programId)}
                    />
                ))
            }
        </div>
    );
}

/** /u/:username/programs — программы, по которым пользователь
 *  тренировался, и его тренировки по их схемам. */
export default function UserPrograms() {
    return (
        <UserProgramsGuard title="Программы">
            {({ user, isOwn, usage }) => (
                <Section
                    title={
                        isOwn ? "Мои программы" : `Программы — ${user.nickname}`
                    }
                >
                    <Link
                        to={isOwn ? "/profile" : `/u/${encodeURIComponent(user.nickname)}`}
                        className="user-exercises-back"
                    >
                        <Button variant="outline">К профилю</Button>
                    </Link>

                    <ProgramsList usage={usage} isOwn={isOwn} />
                </Section>
            )}
        </UserProgramsGuard>
    );
}
