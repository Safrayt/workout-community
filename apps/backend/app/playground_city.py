"""
Русское название города площадки (Playground.city_ru).

Видимые «Населённый пункт» и «Адрес» берутся из OpenStreetMap на местном
языке (для Дубая это «دبي»), а заголовок страницы для поисковиков должен
быть по-русски. Поэтому русское название запрашивается отдельно и
хранится в скрытом поле.

Значения поля: None — ещё не узнавали (или сервис был недоступен),
пустая строка — узнавали, но города по этим координатам нет.
"""

import logging
from typing import Optional

import httpx

from app.routers.external import _HTTP_USER_AGENT

logger = logging.getLogger(__name__)

_URL = "https://nominatim.openstreetmap.org/reverse"

# Запрос идёт во время сохранения площадки, поэтому ждём недолго: не
# успели — поле останется пустым, его заполнит fill_city_ru.py.
_TIMEOUT_SECONDS = 5


def lookup_city_ru(latitude: float, longitude: float) -> Optional[str]:
    """Город по-русски; None, если спросить не получилось."""

    try:
        response = httpx.get(
            _URL,
            params={
                "lat": latitude,
                "lon": longitude,
                "format": "jsonv2",
                # Нет русского названия — Nominatim вернёт местное.
                "accept-language": "ru",
            },
            headers={"User-Agent": _HTTP_USER_AGENT},
            timeout=_TIMEOUT_SECONDS,
            follow_redirects=True,
        )
        response.raise_for_status()
        data = response.json()
        address = data["address"]
    except (httpx.HTTPError, ValueError, KeyError) as error:
        logger.warning(
            "Не удалось узнать город по-русски (lat=%s, lon=%s): %r",
            latitude,
            longitude,
            error,
        )
        return None

    for key in ("city", "town", "village", "hamlet"):
        if address.get(key):
            return address[key]

    return ""
