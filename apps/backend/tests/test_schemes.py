"""
Раздел «Схемы»: каталог (категории, сортировка, избранное), права
(публичной схему делает только администратор), история выполнения и
привязка схемы к записи дневника.
"""

from datetime import date

from fastapi.testclient import TestClient
from sqlmodel import Session, select

from app.models import User
from tests.conftest import auth_headers, register_user

PULLUPS = "pullups-wide"  # есть в стартовых данных
DIPS = "dips"


def _make_admin(session: Session, nickname: str) -> None:
    user = session.exec(select(User).where(User.nickname == nickname)).one()
    user.is_admin = True
    session.add(user)
    session.commit()


def _scheme(exercise_id=PULLUPS) -> dict:
    return {
        "blocks": [
            {
                "title": "Основная часть",
                "items": [
                    {
                        "exercise_id": exercise_id,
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


def _create(client, headers, name="Схема", is_public=False, **extra):
    return client.post(
        "/schemes/",
        json={
            "name": name,
            "is_public": is_public,
            "scheme": _scheme(),
            **extra,
        },
        headers=headers,
    )


def _setup(client: TestClient, session: Session):
    admin = auth_headers(register_user(client, "admin")["token"])
    _make_admin(session, "admin")
    alice = auth_headers(register_user(client, "alice")["token"])
    bob = auth_headers(register_user(client, "bob")["token"])

    return admin, alice, bob


def test_only_admin_can_make_scheme_public(client: TestClient, session: Session):
    admin, alice, _bob = _setup(client, session)

    assert _create(client, alice, is_public=True).status_code == 403

    created = _create(client, admin, "Публичная", is_public=True)
    assert created.status_code == 200, created.text
    assert created.json()["is_public"] is True

    own = _create(client, alice, "Моя")
    assert own.json()["is_public"] is False

    # Нельзя сделать публичной и правкой.
    response = client.put(
        f"/schemes/{own.json()['id']}", json={"is_public": True}, headers=alice
    )
    assert response.status_code == 403


def test_scheme_is_validated(client: TestClient, session: Session):
    _admin, alice, _bob = _setup(client, session)

    assert _create(client, alice, name="  ").status_code == 422
    assert (
        client.post(
            "/schemes/",
            json={"name": "x", "scheme": _scheme("no-such-exercise")},
            headers=alice,
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/schemes/",
            json={"name": "x", "scheme": {"blocks": []}},
            headers=alice,
        ).status_code
        == 422
    )


def test_visibility_of_personal_and_public_schemes(
    client: TestClient, session: Session
):
    admin, alice, bob = _setup(client, session)

    public_id = _create(client, admin, "Публичная", is_public=True).json()["id"]
    alice_id = _create(client, alice, "Алисина").json()["id"]

    # Гость видит публичную, но не личную; вошедшие видят любые.
    assert client.get(f"/schemes/{public_id}").status_code == 200
    assert client.get(f"/schemes/{alice_id}").status_code == 404
    assert client.get(f"/schemes/{alice_id}", headers=bob).status_code == 200
    assert client.get(f"/schemes/{alice_id}", headers=alice).status_code == 200
    assert client.get(f"/schemes/{alice_id}", headers=admin).status_code == 200

    # Чужую личную схему можно посмотреть и добавить в избранное, но нельзя
    # изменить или удалить.
    assert (
        client.put(
            f"/schemes/{alice_id}", json={"name": "Моя"}, headers=bob
        ).status_code
        == 403
    )
    assert client.delete(f"/schemes/{alice_id}", headers=bob).status_code == 403
    assert (
        client.post(f"/schemes/{alice_id}/favorite", headers=bob).status_code
        == 204
    )
    # Публичную чужую — тоже нельзя изменить, но можно в избранное.
    assert (
        client.put(
            f"/schemes/{public_id}", json={"name": "Моя"}, headers=bob
        ).status_code
        == 403
    )
    assert (
        client.post(f"/schemes/{public_id}/favorite", headers=bob).status_code
        == 204
    )


def test_catalog_categories_sort_and_favorites(
    client: TestClient, session: Session
):
    admin, alice, bob = _setup(client, session)

    first = _create(client, admin, "Первая", is_public=True).json()["id"]
    second = _create(client, admin, "Вторая", is_public=True).json()["id"]
    mine = _create(client, alice, "Алисина").json()["id"]

    def ids(params: dict, headers=None) -> list[int]:
        response = client.get("/schemes/", params=params, headers=headers or {})
        assert response.status_code == 200, response.text
        return [item["id"] for item in response.json()]

    # Публичные: новые сверху.
    assert ids({}) == [second, first]
    assert ids({"category": "public"}, alice) == [second, first]

    # Мои — свои, в том числе личные.
    assert ids({"category": "mine"}, alice) == [mine]
    assert ids({"category": "mine"}, bob) == []

    # Чужие: схемы других авторов — и публичные, и личные.
    assert ids({"category": "others"}, alice) == [second, first]
    assert set(ids({"category": "others"}, admin)) == {mine}
    assert set(ids({"category": "others"}, bob)) == {first, second, mine}

    # Популярность — по числу добавивших в избранное.
    client.post(f"/schemes/{first}/favorite", headers=alice)
    client.post(f"/schemes/{first}/favorite", headers=bob)
    client.post(f"/schemes/{second}/favorite", headers=bob)

    assert ids({"sort": "popularity"}) == [first, second]

    # «Избранные».
    assert ids({"favorites": True}, bob) == [second, first]
    assert ids({"favorites": True, "category": "mine"}, alice) == []

    top = client.get("/schemes/", headers=alice).json()
    assert {item["id"]: item["favorites_count"] for item in top} == {
        first: 2,
        second: 1,
    }
    assert [item["is_favorited_by_viewer"] for item in top if item["id"] == first] == [
        True
    ]

    # Убрать из избранного.
    assert (
        client.delete(f"/schemes/{first}/favorite", headers=bob).status_code == 204
    )
    assert ids({"favorites": True}, bob) == [second]

    # Своё и избранное — только для вошедших; неизвестные значения — 422.
    assert client.get("/schemes/", params={"category": "mine"}).status_code == 401
    assert client.get("/schemes/", params={"favorites": True}).status_code == 401
    assert client.get("/schemes/", params={"category": "x"}).status_code == 422
    assert client.get("/schemes/", params={"sort": "x"}).status_code == 422


def test_favorites_for_diary(client: TestClient, session: Session):
    admin, alice, _bob = _setup(client, session)

    public_id = _create(client, admin, "Публичная", is_public=True).json()["id"]
    client.post(f"/schemes/{public_id}/favorite", headers=alice)

    favorites = client.get("/schemes/favorites/mine", headers=alice).json()
    assert [item["id"] for item in favorites] == [public_id]

    # Схема нужна целиком, с упражнениями, готовая к прохождению.
    scheme = favorites[0]["scheme"]
    assert scheme["id"] == str(public_id)
    assert scheme["name"] == "Публичная"
    assert scheme["mode"] == "auto"
    assert scheme["blocks"][0]["items"][0]["exercise_id"] == PULLUPS

    # Личные схемы не скрыты, поэтому из избранного она не пропадает.
    client.put(
        f"/schemes/{public_id}", json={"is_public": False}, headers=admin
    )
    favorites = client.get("/schemes/favorites/mine", headers=alice).json()
    assert [item["id"] for item in favorites] == [public_id]


def test_update_and_delete(client: TestClient, session: Session):
    _admin, alice, _bob = _setup(client, session)

    scheme_id = _create(client, alice, "Старое").json()["id"]

    changed = client.put(
        f"/schemes/{scheme_id}",
        json={"name": "Новое", "scheme": _scheme(DIPS)},
        headers=alice,
    ).json()
    assert changed["name"] == "Новое"
    assert changed["scheme"]["name"] == "Новое"
    assert changed["scheme"]["blocks"][0]["items"][0]["exercise_id"] == DIPS

    # Ошибка в схеме — ничего не меняется.
    assert (
        client.put(
            f"/schemes/{scheme_id}",
            json={"name": "Ещё", "scheme": _scheme("no-such-exercise")},
            headers=alice,
        ).status_code
        == 422
    )
    assert client.get(f"/schemes/{scheme_id}", headers=alice).json()["name"] == "Новое"

    assert client.delete(f"/schemes/{scheme_id}", headers=alice).status_code == 204
    assert client.get(f"/schemes/{scheme_id}", headers=alice).status_code == 404


def _entry(client, headers, **extra):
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


def test_history_and_attach_to_diary_entry(client: TestClient, session: Session):
    admin, alice, bob = _setup(client, session)

    scheme_id = _create(client, admin, "Публичная", is_public=True).json()["id"]

    created = _entry(client, alice, library_scheme_id=scheme_id)
    assert created.status_code == 200, created.text
    body = created.json()
    assert body["library_scheme_id"] == scheme_id
    assert body["library_scheme_name"] == "Публичная"

    private = _entry(client, bob, library_scheme_id=scheme_id, is_private=True)
    assert private.status_code == 200, private.text

    # Гость видит выполнение Алисы (имя и дату), но не личную запись Боба.
    uses = client.get(f"/schemes/{scheme_id}/uses").json()
    assert [(use["user_nickname"], use["date"]) for use in uses] == [
        ("alice", date.today().isoformat())
    ]
    assert uses[0]["entry_id"] == body["id"]

    # Боб видит и свою личную запись.
    assert {
        use["user_nickname"]
        for use in client.get(f"/schemes/{scheme_id}/uses", headers=bob).json()
    } == {"alice", "bob"}

    # Счётчик выполнений в каталоге.
    assert (
        client.get(f"/schemes/{scheme_id}").json()["uses_count"] == 2
    )

    # Привязку можно снять правкой записи.
    entry_url = f"/diary/entries/{body['id']}"
    cleared = client.put(
        entry_url, json={"library_scheme_id": None}, headers=alice
    ).json()
    assert cleared["library_scheme_id"] is None
    assert cleared["library_scheme_name"] is None

    # Без поля привязка не меняется.
    kept = client.put(
        f"/diary/entries/{private.json()['id']}",
        json={"title": "Другое"},
        headers=bob,
    ).json()
    assert kept["library_scheme_id"] == scheme_id


def test_can_attach_others_scheme_but_not_missing(
    client: TestClient, session: Session
):
    _admin, alice, bob = _setup(client, session)

    alice_scheme = _create(client, alice, "Личная").json()["id"]

    # Личные схемы не скрыты: их можно использовать в своём дневнике.
    assert _entry(client, bob, library_scheme_id=alice_scheme).status_code == 200
    assert _entry(client, bob, library_scheme_id=9999).status_code == 422
    assert _entry(client, alice, library_scheme_id=alice_scheme).status_code == 200


def test_deleting_scheme_keeps_diary_entries(client: TestClient, session: Session):
    _admin, alice, _bob = _setup(client, session)

    scheme_id = _create(client, alice, "Моя схема").json()["id"]
    entry_id = _entry(client, alice, library_scheme_id=scheme_id).json()["id"]

    assert client.delete(f"/schemes/{scheme_id}", headers=alice).status_code == 204

    entry = client.get(f"/diary/entries/{entry_id}", headers=alice).json()
    assert entry["library_scheme_id"] is None
    assert entry["library_scheme_name"] == "Моя схема"


def test_exercise_used_in_scheme_cannot_be_deleted(
    client: TestClient, session: Session
):
    admin, alice, _bob = _setup(client, session)

    # Своё упражнение: стартовые упражнения уже входят в комплексы.
    exercise = client.post(
        "/exercises/",
        json={
            "name": "Тестовое упражнение",
            "movement_type": "pull",
            "target_muscles": ["lats"],
            "auxiliary_muscles": ["biceps"],
            "equipment": ["widePullBar", "highPullBar"],
            "description": "Описание тестового упражнения.",
            "technique": ["Шаг первый", "Шаг второй"],
        },
        headers=admin,
    )
    assert exercise.status_code in (200, 201), exercise.text
    exercise_id = exercise.json()["id"]

    created = client.post(
        "/schemes/",
        json={"name": "С тестовым", "scheme": _scheme(exercise_id)},
        headers=alice,
    )
    assert created.status_code == 200, created.text

    response = client.delete(f"/exercises/{exercise_id}", headers=admin)

    assert response.status_code == 409
    assert "С тестовым" in response.json()["detail"]

    # Схему удалили — упражнение удалить можно.
    client.delete(f"/schemes/{created.json()['id']}", headers=alice)
    assert (
        client.delete(f"/exercises/{exercise_id}", headers=admin).status_code
        == 204
    )


def test_account_deletion_removes_own_schemes(client: TestClient, session: Session):
    admin, alice, bob = _setup(client, session)

    public_id = _create(client, admin, "Публичная", is_public=True).json()["id"]
    client.post(f"/schemes/{public_id}/favorite", headers=alice)
    own_id = _create(client, alice, "Алисина").json()["id"]
    entry_id = _entry(client, alice, library_scheme_id=public_id).json()["id"]
    assert entry_id

    client.post(f"/schemes/{own_id}/favorite", headers=alice)
    response = client.post(
        "/users/me/delete",
        json={"password": "password123"},
        headers=alice,
    )
    assert response.status_code == 204, response.text

    assert client.get(f"/schemes/{own_id}", headers=admin).status_code == 404
    assert client.get(f"/schemes/{public_id}", headers=bob).status_code == 200


def test_personal_category_and_authorship(client: TestClient, session: Session):
    admin, alice, bob = _setup(client, session)

    public = _create(client, admin, "Публичная", is_public=True).json()["id"]
    alices = _create(client, alice, "Алисина").json()["id"]
    bobs = _create(client, bob, "Бобова").json()["id"]

    def ids(params: dict, headers=None) -> list[int]:
        response = client.get("/schemes/", params=params, headers=headers or {})
        assert response.status_code == 200, response.text
        return [item["id"] for item in response.json()]

    # Личные — только непубличные, свои и чужие; публичные в них не попадают.
    assert set(ids({"category": "personal"}, alice)) == {alices, bobs}
    assert ids({"category": "personal", "authorship": "mine"}, alice) == [alices]
    assert ids({"category": "personal", "authorship": "others"}, alice) == [bobs]
    assert ids({"category": "personal", "authorship": "mine"}, admin) == []
    assert set(ids({"category": "personal", "authorship": "others"}, admin)) == {
        alices,
        bobs,
    }
    assert public not in ids({"category": "personal"}, admin)

    # Гость видит только публичные: личные ему не показываются.
    assert ids({}) == [public]

    # Личные — только для вошедших; авторство — только у личных,
    # неизвестное — 422.
    assert client.get("/schemes/", params={"category": "personal"}).status_code == 401
    for params in (
        {"authorship": "mine"},
        {"category": "personal", "authorship": "x"},
    ):
        assert client.get("/schemes/", params=params, headers=alice).status_code == 422


def test_all_category(client: TestClient, session: Session):
    admin, alice, bob = _setup(client, session)

    public = _create(client, admin, "Публичная", is_public=True).json()["id"]
    alices = _create(client, alice, "Алисина").json()["id"]
    bobs = _create(client, bob, "Бобова").json()["id"]

    def ids(params: dict, headers=None) -> list[int]:
        response = client.get("/schemes/", params=params, headers=headers or {})
        assert response.status_code == 200, response.text
        return [item["id"] for item in response.json()]

    # «Все» — публичные и личные, свои и чужие, у любого вошедшего.
    everything = {public, alices, bobs}
    assert set(ids({"category": "all"}, alice)) == everything
    assert set(ids({"category": "all"}, bob)) == everything
    assert set(ids({"category": "all"}, admin)) == everything

    # Новые сверху.
    assert ids({"category": "all"}, alice) == [bobs, alices, public]

    # Гость видит в «Все» только публичные, и это не ошибка 401.
    assert ids({"category": "all"}) == [public]

    # «Избранные» сужают и «Все».
    client.post(f"/schemes/{bobs}/favorite", headers=alice)
    assert ids({"category": "all", "favorites": True}, alice) == [bobs]

    # Авторство — только у «Личные»: для «Все» это 422.
    assert (
        client.get(
            "/schemes/",
            params={"category": "all", "authorship": "mine"},
            headers=alice,
        ).status_code
        == 422
    )
