"""
Разовое заполнение русского названия города у уже добавленных площадок.

Использование:
    docker compose exec backend python3 fill_city_ru.py --dry-run
    docker compose exec backend python3 fill_city_ru.py

--dry-run только показывает, что будет записано. Обрабатываются площадки,
у которых поле ещё не заполнено, поэтому повторный запуск безопасен.
Меняется только поле city_ru: видимые данные и дата изменения площадки
остаются прежними.
"""

import argparse
import sys
import time

sys.path.insert(0, ".")

from sqlmodel import Session, select  # noqa: E402

from app.database import create_db_and_tables, engine  # noqa: E402
# Площадка ссылается на таблицу пользователей: без этого импорта
# сохранение падает с NoReferencedTableError.
from app.models import User  # noqa: E402,F401
from app.models_playground import Playground  # noqa: E402
from app.playground_city import lookup_city_ru  # noqa: E402

# Правила Nominatim: не чаще одного запроса в секунду.
PAUSE_SECONDS = 1.1


def fill(session: Session, dry_run: bool, pause: float = PAUSE_SECONDS) -> None:
    rows = session.exec(
        select(Playground)
        .where(Playground.city_ru == None)  # noqa: E711
        .order_by(Playground.id)
    ).all()
    targets = [(r.id, r.latitude, r.longitude, r.locality) for r in rows]

    print(f"Площадок без русского названия города: {len(targets)}")
    failed = 0

    for number, (item_id, latitude, longitude, locality) in enumerate(targets):
        if number:
            time.sleep(pause)

        city = lookup_city_ru(latitude, longitude)

        if city is None:
            failed += 1
            print(f"{item_id}: пропущена (сервис не ответил)")
            continue

        print(f"{item_id}: {locality or '—'} → {city or '(города нет)'}")

        if not dry_run:
            row = session.get(Playground, item_id)
            row.city_ru = city
            session.add(row)
            # Сохраняем по одной: прерванный запуск не теряет сделанное.
            session.commit()

    if failed:
        print(f"Не получилось: {failed}. Запустите скрипт ещё раз.")

    if dry_run:
        print("Пробный прогон: в базу ничего не записано.")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    if not args.dry_run:
        create_db_and_tables()

    with Session(engine) as session:
        fill(session, args.dry_run)


if __name__ == "__main__":
    main()
