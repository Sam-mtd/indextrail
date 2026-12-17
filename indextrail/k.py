"""Difficulty k and the score formula.

score = k x speed, speed in km/h over the elapsed time (stops included). The same rule as the UTMB Index race score:
each edition of a race has one rate k, and every finisher's score is that rate times their speed.

k comes from a model. The served model (gradient boosting plus a relational model, trained on about 10,000 race
editions, error about 3 points of k) runs on https://indextrail.pages.dev and is not part of this repository. What
ships here is the open REFERENCE formula, three numbers, distance and climbing only:

    ln k = a + b ln(km effort) + c ln(km)        km effort = km + D+/100

It was fitted once on the same race editions. Its error is larger (about 5.3 points of k, see docs/METHOD.md), and it
ignores weather, night, altitude and terrain: use it to understand the method and to test the pipeline, not to
rate a run. Any object with `predict(features: dict) -> float` can replace it.
"""
from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass(frozen=True)
class Reference:
    """Open reference formula. a, b, c fitted by least squares on ln k (10,250 race editions, 2021-2026)."""
    a: float = 2.9635
    b: float = 1.3610
    c: float = -1.1430
    low: float = 0.904        # 80 % of editions have their real k between low x k and high x k
    high: float = 1.117
    name: str = "reference-2var"

    def predict(self, f: dict) -> float:
        km, ke = f.get("km"), f.get("km_effort")
        if not km or not ke:
            raise ValueError("km and km_effort are needed (a track with elevation)")
        return math.exp(self.a + self.b * math.log(ke) + self.c * math.log(km))

    def interval(self, k: float) -> tuple[float, float]:
        return k * self.low, k * self.high


def parse_duration(text: str) -> float:
    """'3:23:25', '15:38', '21h27' -> seconds."""
    t = text.strip().lower().replace("h", ":").replace("'", ":").rstrip(":")
    parts = [float(x) for x in t.split(":") if x != ""]
    if len(parts) == 2:
        parts = parts + [0.0]          # h:mm
    return sum(x * 60 ** i for i, x in enumerate(reversed(parts)))


def speed_kmh(km: float, seconds: float) -> float:
    return km / (seconds / 3600)


def score(k: float, km: float, seconds: float) -> float:
    """score = k x speed (km/h, elapsed time)."""
    return k * speed_kmh(km, seconds)


def k_from_score(score_value: float, km: float, seconds: float) -> float:
    """The k of an edition, read back from one finisher's score, distance and time."""
    return score_value / speed_kmh(km, seconds)


def demand(k: float, median_k_same_distance: float) -> float:
    """Demand = 100 x k / median k of races of the same distance (100 = a typical trail of that length)."""
    return 100 * k / median_k_same_distance
