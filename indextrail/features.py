"""One run -> one row of variables: course (track), day (weather, night, date), terrain (OSM).

Nothing about an official race enters: no race name, no finishers, no k from other years, no field level.
"""
from __future__ import annotations

import math
from datetime import datetime
from zoneinfo import ZoneInfo

from . import track, weather
from .gpx import read_with_times

DEFAULT_SPEED_EFFORT = 6.5      # km effort per hour, only to place the weather window when no time is given


def date_vars(day: str) -> dict:
    """Continuous year (2021 = 0) and season (sin, cos of the day of the year)."""
    d = datetime.fromisoformat(str(day)[:10])
    j = d.timetuple().tm_yday / 365.25 * 2 * math.pi
    return {"d_year": d.year - 2021 + j / (2 * math.pi), "d_season_sin": math.sin(j), "d_season_cos": math.cos(j)}


def build(path, date: str | None = None, start: str | None = None, tz: str = "Europe/Paris",
          duration_s: float | None = None, with_weather: bool = False, with_terrain: bool = False,
          cache_dir=None) -> dict:
    """Variables of a run. Date, start time and duration come from the GPX timestamps when not given."""
    pts, t_first, t_last = read_with_times(path)
    row = track.measure(pts)
    zone = ZoneInfo(tz)
    if date and start:
        start_local = datetime.fromisoformat(f"{date}T{start}").replace(tzinfo=zone)
    elif t_first is not None:
        start_local = t_first.astimezone(zone)
    else:
        start_local = None
    if duration_s is None and t_first is not None and t_last is not None:
        duration_s = (t_last - t_first).total_seconds()
    row["duration_s"] = duration_s
    if start_local is None:
        return row
    row["date"] = start_local.date().isoformat()
    row["start_local"] = start_local.strftime("%H:%M")
    row.update(date_vars(row["date"]))
    window = duration_s or 3600 * row.get("km_effort", row["km"]) / DEFAULT_SPEED_EFFORT
    start_utc = start_local.astimezone(ZoneInfo("UTC"))
    lat, lon, alt = pts[0]
    row["night"] = track.night_share(lat, lon, start_utc, window)
    if with_weather:
        row.update(weather.daily(lat, lon, alt, start_local, window, tz))
        row.update(weather.window(weather.hourly(pts, start_utc, window), start_utc, window))
    if with_terrain:
        from .terrain import terrain
        row.update(terrain(pts, cache_dir))
    return row
