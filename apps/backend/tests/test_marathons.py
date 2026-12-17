"""
Марафоны: /marathons — кто идёт в зачёт, видимость, заморозка итога.
"""

import io
from datetime import timedelta

import pytest
from sqlmodel import select

from app import files
from app import marathons as logic
from app.models import User
from app.models_exercise import ExerciseDB as Exercise
from app.user_deletion import delete_user_completely
from tests.conftest import auth_headers, register_user

TODAY = logic.today()


def _make(client, session, nickname, admin=False):
    token = register_user(client, nickname=nickname)["token"]

    if admin:
        user = session.exec(select(User).where(User.nickname == nickname)).one()
        user.is_admin = True
        session.add(user)
        session.commit()

    return auth_headers(token)


@pytest.fixture(name="people")
def people_fixture(client, session):
    return (
        _make(client, session, "admin_user", admin=True),
        _make(client, session, "boris"),
        _make(client, session, "anna"),
    )


@pytest.fixture(name="ids")
def ids_fixture(session):
    """По два тяговых и одно жимовое упражнение из сида."""
    rows = session.exec(select(Exercise).order_by(Exercise.position)).all()
    pull = [row.id for row in rows if row.movement_type == "pull"]
    push = [row.id for row in rows if row.movement_type == "push"]

    return {"pull": pull[0], "pull2": pull[1], "push": push[0]}


def _payload(**extra):
    return {
        "name": "Тяговый",
        "start_date": (TODAY - timedelta(days=10)).isoformat(),
        "end_date": (TODAY + timedelta(days=10)).isoformat(),
        "movement_types": ["pull"],
        **extra,
    }


def _create(client, headers, **extra):
    response = client.post("/marathons", json=_payload(**extra), headers=headers)
    assert response.status_code == 201, response.text

    return response.json()


def _entry(client, headers, *sets, day=TODAY, **extra):
    """sets: (id упражнения, подходы, вид цели, значение)."""
    items = [
        {
            "id": f"i{index}",
            "exercise_id": exercise_id,
            "rows": [
                {
                    "id": f"r{index}",
                    "count": count,
                    "target": {"kind": kind, "value": value},
                    "rest": 60,
                }
            ],
        }
        for index, (exercise_id, count, kind, value) in enumerate(sets)
    ]
    response = client.post(
        "/diary/entries",
        json={
            "date": day.isoformat(),
            "title": "Тренировка",
            "scheme": {"blocks": [{"id": "b1", "title": "", "items": items}]},
            **extra,
        },
        headers=headers,
    )
    assert response.status_code == 200, response.text

    return response.json()


def _get(client, marathon_id, headers):
    response = client.get(f"/marathons/{marathon_id}", headers=headers)
    assert response.status_code == 200, response.text

    return response.json()


def test_counts_selected_exercises_within_dates(client, people, ids):
    admin, boris, anna = people
    marathon = _create(client, admin, goal=50)
    _entry(client, boris, (ids["pull"], 3, "reps", 10), (ids["push"], 1, "reps", 99))
    _entry(client, anna, (ids["pull2"], 2, "max", 7), (ids["pull"], 1, "seconds", 40))
    _entry(client, anna, (ids["pull"], 1, "reps", 100), day=TODAY - timedelta(days=11))

    data = _get(client, marathon["id"], boris)

    assert (data["total"], data["my_total"], data["status"]) == (44, 30, "active")
    assert [(p["exercise_id"], p["amount"]) for p in data["parts"]] == [
        (ids["pull"], 30),
        (ids["pull2"], 14),
    ]
    # По алфавиту, а не по величине вклада.
    assert [(p["nickname"], p["amount"]) for p in data["participants"]] == [
        ("anna", 14),
        ("boris", 30),
    ]
    assert [(f["nickname"], f["amount"], f["total_after"]) for f in data["feed"]] == [
        ("anna", 14, 44),
        ("boris", 30, 30),
    ]


