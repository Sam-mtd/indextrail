"""indextrail command line.

  indextrail k run.gpx [--date 2026-07-18 --start 09:30] [--time 3:23:25] [--weather] [--terrain] [--json]
  indextrail examples [--json]          the four sample races, offline
  indextrail score --k 74.5 --km 27.8 --time 3:23:25
"""
from __future__ import annotations

import argparse
import csv
import json
from pathlib import Path

from . import features
from .k import Reference, k_from_score, parse_duration, score, speed_kmh

SITE = "https://indextrail.pages.dev"
EXAMPLES = Path(__file__).resolve().parent.parent / "examples"


def run_k(path, date=None, start=None, tz="Europe/Paris", time=None, weather=False, terrain=False, cache=None,
          model=None) -> dict:
    model = model or Reference()
    dur = parse_duration(time) if time else None
    f = features.build(path, date, start, tz, dur, weather, terrain, cache)
    k = model.predict(f)
    lo, hi = model.interval(k)
    out = {"model": model.name, "k": round(k, 1), "k_low": round(lo, 1), "k_high": round(hi, 1),
           "km": round(f["km"], 2), "dplus": round(f.get("dplus", 0)), "km_effort": round(f.get("km_effort", 0), 1)}
    for key in ("date", "start_local", "night", "h_t_max", "h_rain_mm", "osm_part_trail", "osm_part_paved"):
        if f.get(key) is not None:
            out[key] = round(f[key], 2) if isinstance(f[key], float) else f[key]
    if f.get("duration_s"):
        v = speed_kmh(f["km"], f["duration_s"])
        out.update(speed_kmh=round(v, 3), score=round(score(k, f["km"], f["duration_s"])),
                   score_low=round(lo * v), score_high=round(hi * v))
    out["features"] = f
    return out


def examples(model=None) -> list[dict]:
    rows = []
    for r in csv.DictReader(open(EXAMPLES / "races.csv", encoding="utf-8")):
        res = run_k(EXAMPLES / "gpx" / r["file"], r["date"], r["start_local"], r["tz"], r["time"], model=model)
        sec = parse_duration(r["time"])
        k_runner = k_from_score(float(r["official_score"]), float(r["official_km"]), sec)
        rows.append({"race": r["race"], "date": r["date"], "km_gpx": res["km"], "dplus_gpx": res["dplus"],
                     "time": r["time"], "official_score": int(r["official_score"]), "k_official": round(k_runner, 1),
                     "k_reference": res["k"], "k_low": res["k_low"], "k_high": res["k_high"],
                     "score_reference": round(res["k"] * float(r["official_km"]) / (sec / 3600))})
    return rows


def main(argv=None):
    ap = argparse.ArgumentParser(prog="indextrail", description=f"GPX -> difficulty k. Full model: {SITE}")
    sub = ap.add_subparsers(dest="cmd", required=True)
    a = sub.add_parser("k", help="difficulty k (and score with a time) of a GPX file")
    a.add_argument("gpx"); a.add_argument("--date"); a.add_argument("--start"); a.add_argument("--time")
    a.add_argument("--tz", default="Europe/Paris")
    a.add_argument("--weather", action="store_true", help="fetch the weather (Open-Meteo, network)")
    a.add_argument("--terrain", action="store_true", help="fetch the terrain (OpenStreetMap Overpass, network)")
    a.add_argument("--cache", help="cache directory for terrain"); a.add_argument("--json", action="store_true")
    e = sub.add_parser("examples", help="the four sample races, offline"); e.add_argument("--json", action="store_true")
    s = sub.add_parser("score", help="score = k x speed")
    s.add_argument("--k", type=float, required=True); s.add_argument("--km", type=float, required=True)
    s.add_argument("--time", required=True)
    x = ap.parse_args(argv)

    if x.cmd == "score":
        sec = parse_duration(x.time)
        print(f"speed {speed_kmh(x.km, sec):.3f} km/h -> score {score(x.k, x.km, sec):.0f}")
        return
    if x.cmd == "examples":
        rows = examples()
        if x.json:
            print(json.dumps(rows, ensure_ascii=False, indent=1))
            return
        print(f"{'race':34s} {'km':>6s} {'D+':>5s} {'time':>9s} {'score':>5s} {'k off.':>6s} {'k ref':>6s} "
              f"{'80 %':>11s} {'score ref':>9s}")
        for r in rows:
            print(f"{r['race']:34s} {r['km_gpx']:6.1f} {r['dplus_gpx']:5d} {r['time']:>9s} {r['official_score']:5d} "
                  f"{r['k_official']:6.1f} {r['k_reference']:6.1f} {r['k_low']:5.1f}-{r['k_high']:<5.1f} "
                  f"{r['score_reference']:9d}")
        print(f"\nk ref = open reference formula (distance and climbing only). Full model: {SITE}")
        return
    res = run_k(x.gpx, x.date, x.start, x.tz, x.time, x.weather, x.terrain, x.cache)
    if x.json:
        print(json.dumps(res, ensure_ascii=False, default=str))
        return
    print(f"k {res['k']} (80 %: {res['k_low']} to {res['k_high']}), {res['model']}")
    print(f"course: {res['km']} km, {res['dplus']} m D+, {res['km_effort']} km effort")
    if "night" in res:
        print(f"day: {res.get('date')} {res.get('start_local')}, night share {res['night']:.0%}"
              + (f", max {res['h_t_max']} C" if "h_t_max" in res else ""))
    if "score" in res:
        print(f"speed {res['speed_kmh']} km/h -> score {res['score']} ({res['score_low']} to {res['score_high']})")
    print(f"The reference formula ignores weather and terrain. Full model: {SITE}")


if __name__ == "__main__":
    main()
