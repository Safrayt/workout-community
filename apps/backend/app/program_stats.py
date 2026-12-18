"""
Сколько раз пользователь тренировался по программам и по каким схемам
(GET /diary/program-stats): всё считается из записей дневника, отдельного
«прохождения программы» система не хранит.
"""

from typing import Iterable, Optional

from app.models_diary import (
    ProgramSchemeUsageRead,
    ProgramUsageRead,
    WorkoutEntry,
)


def normalize_scheme_name(name: Optional[str]) -> str:
    """Название схемы для сравнения: без лишних пробелов и регистра."""
    return " ".join((name or "").split()).casefold()


def build_program_usage(entries: Iterable[WorkoutEntry]) -> list[ProgramUsageRead]:
    """
    Записи с отмеченной программой, сведённые по программам. Внутри программы
    схемы группируются по id схемы; у старых записей без id (название
    набрано вручную) — по названию, и у такой группы scheme_id пустой.
    Сопоставлять группы со схемами актуальной версии программы (по id, а если
    его нет — по названию) должен тот, кто их показывает: версий здесь не
    видно, а схема могла быть переименована или удалена.

    Первыми идут программы, по которым тренировались позже всего.
    """
    ordered = sorted(
        (entry for entry in entries if entry.program_id is not None),
        key=lambda entry: (entry.date, entry.id or 0),
    )

    programs: dict[int, ProgramUsageRead] = {}
    groups: dict[tuple[int, str, str], ProgramSchemeUsageRead] = {}

    for entry in ordered:
        program = programs.get(entry.program_id)

        if program is None:
            program = ProgramUsageRead(
                program_id=entry.program_id,
                workouts=0,
                first_date=entry.date,
                last_date=entry.date,
                schemes=[],
            )
            programs[entry.program_id] = program

        program.workouts += 1
        program.last_date = entry.date

        scheme_name = (entry.program_scheme or "").strip()

        if entry.program_scheme_id:
            key = ("id", entry.program_scheme_id)
        elif normalize_scheme_name(scheme_name):
            key = ("name", normalize_scheme_name(scheme_name))
        else:
            # Отмечена только программа (или раздел): в схемах не учитывается.
            continue

        group = groups.get((entry.program_id, *key))

        if group is None:
            group = ProgramSchemeUsageRead(
                scheme_id=entry.program_scheme_id or None,
                section_id=None,
                name=scheme_name,
                count=0,
                first_date=entry.date,
                last_date=entry.date,
                last_entry_id=entry.id or 0,
            )
            groups[(entry.program_id, *key)] = group
            program.schemes.append(group)

        group.count += 1
        group.last_date = entry.date
        group.last_entry_id = entry.id or 0
        # Раздел и название — по последней записи: так видно, как схема
        # называется сейчас, а не когда её отметили впервые.
        group.section_id = entry.program_section_id or None

        if scheme_name:
            group.name = scheme_name

    return sorted(
        programs.values(),
        key=lambda program: (program.last_date, program.program_id),
        reverse=True,
    )
