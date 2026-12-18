"""
Тренировки по программам: /diary/program-stats — сколько записей с отмеченной
программой и сколько раз отмечена каждая схема.
"""

from datetime import date, timedelta

from app.models import User
from app.models_diary import WorkoutEntry
from app.program_stats import build_program_usage
from tests.conftest import auth_headers, register_user
from tests.test_diary_muscle_load import (
    TODAY,
    _entry,
    _published_program,
    _user_id,
)


def _stats(client, user_id, headers=None):
    return client.get(
        "/diary/program-stats", params={"user_id": user_id}, headers=headers or {}
    )


def test_schemes_are_counted_by_id(client, session):
    user = register_user(client, nickname="athlete")
    headers = auth_headers(user["token"])
    program = _published_program(client, headers)

    first = TODAY - timedelta(days=10)
    middle = TODAY - timedelta(days=3)

    _entry(client, headers, program["id"], day=first,
           program_section_id="sec-a", program_scheme_id="sch-a1")
    _entry(client, headers, program["id"], day=middle,
           program_section_id="sec-a", program_scheme_id="sch-a2")
    last = _entry(client, headers, program["id"], day=TODAY,
                  program_section_id="sec-a", program_scheme_id="sch-a1")
    # Отмечена только программа: идёт в число тренировок, но не в схемы.
    _entry(client, headers, program["id"], day=TODAY - timedelta(days=1))
    # Записи без программы в статистику не входят.
    _entry(client, headers)

    data = _stats(client, _user_id(session, "athlete"), headers).json()

    assert len(data) == 1
    assert data[0]["program_id"] == program["id"]
    assert data[0]["workouts"] == 4
    assert data[0]["first_date"] == first.isoformat()
    assert data[0]["last_date"] == TODAY.isoformat()

    schemes = {item["scheme_id"]: item for item in data[0]["schemes"]}

    assert set(schemes) == {"sch-a1", "sch-a2"}
    assert schemes["sch-a1"]["count"] == 2
    assert schemes["sch-a1"]["first_date"] == first.isoformat()
    assert schemes["sch-a1"]["last_date"] == TODAY.isoformat()
    assert schemes["sch-a1"]["last_entry_id"] == last["id"]
    assert schemes["sch-a1"]["section_id"] == "sec-a"
    # Название сервер берёт из структуры программы.
    assert schemes["sch-a1"]["name"] == "Тренировка A"
    assert schemes["sch-a2"]["count"] == 1
    assert schemes["sch-a2"]["last_date"] == middle.isoformat()


def test_entry_with_typed_scheme_name_has_no_scheme_id(client, session):
    user = register_user(client, nickname="athlete")
    headers = auth_headers(user["token"])
    program = _published_program(client, headers)

    _entry(client, headers, program["id"], program_scheme="  Тренировка A ")
    _entry(client, headers, program["id"], program_scheme="тренировка a")

    data = _stats(client, _user_id(session, "athlete"), headers).json()

    assert [
        (item["scheme_id"], item["count"]) for item in data[0]["schemes"]
    ] == [(None, 2)]


def test_private_entries_are_hidden_from_other_viewers(client, session):
    user = register_user(client, nickname="athlete")
    other = register_user(client, nickname="friend")
    headers = auth_headers(user["token"])
    program = _published_program(client, headers)

    _entry(client, headers, program["id"],
           program_section_id="sec-a", program_scheme_id="sch-a1")
    _entry(client, headers, program["id"], is_private=True,
           program_section_id="sec-a", program_scheme_id="sch-a1")

    user_id = _user_id(session, "athlete")

    own = _stats(client, user_id, headers).json()
    seen_by_friend = _stats(client, user_id, auth_headers(other["token"])).json()
    seen_by_guest = _stats(client, user_id).json()

    assert own[0]["workouts"] == 2
    assert seen_by_friend[0]["workouts"] == 1
    assert seen_by_guest[0]["schemes"][0]["count"] == 1


def test_hidden_diary_is_forbidden_for_others(client, session):
    user = register_user(client, nickname="athlete")
    other = register_user(client, nickname="friend")
    headers = auth_headers(user["token"])
    program = _published_program(client, headers)

    _entry(client, headers, program["id"])

    user_id = _user_id(session, "athlete")

    row = session.get(User, user_id)
    row.diary_visible = False
    session.add(row)
    session.commit()

    assert _stats(client, user_id, auth_headers(other["token"])).status_code == 403
    assert _stats(client, user_id, headers).status_code == 200


def test_unknown_user_is_404(client):
    assert _stats(client, 999999).status_code == 404


def _row(entry_id, program_id, day, scheme_id=None, name=None):
    return WorkoutEntry(
        id=entry_id,
        user_id=1,
        title="Тренировка",
        date=day,
        program_id=program_id,
        program_scheme_id=scheme_id,
        program_scheme=name,
    )


def test_programs_are_ordered_by_last_workout_and_ties_by_entry_order():
    day = date(2026, 12, 1)

    usage = build_program_usage(
        [
            _row(1, 10, day, "s1", "Первая"),
            _row(2, 20, day + timedelta(days=5), "t1", "Другая"),
            # Две схемы в один день: последней считается созданная позже.
            _row(3, 10, day + timedelta(days=9), "s1", "Первая"),
            _row(4, 10, day + timedelta(days=9), "s2", "Вторая"),
            _row(5, None, day + timedelta(days=30)),
        ]
    )

    assert [program.program_id for program in usage] == [10, 20]

    schemes = {item.scheme_id: item for item in usage[0].schemes}

    assert (schemes["s1"].last_entry_id, schemes["s2"].last_entry_id) == (3, 4)
    assert max(schemes.values(), key=lambda s: (s.last_date, s.last_entry_id)).scheme_id == "s2"


def test_scheme_name_is_taken_from_the_latest_entry():
    day = date(2026, 12, 1)

    usage = build_program_usage(
        [
            _row(1, 10, day, "s1", "Старое название"),
            _row(2, 10, day + timedelta(days=1), "s1", "Новое название"),
        ]
    )

    assert [(s.name, s.count) for s in usage[0].schemes] == [("Новое название", 2)]
