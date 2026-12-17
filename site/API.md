# Contrat du service de calcul (API privée derrière le site)

Le modèle ne sort jamais du serveur et n'est pas dans ce dépôt. Le site (Cloudflare Pages) appelle `/api/*` ;
la Function `functions/api/[[path]].js` relaie vers le service de calcul avec un secret partagé
(`JALON_API_URL`, `JALON_SECRET` : variables du projet Pages, jamais dans le dépôt). Les Functions MCP
(`functions/mcp.js`) et Strava (`functions/strava/`) appellent le même service de la même façon.

## Appel depuis une Function
```js
fetch(env.JALON_API_URL + "/calcul", {method: "POST", body, headers: {
  "content-type": "application/json",
  "x-jalon-secret": env.JALON_SECRET,
  "x-jalon-ip": request.headers.get("CF-Connecting-IP") || "",
  "x-jalon-canal": "site" /* ou "mcp", "strava" */ }})
```
Sans le bon secret : 404. Le canal choisit les quotas.

## Quotas et file (côté serveur)
| Canal | Par visiteur (IP hachée, sel du jour, en mémoire) | Global |
|---|---|---|
| site, strava : `/calcul` | 20 / heure | 500 / jour |
| site, strava : `/simuler` | 60 / heure | 3 000 / jour |
| mcp : `/calcul` et `/simuler` (un seul compteur) | aucun (IP partagées d'Anthropic) | 30 / minute, 500 / jour |

Un seul calcul à la fois. Au plus 20 en attente, au-delà `429 {"erreur":"file_pleine"}`. Attente max 90 s
puis `503`. Quota dépassé : `429 {"erreur":"quota_visiteur"|"quota_jour", "reessayer_dans_s": 60}`.
Seul un calcul réussi (200) est décompté : une entrée refusée (4xx), une file pleine ou une panne (5xx) rend
le calcul au visiteur et au compteur du jour.

Une seule voie de calcul (consigne le propriétaire 30/11) : le modèle en service avec toutes ses variables, récupérées
par la même chaîne Python que pour les courses. Si une source (relief IGN ou Copernicus, terrain OSM, météo
Open-Meteo, Kumo) ne répond pas après 3 essais, la réponse est `503 indisponible` : jamais de k calculé sans elle.

## POST /calcul
Entrée (JSON, 2 Mo max) :
```json
{
  "points": [[45.123456, 6.123456, 1520.4, 0], [45.1235, 6.1236, 1521.0, 4.0]],
  "depart_utc": "2026-07-18T07:30:00Z",
  "depart_local": null,
  "duree_s": 12205,
  "km_trace": 29.224,
  "type": "gpx",
  "ref": "strava-club",
  "nav": "a1b2c3d4e5f6"
}
```
- `points` : 2 à 5 000 points `[lat, lon, altitude|null, t|null]`, `t` = secondes depuis le premier point.
  Le client simplifie (pas régulier en distance) avant l'envoi.
- Départ : `depart_utc` (lu dans le fichier) OU `depart_local` (`"2026-07-18T09:30"`, heure locale du lieu de
  départ, demandée au coureur quand le fichier n'a pas d'horaires). Le fuseau est déduit du point de départ.
- `duree_s` : temps réalisé (écoulé, pauses comprises). Absent ou null : k sans index.
- `km_trace` (facultatif) : distance haversine du tracé complet avant simplification, au mètre. Retenue pour les
  bornes, la vitesse et l'index si `km des points <= km_trace <= 1,15 x km des points`, sinon ignorée (avertissement).
- `type` : `gpx` | `fit` | `tcx` | `portion` | `mcp` | `strava` (compteurs seulement).
- `ref`, `nav` : compteurs seulement (`?ref=` du lien, identifiant aléatoire du navigateur, 32 car. max).

Sortie 200 :
```json
{
  "ok": true,
  "k": 74.4, "marge_k": 2.9, "k_bas": 71.5, "k_haut": 77.3,
  "exigence": 108,
  "index": 641, "marge_index": 25, "vitesse_kmh": 8.62,
  "trace": {"km": 29.22, "km_simplifie": 29.02, "dplus": 1672, "dmoins": 1660, "km_effort": 45.9, "alt_min": 1380, "alt_max": 2580,
            "nuit": 0.0, "fuseau": "Europe/Paris", "depart_local": "2026-07-18T09:30"},
  "meteo": {"tmax_c": 23.8, "tmin_c": 9.1, "pluie_mm": 0.3, "vent_kmh": 11.0, "rafales_kmh": 30.2,
            "t_moy_c": 17.2, "humidite": 61},
  "passages_durs": [{"km_debut": 12.4, "km_fin": 12.9, "pente_pct": 18, "v_effort": 4.1,
                     "v_attendue": 6.0, "perte_pct": 32, "lat": 45.2, "lon": 6.8}],
  "altitudes": [1521, 1521, 1522],
  "contexte": "<jeton signé, à renvoyer tel quel à /simuler>",
  "avertissements": [],
  "version": "2026-11-30",
  "duree_calcul_s": 6.2
}
```
- `marge_k` : erreur moyenne du modèle à cette distance (MAE k 2,74 / 2,93 / 3,65 / 4,20 à 20 / 50 / 100 /
  161 km, interpolée en log km). `marge_index = marge_k x vitesse_kmh`. `index = k x vitesse_kmh`,
  `vitesse_kmh = trace.km / (duree_s / 3600)`.
- `exigence` (lot exigence_0912, remplace l'ancien `indice_k100`, qui n'est plus rendu) : entier en %, borne basse 0,
  pas de borne haute, ou null si k ou km manque. Exigence = 100 x k / k médian des éditions de la base de MÊME
  DISTANCE (jeu d'entraînement privé, fenêtre ± 15 % en km). 100 = trail typique de cette longueur, 79 = 21 % plus
  facile, 120 = 20 % plus dur. Table figée `modele/indice_k100_table.json` (jamais recalculée à l'appel) : grille fine
  de médianes, pas 0,01 en ln km de 12 à 170 km (médiane exacte ± 15 %, repli : 300 plus proches), km ramené dans
  [12, 170], interpolation linéaire de ln médiane en ln km ; floor(x + 0,5). D+, raideur, terrain, météo, nuit,
  altitude la font monter à travers k (le D+ n'entre pas dans le calcul). Sous 12 km : comparée aux courses de
  ~12 km. Calculée sur les valeurs rendues : `k` (au dixième), `trace.km`. Même calcul en JS
  (`functions/lib/indice_k100.js` et `public/assets/indice_k100.js`, générés par `outils/gen_indice_k100.py`, parité :
  `outils/parite_indice_k100.py`). Le relais `functions/api/[[path]].js` l'ajoute quand le service ne l'a pas mise
  (service d'avant la pose) et retire un éventuel `indice_k100`.
  Affichage : site « Demand 108% » (zones : < 85 runnable, 85 à 115 typical, 115 à 140 demanding, > 140 very
  demanding), MCP `demand_pct`, ligne Strava « IndexTrail 641, Demand 108% » (mots anglais du site, pas d'espace avant %).
- `trace.km` : distance retenue (`km_trace` accepté, sinon distance des points reçus). `trace.km_simplifie` :
  distance des points reçus, variable du modèle (`g_km`). `trace.km_effort` = `trace.km` + D+ / 100.
- `altitudes` : altitude MNT (IGN RGE ALTI en France, Copernicus GLO-30 ailleurs) de chaque point envoyé, même
  ordre. Le site s'en sert pour le profil et le D+ des portions (mêmes altitudes que le modèle).
- `contexte` : 2,5 Ko sur 30 km, 4,4 Ko sur 110 km (variables du tracé et météo heure par heure de la fenêtre de
  course, distance retenue, signés, valables 24 h). Le serveur ne garde rien : renvoyer le jeton tel quel.
- `passages_durs` : 5 au plus, seulement si les points ont des horaires (algorithme ci-dessous).
- Aucune autre donnée du modèle n'est rendue (ni base, ni contexte Kumo, ni k par édition, ni voisins).

Erreurs : `{"ok": false, "erreur": "<code>", "message": "<texte pour le coureur, en français>"}`
| HTTP | erreur | cas |
|---|---|---|
| 400 | `entree` | JSON illisible, points invalides, date absente |
| 413 | `trop_gros` | corps > 2 Mo ou > 5 000 points |
| 422 | `trop_court` / `trop_long` / `vitesse` | < 5 km ; > 200 km (hors entraînement) ; vitesse > 25 km/h |
| 429 | `quota_visiteur` / `quota_jour` / `file_pleine` | |
| 503 | `indisponible` | modèle, météo ou relief injoignables |

## POST /simuler
Entrée : `{"contexte": "<jeton de /calcul>", "duree_s": 12205, "scenario": {"tmax_c": 28, "pluie_mm": 10,
"vent_kmh": 25, "heure": "05:00", "date": "2026-08-20"}}`. Chaque clé du scénario est facultative (absente =
valeur du jour). La météo réglée remplace celle du jour ; l'heure et la date déplacent la fenêtre de course
(la nuit est recalculée), le profil météo suit le départ.

Sortie :
```json
{"ok": true,
 "jour": {"k": 74.4, "exigence": 108, "index": 641},
 "scenario": {"k": 77.0, "exigence": 112, "index": 663, "marge_k": 2.9, "marge_index": 25},
 "ideal": {"k": 70.1, "exigence": 102, "index": 604},
 "trace": {"km": 29.22, "dplus": 1672},
 "effets": [{"nom": "+5 °C", "dk": 1.1, "dindex": 9}, {"nom": "10 mm de pluie", "dk": 0.8, "dindex": 7},
            {"nom": "Départ de nuit (22 h)", "dk": 1.9, "dindex": 16}, {"nom": "Vent +20 km/h", "dk": 0.4, "dindex": 3}],
 "meteo_jour": {"tmax_c": 23.8, "pluie_mm": 0.3, "vent_kmh": 11.0, "heure": "09:30", "date": "2026-07-18"}}
```
Les effets se mesurent chacun seul, par rapport au jour. `index` est null sans `duree_s`.
`exigence` de `jour`, `scenario`, `ideal` : même définition que /calcul, avec la distance retenue du calcul (`trace`,
ajouté au lot k100_0812 pour que le relais et les pages refassent le même entier).
Modèle : celui du calcul (version portée par le jeton, rendue dans `version`), même si le modèle en service a
changé depuis. Version introuvable : `409 {"erreur": "modele", "message": "The model was updated since this analysis.
Run the analysis again."}`. Version mal formée dans le jeton : `400 entree`.

### Waterfall en points d'index
Demande à part, envoyée APRÈS l'affichage du résultat principal : `/calcul` ne l'attend jamais. Même route
`/simuler`, même jeton signé `contexte`, même quota (`/simuler`, 60 / heure), même relais `/api/simuler` (le corps
passe tel quel). Champ en plus : `"waterfall": 1`. `duree_s` est exigé pour les points.

Entrée : `{"contexte": "<jeton de /calcul>", "duree_s": 13546, "scenario": {}, "waterfall": 1, "suivi": 1}`.
Sortie : la réponse habituelle de `/simuler` (scénario compris) plus un objet `waterfall` (exemple réel, sortie
de référence du 11/12) :
```json
"waterfall": {"ok": true, "unite": "points", "methode": "v7", "total": 765, "optimal": 757, "vitesse_kmh": 12.5973, "km": 47.401,
  "barres": [
    {"cle": "typical", "type": "base", "section": "course", "nom": "Typical trail, same km, D+, D−", "points": 754, "valeur": 754.51, "de": 0, "a": 754,
     "bulle": {"n_editions": 150, "n_courses": 64, "ecart_max_pct": 14.0, "n_candidats": 10250}},
    {"cle": "long_climbs", "type": "parcours", "section": "course", "nom": "Long climbs", "points": -2, "valeur": -2.29, "de": 754, "a": 752,
     "bulle": {"sortie": 92, "reference": 260, "unite": "m in the longest climb", "montees100_sortie": 0.0, "montees100_reference": 5.0, "montees100_unite": "climbs of 100 m or more"}},
    {"cle": "long_descents", "type": "parcours", "section": "course", "nom": "Long descents", "points": -14,
     "bulle": {"sortie": 91, "reference": 255, "unite": "m in the longest descent", "der_tiers_sortie": 30, "der_tiers_reference": 37, "der_tiers_unite": "% of the descent in the last third"}},
    {"cle": "short_ups_downs", "type": "parcours", "section": "course", "nom": "Short ups and downs", "points": 0,
     "bulle": {"sortie": 4.1, "reference": 2.1, "unite": "climbs of 30 m or more per 10 km"}},
    {"cle": "terrain", "type": "parcours", "section": "course", "nom": "Terrain", "points": 19, "bulle": {"sortie": 76, "reference": 36, "unite": "% on trails"}},
    {"cle": "optimal", "type": "sous_total", "section": "course", "nom": "The course, optimal conditions", "points": 757, "de": 0, "a": 757,
     "bulle": {"tmax_c": 0.25, "vent_kmh": 0, "pluie_mm": 0.0, "sol": "dry", "sol_pluie_14j_mm": 0, "nuit_pct": 0,
               "alt_min": 25, "alt_max": 135, "decalage_m": -60,
               "leviers": {"tmax_c": 0.25, "vent_kmh": 0.0, "pluie_mm": null, "sol": 0.0, "nuit": null, "dalt": -60.0},
               "au_jour": ["pluie_mm", "nuit"]}},
    {"cle": "temperature", "type": "jour", "section": "conditions", "nom": "Temperature", "points": 4, "bulle": {"sortie": 4.3, "reference": 0.25, "unite": "°C"}},
    {"cle": "wind", "type": "jour", "section": "conditions", "nom": "Wind", "points": 0, "bulle": {"sortie": 9, "reference": 0, "unite": "km/h"}},
    {"cle": "rain", "type": "jour", "section": "conditions", "nom": "Rain and wet ground", "points": 1, "bulle": {"sortie": 0.0, "reference": 0.0, "unite": "mm", "sol_sortie": 28, "sol_reference": 0, "sol_unite": "mm of rain in the 14 days before"}},
    {"cle": "night", "type": "jour", "section": "conditions", "nom": "Night running", "points": 0, "bulle": {"sortie": 0, "reference": 0, "unite": "% of the run in the dark", "depart": "08:30"}},
    {"cle": "altitude", "type": "jour", "section": "conditions", "nom": "Altitude", "points": 3, "bulle": {"sortie": [85, 195], "reference": [25, 135], "unite": "m"}},
    {"cle": "total", "type": "total", "section": "conditions", "nom": "Your day", "points": 765, "de": 0, "a": 765, "bulle": {"vitesse_kmh": 12.6, "km": 47.4, "duree_s": 13546}}],
  "optimum": {"...": "mêmes champs que la bulle de la barre optimal"},
  "controle": {"somme_parcours": 757, "somme_jour": 8, "somme_barres": 765, "jour_min_valeur": 0.0, "jour_min_points": 0,
               "coalitions_sous_optimum": 0, "corrections": 0, "balayages": 4, "descente_stable": true,
               "pleine_egale_optimal": true, "pleine_ligne_identique": true, "ecart_pleine_points": 0.0,
               "n_fond": 150, "ecart_fond_pct": 14.0, "coalitions_parcours": 16, "lignes_parcours": 2400,
               "lignes": 1558, "appels": 12, "ecart_jeton_points": 0.0209, "duree_s": 29.18}}
```
(Les champs `valeur`, `de`, `a` existent sur toutes les barres ; abrégés ici.)
- Points = formule exacte du nombre IndexTrail affiché : k x vitesse, vitesse = `trace.km` (distance retenue, la
  même que /calcul) / durée. `total` = `index` de /calcul, au point près. Aucune valeur de k n'est rendue.
  `vitesse_kmh` (4 décimales) et `km` (3 décimales) : la vitesse et la distance de ce calcul.
- `methode` : `"v7"`. `section` : `"course"` (base, 4 barres du parcours, sous-total) ou `"conditions"` (5 écarts
  du jour, total). Le site en fait deux blocs titrés « Your course vs a typical trail » et « Conditions ».
- Ordre des barres (celui de l'image v7) : `typical` (base), `long_climbs`, `long_descents`, `short_ups_downs`,
  `terrain` (parcours), `optimal` (sous-total), `temperature`, `wind`, `rain`, `night`, `altitude` (écarts du jour,
  tous >= 0), `total`. `de` et `a` : bornes de la barre en points arrondis (pour dessiner la cascade).
- `points` : entiers ; `valeur` : points exacts (2 décimales). Arrondi au plus grand reste en deux temps : base +
  4 barres du parcours = `optimal` arrondi, puis écarts du jour = `total` - `optimal`. Somme des barres = total.
- Trail typique (base) : les `JALON_WF_FOND` éditions (150 par défaut) du jeu d'entraînement du modèle du calcul
  les plus proches de la course en distance euclidienne sur (ln km, ln D+, ln D-), chaque valeur prise en
  `max(x, 1)` ; ex aequo départagés par l'ordre du fichier (déterministe). Candidats : éditions de km > 0 avec km,
  D+ et D- lisibles (10 250 dans le jeu d'entraînement privé). `bulle.ecart_max_pct` : plus grand écart
  à la course sur ces trois valeurs, en % ; `n_courses` : courses distinctes (une course a plusieurs éditions).
- Lignes du modèle : chaque ligne part de la ligne optimale (la course dans ses conditions optimales). Tout ce
  qui n'est pas un joueur garde sa valeur : distance, D+, D- et leurs dérivées, lat, lon, `pays_code` (vide comme
  la ligne optimale), altitude, conditions, date. Pour une coalition donnée, les colonnes de chaque joueur absent
  sont prises dans l'édition du fond. Coalition pleine = la ligne optimale elle-même : `controle.pleine_egale_optimal`
  (k moyen de la coalition pleine = k optimal à 1e-9 près) et `pleine_ligne_identique` le vérifient à chaque appel.
- 4 joueurs, Shapley exact (16 coalitions x 150 éditions = 2 400 lignes, dédoublonnées avant le modèle : une course
  a les mêmes traits à chaque édition) : `long_climbs` (montées et pentes, avec les variables symétriques
  g_pente_max, g_part_plat5, g_ecart_type_alt, g_part_pente20, g_part_pente30), `long_descents`, `short_ups_downs`
  (g_n_montees30_10km), `terrain` (osm_* lus dans les colonnes m_osm_* du jeu, comme l'image). Table : celle de
  `repartition_v7.py` du livrable du 11/12, recopiée à l'identique dans `calcul.py` (`_wf_groupe`) ; contrôle
  un contrôle de table (0 écart). Une variable g_* ou f_* absente de la table lève KeyError
  (réponse 500 `interne`, trace dans le journal d'erreurs) : toute nouvelle variable doit être placée.
- Optimal conditions : minimum du modèle pour CETTE course. Leviers et bornes : tmax 0 à 35 °C (pas 0,25), vent 0 à
  50 km/h (pas 1), pluie 0 à 20 mm (pas 0,25), sol 0 à 3 (multiplicateur des cumuls de pluie avant course, 0 = sec,
  pas 0,25), nuit 0 à 1 (pas 0,05), décalage d'altitude de tout le profil (pas 5 m, du niveau de la mer à 1000 m
  au plus haut point ; `decalage_m` dans la bulle). Un levier à null dans `leviers` = valeur du jour gardée
  (`au_jour`). Recherche : descente par coordonnées, grille grossière puis grille fine autour du point. Les 32
  coalitions des écarts du jour sont évaluées ; si l'une passe sous l'optimum, la recherche repart de ce point
  (3 fois au plus, `controle.corrections`). On ne rogne jamais une barre.
- Altitude : décalage exact seulement si le profil décalé reste sous 1000 m (pas de variable d'hypoxie). Course
  dont l'amplitude dépasse 1000 m : pas de décalage, barre Altitude à 0.
- Écarts du jour : Shapley exact sur les 5 joueurs (32 coalitions), point de départ = optimum.
- Bulles : chiffres seulement (valeur de la sortie, médiane du fond pour les barres du parcours, unité, en
  anglais). Les phrases sont écrites par le site.
- Sans `duree_s` : `"waterfall": {"ok": false, "raison": "duree", "message": "Add your finish time to see where your
  index points come from."}` (200, le reste de la réponse est normal).
- Coût mesuré le 11/12 sur l'hôte : course de référence 1 558 lignes de modèle en 12 appels, 29 s ; 5 sorties
  d'essai 1 307 à 2 051 lignes, 11 à 15 appels, 25 à 46 s (Kumo ~1 s par appel plus le débit, service partagé).
  Envoyer `"suivi": 1` (le relais coupe à 60 s). Le verrou « un calcul à la fois » est pris lot par lot (un appel
  au modèle, 200 lignes au plus) et non pour toute la durée : un /calcul arrivé pendant un waterfall passe entre
  deux lots. Un lot attend le verrou 300 s au plus (`JALON_WF_ATTENTE`), puis `503 indisponible`.
  `JALON_WF_TIRAGE` et `JALON_WF_GROUPES` (v2, v4) n'existent plus.
- Jeton : `/calcul` y met `kc` (k non arrondi) pour que le total retombe exactement sur `index`. Jeton sans `kc` :
  k recalculé depuis le jeton, `controle.ecart_jeton_points` donne l'écart.
- Journal : ligne `simuler` avec `"waterfall": 1`, `wf_s` (durée du waterfall) et `wf_lignes`.

## Suivi : calcul en deux temps (lot 02/12)
Cloudflare coupe une requête vers 100 s ; un calcul peut dépasser ce temps quand OSM, le MNT ou Open-Meteo sont
lents. `/calcul` et `/simuler` acceptent donc un champ optionnel `"suivi": 1` dans le corps.
- Sans `suivi` : comportement inchangé, la requête attend la fin du calcul (service Strava de l'hôte, essais).
- Avec `suivi` : le calcul part dans un fil. Fini en 20 s : réponse normale (même code, même corps). Sinon :
  `202 {"ok": true, "en_cours": true, "suivi": "<jeton>"}` (jeton aléatoire, 32 caractères, non devinable).
- Quotas, file, verrou « un calcul à la fois » et journal : comptés une seule fois, au POST initial. L'attente
  du verrou (90 s au plus) se fait dans le fil : le 503 `attente` arrive alors par `/suivi`.

### POST /suivi
Entrée : `{"suivi": "<jeton>"}` (même secret, même chemin du tunnel ; relais `/api/suivi` côté site).
- Calcul fini dans les 20 s : la réponse du calcul (code et corps d'origine, 200 ou erreur), puis le résultat
  est effacé (un second appel rend 410).
- Pas fini : de nouveau `202 {"ok": true, "en_cours": true, "suivi": "<même jeton>"}`.
- Jeton inconnu ou expiré : `410 {"ok": false, "erreur": "suivi_inconnu", "message": "This analysis expired. Run it again."}`.
- Résultats gardés en mémoire 10 min au plus après la fin du calcul, purgés à chaque requête (et par un
  minuteur). Rien sur disque. `/suivi` n'est ni compté ni journalisé.
- Le site relance `/api/suivi` tant que c'est 202, 8 min au plus ; coupure réseau (ou 502, 504 du relais) pendant
  le suivi : 3 nouveaux essais espacés de 2 s. La Function MCP fait de même. Le relais `/api/*` coupe l'appel au
  service à 60 s et rend alors le 503 JSON habituel.
- Journal : une ligne par calcul, écrite à la fin, avec `"suivi": 1` si le suivi est demandé. `/calcul` y ajoute
  la durée de chaque source du préchargement : `"sources_s": {"osm": 1.2, "mnt": 0.8, "meteo": 3.4}` (s, à 0,1 s
  près). Aucune coordonnée, aucune donnée de la trace.
- Recette seulement : `JALON_TEST_PAUSE_S` (vide par défaut) ajoute une pause dans chaque calcul.

| HTTP | erreur | cas |
|---|---|---|
| 202 | (aucune, `ok: true`) | calcul en cours, relancer `/suivi` avec le jeton |
| 410 | `suivi_inconnu` | jeton inconnu, déjà rendu ou expiré (10 min) |

## GET /sante
`{"ok": true, "modele": "2026-11-30", "kumo": true, "file": 0, "calculs_jour": 12}` (secret exigé aussi).

## Audience et statistiques (09/12)
Routes internes, jamais relayées par `/api/[[path]]` (absentes de ROUTES) ; secret exigé, hors file et hors quotas.
- `POST /vue` `{nav, p, r, q, i, pays, region, app, nav_b, os}` : une page vue (Function `/api/v`). `{"ok": true}` ou 400.
- `POST /equipe` `{nav, oui}` : navigateur marqué « équipe » (Function `/admin/stats/equipe`).
- `GET /stats` : résumé de `/admin/stats` (`site/serveur/audience.py`, `resume()`).

Depuis le 09/12 après-midi :
- `GET /stats?depuis=AAAA-MM-JJ[THH:MM]` (UTC) : autre date de départ ; défaut `audience.DEPART` (2026-12-09T11:40,
  variable `JALON_STATS_DEPUIS`). Rien n'est effacé, les journaux d'avant restent.
- `POST /vue` garde aussi `s` (marque du lien : « strava ») et `a` (code court du lien d'un athlète Bêta).
- Calculs : `"essai": 1` au journal si appel sans IP relayée hors Strava, IP de ce serveur, ou en-tête
  `x-jalon-auto: 1` (navigateur automatisé, posé par `functions/api/[[path]].js`). Exclus des stats.

## Définitions communes (site en JS, serveur en Python : mêmes règles)
- Distance : haversine, R = 6 371,0088 km.
- km effort = km + D+ (m) / 100 (`standard.mesurer`, comme `g_km_effort`). Vitesse effort = km effort / heure.
- Temps en mouvement : on retire les segments entre deux points où la vitesse est < 0,5 km/h et dt >= 10 s.
  L'index utilise le temps écoulé (comme une course) ; la vitesse effort, les couleurs et les passages durs
  utilisent le temps en mouvement.
- Profil : rééchantillonnage tous les 20 m, altitude lissée par moyenne glissante de 5 points (100 m), D+ et D-
  avec hystérésis de 1 m.
- Passages durs : fenêtres de 500 m tous les 100 m ; pente = (z fin - z début) / 500 ; classes de pente
  [-100, -25, -15, -8, -3, 3, 8, 15, 25, 100] % ; vitesse attendue = médiane des vitesses effort des fenêtres de
  la même classe (médiane de toutes les fenêtres si la classe en a moins de 8) ; perte = 1 - v / v attendue ; les 5
  plus fortes pertes, sans recouvrement (débuts espacés d'au moins 1 km).
- Portions de 5 km depuis le départ (la dernière fusionne si elle fait moins de 2 km) : index portion = index x
  vitesse effort de la portion / vitesse effort moyenne (temps en mouvement). Mode montées / descentes :
  segments par hystérésis de 50 m sur l'altitude lissée.
- « Relancer l'analyse » sur une portion : `/calcul` avec les points de la portion (t rebasé à 0), son heure
  de départ et sa durée, `type: "portion"`, si elle fait au moins 7 km ; sinon index local seulement (pas
  d'appel).