def test_seconds_marathon_counts_only_holds(client, people, ids):
    admin, boris, _ = people
    marathon = _create(
        client, admin, unit="seconds", movement_types=[], exercise_ids=[ids["pull"]]
    )
    _entry(client, boris, (ids["pull"], 3, "seconds", 30), (ids["pull2"], 1, "seconds", 9))
    _entry(client, boris, (ids["pull"], 1, "reps", 10))

    assert _get(client, marathon["id"], boris)["total"] == 90


@pytest.mark.parametrize("flag", ["is_private", "hide_from_feed"])
def test_hidden_entries_count_without_name(client, people, ids, flag):
    admin, boris, anna = people
    marathon = _create(client, admin)
    _entry(client, boris, (ids["pull"], 1, "reps", 10), **{flag: True})

    for viewer in (anna, admin):
        data = _get(client, marathon["id"], viewer)
        assert data["total"] == 10
        assert data["participants"] == [] and data["feed"] == []

    own = _get(client, marathon["id"], boris)
    assert own["my_total"] == 10 and len(own["feed"]) == 1


@pytest.mark.parametrize("field", ["diary_visible", "is_feed_restricted"])
def test_closed_diary_counts_without_name(client, session, people, ids, field):
    admin, boris, anna = people
    marathon = _create(client, admin)
    _entry(client, boris, (ids["pull"], 1, "reps", 10))

    user = session.exec(select(User).where(User.nickname == "boris")).one()
    setattr(user, field, field == "is_feed_restricted")
    session.add(user)
    session.commit()

    data = _get(client, marathon["id"], anna)
    assert data["total"] == 10 and data["participants"] == []


def test_result_is_frozen_after_grace_week(client, session, people, ids, monkeypatch):
    admin, boris, anna = people
    marathon = _create(client, admin)
    entry = _entry(client, boris, (ids["pull"], 1, "reps", 10))
    end = TODAY + timedelta(days=10)

    # Неделя «охлаждения»: запись задним числом ещё идёт в зачёт.
    monkeypatch.setattr(logic, "today", lambda: end + timedelta(days=7))
    _entry(client, anna, (ids["pull"], 1, "reps", 5))
    data = _get(client, marathon["id"], anna)
    assert (data["status"], data["total"]) == ("wrapping", 15)

    monkeypatch.setattr(logic, "today", lambda: end + timedelta(days=8))
    assert _get(client, marathon["id"], anna)["status"] == "finished"

    _entry(client, anna, (ids["pull"], 1, "reps", 100))
    assert client.delete(f"/diary/entries/{entry['id']}", headers=boris).status_code == 204

    data = _get(client, marathon["id"], anna)
    assert data["total"] == 15
    assert [p["nickname"] for p in data["participants"]] == ["anna"]

    response = client.put(f"/marathons/{marathon['id']}", json=_payload(), headers=admin)
    assert response.status_code == 409


def test_deleted_user_stays_only_in_frozen_total(
    client, session, people, ids, monkeypatch
):
    admin, boris, anna = people
    marathon = _create(client, admin)
    _entry(client, boris, (ids["pull"], 1, "reps", 10))
    monkeypatch.setattr(logic, "today", lambda: TODAY + timedelta(days=30))
    _get(client, marathon["id"], anna)

    user = session.exec(select(User).where(User.nickname == "boris")).one()
    user_id = user.id
    delete_user_completely(user, session)

    data = _get(client, marathon["id"], anna)
    assert data["total"] == 10 and data["participants"] == []
    contributions = session.get(logic.MarathonDB, marathon["id"]).result["contributions"]
    assert user_id not in {c["user_id"] for c in contributions}


def test_dates_must_not_overlap(client, people):
    admin = people[0]
    _create(client, admin)

    def post(start, end):
        return client.post(
            "/marathons",
            json=_payload(
                start_date=(TODAY + timedelta(days=start)).isoformat(),
                end_date=(TODAY + timedelta(days=end)).isoformat(),
            ),
            headers=admin,
        ).status_code

    assert post(10, 20) == 422
    # Следующий может начаться на неделе «охлаждения» предыдущего.
    assert post(11, 20) == 201


