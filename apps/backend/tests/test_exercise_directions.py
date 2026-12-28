"""
Направления упражнений: воркаут — основа, веса и тренажёры — дополнительные
(app/models_exercise.py, настройки show_* пользователя).
"""

from sqlmodel import select

from conftest import auth_headers, register_user

from sqlalchemy import inspect

from app import database
from app.models_program import ProgramItemTarget
from app.diary_scheme import describe_diary_scheme, normalize_diary_scheme
from app.exercise_stats import scheme_volume
from app.marathons import counted_exercises
from app.models import User
from app.models_exercise import ExerciseDB

WEIGHT = {
    "name": "Махи гирей",
    "direction": "free_weights",
    "movement_type": "hipDominant",
    "target_muscles": ["glutes"],
}


def _admin(client, session):
    token = register_user(client, nickname="boss")["token"]
    user = session.exec(select(User).where(User.nickname == "boss")).one()
    user.is_admin = True
    session.add(user)
    session.commit()

    return auth_headers(token)


def test_existing_exercises_are_workout(client):
    assert {item["direction"] for item in client.get("/exercises/").json()} == {
        "workout"
    }


def test_extra_exercise_needs_only_name_type_and_muscles(client, session):
    response = client.post(
        "/exercises/",
        json={**WEIGHT, "equipment": ["widePullBar"]},
        headers=_admin(client, session),
    )

    assert response.status_code == 201, response.text
    body = response.json()
    assert body["direction"] == "free_weights"
    assert body["equipment"] == [] and body["technique"] == []


def test_workout_exercise_still_needs_texts(client, session):
    response = client.post(
        "/exercises/",
        json={**WEIGHT, "direction": "workout", "no_equipment": True},
        headers=_admin(client, session),
    )

    assert response.status_code == 422


def test_user_switches_are_off_by_default_and_private(client):
    created = register_user(client, nickname="anna")
    headers = auth_headers(created["token"])

    me = client.get("/users/me", headers=headers).json()
    assert me["show_free_weights"] is False and me["show_machines"] is False

    updated = client.put(
        "/users/me", json={"show_free_weights": True}, headers=headers
    ).json()
    assert updated["show_free_weights"] is True
    assert updated["show_machines"] is False
    assert "show_free_weights" not in client.get(f"/users/{me['id']}").json()


def test_marathon_type_counts_only_workout(client, session):
    client.post("/exercises/", json=WEIGHT, headers=_admin(client, session))
    extra = session.exec(
        select(ExerciseDB).where(ExerciseDB.direction == "free_weights")
    ).one()

    assert extra.id not in counted_exercises(session, ["hipDominant"], [])
    assert extra.id in counted_exercises(session, [], [extra.id])


def test_card_without_article_is_not_offered_to_search(client, session):
    created = client.post(
        "/exercises/", json=WEIGHT, headers=_admin(client, session)
    ).json()

    assert created["id"] not in client.get("/sitemap.xml").text


def test_diary_export_writes_apparatus_weight_without_plus():
    scheme = {
        "blocks": [
            {
                "items": [
                    {
                        "exercise_id": "kettlebell",
                        "rows": [
                            {
                                "count": 3,
                                "target": {"kind": "reps", "value": 10},
                                "weight_kind": "added",
                                "weight_kg": 24.0,
                            }
                        ],
                    }
                ]
            }
        ]
    }
    names = {"kettlebell": "Махи гирей"}

    apparatus = describe_diary_scheme(scheme, names, frozenset({"kettlebell"}))
    assert apparatus[-1].endswith(", 24 кг")
    assert describe_diary_scheme(scheme, names)[-1].endswith(", +24 кг")


RUN = {"name": "Бег", "direction": "cardio", "movement_type": "cardio",
       "target_muscles": ["quads"]}


def test_cardio_type_goes_with_cardio_direction(client, session):
    headers = _admin(client, session)
    created = client.post("/exercises/", json=RUN, headers=headers)
    assert created.status_code == 201, created.text
    assert created.json()["cardio_measure"] == "distance"

    wrong = client.post(
        "/exercises/", json={**WEIGHT, "movement_type": "cardio"}, headers=headers
    )
    assert wrong.status_code == 422


def test_marathon_never_counts_cardio(client, session):
    client.post("/exercises/", json=RUN, headers=_admin(client, session))
    row = session.exec(select(ExerciseDB).where(ExerciseDB.direction == "cardio")).one()

    assert counted_exercises(session, ["cardio"], [row.id]) == {}


def _scheme(*targets):
    rows = [{"count": 2, "target": target, "rest": 0} for target in targets]

    return {"blocks": [{"title": "", "items": [{"exercise_id": "run", "rows": rows}]}]}


