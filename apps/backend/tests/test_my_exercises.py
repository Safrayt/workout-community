"""
Раздел «Мои упражнения» (GET /diary/my-exercises и
GET /diary/my-exercises/{exercise_id}).

Цифры считаются только по прямым заполнениям схемы в записях
(WorkoutEntry.exercises); схемы программ и комплексы дают только
счётчики использования — их разбор уже покрыт тестами карты мышц
(тот же код агрегации), поэтому здесь проверяем саму статистику.
"""

from sqlmodel import select

from app.models_exercise import ExerciseDB
from tests.conftest import auth_headers, register_user


def _exercise(session):
    return session.exec(select(ExerciseDB)).first()


def _create_entry(client, token, **overrides):
    payload = {
        "date": "2026-11-20",
        "title": "Тренировка",
        "description": "",
        "tags": [],
        "exercises": [],
    }
    payload.update(overrides)

    response = client.post(
        "/diary/entries", json=payload, headers=auth_headers(token)
    )
    assert response.status_code == 200, response.text

    return response.json()


def test_requires_auth(client):
    response = client.get("/diary/my-exercises")
    assert response.status_code == 401

    response = client.get("/diary/my-exercises/anything")
    assert response.status_code == 401


def test_empty_list(client):
    user = register_user(client)

    response = client.get(
        "/diary/my-exercises", headers=auth_headers(user["token"])
    )

    assert response.status_code == 200
    assert response.json() == []


def test_summary_aggregates_direct_fills(client, session):
    user = register_user(client)
    exercise = _exercise(session)

    _create_entry(
        client,
        user["token"],
        date="2026-11-10",
        title="Первая",
        exercises=[
            {
                "exercise_id": exercise.id,
                "name": exercise.name,
                "unit": "reps",
                "sets": [5, 4],
                "weight_kg": 10,
            }
        ],
    )
    _create_entry(
        client,
        user["token"],
        date="2026-11-20",
        title="Вторая",
        exercises=[
            {
                "exercise_id": exercise.id,
                "name": exercise.name,
                "unit": "reps",
                "sets": [8],
                "weight_kg": 20,
            },
            {
                # Упражнение «своим текстом» в раздел не попадает.
                "name": "Своё упражнение",
                "unit": "reps",
                "sets": [10],
            },
        ],
    )

    response = client.get(
        "/diary/my-exercises", headers=auth_headers(user["token"])
    )

    assert response.status_code == 200
    items = response.json()
    assert len(items) == 1

    item = items[0]
    assert item["exercise_id"] == exercise.id
    assert item["name"] == exercise.name
    assert item["unit"] == "reps"
    assert item["workouts_count"] == 2
    assert item["total_sets"] == 3
    assert item["total_volume"] == 17
    assert item["max_set"] == 8
    assert item["first_date"] == "2026-11-10"
    assert item["last_date"] == "2026-11-20"
    assert item["max_weight_kg"] == 20
    assert item["last_weight_kg"] == 20
    assert item["with_weight_count"] == 2
    assert item["with_assist_count"] == 0
    assert item["program_schemes_count"] == 0
    assert item["complexes_count"] == 0

    # Тип движения приезжает из базы упражнений.
    assert item["movement_type"] == exercise.movement_type

    # Точки мини-графиков: по записи ascending, объём и лучший подход.
    assert [point["date"] for point in item["points"]] == [
        "2026-11-10",
        "2026-11-20",
    ]
    assert item["points"][0] == {
        "date": "2026-11-10",
        "total": 9,
        "best_set": 5,
    }
    assert item["points"][1] == {
        "date": "2026-11-20",
        "total": 8,
        "best_set": 8,
    }


def test_assistance_is_tracked_separately(client, session):
    user = register_user(client)
    exercise = _exercise(session)

    _create_entry(
        client,
        user["token"],
        exercises=[
            {
                "exercise_id": exercise.id,
                "name": exercise.name,
                "unit": "reps",
                "sets": [5],
                "weight_kg": -20,
            }
        ],
    )

    response = client.get(
        "/diary/my-exercises", headers=auth_headers(user["token"])
    )

    item = response.json()[0]
    # Помощь хранится по модулю и не смешивается с утяжелителем.
    assert item["max_assist_kg"] == 20
    assert item["with_assist_count"] == 1
    assert item["max_weight_kg"] is None
    assert item["with_weight_count"] == 0


