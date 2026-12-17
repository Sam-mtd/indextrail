import math

from indextrail import gpx, track


def line(n=600, step_m=10.0, grade=0.10):
    """A straight track going north, climbing `grade`, then the same way back down."""
    dlat = step_m / 111195.0
    up = [(45.0 + i * dlat, 6.0, 1000.0 + i * step_m * grade) for i in range(n)]
    return up + up[::-1][1:]


def test_distance_and_climbing_of_a_simple_track():
    pts = line()
    m = track.measure(pts)
    assert abs(m["km"] - 2 * 599 * 10 / 1000) < 0.05
    assert abs(m["dplus"] - 599) < 15 and abs(m["dminus"] - 599) < 15
    assert abs(m["km_effort"] - (m["km"] + m["dplus"] / 100)) < 1e-9
    assert m["part_up5"] > 0.3 and m["part_down5"] > 0.3          # 10 % slopes fall in the 5-10 % bins
    assert m["loop_gap_km"] < 0.01


def test_missing_elevation_is_filled():
    pts = [(lat, lon, None if i % 4 == 1 else ele) for i, (lat, lon, ele) in enumerate(line())]
    assert abs(track.measure(pts)["dplus"] - 599) < 20


def test_gpx_round_trip(tmp_path):
    pts = line(100)
    f = tmp_path / "t.gpx"
    gpx.write(pts, f)
    back = gpx.read(f)
    assert len(back) == len(pts) and abs(back[10][2] - pts[10][2]) < 0.06


def test_night_share():
    from datetime import datetime, timezone
    noon = datetime(2026, 6, 21, 10, 0, tzinfo=timezone.utc)
    midnight = datetime(2026, 6, 21, 22, 30, tzinfo=timezone.utc)
    assert track.night_share(45.0, 6.0, noon, 3600) == 0
    assert track.night_share(45.0, 6.0, midnight, 3600) == 1
    assert 0.2 < track.night_share(45.0, 6.0, midnight, 12 * 3600) < 0.6


def test_a_track_mostly_without_elevation_gives_distance_only():
    pts = [(lat, lon, None if i % 3 else ele) for i, (lat, lon, ele) in enumerate(line())]
    m = track.measure(pts)
    assert "dplus" not in m and m["km"] > 11