def test_cardio_volume_and_text():
    scheme = normalize_diary_scheme(
        _scheme(
            {"kind": "distance", "value": 5000, "duration": 1800},
            {"kind": "seconds", "value": 5400, "distance": 12000},
            {"kind": "reps", "value": 1500, "duration": 600},
            {"kind": "seconds", "value": 180, "distance": 0},
        )
    )
    volume = scheme_volume(scheme)["run"]

    assert volume["meters"] == 34000
    assert volume["reps"] == 3000
    assert volume["seconds"] == 2 * (1800 + 5400 + 600 + 180)
    assert volume["best_set_meters"] == 12000

    text = describe_diary_scheme(scheme, {"run": "Бег"})
    assert "2 подхода × 5 км, за 30:00" in text[1]
    assert "2 подхода × 90:00, 12 км" in text[2]


def test_suspension_moves_to_workout(client, session, monkeypatch):
    headers = _admin(client, session)
    created = client.post("/exercises/", json=WEIGHT, headers=headers).json()

    # Миграции работают с database.engine — подставляем базу теста.
    engine = session.get_bind()
    monkeypatch.setattr(database, "engine", engine)
    session.commit()

    # Так выглядит база, где категория «Подвесы» ещё была.
    with engine.begin() as connection:
        connection.exec_driver_sql(
            "UPDATE exercise SET direction = 'suspension'"
        )
        connection.exec_driver_sql(
            'ALTER TABLE "user" ADD COLUMN show_suspension BOOLEAN NOT NULL DEFAULT 0'
        )

    database._run_migrations()

    moved = client.get(f"/exercises/{created['id']}", headers=headers)
    assert moved.json()["direction"] == "workout"
    columns = inspect(engine).get_columns("user")
    assert "show_suspension" not in {column["name"] for column in columns}


STRETCH = {
    "name": "Наклон к прямой ноге",
    "direction": "stretching",
    "movement_type": "stretching",
    "target_muscles": ["hamstrings"],
}


def test_stretching_type_and_marathon(client, session):
    headers = _admin(client, session)
    created = client.post(
        "/exercises/", json={**STRETCH, "movement_type": "pull"}, headers=headers
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["movement_type"] == "stretching"

    wrong = client.post(
        "/exercises/", json={**WEIGHT, "movement_type": "stretching"}, headers=headers
    )
    assert wrong.status_code == 422
    assert counted_exercises(session, ["stretching"], [body["id"]]) == {}


def test_stretching_both_sides():
    scheme = normalize_diary_scheme(
        _scheme(
            {"kind": "seconds", "value": 30, "per_side": True},
            {"kind": "reps", "value": 10},
        )
    )
    targets = [row["target"] for row in scheme["blocks"][0]["items"][0]["rows"]]

    assert targets[0]["per_side"] is True
    assert "per_side" not in targets[1]
    # У AMRAP «на каждую сторону» не бывает.
    amrap = ProgramItemTarget(kind="amrap", value=60, per_side=True)
    assert amrap.per_side is False

    volume = scheme_volume(scheme)["run"]
    assert volume["seconds"] == 2 * 30 * 2
    assert volume["best_set_seconds"] == 30
    assert volume["set_rows"][0]["per_side"] is True

    text = describe_diary_scheme(scheme, {"run": "Наклон"})
    assert "2 подхода × 30 секунд на каждую сторону" in text[1]


def test_stretching_switch(client):
    headers = auth_headers(register_user(client, nickname="vera")["token"])

    assert client.get("/users/me", headers=headers).json()["show_stretching"] is False
    updated = client.put(
        "/users/me", json={"show_stretching": True}, headers=headers
    ).json()
    assert updated["show_stretching"] is True


GRIPPER = {
    "name": "Сжатие кистевого эспандера",
    "direction": "expanders",
    "movement_type": "grip",
    "target_muscles": ["forearms"],
}


def test_expanders_and_grip(client, session):
    headers = _admin(client, session)
    created = client.post("/exercises/", json=GRIPPER, headers=headers)
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["direction"] == "expanders" and body["movement_type"] == "grip"

    # По типу движения эспандеры в марафон не идут — только поимённо.
    assert counted_exercises(session, ["grip"], []) == {}
    assert body["id"] in counted_exercises(session, [], [body["id"]])

    scheme = normalize_diary_scheme(
        _scheme({"kind": "max", "value": 25, "per_side": True})
    )
    scheme["blocks"][0]["items"][0]["rows"][0]["weight_kind"] = "added"
    scheme["blocks"][0]["items"][0]["rows"][0]["weight_kg"] = 40
    volume = scheme_volume(scheme)["run"]

    assert volume["reps"] == 2 * 25 * 2 and volume["best_set_reps"] == 25
    text = describe_diary_scheme(scheme, {"run": "Эспандер"}, frozenset({"run"}))
    assert text[1].endswith("на каждую сторону, 40 кг, без отдыха")


def test_expanders_switch(client):
    headers = auth_headers(register_user(client, nickname="egor")["token"])

    assert client.get("/users/me", headers=headers).json()["show_expanders"] is False
    updated = client.put(
        "/users/me", json={"show_expanders": True}, headers=headers
    ).json()
    assert updated["show_expanders"] is True
