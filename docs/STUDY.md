# What a UTMB-style Index actually measures

*Version française : [ETUDE.fr.md](ETUDE.fr.md). Short study, aggregated results only. The UTMB® Index is a
trademark of UTMB Group; IndexTrail is not affiliated with it.*

## 1. The score is a rate times a speed

On a race, the published score of every finisher equals one rate `k` per edition times their average speed
(Uphill Notes, 2026; checked again here on 9 editions, within 1 point). Nothing else about the runner enters the
race score: two runners with the same time on the same edition get the same score.

So asking "what does the index measure" is asking **what sets k**.

## 2. Most of k is the course

A formula with two numbers from the GPS track, distance and km effort (km + D+/100), already places k within
5.3 points on average (about 7 %) across 10,250 editions. Adding the rest of what can be measured without the race,
slope distribution, altitude, terrain, weather, night, date, brings it to 3.2 points.

Put differently: of the spread of k between editions, the course explains the large majority. Uphill Notes reached
the same order of magnitude on 6 races ("roughly four fifths" from distance and slope).

## 3. The rest is the day, and the field

What is left after the course splits between conditions and noise:

- **Heat** raises k. On a 29 km / 1,660 m race run in 3 h 33, the served model moves k from 71.4 (0 to 10 °C)
  to 72.9 (20 °C), 74.1 (25 °C), 75.3 (30 °C) and 77.1 (35 °C): at 35 °C the same time is worth about 25 points
  more than at 25 °C.
- **Rain** barely moves it on that race (74.2 dry, 74.6 with 10 mm, 75.1 with 30 mm). Snow during the race does:
  on one race we followed closely, the field was about 10 % slower in the snowy section.
- **Dry cold** shows no visible effect.
- **Night, altitude and technical terrain** enter the model and raise k where they apply; their size varies a lot
  from one course to another, so no single figure is given here.

And part of k follows **the field, not the course**. On one night race followed over five editions (2021-2025,
almost the same course), k went down as the field got faster (correlation −0.91 over the five editions), so that
the median score barely moved. A runner who repeats their time of the year before can get fewer points because the
others ran faster. Five points are only five points: this needs checking on many recurring races, but it is
consistent with k being calibrated on the finishers of the day.

## 4. Year-to-year noise sets a floor

The same race, on a close course, does not give the same k every year. The mean gap between one edition's k and
the median of its other years is 2.4 points at 20 km, 2.4 at 50 km, 3.1 at 100 km and 3.9 at 100 miles. A model
that predicts before the race cannot do much better than this noise: the served model is at 2.95, 3.15, 3.72 and
4.28. The long formats are where an index from a single race is least stable.

## 5. What it means for a runner

- The index of a race measures your speed corrected for the course, **and** for the day, **and** a little for the
  field. It is a fair comparison between races on average, less so on any one edition.
- A score from a hot, snowy or night race is worth more points for the same time: the index is meant to absorb
  that, and the measures above say it mostly does.
- The same model can rate a training run from its GPX and the weather. Training runs are not races: they come out
  lower, which is expected.

## Data and method

Race editions 2021-2026 (Index 2.0 scale), k read back from official results, weather from Open-Meteo, terrain from
OpenStreetMap, elevation from IGN RGE ALTI and Copernicus. Validation by race-grouped folds; details and errors in
[METHOD.md](METHOD.md). The base itself is not published: only aggregated results are.

Sources: Uphill Notes, "Is the UTMB Index score fair?" and "UTMB just exposed how your Index is really built"
(2026); UTMB, "Index evolution" (April 2026); Minetti et al. (2002) for the energy cost of slopes; Millet (2011),
Giandolini (2016) for descent fatigue.
