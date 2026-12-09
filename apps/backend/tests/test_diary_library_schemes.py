"""
Несколько схем из раздела «Схемы» в одной записи дневника: схемы
добавляются друг за другом, и запись попадает в историю выполнения и в
счётчик использований каждой из них.
"""

from datetime import date

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlmodel import Session, select

from app import database
from app.models import User
from app.models_diary import WorkoutEntrySchemeLink
from tests.conftest import auth_headers, register_user

PULLUPS = "pullups-wide"  # есть в стартовых данных


def _scheme() -> dict:
    return {
        "blocks": [
            {
                "title": "Основная часть",
                "items": [
                    {
                        "exercise_id": PULLUPS,
                        "rows": [
                            {
                                "count": 3,
                                "target": {"kind": "reps", "value": 8},
                                "rest": 90,
                            }
                        ],
                    }
                ],
            }
        ],
    }


def _make_scheme(client: TestClient, headers, name: str) -> int:
    response = client.post(
        "/schemes/",
        json={"name": name, "is_public": False, "scheme": _scheme()},
        headers=headers,
    )
    assert response.status_code == 200, response.text

    return response.json()["id"]


def _entry(client: TestClient, headers, **extra):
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


def _user(client: TestClient, nickname: str = "alice"):
    return auth_headers(register_user(client, nickname)["token"])


def _names(entry: dict) -> list[str]:
    return [link["scheme_name"] for link in entry["library_schemes"]]


def test_entry_can_have_several_schemes_in_order(client: TestClient):
    alice = _user(client)
    first = _make_scheme(client, alice, "Схема 1")
    second = _make_scheme(client, alice, "Схема 2")

    created = _entry(client, alice, library_scheme_ids=[second, first])
    assert created.status_code == 200, created.text
    body = created.json()

    assert [link["scheme_id"] for link in body["library_schemes"]] == [
        second,
        first,
    ]
    assert _names(body) == ["Схема 2", "Схема 1"]
    # Старые поля — это первая схема.
    assert body["library_scheme_id"] == second
    assert body["library_scheme_name"] == "Схема 2"

    # Порядок сохраняется и при чтении.
    fetched = client.get(f"/diary/entries/{body['id']}", headers=alice).json()
    assert _names(fetched) == ["Схема 2", "Схема 1"]


def test_entry_counts_in_history_of_every_scheme(client: TestClient):
    alice = _user(client)
    bob = _user(client, "bob")
    first = _make_scheme(client, alice, "Схема 1")
    second = _make_scheme(client, alice, "Схема 2")

    entry = _entry(client, alice, library_scheme_ids=[first, second]).json()
    _entry(client, bob, library_scheme_ids=[second])

    first_uses = client.get(f"/schemes/{first}/uses", headers=alice).json()
    second_uses = client.get(f"/schemes/{second}/uses", headers=alice).json()

    assert [use["entry_id"] for use in first_uses] == [entry["id"]]
    assert {use["user_nickname"] for use in second_uses} == {"alice", "bob"}

    assert client.get(f"/schemes/{first}", headers=alice).json()["uses_count"] == 1
    assert client.get(f"/schemes/{second}", headers=alice).json()["uses_count"] == 2


def test_same_scheme_twice_counts_once(client: TestClient):
    alice = _user(client)
    scheme_id = _make_scheme(client, alice, "Схема")

    body = _entry(
        client, alice, library_scheme_ids=[scheme_id, scheme_id]
    ).json()

    assert _names(body) == ["Схема"]
    assert len(client.get(f"/schemes/{scheme_id}/uses", headers=alice).json()) == 1
    assert client.get(f"/schemes/{scheme_id}", headers=alice).json()["uses_count"] == 1


def test_update_replaces_reorders_and_clears(client: TestClient):
    alice = _user(client)
    first = _make_scheme(client, alice, "Схема 1")
    second = _make_scheme(client, alice, "Схема 2")
    third = _make_scheme(client, alice, "Схема 3")

    entry_id = _entry(client, alice, library_scheme_ids=[first, second]).json()[
        "id"
    ]
    url = f"/diary/entries/{entry_id}"

    # Без поля привязки не меняются.
    kept = client.put(url, json={"title": "Другое"}, headers=alice).json()
    assert _names(kept) == ["Схема 1", "Схема 2"]

    # Список заменяет привязки целиком; порядок — как в списке.
    changed = client.put(
        url, json={"library_scheme_ids": [third, first]}, headers=alice
    ).json()
    assert _names(changed) == ["Схема 3", "Схема 1"]
    assert changed["library_scheme_id"] == third

    # Убранная схема больше не видит запись в своей истории.
    assert client.get(f"/schemes/{second}/uses", headers=alice).json() == []
    assert client.get(f"/schemes/{second}", headers=alice).json()["uses_count"] == 0
    assert client.get(f"/schemes/{third}", headers=alice).json()["uses_count"] == 1

    cleared = client.put(
        url, json={"library_scheme_ids": []}, headers=alice
    ).json()
    assert cleared["library_schemes"] == []
    assert cleared["library_scheme_id"] is None
    assert cleared["library_scheme_name"] is None


