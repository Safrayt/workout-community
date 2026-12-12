"""Серии программ: права, видимость, порядок, обложка, удаление."""

import io

from PIL import Image
from sqlmodel import select

from app.files import UPLOAD_ROOT
from app.models import User
from app.models_program_series import ProgramSeriesItem
from tests.conftest import auth_headers, register_user


def _admin(client, session):
    user = register_user(client, "boss")
    row = session.exec(select(User).where(User.nickname == "boss")).one()
    row.is_admin = True
    session.add(row)
    session.commit()

    return auth_headers(user["token"])


def _program(client, headers, title, publish=True):
    response = client.post("/programs/", json={"title": title}, headers=headers)
    assert response.status_code == 200, response.text
    program_id = response.json()["id"]

    if publish:
        published = client.post(
            f"/programs/{program_id}/publish", json={}, headers=headers
        )
        assert published.status_code == 200, published.text

    return program_id


def _create(client, headers, **data):
    response = client.post(
        "/program-series/", json={"name": "Для новичков", **data}, headers=headers
    )
    assert response.status_code == 200, response.text

    return response.json()


def test_only_admin_manages_series(client, session):
    user = auth_headers(register_user(client)["token"])

    assert client.post("/program-series/", json={"name": "x"}).status_code == 401
    assert client.post("/program-series/", json={"name": "x"}, headers=user).status_code == 403

    admin = _admin(client, session)
    series_id = _create(client, admin)["id"]
    url = f"/program-series/{series_id}"

    assert client.put(url, json={}, headers=user).status_code == 403
    assert client.delete(url, headers=user).status_code == 403
    assert client.delete(f"{url}/cover", headers=user).status_code == 403


def test_order_duplicates_and_several_series(client, session):
    admin = _admin(client, session)
    first = _program(client, admin, "Первая")
    second = _program(client, admin, "Вторая")

    one = _create(client, admin, program_ids=[second, first, second], position=2)
    two = _create(client, admin, name="Продвинутые", program_ids=[first], position=1)

    assert one["program_ids"] == [second, first]
    assert [s["id"] for s in client.get("/program-series/").json()] == [two["id"], one["id"]]

    # Порядок можно поменять.
    url = f"/program-series/{one['id']}"
    changed = client.put(url, json={"program_ids": [first, second]}, headers=admin)
    assert changed.json()["program_ids"] == [first, second]

    programs = client.get(f"{url}/programs").json()
    assert [p["title"] for p in programs] == ["Первая", "Вторая"]


def test_drafts_and_empty_series_are_hidden(client, session):
    admin = _admin(client, session)
    public = _program(client, admin, "Опубликованная")
    draft = _program(client, admin, "Черновик", publish=False)

    mixed = _create(client, admin, program_ids=[draft, public])
    hidden = _create(client, admin, name="Пустая", program_ids=[draft])

    listed = client.get("/program-series/").json()
    assert [(s["id"], s["program_ids"], s["programs_count"]) for s in listed] == [
        (mixed["id"], [public], 1)
    ]
    assert client.get(f"/program-series/{hidden['id']}").status_code == 404
    assert client.get(f"/program-series/{hidden['id']}/programs").status_code == 404
    assert len(client.get("/program-series/", headers=admin).json()) == 2

    # Чужой черновик не виден и вошедшему пользователю.
    user = auth_headers(register_user(client, "reader")["token"])
    assert len(client.get("/program-series/", headers=user).json()) == 1


def test_author_sees_own_draft_in_series(client, session):
    admin = _admin(client, session)
    author = auth_headers(register_user(client, "author")["token"])
    draft = _program(client, author, "Мой черновик", publish=False)
    series = _create(client, admin, program_ids=[draft])

    assert client.get(f"/program-series/{series['id']}", headers=author).status_code == 200
    assert client.get(f"/program-series/{series['id']}").status_code == 404


def test_validation_leaves_series_unchanged(client, session):
    admin = _admin(client, session)
    program = _program(client, admin, "Программа")
    series = _create(client, admin, program_ids=[program])
    url = f"/program-series/{series['id']}"

    for body in (
        {"name": "  "},
        {"name": "Новое", "program_ids": [999]},
        {"position": -1},
        {"summary": "я" * 201},
    ):
        assert client.put(url, json=body, headers=admin).status_code == 422, body

    saved = client.get(url).json()
    assert (saved["name"], saved["program_ids"]) == ("Для новичков", [program])


def test_deleting_program_or_series_keeps_the_rest(client, session):
    admin = _admin(client, session)
    first = _program(client, admin, "Первая")
    second = _program(client, admin, "Вторая")
    series = _create(client, admin, program_ids=[first, second])

    assert client.delete(f"/programs/{first}", headers=admin).status_code == 204
    assert client.get(f"/program-series/{series['id']}").json()["program_ids"] == [second]

    assert client.delete(f"/program-series/{series['id']}", headers=admin).status_code == 204
    assert session.exec(select(ProgramSeriesItem)).all() == []
    assert client.get(f"/programs/{second}").status_code == 200


def test_cover_is_replaced_and_removed(client, session):
    admin = _admin(client, session)
    url = f"/program-series/{_create(client, admin)['id']}/cover"
    buffer = io.BytesIO()
    Image.new("RGB", (160, 90), "green").save(buffer, "PNG")

    def upload():
        response = client.post(
            url, files={"file": ("c.png", buffer.getvalue(), "image/png")}, headers=admin
        )
        assert response.status_code == 200, response.text

        return UPLOAD_ROOT / response.json()["cover_url"].removeprefix("/uploads/")

    old = upload()
    new = upload()
    assert not old.exists() and new.exists()

    assert client.delete(url, headers=admin).json()["cover_url"] is None
    assert not new.exists()
