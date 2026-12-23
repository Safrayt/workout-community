"""Заголовок площадки для поиска и русское название города."""

import fill_city_ru
from app.models_playground import Playground
from app.seo_meta import playground_title


def _playground(session, **fields) -> Playground:
    data = dict(
        name="Площадка около Дубайской Оперы",
        locality="دبي",
        address="شارع",
        latitude=25.19,
        longitude=55.27,
        size="medium",
        surface="ground",
        access="free",
        condition="acceptable",
        opening_hours="",
        creator_id=1,
    )
    data.update(fields)
    row = Playground(**data)
    session.add(row)
    session.commit()
    session.refresh(row)
    return row


def test_title_variants():
    assert (
        playground_title("Площадка около Дубайской Оперы", "Дубай", "شارع")
        == "Площадка около Дубайской Оперы: воркаут, Дубай"
    )
    assert (
        playground_title("Дворовая площадка", "Тула", "Центр, улица Мира, 5")
        == "Дворовая площадка: воркаут, улица Мира, 5, Тула"
    )
    # Город уже есть в названии — не повторяем.
    assert playground_title("Воркаут Тула", "Тула", "") == "Воркаут Тула"


def test_page_uses_russian_city_but_keeps_heading(client, session):
    row = _playground(session, city_ru="Дубай")
    path = f"/playgrounds/{row.id}"

    head = client.get("/seo/head", params={"path": path}).text
    body = client.get("/seo/body", params={"path": path}).text

    assert "Площадка около Дубайской Оперы: воркаут, Дубай — " in head
    assert "Оперы: воркаут" not in body


def test_fill_script(session, monkeypatch):
    row = _playground(session)
    monkeypatch.setattr(fill_city_ru, "lookup_city_ru", lambda *_: "Дубай")

    fill_city_ru.fill(session, dry_run=True, pause=0)
    session.refresh(row)
    assert row.city_ru is None

    before = row.updated_at
    fill_city_ru.fill(session, dry_run=False, pause=0)
    session.refresh(row)
    assert (row.city_ru, row.updated_at) == ("Дубай", before)