@pytest.mark.parametrize(
    "extra",
    [
        {"movement_types": []},
        {"movement_types": ["fly"]},
        {"exercise_ids": ["no-such"]},
        {"goal": 0},
        {"name": "  "},
        {"end_date": (TODAY - timedelta(days=20)).isoformat()},
        {
            "start_date": (TODAY - timedelta(days=40)).isoformat(),
            "end_date": (TODAY - timedelta(days=20)).isoformat(),
        },
    ],
)
def test_invalid_marathon_is_rejected(client, people, extra):
    response = client.post("/marathons", json=_payload(**extra), headers=people[0])

    assert response.status_code == 422, response.text


def test_rights_and_upcoming(client, people):
    admin, boris, _ = people

    assert client.get("/marathons").status_code == 401
    assert client.post("/marathons", json=_payload(), headers=boris).status_code == 403

    later = _create(
        client,
        admin,
        start_date=(TODAY + timedelta(days=5)).isoformat(),
        end_date=(TODAY + timedelta(days=9)).isoformat(),
    )

    assert client.get("/marathons", headers=boris).json() == []
    assert client.get(f"/marathons/{later['id']}", headers=boris).status_code == 404
    assert client.get("/marathons/current", headers=boris).json() is None
    assert [m["status"] for m in client.get("/marathons", headers=admin).json()] == [
        "upcoming"
    ]
    assert client.delete(f"/marathons/{later['id']}", headers=boris).status_code == 403
    assert client.delete(f"/marathons/{later['id']}", headers=admin).status_code == 204


def test_changing_exercises_after_start_is_marked(client, people, ids):
    admin, boris, _ = people
    marathon = _create(client, admin)
    _entry(client, boris, (ids["pull"], 1, "reps", 10), (ids["push"], 1, "reps", 4))
    url = f"/marathons/{marathon['id']}"

    renamed = client.put(url, json=_payload(name="Иначе"), headers=admin).json()
    assert renamed["exercises_changed_at"] is None

    changed = client.put(
        url, json=_payload(exercise_ids=[ids["push"]]), headers=admin
    ).json()
    assert changed["exercises_changed_at"] and changed["total"] == 14

    response = client.put(url, json=_payload(unit="seconds"), headers=admin)
    assert response.status_code == 422


def test_goal_hint_and_current(client, people, ids):
    admin, boris, _ = people
    _entry(client, boris, (ids["pull"], 2, "reps", 10), is_private=True)
    _entry(client, boris, (ids["pull"], 1, "reps", 5), day=TODAY - timedelta(days=40))

    hint = client.post(
        "/marathons/goal-hint", json={"movement_types": ["pull"]}, headers=admin
    ).json()
    assert hint == {"days": 30, "total": 20}

    marathon = _create(client, admin)
    assert client.get("/marathons/current", headers=boris).json()["id"] == marathon["id"]


@pytest.fixture(name="upload_root")
def upload_root_fixture(tmp_path, monkeypatch):
    """Пишем в tmp_path, а не в настоящую uploads/ рядом с кодом."""
    monkeypatch.setattr(files, "UPLOAD_ROOT", tmp_path)
    (tmp_path / "marathon-descriptions").mkdir()

    return tmp_path


def _png_bytes() -> bytes:
    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGB", (40, 30), "red").save(buffer, format="PNG")

    return buffer.getvalue()


def test_description_images_are_only_own_uploads(client, people, upload_root):
    admin, boris, _ = people
    marathon = _create(client, admin)
    url = f"/marathons/{marathon['id']}"
    file = {"file": ("a.png", _png_bytes(), "image/png")}

    assert client.post(f"{url}/images", files=file, headers=boris).status_code == 403
    image = client.post(f"{url}/images", files=file, headers=admin).json()["url"]

    def put(description):
        return client.put(
            url, json=_payload(description=description), headers=admin
        ).status_code

    assert put("![a](https://example.com/a.png)") == 422
    assert put(f"## Как участвовать\n\n![a]({image})") == 200
    assert put("без картинки") == 200
