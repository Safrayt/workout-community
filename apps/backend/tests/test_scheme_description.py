"""
Описание схемы в Markdown (как у программы): ограничения на входе,
загрузка картинок автором и уборка ненужных файлов с диска.
"""

import io

import pytest
from sqlmodel import Session

from app import files
from tests.conftest import auth_headers, register_user
from tests.test_schemes import _create, _scheme, _setup


@pytest.fixture(name="upload_root")
def upload_root_fixture(tmp_path, monkeypatch):
    """Пишем в tmp_path, а не в настоящую uploads/ рядом с кодом."""
    monkeypatch.setattr(files, "UPLOAD_ROOT", tmp_path)
    (tmp_path / "scheme-descriptions").mkdir()

    return tmp_path


def _png_bytes() -> bytes:
    from PIL import Image

    buffer = io.BytesIO()
    Image.new("RGB", (40, 30), "red").save(buffer, format="PNG")

    return buffer.getvalue()


def _upload(client, headers, scheme_id: int):
    return client.post(
        f"/schemes/{scheme_id}/images",
        files={"file": ("pic.png", _png_bytes(), "image/png")},
        headers=headers,
    )


def _files(upload_root) -> list[str]:
    return sorted(path.name for path in (upload_root / "scheme-descriptions").iterdir())


def _update(client, headers, scheme_id: int, description: str):
    return client.put(
        f"/schemes/{scheme_id}", json={"description": description}, headers=headers
    )


def test_markdown_description_is_saved_as_written(client, session: Session):
    _admin, alice, _bob = _setup(client, session)
    text = "## Для кого\n\n**Новичкам** — [ссылка](https://example.com)\n\n> цитата"

    created = _create(client, alice, "Схема", description=text)

    assert created.status_code == 200, created.text
    assert created.json()["description"] == text
    # Описание не дублируется внутри самой схемы.
    assert created.json()["scheme"]["description"] == text


def test_long_description_is_allowed_up_to_the_limit(client, session: Session):
    _admin, alice, _bob = _setup(client, session)

    assert _create(client, alice, "Ок", description="а" * 30_000).status_code == 200
    assert _create(client, alice, "Много", description="а" * 30_001).status_code == 422


def test_only_author_can_upload_images(client, session: Session, upload_root):
    admin, alice, bob = _setup(client, session)
    scheme_id = _create(client, alice, "Схема").json()["id"]

    assert _upload(client, bob, scheme_id).status_code == 403  # чужая личная: видна, но не своя
    assert _files(upload_root) == []

    public_id = _create(client, admin, "Публичная", is_public=True).json()["id"]
    assert _upload(client, bob, public_id).status_code == 403
    assert _files(upload_root) == []

    response = _upload(client, alice, scheme_id)
    assert response.status_code == 201, response.text
    assert response.json()["url"].startswith("/uploads/scheme-descriptions/")
    assert len(_files(upload_root)) == 1


def test_upload_rejects_non_images(client, session: Session, upload_root):
    _admin, alice, _bob = _setup(client, session)
    scheme_id = _create(client, alice, "Схема").json()["id"]

    response = client.post(
        f"/schemes/{scheme_id}/images",
        files={"file": ("x.png", b"not an image", "image/png")},
        headers=alice,
    )

    assert response.status_code == 400
    assert _files(upload_root) == []


def test_description_accepts_uploaded_image_and_rejects_foreign(
    client, session: Session, upload_root
):
    _admin, alice, _bob = _setup(client, session)
    scheme_id = _create(client, alice, "Схема").json()["id"]
    url = _upload(client, alice, scheme_id).json()["url"]

    assert _update(client, alice, scheme_id, f"Текст\n\n![Схема]({url})").status_code == 200

    for foreign in (
        "https://evil.example/pixel.png",
        "/uploads/scheme-descriptions/../../app.db",
        "/uploads/articles/" + "a" * 32 + ".jpg",
        "/uploads/program-descriptions/" + "a" * 32 + ".jpg",
    ):
        response = _update(client, alice, scheme_id, f"![x]({foreign})")
        assert response.status_code == 422, foreign


def test_removed_image_is_deleted_from_disk(client, session: Session, upload_root):
    _admin, alice, _bob = _setup(client, session)
    scheme_id = _create(client, alice, "Схема").json()["id"]
    url = _upload(client, alice, scheme_id).json()["url"]

    _update(client, alice, scheme_id, f"![x]({url})")
    assert len(_files(upload_root)) == 1

    _update(client, alice, scheme_id, "Без картинки")
    assert _files(upload_root) == []


def test_image_stays_while_another_scheme_uses_it(
    client, session: Session, upload_root
):
    _admin, alice, _bob = _setup(client, session)
    first = _create(client, alice, "Первая").json()["id"]
    second = _create(client, alice, "Вторая").json()["id"]
    url = _upload(client, alice, first).json()["url"]

    _update(client, alice, first, f"![x]({url})")
    _update(client, alice, second, f"![x]({url})")
    _update(client, alice, first, "Без картинки")

    assert len(_files(upload_root)) == 1


def test_deleting_scheme_and_account_removes_images(
    client, session: Session, upload_root
):
    _admin, alice, bob = _setup(client, session)

    scheme_id = _create(client, alice, "Схема").json()["id"]
    url = _upload(client, alice, scheme_id).json()["url"]
    _update(client, alice, scheme_id, f"![x]({url})")

    assert client.delete(f"/schemes/{scheme_id}", headers=alice).status_code == 204
    assert _files(upload_root) == []

    bob_scheme = _create(client, bob, "Бобова").json()["id"]
    bob_url = _upload(client, bob, bob_scheme).json()["url"]
    _update(client, bob, bob_scheme, f"![x]({bob_url})")
    assert len(_files(upload_root)) == 1

    response = client.post(
        "/users/me/delete", json={"password": "password123"}, headers=bob
    )
    assert response.status_code == 204, response.text
    assert _files(upload_root) == []
