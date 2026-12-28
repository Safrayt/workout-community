"""
Раздел «Мои упражнения»: /diary/exercise-stats.
"""

from datetime import timedelta

from app.exercise_stats import scheme_volume
from tests.conftest import auth_headers, register_user
from tests.test_diary_muscle_load import (
    DIPS,
    PULLUPS,
    TODAY,
    _entry,
    _published_program,
    _user_id,
)


def _scheme(*items):
    return {"blocks": [{"id": "b1", "title": "", "items": list(items)}]}


def _item(exercise_id, *rows):
    return {"exercise_id": exercise_id, "rows": list(rows)}


def _row(count, kind, value, **extra):
    return {"count": count, "target": {"kind": kind, "value": value}, "rest": 60, **extra}


def _stats(client, user_id, headers=None):
    return client.get(
        "/diary/exercise-stats", params={"user_id": user_id}, headers=headers or {}
    )


def test_volume_counts_reps_seconds_and_weight():
    volume = scheme_volume(
        _scheme(
            _item(
                PULLUPS,
                _row(3, "reps", 10),
                _row(1, "max", 14, weight_kind="added", weight_kg=5),
                _row(1, "reps", 0),
            ),
            _item(DIPS, _row(2, "seconds", 30)),
            _item(
                "emom-one",
                {"count": 5, "target": {"kind": "emom", "value": 60, "reps": 4}},
            ),
        )
    )

    set_rows = volume[PULLUPS].pop("set_rows")

    # Нулевой подход в разбивку не попадает.
    assert [(r["count"], r["reps"], r["weight_kg"], r["rest"]) for r in set_rows] == [
        (3, 10, 0, 60),
        (1, 14, 5, 60),
    ]
    assert volume[PULLUPS] == {
        "sets": 4,
        "reps": 44,
        "seconds": 0,
        "meters": 0,
        "best_set_meters": 0,
        "best_set_reps": 14,
        "best_set_seconds": 0,
        "max_added_weight_kg": 5,
        "loads": [
            {"weight_kg": 0, "sets": 3, "reps": 30, "seconds": 0},
            {"weight_kg": 5, "sets": 1, "reps": 14, "seconds": 0},
        ],
    }
    assert (volume[DIPS]["seconds"], volume[DIPS]["reps"]) == (60, 0)
    assert (volume["emom-one"]["reps"], volume["emom-one"]["seconds"]) == (20, 0)


def test_volume_is_split_by_load():
    volume = scheme_volume(
        _scheme(
            _item(
                PULLUPS,
                _row(1, "reps", 4, weight_kind="added", weight_kg=10),
                _row(2, "reps", 8, weight_kind="assist", weight_kg=20),
                _row(1, "reps", 6),
            ),
            # То же упражнение вторым пунктом: одинаковая нагрузка складывается.
            _item(PULLUPS, _row(1, "reps", 5, weight_kind="assist", weight_kg=20)),
        )
    )[PULLUPS]

    assert [(load["weight_kg"], load["reps"]) for load in volume["loads"]] == [
        (-20, 21),
        (0, 6),
        (10, 4),
    ]
    assert volume["reps"] == 31


def test_stats_are_grouped_by_exercise_and_ordered_by_date(client, session):
    user = register_user(client, nickname="athlete")
    headers = auth_headers(user["token"])
    yesterday = TODAY - timedelta(days=1)

    _entry(client, headers, scheme=_scheme(_item(PULLUPS, _row(2, "reps", 8))))
    _entry(
        client,
        headers,
        day=yesterday,
        scheme=_scheme(
            _item(PULLUPS, _row(1, "reps", 5)), _item(DIPS, _row(1, "reps", 12))
        ),
    )

    data = _stats(client, _user_id(session, "athlete"), headers).json()

    assert [item["exercise_id"] for item in data] == [PULLUPS, DIPS]
    assert [w["reps"] for w in data[0]["workouts"]] == [5, 16]
    assert data[0]["workouts"][1]["set_rows"] == [
        {
            "count": 2,
            "reps": 8,
            "seconds": 0,
            "meters": 0,
            "weight_kg": 0,
            "rest": 60,
            "is_amrap": False,
            "per_side": False,
        }
    ]


def test_program_scheme_gives_exercise_without_volume(client, session):
    user = register_user(client, nickname="athlete")
    headers = auth_headers(user["token"])
    program = _published_program(client, headers)

    _entry(
        client,
        headers,
        program["id"],
        program_section_id="sec-a",
        program_scheme_id="sch-a1",
    )

    data = _stats(client, _user_id(session, "athlete"), headers).json()

    assert [item["exercise_id"] for item in data] == [PULLUPS]
    assert data[0]["workouts"][0]["sets"] == 0


def test_private_entries_and_closed_diary(client, session):
    owner = register_user(client, nickname="athlete")
    headers = auth_headers(owner["token"])
    other = auth_headers(register_user(client, nickname="other")["token"])
    user_id = _user_id(session, "athlete")

    _entry(
        client,
        headers,
        is_private=True,
        scheme=_scheme(_item(PULLUPS, _row(1, "reps", 5))),
    )

    assert len(_stats(client, user_id, headers).json()) == 1
    assert _stats(client, user_id, other).json() == []

    from app.models import User

    user = session.get(User, user_id)
    user.diary_visible = False
    session.add(user)
    session.commit()

    assert _stats(client, user_id, other).status_code == 403
    assert _stats(client, user_id, headers).status_code == 200
