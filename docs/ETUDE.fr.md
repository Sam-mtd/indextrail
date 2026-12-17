# Ce que mesure vraiment un indice façon UTMB Index

*English version: [STUDY.md](STUDY.md). Étude courte, résultats agrégés seulement. UTMB® Index est une marque
d'UTMB Group ; IndexTrail n'a aucun lien avec elle.*

## 1. Le score est un taux multiplié par une vitesse

Sur une course, le score publié de chaque finisher est égal à un taux `k` par édition multiplié par sa vitesse
moyenne (Uphill Notes, 2026 ; revérifié ici sur 9 éditions, à 1 point près). Rien d'autre du coureur n'entre dans
le score de la course : deux coureurs au même temps sur la même édition ont le même score.

Se demander « ce que mesure l'indice », c'est donc se demander **ce qui fixe k**.

## 2. L'essentiel de k, c'est le parcours

Une formule à deux nombres tirés du tracé, la distance et les km effort (km + D+/100), place déjà k à 5,3 points
près en moyenne (environ 7 %) sur 10 250 éditions. Ajouter le reste de ce qui se mesure sans la course (répartition
des pentes, altitude, terrain, météo, nuit, date) la ramène à 3,2 points.

Autrement dit, de l'écart de k entre éditions, le parcours explique la grande majorité. Uphill Notes trouvait le même
ordre de grandeur sur 6 courses (« à peu près les quatre cinquièmes » par la distance et la pente).

## 3. Le reste, c'est le jour, et le peloton

Ce qui reste après le parcours se partage entre les conditions et le bruit :

- **La chaleur** fait monter k. Sur une course de 29 km et 1 660 m courue en 3 h 33, le modèle en service passe k
  de 71,4 (0 à 10 °C) à 72,9 (20 °C), 74,1 (25 °C), 75,3 (30 °C) et 77,1 (35 °C) : à 35 °C, le même temps vaut
  environ 25 points de plus qu'à 25 °C.
- **La pluie** le bouge à peine sur cette course (74,2 au sec, 74,6 avec 10 mm, 75,1 avec 30 mm). La neige pendant la
  course, si : sur une course suivie de près, le peloton allait environ 10 % moins vite dans la partie enneigée.
- **Le froid sec** n'a pas d'effet visible.
- **La nuit, l'altitude et le terrain technique** entrent dans le modèle et font monter k là où ils jouent ; leur
  poids change beaucoup d'un parcours à l'autre, on ne donne donc pas de chiffre unique ici.

Et une part de k suit **le peloton, pas le parcours**. Sur une course de nuit suivie pendant cinq éditions
(2021-2025, parcours presque identique), k a baissé à mesure que le peloton allait plus vite (corrélation de −0,91
sur les cinq éditions), si bien que le score médian n'a presque pas bougé. Un coureur qui refait son temps de
l'année d'avant peut avoir moins de points parce que les autres ont couru plus vite. Cinq points ne sont que cinq
points : il faut le vérifier sur beaucoup de courses récurrentes, mais c'est cohérent avec un k calé sur les
finishers du jour.

## 4. Le bruit d'une année à l'autre fixe un plancher

Une même course, sur un parcours proche, ne donne pas le même k chaque année. L'écart moyen entre le k d'une édition
et la médiane de ses autres années est de 2,4 points à 20 km, 2,4 à 50 km, 3,1 à 100 km et 3,9 à 100 miles. Un
modèle qui prédit avant la course ne peut guère faire mieux que ce bruit : le modèle en service est à 2,95 ; 3,15 ;
3,72 et 4,28. C'est sur les longs formats que l'indice d'une seule course est le moins stable.

## 5. Ce que ça veut dire pour un coureur

- L'indice d'une course mesure ta vitesse corrigée du parcours, **et** du jour, **et** un peu du peloton. C'est une
  comparaison juste entre courses en moyenne, moins sur une édition donnée.
- Une course chaude, enneigée ou de nuit rapporte plus de points pour le même temps : l'indice est fait pour
  l'absorber, et les mesures ci-dessus disent qu'il y arrive en bonne partie.
- Le même modèle peut noter un entraînement à partir de son GPX et de la météo. Un entraînement n'est pas une
  course : il sort plus bas, c'est attendu.

## Données et méthode

Éditions 2021-2026 (échelle Index 2.0), k relu dans les résultats officiels, météo Open-Meteo, terrain OpenStreetMap,
altitude IGN RGE ALTI et Copernicus. Validation par plis groupés par course ; détail et erreurs dans
[METHODE.fr.md](METHODE.fr.md). La base elle-même n'est pas publiée : seuls des résultats agrégés le sont.

Sources : Uphill Notes, « Is the UTMB Index score fair? » et « UTMB just exposed how your Index is really built »
(2026) ; UTMB, « Index evolution » (avril 2026) ; Minetti et al. (2002) pour le coût énergétique des pentes ;
Millet (2011), Giandolini (2016) pour la fatigue en descente.