def test_same_exercise_different_units_are_separate_cards(client, session):
    user = register_user(client)
    exercise = _exercise(session)

    _create_entry(
        client,
        user["token"],
        date="2026-11-10",
        exercises=[
            {
                "exercise_id": exercise.id,
                "name": exercise.name,
                "unit": "reps",
                "sets": [10],
            }
        ],
    )
    _create_entry(
        client,
        user["token"],
        date="2026-11-11",
        exercises=[
            {
                "exercise_id": exercise.id,
                "name": exercise.name,
                "unit": "seconds",
                "sets": [30],
            }
        ],
    )

    response = client.get(
        "/diary/my-exercises", headers=auth_headers(user["token"])
    )

    items = response.json()
    assert len(items) == 2
    assert {item["unit"] for item in items} == {"reps", "seconds"}

    # Секунды — более позднее выполнение, они первые в списке.
    assert items[0]["unit"] == "seconds"
    assert items[0]["total_volume"] == 30
    assert items[1]["total_volume"] == 10


def test_other_users_entries_are_not_visible(client, session):
    alice = register_user(client, "alice")
    bob = register_user(client, "bob")
    exercise = _exercise(session)

    _create_entry(
        client,
        alice["token"],
        exercises=[
            {
                "exercise_id": exercise.id,
                "name": exercise.name,
                "unit": "reps",
                "sets": [5],
            }
        ],
    )

    response = client.get(
        "/diary/my-exercises", headers=auth_headers(bob["token"])
    )
    assert response.json() == []

    detail = client.get(
        f"/diary/my-exercises/{exercise.id}",
        headers=auth_headers(bob["token"]),
    )
    assert detail.status_code == 404


def test_detail_history_is_sorted_and_summed(client, session):
    user = register_user(client)
    exercise = _exercise(session)

    _create_entry(
        client,
        user["token"],
        date="2026-11-20",
        title="Свежая",
        exercises=[
            {
                "exercise_id": exercise.id,
                "name": exercise.name,
                "unit": "reps",
                "sets": [8, 2],
            }
        ],
    )
    first = _create_entry(
        client,
        user["token"],
        date="2026-11-05",
        title="Первая",
        exercises=[
            {
                "exercise_id": exercise.id,
                "name": exercise.name,
                "unit": "reps",
                "sets": [5, 4],
                "weight_kg": 10,
            }
        ],
    )

    response = client.get(
        f"/diary/my-exercises/{exercise.id}",
        headers=auth_headers(user["token"]),
    )

    assert response.status_code == 200
    detail = response.json()

    assert detail["exercise_id"] == exercise.id
    assert detail["workouts_count"] == 2
    assert detail["total_volume"] == 19
    assert detail["max_set"] == 8
    assert detail["first_date"] == "2026-11-05"
    assert detail["last_date"] == "2026-11-20"

    # История ascending — удобно строить график динамики.
    history = detail["history"]
    assert [point["date"] for point in history] == [
        "2026-11-05",
        "2026-11-20",
    ]
    assert history[0]["entry_id"] == first["id"]
    assert history[0]["sets"] == [5, 4]
    assert history[0]["total"] == 9
    assert history[0]["best_set"] == 5
    assert history[0]["weight_kg"] == 10
    assert history[1]["weight_kg"] is None


def test_detail_unknown_exercise_is_404(client):
    user = register_user(client)

    response = client.get(
        "/diary/my-exercises/no-such-exercise",
        headers=auth_headers(user["token"]),
    )

    assert response.status_code == 404


def test_detail_with_explicit_unit(client, session):
    user = register_user(client)
    exercise = _exercise(session)

    _create_entry(
        client,
        user["token"],
        exercises=[
            {
                "exercise_id": exercise.id,
                "name": exercise.name,
                "unit": "reps",
                "sets": [5],
            }
        ],
    )

    # Явно просим секунды: плашка есть, но без единого подхода.
    response = client.get(
        f"/diary/my-exercises/{exercise.id}",
        params={"unit": "seconds"},
        headers=auth_headers(user["token"]),
    )

    assert response.status_code == 200
    detail = response.json()
    assert detail["unit"] == "seconds"
    assert detail["workouts_count"] == 0
    assert detail["history"] == []
