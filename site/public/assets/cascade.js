// Waterfall de /analyze (lot waterfall_1112, API.md « Waterfall en points d'index », méthode v7) : d'un trail typique
// (courses de la base de même km, D+ et D-, mises au même lieu) au nombre IndexTrail de la sortie, en points d'index.
// Deux sections : la course contre un trail typique (4 barres de forme, sous-total), puis les conditions du jour
// (5 barres, total). Une ligne par barre : nom, bouton (i), barre, valeur. Aucune sous-ligne et aucune note sous le
// graphique : le détail chiffré de chaque barre est dans sa bulle (bulles.js, une seule ouverte à la fois sur la page).
// Barres et valeurs = champs points, de, a du service (entiers qui s'additionnent au total). Aucune valeur de k n'est
// lue ni écrite ici.
import { nb, signe, duree } from "./format.js";
import { boutonInfo } from "./bulles.js";
import { NOM_SITE } from "./marque.js";

const SECTION = { base: "course", parcours: "course", sous_total: "course", jour: "conditions", total: "conditions" };
const TITRE_SECTION = { course: "Your course vs a typical trail", conditions: "Conditions" };
const FORTS = new Set(["base", "sous_total", "total"]);
const TYPIQUE = "for the typical trail";
const OPTIMAL = "in optimal conditions";
// squelette d'attente : même découpage que la réponse (base, 4 barres, sous-total ; 5 barres du jour, total)
const SQUELETTE = [["course", 6], ["conditions", 6]];

function el(tag, classe, texte) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texte != null) e.textContent = texte;
  return e;
}

const fini = (x) => typeof x === "number" && isFinite(x);
const ent = (x) => nb(x);
const dec1 = (x) => nb(x, 1);
// compte (montées) : entier s'il l'est, sinon une décimale (médiane de 150 courses : 4.5)
const compte = (x) => (Math.abs(x - Math.round(x)) < 0.05 ? ent(x) : dec1(x));
// température : décimales utiles seulement (0.25, 4.3, 2)
function temp(x) {
  const r = Math.round(x * 100) / 100;
  const d = Math.abs(r * 10 - Math.round(r * 10)) > 1e-6 ? 2 : Math.abs(r - Math.round(r)) > 1e-6 ? 1 : 0;
  return nb(r, d);
}

// ---------- phrases des bulles (anglais, chiffres de la sortie) ----------

function phraseOptimal(b) {
  const p = [];
  if (fini(b.tmax_c)) p.push(`${temp(b.tmax_c)} °C max`);
  if (fini(b.vent_kmh)) p.push(b.vent_kmh >= 0.5 ? `${ent(b.vent_kmh)} km/h of wind` : "no wind");
  if (fini(b.pluie_mm)) p.push(b.pluie_mm >= 0.05 ? `${dec1(b.pluie_mm)} mm of rain` : "no rain");
  const avant = fini(b.sol_pluie_14j_mm) ? b.sol_pluie_14j_mm : null;
  if (b.sol === "dry" || avant === 0) p.push("dry ground");
  else if (avant != null) p.push(`${ent(avant)} mm of rain in the 14 days before`);
  if (fini(b.nuit_pct)) p.push(b.nuit_pct <= 0 ? "in daylight" : b.nuit_pct >= 100 ? "at night" : `${ent(b.nuit_pct)}% in the dark`);
  const alt = fini(b.alt_min) && fini(b.alt_max) ? `${ent(b.alt_min)} to ${ent(b.alt_max)} m` : null;
  if (fini(b.decalage_m) && Math.round(b.decalage_m) !== 0) {
    const d = `whole profile ${ent(Math.abs(b.decalage_m))} m ${b.decalage_m < 0 ? "lower" : "higher"}`;
    p.push(alt ? `${d} (${alt})` : d);
  } else if (alt) p.push(`at ${alt}`);
  return p.length ? `The same course in its easiest conditions for the model: ${p.join(", ")}.` : "The same course in its easiest conditions for the model.";
}

