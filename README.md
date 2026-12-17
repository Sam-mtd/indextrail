# IndexTrail

> **To rate a run, use the site: [indextrail.pages.dev](https://indextrail.pages.dev).** Drop a GPX, FIT or TCX
> file (or connect Strava / COROS) and get your score, the difficulty of the run and what made it hard. The model
> also answers AI assistants through its MCP endpoint, `https://indextrail.pages.dev/mcp` (tools
> `estimate_trail_index`, `analyze_run_file`, `simulate_conditions`, `explain_index`).
> This repository holds the open part: the method, the code that turns a track and a day into variables, the score
> formula, the site, and a small study. The trained model and its data are not here.

*Version française : [LISEZMOI.md](LISEZMOI.md). Provisional name.*

**A performance index for trail runs, in the style of the UTMB Index, for any run: race or training.**

```
score = k × speed (km/h, elapsed time)
k     = difficulty of the run: distance, climbing, slopes, terrain, weather, night, altitude
```

On a race, every finisher's published score is one rate `k` per edition times their speed. IndexTrail predicts that
`k` from the GPS track and the conditions of the day, so a run without an official result gets a score on the same
scale. The served model is off by about 3 points of k on race editions it has never seen (about 4 % of the score).

## What is here

| Path | What |
|---|---|
| `indextrail/` | Python package: GPX → course variables (distance, D+, slope bands, effort, climbs, fatigue position, shape), day variables (hourly weather from Open-Meteo, night share, date), terrain (OpenStreetMap), the score formula and an open reference formula for k |
| `examples/` | four races run by the author in 2026, their own data only: GPS tracks (positions and elevation, no time, no sensors), date, start, time, official score |
| `docs/METHOD.md` | the method and the errors measured, step by step |
| `docs/STUDY.md` | what a UTMB-style index actually measures (course, day, field, year-to-year noise) |
| `site/` | the site as served: static pages (`public/`), Cloudflare Pages Functions (`functions/`: calculation relay, MCP, Strava / COROS / Polar connectors), no keys |
| `site/API.md` | contract of the private calculation service the site calls (in French) |

## Try it

Python 3.10 or later, one dependency (numpy).

```sh
git clone https://github.com/Sam-mtd/indextrail && cd indextrail
python3 -m venv .venv && . .venv/bin/activate
pip install -e ".[test]"
python -m pytest -q                       # 16 tests, offline

indextrail examples                       # the four sample races, offline
indextrail k examples/gpx/oisans-court.gpx --date 2026-07-18 --start 09:30 --time 3:23:25
indextrail k examples/gpx/oisans-court.gpx --date 2026-07-18 --start 09:30 --weather --terrain --json
indextrail score --k 74.6 --km 27.82 --time 3:23:25      # -> 612
```

`indextrail examples` prints, for each race, the official k (the author's official score divided by their speed)
next to the k of the open reference formula:

```
race                                   km    D+      time score k off.  k ref        80 % score ref
Trail des Coursières, 104 km        104.8  3890  15:38:07   511   76.8   82.0  74.2-91.6        545
Oisans Trail Tour, Trail Court       27.1  1502   3:23:25   612   74.6   72.4  65.5-80.9        594
Trail EDF Val Cenis, Trail Vert      28.9  1531   3:32:20   604   73.7   71.9  65.0-80.3        589
Nice Côte d'Azur, 100K              112.3  5279  21:27:24   522   99.1   91.6  82.8-102.3       482
```

The reference formula (`ln k = 2.9635 + 1.3610 ln(km effort) − 1.1430 ln(km)`) sees distance and climbing only:
5.3 points of k of error on average. The served model, which also sees slopes, terrain, weather, night and
altitude, gives 78.5, 73.2, 73.6 and 99.3 on these four races (they were never in its training): 0.8 point of k,
6 points of score on average. Plug your own model with any object that has `predict(features) -> k`.

`--weather` calls Open-Meteo and `--terrain` calls the OpenStreetMap Overpass API: both are free and keyless, please
keep to their fair-use terms.

## The site

`site/public/` is plain HTML, CSS and JavaScript (no build step); `site/functions/` are Cloudflare Pages Functions.
To serve the pages locally: `python3 -m http.server -d site/public 8080`. The calculation itself needs the private
service (`JALON_API_URL` and `JALON_SECRET`); without it the pages load but no run can be analysed.

Settings, all as Pages project variables or secrets, never in the repository: `JALON_API_URL`, `JALON_SECRET`,
`JALON_STRAVA_URL`, `JALON_STRAVA_SECRET`, `SOURCES_CLE`, `STRAVA_CLIENT_ID`, `STRAVA_VERIFY_TOKEN`, `STRAVA_OUVERT`,
`COMPTES_ACTIF`, `COROS_CLIENT_ID`, `COROS_BASE_TEST`, `POLAR_CLIENT_ID`, `POLAR_CLIENT_SECRET`, `ADMIN_STRAVA_MDP`,
`SITE_URL`, `APERCU_PREPROD`. Set your own contact address in `legal.html` and `privacy.html`.

**Third-party logos.** Only the official "Compatible with Strava" lockups are included, as Strava's guidelines
allow. COROS, Polar, Garmin, Suunto, Claude and ChatGPT are written as plain text: their logos need a written
permission or a partner programme (see `docs/LOGOS.md`).

## What is not here, on purpose

- No collected data: no race results or scores, no timing data, no harvested tracks, no accounts.
- No collection scripts.
- No trained model (neither the gradient boosting nor the relational model) and no training set.
- No identifiers or keys. Strava appears only as the keyless connector code of the site.

## Names and trademarks

UTMB® and UTMB Index are trademarks of UTMB Group. IndexTrail is independent, not affiliated with UTMB Group or any
race organiser; "in the style of the UTMB Index" describes the scale, not a partnership.

## License

GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later), see [LICENSE](LICENSE). If you run a modified version as a public service, you must share its source.
