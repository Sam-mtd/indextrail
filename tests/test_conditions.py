"""Weather and terrain, offline: the network answers are replaced by small fakes."""
from datetime import datetime, timezone

from indextrail import terrain, weather


def fake_get(url, params):
    if "daily" in params:
        days = ["2026-07-16", "2026-07-17", "2026-07-18"]
        return {"daily": {"time": days, "precipitation_sum": [3.0, 0.0, 1.5], "snowfall_sum": [0, 0, 0],
                          "temperature_2m_min": [12, 13, 14], "temperature_2m_max": [25, 27, 31],
                          "wind_speed_10m_max": [10, 12, 15], "wind_gusts_10m_max": [20, 25, 30]}}
    hours = [f"2026-07-18T{h:02d}:00" for h in range(24)]
    one = {"hourly": {"time": hours, **{k: [20.0 + (h % 12) for h in range(24)] for k in weather.HOURLY}}}
    one["hourly"]["precipitation"] = [0.0] * 24
    n = len(params["latitude"].split(","))
    return [one] * n


def test_daily_weather():
    start = datetime(2026, 7, 18, 9, 30)
    d = weather.daily(45.1, 6.1, 1200, start, 3 * 3600, "Europe/Paris", get=fake_get)
    assert d["rain_48h_mm"] == 3.0 and d["rain_day_mm"] == 1.5 and d["tmax_c"] == 31


def test_hourly_window():
    pts = [(45.0 + i / 1000, 6.0, 1000.0) for i in range(50)]
    start = datetime(2026, 7, 18, 7, 30, tzinfo=timezone.utc)
    rows = weather.hourly(pts, start, 3 * 3600, get=fake_get)
    w = weather.window(rows, start, 3 * 3600)
    assert w["h_t_min"] == 27 and w["h_t_max"] == 30 and w["h_rain_mm"] == 0


def test_terrain_variables():
    d = {"n": 4, "tags": [{"highway": "path", "surface": "ground", "sac_scale": "mountain_hiking"},
                          {"highway": "residential"}], "i": [0, 0, 1, -1], "rock": [1]}
    v = terrain.variables(d)
    assert v["osm_part_tagged"] == 0.75 and v["osm_part_off_network"] == 0.25
    assert abs(v["osm_part_trail"] - 2 / 3) < 1e-9 and abs(v["osm_part_paved"] - 1 / 3) < 1e-9
    assert v["osm_part_sac2"] > 0.6 and v["osm_part_rock_area"] == 0.25
