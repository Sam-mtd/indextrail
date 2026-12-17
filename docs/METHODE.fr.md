# Méthode et erreurs mesurées

*English version: [METHOD.md](METHOD.md).*

## Ce qui est prédit

Un score de course façon UTMB Index est **un taux multiplié par une vitesse** :

```
score = k × vitesse        vitesse en km/h sur le temps écoulé, pauses comprises
```

Chaque édition d'une course a un seul taux `k` ; le score de chaque finisher est ce taux multiplié par sa vitesse
moyenne. Uphill Notes l'a montré publiquement (2026) et nous l'avons revérifié : sur 9 éditions, `k × vitesse`
redonne le score publié à 1 point près. Sur les quatre courses d'exemple de ce dépôt, le score officiel de l'auteur
divisé par sa vitesse redonne le k de l'édition à 0,05 point près.

Tout le problème est donc de prédire **k, la difficulté de la sortie**, à partir de ce qui se mesure sans la course :
le tracé GPS et les conditions du jour. N'importe quelle sortie, course ou entraînement, a alors un score sur la
même échelle.

## Entrées (toutes calculées par ce paquet)

| Famille | Variables | Source |
|---|---|---|
| Parcours | distance, D+, D−, km effort (km + D+/100), parts du temps dans 5 tranches de pente en montée et en descente, passages raides, coût énergétique de Minetti, montées de 30/100/300 m, plus grande montée et descente, D+ du km le plus raide, altitude pondérée par l'effort, parts au-dessus de 1 500 / 2 000 / 2 500 m, boucle ou aller simple, forme du tracé | le GPX, rééchantillonné tous les 20 m, altitude lissée sur 100 m, hystérésis de 1 m |
| Place de la fatigue | part du D− dans le dernier tiers, descentes raides après la moitié de l'effort | le GPX |
| Jour | température heure par heure, ressenti, charge de chaleur et de froid, pluie, neige, neige au sol, vent, rafales, humidité, rayonnement, en 6 points du tracé, sur la fenêtre de la sortie ; pluie et neige des 48 h d'avant | Open-Meteo (archive ou prévision) |
| Nuit | part de la sortie sous le crépuscule civil | position du soleil |
| Terrain | parts de sentier, single, piste, route, revêtu, échelle SAC, surface naturelle, gravier, mauvais revêtement, marches, échelle VTT, pierrier et roche, hors réseau | OpenStreetMap (Overpass) |
| Date | année continue, saison | la date |

Rien de la course elle-même n'entre : ni nom, ni finishers, ni k des autres années, ni niveau du peloton. Le modèle
en service remplace aussi l'altitude de la montre par celle du terrain (IGN RGE ALTI en France, Copernicus GLO-30
ailleurs) : une montre barométrique et un téléphone donnent le même D+.

## Validation

- Cible : le k d'environ 10 000 éditions (2021-2026, 4 036 courses, échelle Index 2.0), relu dans les résultats
  officiels. Cette base n'est **pas** publiée (voir « Ce qui n'est pas ici »).
- Hors pli seulement : 10 plis **groupés par course** (toutes les éditions d'une course dans le même pli : le modèle
  ne voit jamais une autre année de la course qu'il prédit), 3 graines, erreur absolue moyenne en points de k.
- Les éditions au k douteux (étapes, relais, parcours modifiés, lecture incohérente) et celles de plus de 200 km sont
  hors de la mesure, pour toutes les versions.
- Un jeu de contrôle fixe : les quatre courses d'exemple, jamais utilisées pour entraîner ni pour choisir un modèle.

## Erreurs mesurées

Modèle en service (version du 2 décembre 2026, boosting mélangé à un modèle relationnel, 10 250 éditions) :

| Mesure | Valeur |
|---|---|
| Erreur absolue moyenne sur k, hors pli | **3,18 points** (toutes éditions : 3,23) |
| Même chose en points de score | 19,2 points, soit 4,2 % |
| Par format (MAE k) | 20 km 2,95 · 50 km 3,15 · 100 km 3,72 · 100 miles 4,28 |
| Intervalle à 80 % | le k réel tombe entre 0,94 × et 1,065 × la prédiction |
| Quatre courses d'exemple (contrôle) | MAE k 0,82 ; écarts de score +11, −12, −1, +1 (6,2 points en moyenne absolue) |

Le chemin (même validation à chaque ligne ; la base a grandi entre les lignes) :

| Étape | Éditions | MAE k |
|---|---|---|
| Modèle linéaire, 14 variables de parcours | 733 | 4,50 |
| + tranches de pente, météo horaire, nuit, lieu, régression robuste, base physique + boosting | 733 | 3,64 |
| + altitude du terrain (IGN / Copernicus) et jeu nettoyé (sans étapes, relais, équipes) | 791 | 3,47 |
| + terrain et technicité OpenStreetMap | 934 | 3,27 |
| + date et place de la fatigue | 1 913 | 3,34 (ancienne recette sur le même jeu : 3,38) |
| + acclimatation à la chaleur, sol gras | 2 047 | 3,33 |
| Boosting mélangé à un modèle relationnel, base plus grande | 10 250 | **3,18** |

Sans effet (mesuré puis écarté) : splines, poids selon la qualité du tracé, sinuosité et lacets, poids réduit des k
lus sur peu de coureurs, terme de fatigue selon la durée, plafonds sur les formats extrêmes, modèle spécialiste des
longs formats (gain sous le seuil de 0,03).

Pourquoi les longs formats résistent : une même course varie beaucoup d'une année à l'autre. L'écart moyen entre le
k d'une édition et la médiane des autres années de sa course est de 2,4 (20 km), 2,4 (50 km), 3,1 (100 km) et 3,9
(100 miles) points : l'essentiel de l'erreur restante est dans la cible, pas dans le modèle.

## La formule de référence ouverte (dans ce dépôt)

```
ln k = 2,9635 + 1,3610 ln(km effort) − 1,1430 ln(km)
```

Trois nombres, ajustés une fois par moindres carrés sur les mêmes 10 250 éditions. Erreur absolue moyenne 5,3 points
de k (20 km 4,7 ; 50 km 5,4 ; 100 km 6,0 ; 100 miles 7,2 ; intervalle à 80 % de 0,904 × à 1,117 ×). Elle ne voit
que la distance et le D+. Sur les quatre courses d'exemple : 82,0 ; 72,4 ; 71,9 ; 91,6 pour des k officiels de
76,8 ; 74,6 ; 73,7 ; 99,1. Elle sert à rendre la méthode concrète et testable ; le modèle en service est environ
40 % plus précis.

## Exigence

Exigence = 100 × k / k médian des éditions de même distance (± 15 % en km). 100 = un trail typique de cette longueur,
120 = 20 % plus dur. Sous 85 roulant, 85-115 typique, 115-140 exigeant, au-delà de 140 très exigeant. La table des
médianes est servie par le site (`site/public/assets/indice_k100.js`).

## Limites

- Trail seulement : 10 m de D+ par km ou plus. Conçu pour 5 à 200 km.
- Un entraînement n'est pas une course : le même parcours couru tranquille donne un k plus bas qu'en course.
- Pas d'horaires dans le fichier : k seulement, pas de score. Service météo en panne : rien n'est calculé (jamais de
  météo devinée).
- Les parcours modifiés le jour J (repli météo) font les pires erreurs : le tracé utilisé n'est pas celui couru.

## Ce qui n'est pas ici

La base des éditions et de leurs k, les scripts qui l'ont construite et les modèles entraînés ne sont pas publiés.
Ils restent privés ; le modèle s'utilise par le site et son API.
