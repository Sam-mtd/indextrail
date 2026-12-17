"""Course variables from a GPX track: distance, climbing, slopes, effort, climbs, fatigue position.

One method for every track (the same one the served model is trained with):
  1. resample the track every 20 m;
  2. fill missing elevations by linear interpolation, smooth elevation over 100 m (5 points);
  3. D+ and D- with a 1 m hysteresis on the smoothed elevation;
  4. slope over 100 m centred on each point.
km effort = km + D+/100 (a common trail rule: 100 m of climbing costs about 1 km).
"""
from __future__ import annotations

import math

import numpy as np

from .gpx import haversine_km

STEP = 20.0          # m, resampling step
HALF = 2             # moving average over 2*HALF+1 points = 100 m
HYST = 1.0           # m, hysteresis for D+ / D-
SLOPE_BINS = [0.05, 0.10, 0.15, 0.25, 0.35]

# Grade-adjusted pace factor (relative cost of running at a given grade, %), used for "flat-equivalent km".
GRADE = [(-45, 2.096), (-30, 1.495), (-25, 1.273), (-20, 1.081), (-15, .941), (-10, .876), (-8, .876), (-6, .891),
         (-4, .918), (-2, .96), (0, 1), (2, 1.055), (4, 1.135), (6, 1.228), (8, 1.337), (10, 1.459), (15, 1.846),
         (20, 2.297), (25, 2.727), (30, 3.158), (45, 4.286)]


def grade_factor(g: float) -> float:
    g = max(-45.0, min(45.0, g * 100))
    for (x0, y0), (x1, y1) in zip(GRADE, GRADE[1:]):
        if g <= x1:
            return y0 + (y1 - y0) * (g - x0) / (x1 - x0)
    return GRADE[-1][1]


def minetti(i):
    """Energy cost of running (J/kg/m) at slope i (Minetti et al. 2002), clipped to +-45 %."""
    i = np.clip(i, -0.45, 0.45)
    return 155.4 * i**5 - 30.4 * i**4 - 43.3 * i**3 + 46.3 * i**2 + 19.5 * i + 3.6


def resample(pts, step=STEP):
    """Track points -> one point every `step` metres (lat, lon, ele)."""
    cum = [0.0]
    for a, b in zip(pts, pts[1:]):
        cum.append(cum[-1] + haversine_km(a, b) * 1000)
    out, j, d = [], 0, 0.0
    while d <= cum[-1]:
        while j < len(cum) - 2 and cum[j + 1] < d:
            j += 1
        span = (cum[j + 1] - cum[j]) or 1.0
        t = max(0.0, min(1.0, (d - cum[j]) / span))
        a, b = pts[j], pts[j + 1]
        ea, eb = a[2] if a[2] is not None else b[2], b[2] if b[2] is not None else a[2]
        out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), None if ea is None else ea + t * (eb - ea)))
        d += step
    return out


def fill(ele):
    """Missing elevations: linear interpolation between known neighbours (edges: nearest known value)."""
    idx = [i for i, e in enumerate(ele) if e is not None]
    if not idx:
        return None
    out = list(ele)
    for i in range(0, idx[0]):
        out[i] = ele[idx[0]]
    for i in range(idx[-1] + 1, len(ele)):
        out[i] = ele[idx[-1]]
    for a, b in zip(idx, idx[1:]):
        for i in range(a + 1, b):
            out[i] = ele[a] + (ele[b] - ele[a]) * (i - a) / (b - a)
    return out


def moving_average(v, half):
    n, out, s = len(v), [], [0.0]
    for x in v:
        s.append(s[-1] + x)
    for i in range(n):
        lo, hi = max(0, i - half), min(n, i + half + 1)
        out.append((s[hi] - s[lo]) / (hi - lo))
    return out


def _profile(pts):
    """Smoothed elevation on the 20 m grid and the slope over 100 m, or (None, None) without elevation."""
    r = resample(pts)
    z = fill([p[2] for p in r])
    if z is None:
        return r, None, None
    z = np.array(moving_average(z, HALF))
    n = len(z)
    idx = np.arange(n)
    lo, hi = np.maximum(0, idx - 2), np.minimum(n - 1, idx + 3)
    slope = (z[hi] - z[lo]) / (STEP * np.maximum(hi - lo, 1))
    return r, z, slope


