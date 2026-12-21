"""Страница упражнения для роботов целиком и картинка для превью ссылки."""

from typing import get_args

from app import seo_exercise
from app.models_exercise import (
    ExerciseDB,
    ExerciseEquipment,
    MovementType,
    MuscleGroup,
)


def test_every_key_has_a_label():
    equipment = set(seo_exercise.UNIVERSAL_EQUIPMENT)

    for _, _, items in seo_exercise.EQUIPMENT_GROUPS:
        equipment |= set(items)

    assert set(get_args(ExerciseEquipment)) <= equipment
    assert set(get_args(MovementType)) <= set(seo_exercise.MOVEMENT_TYPES)
    assert set(get_args(MuscleGroup)) <= set(seo_exercise.MUSCLES)


def test_page_has_all_blocks_links_and_preview_photo(client, session):
    session.add(ExerciseDB(id="easy", name="Простое", movement_type="pull"))
    session.add(
        ExerciseDB(
            id="pillar",
            name="Тяга",
            movement_type="pull",
            target_muscles=["lats"],
            equipment=["verticalPost"],
            advantages=["Плюс"],
            technique=["Шаг"],
            suitable_for=["Новички"],
            easier_exercise_ids=["easy", "deleted"],
            photo_url="/uploads/exercises/photo.webp",
        )
    )
    session.commit()

    params = {"path": "/knowledge/exercises/pillar"}
    body = client.get("/seo/body", params=params).text
    head = client.get("/seo/head", params=params).text

    for text in ("Плюс", "<li>Шаг</li>", "Новички", "Широчайшие", "Вертикальный столб"):
        assert text in body

    assert '<a href="/knowledge/exercises/easy">Простое</a>' in body
    assert "deleted" not in body
    # Фото нет на странице, но оно есть в превью ссылки.
    assert "<img" not in body
    assert 'property="og:image"' in head
    assert "/api/uploads/exercises/photo.webp" in head
    assert '"keywords": "Широчайшие"' in head