def test_old_single_scheme_field_still_works(client: TestClient):
    alice = _user(client)
    first = _make_scheme(client, alice, "Схема 1")
    second = _make_scheme(client, alice, "Схема 2")

    created = _entry(client, alice, library_scheme_id=first).json()
    assert _names(created) == ["Схема 1"]

    url = f"/diary/entries/{created['id']}"
    swapped = client.put(
        url, json={"library_scheme_id": second}, headers=alice
    ).json()
    assert _names(swapped) == ["Схема 2"]
    assert swapped["library_scheme_id"] == second

    cleared = client.put(
        url, json={"library_scheme_id": None}, headers=alice
    ).json()
    assert cleared["library_schemes"] == []


def test_unknown_scheme_is_rejected_and_nothing_is_created(client: TestClient):
    alice = _user(client)
    scheme_id = _make_scheme(client, alice, "Схема")

    response = _entry(client, alice, library_scheme_ids=[scheme_id, 9999])
    assert response.status_code == 422

    assert client.get("/diary/entries", headers=alice).json() == []

    # При правке запись остаётся как была.
    entry_id = _entry(client, alice, library_scheme_ids=[scheme_id]).json()["id"]
    url = f"/diary/entries/{entry_id}"
    failed = client.put(
        url,
        json={"title": "Новое", "library_scheme_ids": [scheme_id, 9999]},
        headers=alice,
    )
    assert failed.status_code == 422

    entry = client.get(url, headers=alice).json()
    assert entry["title"] == "Тренировка"
    assert _names(entry) == ["Схема"]


def test_too_many_schemes_are_rejected(client: TestClient):
    alice = _user(client)
    scheme_id = _make_scheme(client, alice, "Схема")

    # Повторы не считаются: схема в записи одна.
    assert (
        _entry(client, alice, library_scheme_ids=[scheme_id] * 30).status_code
        == 200
    )

    ids = [_make_scheme(client, alice, f"Схема {index}") for index in range(21)]
    assert _entry(client, alice, library_scheme_ids=ids).status_code == 422
    assert _entry(client, alice, library_scheme_ids=ids[:20]).status_code == 200


def test_deleting_one_scheme_keeps_the_others(client: TestClient):
    alice = _user(client)
    first = _make_scheme(client, alice, "Схема 1")
    second = _make_scheme(client, alice, "Схема 2")

    entry_id = _entry(client, alice, library_scheme_ids=[first, second]).json()[
        "id"
    ]

    assert client.delete(f"/schemes/{first}", headers=alice).status_code == 204

    entry = client.get(f"/diary/entries/{entry_id}", headers=alice).json()
    assert [link["scheme_id"] for link in entry["library_schemes"]] == [
        None,
        second,
    ]
    # Название удалённой схемы остаётся в записи.
    assert _names(entry) == ["Схема 1", "Схема 2"]
    assert entry["library_scheme_id"] is None
    assert entry["library_scheme_name"] == "Схема 1"

    assert [
        use["entry_id"] for use in client.get(f"/schemes/{second}/uses", headers=alice).json()
    ] == [entry_id]


def test_deleting_entry_removes_its_links(
    client: TestClient, session: Session
):
    alice = _user(client)
    scheme_id = _make_scheme(client, alice, "Схема")
    entry_id = _entry(client, alice, library_scheme_ids=[scheme_id]).json()["id"]

    assert (
        client.delete(f"/diary/entries/{entry_id}", headers=alice).status_code
        == 204
    )

    assert session.exec(select(WorkoutEntrySchemeLink)).all() == []
    assert client.get(f"/schemes/{scheme_id}", headers=alice).json()["uses_count"] == 0


def test_migration_gives_old_entries_one_link(
    client: TestClient, session: Session, monkeypatch
):
    """Запись, привязанная по старым колонкам, получает связь, и один раз."""
    alice = _user(client)
    scheme_id = _make_scheme(client, alice, "Старая схема")
    entry_id = _entry(client, alice).json()["id"]
    user_id = session.exec(select(User)).one().id

    # Запись «до обновления»: привязка есть только в старых колонках.
    session.exec(
        text(
            "UPDATE workoutentry SET library_scheme_id = :scheme, "
            "library_scheme_name = 'Старая схема' WHERE id = :entry"
        ).bindparams(scheme=scheme_id, entry=entry_id)
    )
    session.commit()
    assert user_id is not None

    engine = session.get_bind()
    monkeypatch.setattr(database, "engine", engine)

    database._run_migrations()
    database._run_migrations()

    links = session.exec(select(WorkoutEntrySchemeLink)).all()
    assert [(link.entry_id, link.scheme_id, link.scheme_name) for link in links] == [
        (entry_id, scheme_id, "Старая схема")
    ]

    entry = client.get(f"/diary/entries/{entry_id}", headers=alice).json()
    assert _names(entry) == ["Старая схема"]
    assert client.get(f"/schemes/{scheme_id}", headers=alice).json()["uses_count"] == 1