def _climbs(z, threshold):
    """Climbs and descents (amplitudes, m) with a `threshold` m hysteresis."""
    up, down = [], []
    piv = cand = z[0]
    d = 0
    for e in z:
        if d == 0:
            if e - piv >= threshold:
                d, cand = 1, e
            elif piv - e >= threshold:
                d, cand = -1, e
        elif d == 1:
            if e > cand:
                cand = e
            elif cand - e >= threshold:
                up.append(cand - piv); piv, cand, d = cand, e, -1
        else:
            if e < cand:
                cand = e
            elif e - cand >= threshold:
                down.append(piv - cand); piv, cand, d = cand, e, 1
    if d == 1:
        up.append(cand - piv)
    elif d == -1:
        down.append(piv - cand)
    return up, down


def measure(pts) -> dict:
    """All course variables of a track [(lat, lon, ele)]. Keys are stable (see FEATURES.md)."""
    km = sum(haversine_km(a, b) for a, b in zip(pts, pts[1:]))
    no_ele = sum(p[2] is None for p in pts) / len(pts)
    r, z, p = _profile(pts)
    out = {"km": km, "part_no_elevation": no_ele, "n_points_20m": len(r)}
    if z is None or no_ele > 0.5:
        return out
    dp = dm = 0.0
    ref = z[0]
    for e in z:
        if e - ref >= HYST:
            dp += e - ref; ref = e
        elif e - ref <= -HYST:
            dm += ref - e; ref = e
    n = len(z)
    out.update(dplus=dp, dminus=dm, alt_min=float(z.min()), alt_max=float(z.max()), alt_mean=float(z.mean()),
               part_2000=float(np.mean(z >= 2000)), part_slope20=float(np.mean(np.abs(p) > 0.20)),
               part_slope30=float(np.mean(np.abs(p) > 0.30)), part_up20=float(np.mean(p > 0.20)),
               part_down20=float(np.mean(p < -0.20)), slope_max=float(np.abs(p).max()),
               km_flat_equiv=sum(grade_factor(x) for x in p) * STEP / 1000, km_effort=km + dp / 100)
    out["dplus_per_km"] = dp / km
    out["dminus_per_km"] = dm / km
    b = [0] + SLOPE_BINS + [9]
    for lo_, hi_ in zip(b, b[1:]):
        out[f"part_up{int(lo_ * 100)}"] = float(np.mean((p > lo_) & (p <= hi_)))
        out[f"part_down{int(lo_ * 100)}"] = float(np.mean((-p > lo_) & (-p <= hi_)))
    out["part_flat5"] = float(np.mean(np.abs(p) <= 0.05))
    cost = minetti(p)
    out["km_minetti"] = float(cost.sum() / 3.6 * STEP / 1000)
    out["ratio_minetti"] = out["km_minetti"] / km
    out["ratio_effort"] = out["km_effort"] / km
    out["km_effort2"] = km + dp / 100 + dm / 400
    w = cost / cost.sum()                                   # time spent is roughly proportional to cost
    out["alt_effort"] = float((w * z).sum())
    out["hypoxia"] = float((w * np.maximum(0, z - 1000)).sum() / 1000)
    out["part_1500"] = float(np.mean(z >= 1500))
    out["part_2500"] = float(np.mean(z >= 2500))
    up, down = _climbs(list(z), 30.0)
    out["climbs30_per_10km"] = len(up) / km * 10
    big = [x for x in up if x >= 100]
    out["climbs100"] = len(big)
    out["climbs300"] = sum(x >= 300 for x in up)
    out["climb_max"] = max(up) if up else 0.0
    out["descent_max"] = max(down) if down else 0.0
    out["climb100_mean"] = float(np.mean(big)) if big else 0.0
    dz = np.diff(z)
    cu = np.concatenate([[0], np.cumsum(np.maximum(dz, 0))])
    cd = np.concatenate([[0], np.cumsum(np.maximum(-dz, 0))])
    w1 = int(1000 / STEP)
    if n > w1:
        out["dplus_1km_max"] = float((cu[w1:] - cu[:-w1]).max())
        out["dminus_1km_max"] = float((cd[w1:] - cd[:-w1]).max())
    out["part_dplus_second_half"] = float((cu[-1] - cu[n // 2]) / max(cu[-1], 1))
    out["alt_std"] = float(z.std())
    out["loop_gap_km"] = haversine_km(pts[0], pts[-1])
    out.update(fatigue(z, p))
    out.update(shape(r))
    return out


def fatigue(z, p) -> dict:
    """Where the descents sit in the race (Millet 2011, Giandolini 2016): share of D- in the last third, share of
    steep descent (< -15 %) after half the Minetti cost, mean share of cost already spent along the D-."""
    n = len(z)
    idx = np.arange(n)
    cost = minetti(p)
    spent = np.cumsum(cost) / cost.sum()
    dn = np.maximum(-np.diff(z, prepend=z[0]), 0)
    return {"f_dminus_last_third": float(dn[idx >= 2 * n // 3].sum() / max(dn.sum(), 1)),
            "f_steep_descent_late": float(np.mean((p < -0.15) & (spent > 0.5))),
            "f_cost_spent_on_descent": float((dn * spent).sum() / max(dn.sum(), 1))}


def shape(r) -> dict:
    """Track shape on the 20 m grid: sinuosity over 200 m, switchbacks, straight parts, sharp turns."""
    if len(r) < 12:
        return {}
    la = np.array([q[0] for q in r]); lo = np.array([q[1] for q in r])
    y = np.radians(la) * 6371000.0
    x = np.radians(lo) * 6371000.0 * np.cos(np.radians(la.mean()))
    w = 10                                                  # 10 steps = 200 m
    chord = np.hypot(x[w:] - x[:-w], y[w:] - y[:-w]) / (w * STEP)
    h1 = np.arctan2(y[5:-5] - y[:-10], x[5:-5] - x[:-10])
    h2 = np.arctan2(y[10:] - y[5:-5], x[10:] - x[5:-5])
    dh = np.degrees(np.abs((h2 - h1 + np.pi) % (2 * np.pi) - np.pi))
    return {"sinuosity": float(1 / max(chord.mean(), 1e-3)), "part_switchbacks": float(np.mean(chord < 0.5)),
            "part_straight": float(np.mean(chord > 0.95)), "part_turn60": float(np.mean(dh > 60))}


def thin(pts, min_m=10.0):
    """Keep a point every `min_m` metres at least (first and last kept). For lighter example files."""
    out = [pts[0]]
    for p in pts[1:-1]:
        if haversine_km(out[-1], p) * 1000 >= min_m:
            out.append(p)
    out.append(pts[-1])
    return out


def sun_elevation(lat, lon, t_utc) -> float:
    """Sun elevation in degrees (simplified NOAA formula)."""
    from datetime import datetime, timezone
    d = (t_utc - datetime(2000, 1, 1, 12, tzinfo=timezone.utc)).total_seconds() / 86400
    g = math.radians((357.529 + 0.98560028 * d) % 360)
    q = (280.459 + 0.98564736 * d) % 360
    L = math.radians((q + 1.915 * math.sin(g) + 0.020 * math.sin(2 * g)) % 360)
    e = math.radians(23.439 - 0.00000036 * d)
    ra = math.atan2(math.cos(e) * math.sin(L), math.cos(L))
    dec = math.asin(math.sin(e) * math.sin(L))
    gmst = (18.697374558 + 24.06570982441908 * d) % 24
    ha = math.radians(gmst * 15 + lon) - ra
    phi = math.radians(lat)
    return math.degrees(math.asin(math.sin(phi) * math.sin(dec) + math.cos(phi) * math.cos(dec) * math.cos(ha)))


def night_share(lat, lon, start_utc, duration_s) -> float:
    """Share of [start, start + duration] below civil twilight (sun under -6 degrees), 10-minute steps."""
    from datetime import timedelta
    n = max(1, int(duration_s // 600))
    step = duration_s / n
    return sum(sun_elevation(lat, lon, start_utc + timedelta(seconds=(i + .5) * step)) < -6 for i in range(n)) / n
