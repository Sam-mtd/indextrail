"""IndexTrail: a GPX track and the day's conditions -> difficulty k; score = k x speed.

The served model lives at https://indextrail.pages.dev. This package holds the open part: course, weather and
terrain variables, the score formula, and an open reference formula for k.
"""
from .k import Reference, k_from_score, score, speed_kmh

__version__ = "0.1.0"
__all__ = ["Reference", "score", "speed_kmh", "k_from_score"]
