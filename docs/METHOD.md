# Method and measured errors

*Version française : [METHODE.fr.md](METHODE.fr.md).*

## What is predicted

A trail race score in the style of the UTMB Index is a **rate times a speed**:

```
score = k × speed        speed in km/h over the elapsed time, stops included
```

Every edition of a race has one rate `k`; each finisher's score is that rate times their own average speed. This
was found and checked publicly by Uphill Notes (2026), and we checked it again: on 9 editions, `k × speed` gives the
published score within 1 point. On the four sample races of this repository, the author's own official score
divided by their own speed gives back the edition's k within 0.05 point.

So the whole problem is to predict **k, the difficulty of the run**, from what can be measured without the race:
the GPS track and the conditions of the day. Then anyone's run, race or training, gets a score on the same scale.

## Inputs (all computed by this package)

| Family | Variables | Source |
|---|---|---|
| Course | distance, D+, D−, km effort (km + D+/100), time share in 5 slope bands up and down, steep parts, Minetti energy cost, climbs of 30/100/300 m, biggest climb and descent, D+ on the steepest km, altitude weighted by effort, share above 1,500 / 2,000 / 2,500 m, loop or point-to-point, track shape | the GPX, resampled every 20 m, elevation smoothed over 100 m, 1 m hysteresis |
| Fatigue position | share of D− in the last third, steep descents after half of the effort | the GPX |
| Day | hourly temperature, feels-like, heat and cold load, rain, snow, snow on the ground, wind, gusts, humidity, sun, at 6 points along the track, over the run's window; rain and snow of the 48 h before | Open-Meteo (archive or forecast) |
| Night | share of the run under civil twilight | sun position |
| Terrain | shares of trail, single track, track, road, paved, SAC scale, natural surface, gravel, bad surface, steps, MTB scale, scree and rock, off network | OpenStreetMap (Overpass) |
| Date | continuous year, season | the date |

Nothing about the race itself enters: no name, no finishers, no k from other years, no level of the field. The served
model also replaces watch elevation with terrain elevation (IGN RGE ALTI in France, Copernicus GLO-30 elsewhere),
so a barometric watch and a phone give the same climbing.

## Validation

- Target: the k of about 10,000 race editions (2021-2026, 4,036 races; Index 2.0 scale), each read back from
  official results. That base is **not** published (see "What is not here").
- Out-of-fold only: 10 folds **grouped by race** (all editions of a race are in the same fold, so the model never
  sees another year of the race it predicts), 3 seeds, mean absolute error in points of k.
- Editions whose k is doubtful (stages, relays, changed courses, inconsistent reading) and editions over 200 km are
  left out of the measure, for every version alike.
- A fixed holdout: the four sample races, never used for training or for choosing a model.

## Measured errors

Served model (version of 2 December 2026, gradient boosting blended with a relational model, 10,250 editions):

| Measure | Value |
|---|---|
| Mean absolute error on k, out of fold | **3.18 points** (all editions: 3.23) |
| Same, in score points | 19.2 points, i.e. 4.2 % |
| By format (MAE k) | 20 km 2.95 · 50 km 3.15 · 100 km 3.72 · 100 miles 4.28 |
| 80 % interval | the real k falls between 0.94 × and 1.065 × the prediction |
| Four sample races (holdout) | MAE k 0.82; score gaps +11, −12, −1, +1 (mean absolute 6.2 points) |

How it got there (same validation each time, the base grew between lines):

| Step | Editions | MAE k |
|---|---|---|
| Linear model, 14 course variables | 733 | 4.50 |
| + richer slope bands, hourly weather, night, location, robust regression, physical base + boosting | 733 | 3.64 |
| + terrain elevation (IGN / Copernicus) and cleaned set (no stages, relays, teams) | 791 | 3.47 |
| + OpenStreetMap terrain and technicality | 934 | 3.27 |
| + date and fatigue position | 1,913 | 3.34 (old recipe on the same set: 3.38) |
| + heat acclimatisation, wet ground | 2,047 | 3.33 |
| Boosting blended with a relational model, larger base | 10,250 | **3.18** |

What did not help (measured and dropped): splines, weights by track quality, track sinuosity and switchbacks,
lower weights for k read from few runners, a fatigue-by-duration term, capping extreme formats, a specialist model
for long races (gain under the 0.03 threshold).

Why long races stay harder: the same race varies a lot from one year to the next. The mean gap between one
edition's k and the median of the other years of the same race is 2.4 (20 km), 2.4 (50 km), 3.1 (100 km) and
3.9 (100 miles) points: most of the remaining error is in the target, not in the model.

## The open reference formula (in this repository)

```
ln k = 2.9635 + 1.3610 ln(km effort) − 1.1430 ln(km)
```

Three numbers, fitted once by least squares on the same 10,250 editions. Mean absolute error 5.3 points of k
(20 km 4.7, 50 km 5.4, 100 km 6.0, 100 miles 7.2; 80 % interval 0.904 × to 1.117 ×). It sees distance and
climbing only. On the four sample races it gives 82.0, 72.4, 71.9, 91.6 for official k of 76.8, 74.6, 73.7, 99.1.
It is here to make the method concrete and testable; the served model is about 40 % more precise.

## Demand

Demand = 100 × k / median k of race editions of the same distance (± 15 % in km). 100 is a typical trail of that
length, 120 is 20 % harder. Under 85 runnable, 85-115 typical, 115-140 demanding, over 140 very demanding.
The medians table is served by the site (`site/public/assets/indice_k100.js`).

## Limits

- Trail only: 10 m of climbing per km or more. Built for 5 to 200 km.
- Training runs are not races: the same course run easy gives a lower k than in a race.
- No timestamps in the file: k only, no score. Weather service down: nothing is computed (never a guessed weather).
- Courses changed on race day (bad-weather routes) are the worst errors: the track used is not the one run.

## What is not here

The base of race editions and their k, the scripts that built it, and the trained models are not published.
They stay private; the model is used through the site and its API.
