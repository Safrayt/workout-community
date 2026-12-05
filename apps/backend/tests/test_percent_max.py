from app.diary_scheme import normalize_diary_scheme
from app.exercise_stats import scheme_volume
from app.models_program import ProgramItemTarget, auto_scheme_problems

import pytest
from pydantic import ValidationError

PULLUPS = "pullups"


def _scheme(target: dict) -> dict:
    return {
        "id": "s1",
        "name": "Схема",
        "mode": "auto",
        "blocks": [
            {
                "id": "b1",
                "title": "",
                "items": [
                    {
                        "kind": "exercise",
                        "exercise_id": PULLUPS,
                        "rows": [{"count": 2, "target": target, "rest": 60}],
                    }
                ],
            }
        ],
    }


def test_percent_max_target_is_valid_in_scheme():
    scheme = _scheme({"kind": "percent_max", "value": 50})

    assert ProgramItemTarget.model_validate(
        {"kind": "percent_max", "value": 50}
    ).model_dump(mode="json") == {"kind": "percent_max", "value": 50}
    assert auto_scheme_problems({"sections": [{"schemes": [scheme]}]}) == []


@pytest.mark.parametrize("value", [0, 1001])
def test_percent_max_coefficient_has_limits(value):
    with pytest.raises(ValidationError):
        ProgramItemTarget.model_validate({"kind": "percent_max", "value": value})


def test_diary_record_does_not_accept_percent_max():
    with pytest.raises(ValueError, match="долю от максимума"):
        normalize_diary_scheme(_scheme({"kind": "percent_max", "value": 50}))


def test_amrap_sets_are_marked_in_statistics():
    amrap = _scheme(
        {"kind": "amrap", "value": 300, "with_reps": True, "reps": 60}
    )
    usual = _scheme({"kind": "reps", "value": 10})

    assert scheme_volume(amrap)[PULLUPS]["set_rows"][0]["is_amrap"] is True
    assert scheme_volume(usual)[PULLUPS]["set_rows"][0]["is_amrap"] is False
