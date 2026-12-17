"""Weather of the day from Open-Meteo (no key): daily values at the start, hourly values along the track.

- Daily, at the start point: the two days before and the race day(s): rain, snow, min/max temperature, wind, gusts.
- Hourly, at 6 points spread along the track, over the window start -> start + duration: mean/max/min temperature,
  feels-like, heat (feels-like above 20 C), cold (below 5 C), rain, snow, snow on the ground, wind, humidity, sun.
The archive API (ERA5) answers for dates older than 6 days, the forecast API for the rest.
Please respect Open-Meteo's terms (non-commercial use is free; https://open-meteo.com/en/terms).
"""
from __future__ import annotations

import json
import urllib.parse
import urllib.request
from datetime import date, timedelta

import numpy as np

ARCHIVE = "https://archive-api.open-meteo.com/v1/archive"
FORECAST = "https://api.open-meteo.com/v1/forecast"
DAILY = ["precipitation_sum", "snowfall_sum", "temperature_2m_min", "temperature_2m_max", "wind_speed_10m_max",
         "wind_gusts_10m_max"]
HOURLY = {"temperature_2m": "temp", "apparent_temperature": "feels", "relative_humidity_2m": "humidity",
          "precipitation": "rain", "snowfall": "snow_cm", "snow_depth": "snow_depth_m", "wind_speed_10m": "wind_kmh",
          "wind_gusts_10m": "gusts_kmh", "shortwave_radiation": "radiation"}
N_POINTS = 6
USER_AGENT = "indextrail (open source; https://indextrail.pages.dev)"


def _get(url: str, params: dict):
    q = url + "?" + urllib.parse.urlencode(params, safe=",")
    req = urllib.request.Request(q, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


def _api(day: date) -> str:
    return ARCHIVE if day < date.today() - timedelta(days=6) else FORECAST


def daily(lat, lon, alt, start_local, duration_s, tz, get=_get) -> dict:
    d0, d1 = start_local.date(), (start_local + timedelta(seconds=duration_s)).date()
    p = {"latitude": f"{lat:.5f}", "longitude": f"{lon:.5f}", "start_date": (d0 - timedelta(days=2)).isoformat(),
         "end_date": d1.isoformat(), "daily": ",".join(DAILY), "timezone": tz, "wind_speed_unit": "kmh"}
    if alt is not None:
        p["elevation"] = f"{alt:.0f}"
    d = get(_api(d1), p)["daily"]
    before = [i for i, t in enumerate(d["time"]) if t < d0.isoformat()]
    during = [i for i, t in enumerate(d["time"]) if t >= d0.isoformat()]
    s = lambda k, ii: round(sum(d[k][i] or 0 for i in ii), 1)
    e = lambda k, f: round(f(d[k][i] for i in during if d[k][i] is not None), 1)
    return {"rain_day_mm": s("precipitation_sum", during), "rain_48h_mm": s("precipitation_sum", before),
            "snow_cm": s("snowfall_sum", during), "snow_48h_cm": s("snowfall_sum", before),
            "tmin_c": e("temperature_2m_min", min), "tmax_c": e("temperature_2m_max", max),
            "wind_max_kmh": e("wind_speed_10m_max", max), "gusts_max_kmh": e("wind_gusts_10m_max", max)}


def hourly(pts, start_utc, duration_s, get=_get) -> list[dict]:
    n = len(pts)
    sel = [pts[min(n - 1, int(i * (n - 1) / (N_POINTS - 1)))] for i in range(N_POINTS)]
    end = start_utc + timedelta(seconds=duration_s + 3600)
    p = {"latitude": ",".join(f"{q[0]:.5f}" for q in sel), "longitude": ",".join(f"{q[1]:.5f}" for q in sel),
         "start_date": start_utc.strftime("%Y-%m-%d"), "end_date": end.strftime("%Y-%m-%d"),
         "hourly": ",".join(HOURLY), "timezone": "GMT", "wind_speed_unit": "kmh"}
    if all(q[2] is not None for q in sel):
        p["elevation"] = ",".join(f"{q[2]:.0f}" for q in sel)
    d = get(_api(end.date()), p)
    d = d if isinstance(d, list) else [d]
    rows = []
    for i, loc in enumerate(d):
        h = loc["hourly"]
        for j, t in enumerate(h["time"]):
            rows.append({"point": i, "hour_utc": t, **{v: h[o][j] for o, v in HOURLY.items()}})
    return rows


def window(rows, start_utc, duration_s) -> dict:
    """Summary of the hourly rows over start -> start + duration, all points together."""
    lo = start_utc.strftime("%Y-%m-%dT%H:00")
    hi = (start_utc + timedelta(seconds=duration_s)).strftime("%Y-%m-%dT%H:00")
    f = [x for x in rows if lo <= x["hour_utc"] <= hi and x.get("temp") is not None]
    if not f:
        return {}
    a = lambda k: np.array([x[k] if x.get(k) is not None else np.nan for x in f], float)
    t, r, pr = a("temp"), a("feels"), a("rain")
    npts = len({x["point"] for x in f})
    depth = a("snow_depth_m")
    return {"h_t_mean": float(np.nanmean(t)), "h_t_max": float(np.nanmax(t)), "h_t_min": float(np.nanmin(t)),
            "h_feels_max": float(np.nanmax(r)), "h_feels_min": float(np.nanmin(r)),
            "h_heat": float(np.nanmean(np.maximum(0, r - 20))), "h_cold": float(np.nanmean(np.maximum(0, 5 - r))),
            "h_rain_mm": float(np.nansum(pr) / npts), "h_part_rain": float(np.nanmean(pr > 0.3)),
            "h_snow_cm": float(np.nansum(a("snow_cm")) / npts),
            "h_snow_ground_m": float(np.nanmax(depth)) if np.isfinite(depth).any() else 0.0,
            "h_wind_mean": float(np.nanmean(a("wind_kmh"))), "h_gusts_max": float(np.nanmax(a("gusts_kmh"))),
            "h_humidity": float(np.nanmean(a("humidity"))), "h_radiation": float(np.nanmean(a("radiation")))}