function phraseJour(cle, b) {
  const s = b.sortie, r = b.reference;
  switch (cle) {
    case "temperature":
      return `${temp(s)} °C max on the day against ${temp(r)} °C ${OPTIMAL}.`;
    case "altitude": {
      const [s0, s1] = s || [], [r0, r1] = r || [];
      if (s0 === r0 && s1 === r1) return `Your course runs from ${ent(s0)} to ${ent(s1)} m, the same as ${OPTIMAL}.`;
      return `Your course runs from ${ent(s0)} to ${ent(s1)} m against ${ent(r0)} to ${ent(r1)} m ${OPTIMAL}.`;
    }
    case "rain": {
      const jour = (s >= 0.05 ? `${dec1(s)} mm of rain during the run` : "No rain during the run")
        + (b.sol_sortie > 0 ? ` and ${ent(b.sol_sortie)} mm in the 14 days before` : " and dry ground before");
      const opt = (r >= 0.05 ? `${dec1(r)} mm of rain` : "no rain") + (b.sol_reference > 0 ? ` and ${ent(b.sol_reference)} mm before` : " on dry ground");
      return `${jour}, against ${opt} ${OPTIMAL}.`;
    }
    case "wind": {
      const v = (x) => (x >= 0.5 ? `${ent(x)} km/h of wind` : "no wind");
      if (Math.round(s) === Math.round(r)) return `${v(s).replace(/^n/, "N")} on average, as ${OPTIMAL}.`;
      return `${v(s).replace(/^n/, "N")} on average against ${v(r)} ${OPTIMAL}.`;
    }
    case "night": {
      const dep = b.depart ? ` (start ${b.depart})` : "";
      if (s <= 0 && r <= 0) return `All in daylight${dep}, as ${OPTIMAL}.`;
      return `${ent(s)}% of the run in the dark${dep} against ${r > 0 ? `${ent(r)}%` : "none"} ${OPTIMAL}.`;
    }
    default:
      return null;
  }
}

export function phraseBulle(barre) {
  const b = barre.bulle || {};
  const s = b.sortie, r = b.reference;
  switch (barre.cle) {
    case "typical": {
      if (!b.n_editions) return "No comparable race in our database, so the course starts from its optimal conditions.";
      const ecart = fini(b.ecart_max_pct) ? ` (all within ${ent(Math.ceil(b.ecart_max_pct))}% of yours)` : "";
      return `The ${ent(b.n_editions)} races of our database closest to yours in km, D+ and D−${ecart}, set to your distance, climb, descent and location, in the best conditions.`;
    }
    case "long_climbs": {
      const n100 = fini(b.montees100_sortie) && fini(b.montees100_reference);
      const vous = n100 ? ` and you have ${Math.round(b.montees100_sortie) === 0 ? "no climb" : `${compte(b.montees100_sortie)} ${Math.round(b.montees100_sortie) === 1 ? "climb" : "climbs"}`} of 100 m or more` : "";
      const eux = n100 ? `medians of ${ent(r)} m and ${compte(b.montees100_reference)}` : `a median of ${ent(r)} m`;
      return `Your longest climb is ${ent(s)} m${vous}, against ${eux} ${TYPIQUE}.`;
    }
    case "long_descents": {
      const t = fini(b.der_tiers_sortie) && fini(b.der_tiers_reference);
      const vous = t ? ` with ${ent(b.der_tiers_sortie)}% of the descent in the last third` : "";
      const eux = t ? `medians of ${ent(r)} m and ${ent(b.der_tiers_reference)}%` : `a median of ${ent(r)} m`;
      return `Your longest descent is ${ent(s)} m${vous}, against ${eux} ${TYPIQUE}.`;
    }
    case "short_ups_downs":
      return `${dec1(s)} climbs of 30 m or more per 10 km, against a median of ${dec1(r)} ${TYPIQUE}.`;
    case "terrain":
      return `${ent(s)}% of the course on trails, against a median of ${ent(r)}% ${TYPIQUE}.`;
    case "optimal":
      return phraseOptimal(b);
    case "total":
      return `${ent(barre.points)} points, your ${NOM_SITE} for ${dec1(b.km)} km in ${duree(b.duree_s)} (${dec1(b.vitesse_kmh)} km/h).`;
    default: {
      const j = phraseJour(barre.cle, b);
      if (j) return j;
      // barre inconnue (service plus récent que la page) : chiffres bruts de la bulle
      if (s != null && r != null && typeof s !== "object") return `${typeof s === "number" ? nb(s, 1) : s} ${b.unite || ""} against ${typeof r === "number" ? nb(r, 1) : r} ${TYPIQUE}.`.replace(/ +/g, " ");
      return `${barre.nom}: ${typeof barre.points === "number" ? signe(barre.points) : ""} points.`;
    }
  }
}

