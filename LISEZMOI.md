# IndexTrail (français)

> **Pour noter une sortie, passe par le site : [indextrail.pages.dev](https://indextrail.pages.dev).** Dépose un
> fichier GPX, FIT ou TCX (ou connecte Strava / COROS) : tu obtiens ton score, la difficulté de la sortie et ce qui
> l'a rendue dure. Le modèle répond aussi aux assistants IA par son point MCP, `https://indextrail.pages.dev/mcp`
> (outils `estimate_trail_index`, `analyze_run_file`, `simulate_conditions`, `explain_index`).
> Ce dépôt contient la partie ouverte : la méthode, le code qui transforme un tracé et une journée en variables, la
> formule du score, le site et une courte étude. Le modèle entraîné et ses données n'y sont pas.

*English version: [README.md](README.md).*

**Un indice de performance pour le trail, façon UTMB Index, pour n'importe quelle sortie : course ou entraînement.**

```
score = k × vitesse (km/h, temps écoulé)
k     = difficulté de la sortie : distance, D+, pentes, terrain, météo, nuit, altitude
```

Sur une course, le score publié de chaque finisher est un taux `k` par édition multiplié par sa vitesse. IndexTrail
prédit ce `k` à partir du tracé GPS et des conditions du jour : une sortie sans résultat officiel a donc un score sur
la même échelle. Le modèle en service se trompe d'environ 3 points de k sur des éditions qu'il n'a jamais vues
(environ 4 % du score).

## Ce qu'il y a ici

| Chemin | Contenu |
|---|---|
| `indextrail/` | paquet Python : GPX → variables du parcours (distance, D+, tranches de pente, effort, montées, place de la fatigue, forme), du jour (météo horaire Open-Meteo, part de nuit, date), du terrain (OpenStreetMap), la formule du score et une formule de référence ouverte pour k |
| `examples/` | quatre courses de l'auteur en 2026, ses seules données : tracés GPS (positions et altitude, sans horaires ni capteurs), date, départ, temps, score officiel |
| `docs/METHODE.fr.md` | la méthode et les erreurs mesurées, étape par étape |
| `docs/ETUDE.fr.md` | ce que mesure vraiment un indice façon UTMB Index (parcours, jour, peloton, bruit d'une année à l'autre) |
| `site/` | le site tel qu'il est servi : pages statiques (`public/`), Functions Cloudflare Pages (`functions/` : relais du calcul, MCP, connecteurs Strava / COROS / Polar), sans clés |
| `site/API.md` | contrat du service de calcul privé appelé par le site |

## Essayer

Python 3.10 ou plus, une dépendance (numpy).

```sh
git clone https://github.com/Sam-mtd/indextrail && cd indextrail
python3 -m venv .venv && . .venv/bin/activate
pip install -e ".[test]"
python -m pytest -q                       # 16 tests, sans réseau

indextrail examples                       # les quatre courses d'exemple, sans réseau
indextrail k examples/gpx/oisans-court.gpx --date 2026-07-18 --start 09:30 --time 3:23:25
indextrail k examples/gpx/oisans-court.gpx --date 2026-07-18 --start 09:30 --weather --terrain --json
indextrail score --k 74.6 --km 27.82 --time 3:23:25      # -> 612
```

`indextrail examples` affiche, pour chaque course, le k officiel (score officiel de l'auteur divisé par sa vitesse)
à côté du k de la formule de référence ouverte : 82,0 ; 72,4 ; 71,9 ; 91,6 pour 76,8 ; 74,6 ; 73,7 ; 99,1.

La formule de référence (`ln k = 2,9635 + 1,3610 ln(km effort) − 1,1430 ln(km)`) ne voit que la distance et le D+ :
5,3 points de k d'erreur en moyenne. Le modèle en service, qui voit aussi les pentes, le terrain, la météo, la nuit
et l'altitude, donne 78,5 ; 73,2 ; 73,6 et 99,3 sur ces quatre courses (jamais dans son entraînement) : 0,8 point
de k, 6 points de score en moyenne. Un autre modèle se branche avec tout objet qui a `predict(variables) -> k`.

`--weather` appelle Open-Meteo et `--terrain` l'API Overpass d'OpenStreetMap : gratuites et sans clé, merci de
respecter leurs conditions d'usage.

## Le site

`site/public/` est du HTML, CSS et JavaScript simples (sans étape de construction) ; `site/functions/` sont des
Functions Cloudflare Pages. Pour voir les pages en local : `python3 -m http.server -d site/public 8080`. Le calcul
demande le service privé (`JALON_API_URL` et `JALON_SECRET`) : sans lui, les pages s'affichent mais aucune sortie ne
peut être analysée.

Réglages, tous en variables ou secrets du projet Pages, jamais dans le dépôt : voir la liste dans le
[README anglais](README.md#the-site). Mettre sa propre adresse de contact dans `legal.html` et `privacy.html`.

**Logos de tiers.** Seuls les logos officiels « Compatible with Strava » sont inclus, comme les règles de Strava le
permettent. COROS, Polar, Garmin, Suunto, Claude et ChatGPT sont écrits en texte : leurs logos demandent un accord
écrit ou un programme partenaire (voir `docs/LOGOS.md`).

## Ce qui n'est pas ici, exprès

- Aucune donnée récoltée : ni résultats ou scores de courses, ni temps de passage, ni tracés récoltés, ni comptes.
- Aucun script de récolte.
- Aucun modèle entraîné (ni le boosting ni le modèle relationnel), ni jeu d'entraînement.
- Aucun identifiant ni clé. Strava n'apparaît que comme code du connecteur du site, sans clés.

## Noms et marques

UTMB® et UTMB Index sont des marques d'UTMB Group. IndexTrail est indépendant, sans lien avec UTMB Group ni avec un
organisateur ; « façon UTMB Index » décrit l'échelle, pas un partenariat.

## Licence

GNU Affero General Public License v3.0 ou ultérieure (AGPL-3.0-or-later), voir [LICENSE](LICENSE). Si vous faites tourner une version modifiée en service public, vous devez en partager le code.
