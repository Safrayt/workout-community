"""
Объём упражнений по записям тренировок — для раздела «Мои упражнения».

Объём считается только по схеме самой записи (WorkoutEntry.scheme): это то,
что человек сделал на самом деле. Схема программы — план, а не результат,
поэтому она лишь показывает, что упражнение было в тренировке.
"""

from typing import Optional

# У этих целей value — это повторения.
_REPS_KINDS = ("reps", "max")
# У этих value — длительность таймера, а повторения записаны отдельно.
_TIMER_KINDS = ("amrap", "emom")


def empty_volume() -> dict:
    return {
        "sets": 0,
        "reps": 0,
        "seconds": 0,
        "meters": 0,
        "best_set_meters": 0,
        "best_set_reps": 0,
        "best_set_seconds": 0,
        "max_added_weight_kg": None,
        "loads": [],
        "set_rows": [],
    }


def _signed_weight(row: dict) -> float:
    """Дополнительный вес — положительный, помощь — отрицательная, 0 — свой вес."""
    weight = row.get("weight_kg")
    kind = row.get("weight_kind")

    if not weight or kind not in ("added", "assist"):
        return 0

    return weight if kind == "added" else -weight


def _add_load(loads: list[dict], weight: float, sets: int, reps: int, seconds: int):
    load = next((item for item in loads if item["weight_kg"] == weight), None)

    if load is None:
        load = {"weight_kg": weight, "sets": 0, "reps": 0, "seconds": 0}
        loads.append(load)
        loads.sort(key=lambda item: item["weight_kg"])

    load["sets"] += sets
    load["reps"] += reps
    load["seconds"] += seconds


def _item_rows(block: dict, item: dict) -> list[dict]:
    if item.get("rows"):
        return item["rows"]

    # Старый формат: подходы заданы не строками.
    return [{"count": block.get("rounds") or 1, "target": item.get("target")}]


def scheme_volume(scheme: Optional[dict]) -> dict[str, dict]:
    """
    Объём каждого упражнения из базы в схеме записи: {id: объём}. Подходы с
    нулевым результатом не считаются. Свои упражнения (текстом) пропускаются.
    """
    result: dict[str, dict] = {}

    for block in (scheme or {}).get("blocks") or []:
        for item in block.get("items") or []:
            exercise_id = item.get("exercise_id")

            if not exercise_id:
                continue

            volume = result.setdefault(exercise_id, empty_volume())

            for row in _item_rows(block, item):
                target = row.get("target") or {}
                kind = target.get("kind")
                reps = target.get("value" if kind in _REPS_KINDS else "reps") or 0
                # Кардио: у целей «дистанция» и «повторения» время —
                # необязательное второе значение, у «времени» — дистанция.
                if kind == "distance":
                    seconds = target.get("duration") or 0
                    meters = target.get("value") or 0
                elif kind in _REPS_KINDS or kind in _TIMER_KINDS:
                    seconds = target.get("duration") or 0
                    meters = 0
                else:
                    seconds = target.get("value") or 0
                    meters = target.get("distance") or 0

                if not reps and not seconds and not meters:
                    continue

                count = row.get("count") or 0
                # «На каждую сторону»: в объём идут обе стороны, а лучший
                # подход и сам подход — как записаны, на одну.
                per_side = bool(target.get("per_side"))
                sides = 2 if per_side else 1
                volume["sets"] += count
                volume["reps"] += count * reps * sides
                volume["seconds"] += count * seconds * sides
                volume["meters"] += count * meters
                volume["best_set_meters"] = max(volume["best_set_meters"], meters)
                volume["best_set_reps"] = max(volume["best_set_reps"], reps)
                volume["best_set_seconds"] = max(volume["best_set_seconds"], seconds)

                weight = _signed_weight(row)
                volume["set_rows"].append(
                    {
                        "count": count,
                        "reps": reps,
                        "seconds": seconds,
                        "meters": meters,
                        "weight_kg": weight,
                        "rest": row.get("rest"),
                        "is_amrap": kind == "amrap",
                        "per_side": per_side,
                    }
                )
                _add_load(
                    volume["loads"],
                    weight,
                    count,
                    count * reps * sides,
                    count * seconds * sides,
                )

                if weight > 0:
                    volume["max_added_weight_kg"] = max(
                        volume["max_added_weight_kg"] or 0, weight
                    )

    return result
