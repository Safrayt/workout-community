"""Серии схем: права, видимость, порядок, обложка."""

import io

from PIL import Image
from sqlmodel import select

from app.files import UPLOAD_ROOT
from app.models import User
from app.models_scheme import SchemeDB
from app.models_scheme_series import SchemeSeriesItem
from tests.conftest import auth_headers, register_user


def _admin(client, session):
    user = register_user(client, "boss")
    row = session.exec(select(User).where(User.nickname == "boss")).one()
    row.is_admin = True
    session.add(row)
    session.commit()

    return auth_headers(user["token"]), row.id


def _scheme(session, author_id, name, public=True):
    row = SchemeDB(author_id=author_id, name=name, is_public=public, scheme={"blocks": []})
    session.add(row)
    session.commit()
    session.refresh(row)

    return row.id


def _create(client, headers, **data):
    response = client.post(
        "/scheme-series/", json={"name": "Античность", **data}, headers=headers
    )
    assert response.status_code == 200, response.text

    return response.json()


def test_only_admin_manages_series(client, session):
    user = auth_headers(register_user(client)["token"])

    assert client.post("/scheme-series/", json={"name": "x"}).status_code == 401
    assert client.post("/scheme-series/", json={"name": "x"}, headers=user).status_code == 403

    admin, _ = _admin(client, session)
    series_id = _create(client, admin)["id"]

    assert client.put(f"/scheme-series/{series_id}", json={}, headers=user).status_code == 403
    assert client.delete(f"/scheme-series/{series_id}", headers=user).status_code == 403
    assert client.delete(f"/scheme-series/{series_id}/cover", headers=user).status_code == 403


def test_order_duplicates_and_several_series(client, session):
    admin, admin_id = _admin(client, session)
    first = _scheme(session, admin_id, "Первая")
    second = _scheme(session, admin_id, "Вторая")

    one = _create(client, admin, scheme_ids=[second, first, second], position=2)
    two = _create(client, admin, name="Продвинутые", scheme_ids=[first], position=1)

    assert one["scheme_ids"] == [second, first]
    assert [s["id"] for s in client.get("/scheme-series/").json()] == [two["id"], one["id"]]

    schemes = client.get(f"/scheme-series/{one['id']}/schemes").json()
    assert [s["name"] for s in schemes] == ["Вторая", "Первая"]


def test_private_schemes_and_empty_series_are_hidden(client, session):
    admin, admin_id = _admin(client, session)
    public = _scheme(session, admin_id, "Публичная")
    private = _scheme(session, admin_id, "Личная", public=False)

    mixed = _create(client, admin, scheme_ids=[private, public])
    hidden = _create(client, admin, name="Пустая", scheme_ids=[private])

    listed = client.get("/scheme-series/").json()
    assert [(s["id"], s["scheme_ids"], s["schemes_count"]) for s in listed] == [
        (mixed["id"], [public], 1)
    ]
    assert client.get(f"/scheme-series/{hidden['id']}").status_code == 404
    assert client.get(f"/scheme-series/{hidden['id']}/schemes").status_code == 404
    assert len(client.get("/scheme-series/", headers=admin).json()) == 2

    # Вошедший пользователь видит и личные схемы, а значит, обе серии.
    user = auth_headers(register_user(client, "reader")["token"])
    assert len(client.get("/scheme-series/", headers=user).json()) == 2
    assert client.get(f"/scheme-series/{hidden['id']}", headers=user).status_code == 200


def test_validation_leaves_series_unchanged(client, session):
    admin, admin_id = _admin(client, session)
    scheme = _scheme(session, admin_id, "Схема")
    series = _create(client, admin, scheme_ids=[scheme])
    url = f"/scheme-series/{series['id']}"

    for body in (
        {"name": "  "},
        {"name": "Новое", "scheme_ids": [999]},
        {"position": -1},
        {"summary": "я" * 201},
    ):
        assert client.put(url, json=body, headers=admin).status_code == 422, body

    saved = client.get(url).json()
    assert (saved["name"], saved["scheme_ids"]) == ("Античность", [scheme])


def test_deleting_scheme_or_series_keeps_the_rest(client, session):
    admin, admin_id = _admin(client, session)
    first = _scheme(session, admin_id, "Первая")
    second = _scheme(session, admin_id, "Вторая")
    series = _create(client, admin, scheme_ids=[first, second])

    assert client.delete(f"/schemes/{first}", headers=admin).status_code == 204
    assert client.get(f"/scheme-series/{series['id']}").json()["scheme_ids"] == [second]

    assert client.delete(f"/scheme-series/{series['id']}", headers=admin).status_code == 204
    assert session.exec(select(SchemeSeriesItem)).all() == []
    assert client.get(f"/schemes/{second}").status_code == 200


def test_cover_is_replaced_and_removed(client, session):
    admin, _ = _admin(client, session)
    url = f"/scheme-series/{_create(client, admin)['id']}/cover"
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
