import math

import pytest

from indextrail.k import Reference, k_from_score, parse_duration, score, speed_kmh


def test_reference_formula():
    k = Reference().predict({"km": 30.0, "km_effort": 45.0})
    assert k == pytest.approx(math.exp(2.9635 + 1.3610 * math.log(45) - 1.1430 * math.log(30)))
    lo, hi = Reference().interval(k)
    assert lo < k < hi


def test_more_climbing_at_the_same_distance_is_harder():
    r = Reference()
    assert r.predict({"km": 30, "km_effort": 50}) > r.predict({"km": 30, "km_effort": 40})


def test_durations():
    assert parse_duration("3:23:25") == 3 * 3600 + 23 * 60 + 25
    assert parse_duration("15h38") == 15 * 3600 + 38 * 60


def test_score_is_k_times_speed_and_back():
    sec = parse_duration("3:23:25")
    s = score(74.58, 27.82, sec)
    assert s == pytest.approx(74.58 * speed_kmh(27.82, sec))
    assert k_from_score(s, 27.82, sec) == pytest.approx(74.58)
