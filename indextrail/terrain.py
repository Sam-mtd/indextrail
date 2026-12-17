"""Terrain from OpenStreetMap along the track (Overpass API, no key).

The track is resampled every 20 m; each point takes the tags of the nearest way within 15 m, and is flagged when it
falls inside a scree / bare rock area. Variables: shares of trail, track, road, paved, single track, SAC scale,
natural surface, gravel, bad smoothness, steps, MTB scale, rock, off-network, poor visibility.

Be polite with Overpass: one request at a time, a pause between requests, stop on 403. A cache directory avoids
asking twice for the same track. Data (c) OpenStreetMap contributors, ODbL.
"""
from __future__ import annotations

import hashlib
import json
import math
import random
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np

from .track import resample

SERVERS = ["https://overpass.openstreetmap.fr/api/interpreter", "https://overpass-api.de/api/interpreter"]
USER_AGENT = "indextrail (open source; https://indextrail.pages.dev)"
PAUSE = (3.0, 6.0)
BATCH, BATCH_MIN = 80, 10           # 1 km boxes per request; a refused batch is split in two
BOX_POINTS = 50                     # one box per km of track (50 points of 20 m)
MARGIN_DEG = 0.0002                 # about 20 m around each box (matching at 15 m)
KEEP = ("highway", "sac_scale", "surface", "trail_visibility", "smoothness", "tracktype", "width", "mtb:scale",
        "footway", "informal")
ROCK_NATURAL = "^(scree|bare_rock|shingle)$"

TRAIL = {"path", "footway", "bridleway", "steps", "via_ferrata"}
TRACK = {"track"}
PAVED = {"asphalt", "concrete", "paving_stones", "sett", "paved", "concrete:plates", "concrete:lanes", "metal", "wood",
         "chipseal"}
ROCK = {"rock", "stone", "scree", "pebblestone", "rocks"}
NATURAL = {"ground", "dirt", "earth", "grass", "mud", "sand", "unpaved", "rock", "stone", "scree", "pebblestone",
           "rocks", "roots", "woodchips", "grass_paver"}
GRAVEL = {"gravel", "fine_gravel", "compacted", "pebblestone"}
BAD = {"bad", "very_bad", "horrible", "very_horrible", "impassable"}
POOR_VISIBILITY = {"intermediate", "bad", "horrible", "no"}
SAC = {"hiking": 1, "mountain_hiking": 2, "demanding_mountain_hiking": 3, "alpine_hiking": 4,
       "demanding_alpine_hiking": 5, "difficult_alpine_hiking": 6}


class Stop(Exception):
    """403: do not call this server again."""


def _proj(lat0):
    kx = 111320 * math.cos(math.radians(lat0))
    return lambda la, lo: (lo * kx, la * 110540)


def _post(url, query):
    data = ("data=" + urllib.parse.quote(query)).encode()
    req = urllib.request.Request(url, data=data, headers={"User-Agent": USER_AGENT,
                                                         "Content-Type": "application/x-www-form-urlencoded"})
    for attempt in (1, 2):
        try:
            with urllib.request.urlopen(req, timeout=200) as r:
                d = json.loads(r.read())
            remark = (d.get("remark") or "").lower()
            if "error" in remark or "timed out" in remark:
                raise RuntimeError(remark[:120])
            return d
        except urllib.error.HTTPError as e:
            if e.code == 403:
                raise Stop(f"403 {url}")
            if e.code == 429 and attempt == 1:
                time.sleep(60)
                continue
            raise RuntimeError(f"HTTP {e.code}")


def _boxes(r):
    out = []
    for i in range(0, len(r), BOX_POINTS):
        m = r[i:i + BOX_POINTS + 1]
        la = [p[0] for p in m]; lo = [p[1] for p in m]
        out.append((min(la) - MARGIN_DEG, min(lo) - MARGIN_DEG, max(la) + MARGIN_DEG, max(lo) + MARGIN_DEG))
    return out