// ---------- dessin ----------

// échelle : axe tronqué comme le waterfall v2 validé (de un peu sous la plus basse borne à la plus haute)
function echelle(barres) {
  const v = [];
  for (const b of barres) {
    if (FORTS.has(b.type)) v.push(b.a);
    else v.push(b.de, b.a);
  }
  const bas = Math.min(...v), haut = Math.max(...v);
  const mini = Math.max(0, bas - Math.max(0.25 * (haut - bas), 0.03 * haut, 1));
  const maxi = haut + Math.max(0.01 * (haut - mini), 0.5);
  return (u) => (((u - mini) / (maxi - mini)) * 100);
}

const pct = (x) => `${x.toFixed(3)}%`;

function titreGroupe(g) {
  return el("h3", "wf-groupe", TITRE_SECTION[g] || TITRE_SECTION.course);
}

// Liaisons pointillées entre deux barres d'un même groupe, à la valeur atteinte par la première (= départ de la
// seconde) : un trait du bas de la barre au bas de sa ligne, un autre du haut de la ligne suivante à sa barre.
export function dessinerCascade(conteneur, w) {
  const barres = w.barres;
  const x = echelle(barres);
  conteneur.classList.remove("attente");
  conteneur.replaceChildren();
  let groupe = null, prec = null;
  for (const b of barres) {
    const fort = FORTS.has(b.type);
    const g = TITRE_SECTION[b.section] ? b.section : SECTION[b.type] || "course";
    if (g !== groupe) { conteneur.appendChild(titreGroupe(g)); groupe = g; prec = null; }
    const sens = fort ? "" : b.points > 0 ? " wf-plus" : b.points < 0 ? " wf-moins" : " wf-zero";
    const l = el("div", `wf-ligne wf-${b.type}${fort ? " wf-fort" : ""}${sens}`);
    l.dataset.cle = b.cle;
    const zone = el("span", "wf-zone");
    zone.setAttribute("aria-hidden", "true");
    const barre = el("span", "wf-barre");
    if (fort) {                                    // base, sous-total, total : depuis le début de l'axe
      barre.style.left = "0%";
      barre.style.width = `max(2px, ${pct(x(b.a))})`;
    } else if (b.points === 0) {                  // barre nulle : un trait à sa place
      barre.style.left = `calc(${pct(x(b.de))} - 1px)`;
      barre.style.width = "2px";
    } else {
      const g0 = x(Math.min(b.de, b.a));
      barre.style.left = pct(g0);
      barre.style.width = `max(2px, ${pct(x(Math.max(b.de, b.a)) - g0)})`;
    }
    if (prec) {
      const haut = el("span", "wf-lien haut");
      haut.style.left = pct(x(prec.a));
      zone.appendChild(haut);
      const bas = el("span", "wf-lien bas");
      bas.style.left = pct(x(prec.a));
      prec.zone.appendChild(bas);
    }
    zone.appendChild(barre);
    l.append(el("span", "wf-nom", b.nom), boutonInfo(`wf-${b.cle}`, b.nom, phraseBulle(b), "wf-info"), zone,
             el("span", "wf-val", fort ? ent(b.points) : signe(b.points)));
    conteneur.appendChild(l);
    prec = { a: b.a, zone };
  }
}

// état d'attente : même structure et mêmes hauteurs de ligne que le résultat (pas de saut à l'arrivée)
export function dessinerAttente(conteneur) {
  conteneur.classList.add("attente");
  conteneur.replaceChildren();
  let rang = 0;
  for (const [g, n] of SQUELETTE) {
    conteneur.appendChild(titreGroupe(g));
    for (let i = 0; i < n; i++, rang++) {
      const l = el("div", "wf-ligne wf-vide");
      l.setAttribute("aria-hidden", "true");
      const zone = el("span", "wf-zone");
      const barre = el("span", "wf-barre");
      barre.style.left = `${8 + ((rang * 37) % 40)}%`;
      barre.style.width = `${10 + ((rang * 23) % 30)}%`;
      zone.appendChild(barre);
      l.append(el("span", "wf-nom"), el("span", "wf-info-vide"), zone, el("span", "wf-val"));
      conteneur.appendChild(l);
    }
  }
}
