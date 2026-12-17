"""Read a GPX track: points (lat, lon, ele) and, when present, the first and last timestamps."""
from __future__ import annotations

import math
import os
import xml.etree.ElementTree as ET
from datetime import datetime


def haversine_km(a, b) -> float:
    r = 6371.0088
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def _parse_time(text: str | None):
    if not text:
        return None
    try:
        return datetime.fromisoformat(text.strip().replace("Z", "+00:00"))
    except ValueError:
        return None


def read(path: str | os.PathLike) -> list[tuple[float, float, float | None]]:
    """Track or route points of a GPX file. Raises ValueError under 20 points."""
    return read_with_times(path)[0]


def read_with_times(path: str | os.PathLike):
    """(points, first time, last time). Times are timezone-aware datetimes, or None."""
    root = ET.parse(path).getroot()
    pts, first, last = [], None, None
    for el in root.iter():
        tag = el.tag.split("}")[-1]
        if tag not in ("trkpt", "rtept"):
            continue
        ele = t = None
        for ch in el:
            name = ch.tag.split("}")[-1]
            if name == "ele" and ch.text:
                ele = float(ch.text)
            elif name == "time":
                t = _parse_time(ch.text)
        pts.append((float(el.get("lat")), float(el.get("lon")), ele))
        if t is not None:
            first = first or t
            last = t
    if len(pts) < 20:
        raise ValueError(f"GPX too short ({len(pts)} points)")
    return pts, first, last


def write(points, path, name="track"):
    """Write [(lat, lon, ele)] as a minimal GPX 1.1 file (no time, no sensor data)."""
    seg = "\n".join(f'<trkpt lat="{la:.6f}" lon="{lo:.6f}">' + (f"<ele>{e:.1f}</ele>" if e is not None else "")
                    + "</trkpt>" for la, lo, e in points)
    text = ('<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="indextrail" '
            'xmlns="http://www.topografix.com/GPX/1/1">\n'
            f"<trk><name>{name}</name><trkseg>\n{seg}\n</trkseg></trk></gpx>\n")
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)
