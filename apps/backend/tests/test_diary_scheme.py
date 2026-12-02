"""
Схема тренировки в записи дневника: сохраняется вместе с записью,
проверяется на сервере, попадает в карту мышц и в выгрузку дневника.
"""

import io
import zipfile
from datetime import date

from fastapi.testclient import TestClient

from tests.conftest import auth_headers, register_user

PULLUPS = "pullups-wide"  # есть в стартовых данных
DIPS = "dips"


def _row(value=8, **extra) -> dict:
    return {
        "count": 3,
        "target": {"kind": "reps", "value": value},
        "rest": 90,
        **extra,
    }


def _scheme(exercise_id=PULLUPS, rows=None) -> dict:
    return {
        "name": "",
        "blocks": [
            {
                "title": "Основная часть",
                "items": [{"exercise_id": exercise_id, "rows": rows or [_row()]}],
            }
        ],
    }


def _create(client: TestClient, headers: dict, **extra):
    return client.post(
        "/diary/entries",
        json={
            "date": date.today().isoformat(),
            "title": "Тренировка",
            "description": "",
            "tags": [],
            **extra,
        },
        headers=headers,
    )


def test_scheme_is_saved_changed_and_removed(client: TestClient):
    headers = auth_headers(register_user(client)["token"])

    created = _create(client, headers, scheme=_scheme(rows=[_row(0)]))
    assert created.status_code == 200, created.text

    entry_id = created.json()["id"]
    url = f"/diary/entries/{entry_id}"

    # Ноль повторений — настоящий результат.
    stored = client.get(url, headers=headers).json()["scheme"]
    assert stored["blocks"][0]["items"][0]["rows"][0]["target"]["value"] == 0

    # Без поля scheme схема не меняется.
    kept = client.put(url, json={"title": "Другое"}, headers=headers).json()
    assert kept["scheme"] == stored

    changed = client.put(
        url, json={"scheme": _scheme(DIPS)}, headers=headers
    ).json()
    assert changed["scheme"]["blocks"][0]["items"][0]["exercise_id"] == DIPS

    removed = client.put(url, json={"scheme": None}, headers=headers).json()
    assert removed["scheme"] is None


def test_wrong_scheme_is_rejected(client: TestClient):
    headers = auth_headers(register_user(client)["token"])

    for scheme in (
        _scheme("no-such-exercise"),
        _scheme(rows=[{"count": 3, "rest": 60}]),
        {"blocks": "abc"},
    ):
        assert _create(client, headers, scheme=scheme).status_code == 422

    entry_id = _create(client, headers).json()["id"]
    response = client.put(
        f"/diary/entries/{entry_id}",
        json={"title": "Новое", "scheme": _scheme("no-such-exercise")},
        headers=headers,
    )

    assert response.status_code == 422
    assert (
        client.get(f"/diary/entries/{entry_id}", headers=headers).json()["title"]
        == "Тренировка"
    )


def test_scheme_gives_muscles_and_is_exported(client: TestClient):
    user = register_user(client)
    headers = auth_headers(user["token"])
    entry = _create(client, headers, scheme=_scheme()).json()
    today = date.today().isoformat()

    load = client.get(
        "/diary/muscle-load",
        params={"user_id": entry["user_id"], "date_from": today, "date_to": today},
        headers=headers,
    ).json()
    assert load["entries_with_data"] == 1
    assert load["target"]

    archive = client.get("/diary/export", headers=headers)
    text = zipfile.ZipFile(io.BytesIO(archive.content)).read("diary.txt").decode()

    assert "Схема тренировки:" in text
    assert "3 подхода × 8 повторений, отдых 1:30" in text