def _match(part, ways, tags, t0, n):
    """Tags of the nearest way (< 15 m) for points part[:n] (50 m grid)."""
    P = _proj(part[0][0])
    grid = {}
    for w in ways:
        g = w.get("geometry") or []
        for a, b in zip(g, g[1:]):
            if not a or not b:
                continue
            xa, ya = P(a["lat"], a["lon"]); xb, yb = P(b["lat"], b["lon"])
            for gx in range(int(min(xa, xb) // 50) - 1, int(max(xa, xb) // 50) + 2):
                for gy in range(int(min(ya, yb) // 50) - 1, int(max(ya, yb) // 50) + 2):
                    grid.setdefault((gx, gy), []).append((xa, ya, xb, yb, w.get("tags") or {}))
    for k, p in enumerate(part[:n]):
        x, y = P(p[0], p[1])
        best, bd = None, 15.0
        for (xa, ya, xb, yb, tg) in grid.get((int(x // 50), int(y // 50)), []):
            dx, dy = xb - xa, yb - ya
            L = dx * dx + dy * dy
            u = 0 if L == 0 else max(0, min(1, ((x - xa) * dx + (y - ya) * dy) / L))
            dd = math.hypot(x - xa - u * dx, y - ya - u * dy)
            if dd < bd:
                best, bd = tg, dd
        tags[t0 + k] = best


def _inside(x, y, poly):
    px = np.array([p[0] for p in poly]); py = np.array([p[1] for p in poly])
    inside = np.zeros(len(x), bool)
    for i in range(len(px) - 1):
        xa, ya, xb, yb = px[i], py[i], px[i + 1], py[i + 1]
        if ya == yb:
            continue
        inside ^= ((ya > y) != (yb > y)) & (x < (xb - xa) * (y - ya) / (yb - ya) + xa)
    return inside


def fetch(r, url, pause):
    """Raw terrain of a resampled track: unique tag sets, an index per point, and the rock points."""
    tags = [None] * len(r)
    rock = np.zeros(len(r), bool)
    boxes = _boxes(r)
    stack = [(b0, min(len(boxes), b0 + BATCH)) for b0 in range(0, len(boxes), BATCH)][::-1]
    while stack:
        i0, i1 = stack.pop()
        body = "".join(f'way["highway"]({s:.5f},{w:.5f},{n:.5f},{e:.5f});'
                       f'way["natural"~"{ROCK_NATURAL}"]({s:.5f},{w:.5f},{n:.5f},{e:.5f});'
                       for s, w, n, e in boxes[i0:i1])
        try:
            pause()
            d = _post(url, f"[out:json][timeout:150];({body});out tags geom;")
        except Stop:
            raise
        except Exception:
            if i1 - i0 > BATCH_MIN:
                m = (i0 + i1) // 2
                stack += [(m, i1), (i0, m)]
                continue
            raise
        el = d.get("elements") or []
        p0 = i0 * BOX_POINTS
        n = min(len(r), i1 * BOX_POINTS) - p0
        _match(r[p0:p0 + n + 1], [w for w in el if (w.get("tags") or {}).get("highway")], tags, p0, n)
        P = _proj(r[p0][0])
        xy = np.array([P(p[0], p[1]) for p in r[p0:p0 + n]])
        for w in el:
            if (w.get("tags") or {}).get("natural") is None:
                continue
            g = [x for x in (w.get("geometry") or []) if x]
            if len(g) < 4 or (g[0]["lat"], g[0]["lon"]) != (g[-1]["lat"], g[-1]["lon"]):
                continue
            poly = [P(a["lat"], a["lon"]) for a in g]
            xs = [p[0] for p in poly]; ys = [p[1] for p in poly]
            sel = np.where((xy[:, 0] >= min(xs)) & (xy[:, 0] <= max(xs)) & (xy[:, 1] >= min(ys)) &
                           (xy[:, 1] <= max(ys)))[0]
            if len(sel):
                rock[p0 + sel] |= _inside(xy[sel, 0], xy[sel, 1], poly)
    unique, idx = {}, []
    for t in tags:
        if t is None:
            idx.append(-1)
            continue
        key = json.dumps({a: t[a] for a in KEEP if a in t}, sort_keys=True)
        idx.append(unique.setdefault(key, len(unique)))
    return {"n": len(r), "tags": [json.loads(k) for k in unique], "i": idx, "rock": np.where(rock)[0].tolist()}


def _width(t):
    try:
        return float(str(t.get("width", "")).replace(",", ".").split()[0])
    except (ValueError, IndexError):
        return None


def variables(d) -> dict:
    tg = [None if i < 0 else d["tags"][i] for i in d["i"]]
    n = len(tg) or 1
    t = [x for x in tg if x]
    nt = len(t) or 1
    hw = [x.get("highway") for x in t]
    sac = lambda x: SAC.get(x.get("sac_scale"), 0)
    paved = lambda x: (x.get("surface") in PAVED) or (x.get("surface") is None and x.get("highway") not in TRAIL | TRACK)
    single = lambda x: (x.get("highway") in {"path", "footway", "bridleway"} and not paved(x) and
                        x.get("footway") not in {"sidewalk", "crossing"} and (_width(x) or 0) <= 2.0)
    mtb = lambda x: int(str(x.get("mtb:scale", "0"))[:1]) if str(x.get("mtb:scale", "0"))[:1].isdigit() else 0
    trails = [x for x in t if x.get("highway") in TRAIL]
    ns = len(trails) or 1
    rock = set(d.get("rock") or [])
    out = {"osm_part_tagged": len(t) / n,
           "osm_part_trail": sum(h in TRAIL for h in hw) / nt,
           "osm_part_track": sum(h in TRACK for h in hw) / nt,
           "osm_part_road": sum(h not in TRAIL | TRACK for h in hw) / nt,
           "osm_part_paved": sum(map(paved, t)) / nt,
           "osm_part_sac2": sum(sac(x) >= 2 for x in t) / nt,
           "osm_sac_max": max((sac(x) for x in t), default=0),
           "osm_part_rock_surface": sum(x.get("surface") in ROCK for x in t) / nt,
           "osm_part_poor_visibility": sum(x.get("trail_visibility") in POOR_VISIBILITY for x in t) / nt,
           "osm_part_single": sum(map(single, t)) / nt,
           "osm_part_sac3": sum(sac(x) >= 3 for x in t) / nt,
           "osm_sac_mean_trail": sum(sac(x) for x in trails) / ns,
           "osm_part_natural": sum(x.get("surface") in NATURAL for x in t) / nt,
           "osm_part_gravel": sum(x.get("surface") in GRAVEL for x in t) / nt,
           "osm_part_bad": sum((x.get("smoothness") in BAD) or (x.get("tracktype") in {"grade4", "grade5"})
                               for x in t) / nt,
           "osm_part_steps": sum(x.get("highway") == "steps" for x in t) / nt,
           "osm_part_mtb2": sum(mtb(x) >= 2 for x in t) / nt,
           "osm_part_scree": len(rock | {k for k, x in enumerate(tg) if x and x.get("surface") in ROCK}) / n,
           "osm_part_rock_area": len(rock) / n}
    out["osm_part_off_network"] = 1 - out["osm_part_tagged"]
    return out


def terrain(pts, cache_dir: str | Path | None = None) -> dict:
    """Track [(lat, lon, ele)] -> osm_* variables (network unless cached)."""
    r = resample(pts)
    key = hashlib.sha256(json.dumps([(round(p[0], 5), round(p[1], 5)) for p in r[::5]] + [len(r)]).encode())
    f = Path(cache_dir) / f"{key.hexdigest()[:24]}.json" if cache_dir else None
    if f and f.exists():
        return variables(json.loads(f.read_text()))
    last = [0.0]

    def pause():
        wait = random.uniform(*PAUSE) - (time.time() - last[0])
        if wait > 0:
            time.sleep(wait)
        last[0] = time.time()
    err = None
    for url in SERVERS:
        try:
            d = fetch(r, url, pause)
            break
        except Stop:
            raise
        except Exception as x:
            err = x
    else:
        raise RuntimeError(f"Overpass unavailable: {err}")
    if f:
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(json.dumps(d, separators=(",", ":")))
    return variables(d)
