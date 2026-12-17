// Page Method : jauges Difficulty et Demand de la course d'exemple (mêmes fonctions que l'accueil), et graphique du
// dénivelé dessiné en SVG depuis /assets/methode.json (site/methode_donnees.py). Simplifiée le 09/12.
import { rangPin, libelleEchelle, dessinerExigence } from "./echelle.js";
import { placerPin } from "./menu.js";
import { poserBulles } from "./bulles.js";
import { texteK } from "./indice_k100.js";
const NS = "http://www.w3.org/2000/svg";
const ENCRE = "#14150F", GRIS = "#64635B", LIGNE = "#D9D6CB", ACCENT = "#E2506B";

function el(nom, attrs, texte) {
  const n = document.createElementNS(NS, nom);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  if (texte != null) n.textContent = texte;
  return n;
}

// Repère commun : largeur 640, marges fixes, échelles linéaires.
function repere(fig, { x0, x1, y0, y1, xTicks, yTicks, xLabel, yLabel, fx = (v) => v, fy = (v) => v, label }) {
  const W = 640, H = 250, m = { g: 48, d: 16, h: 18, b: 44 };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": label });
  const X = (v) => m.g + ((v - x0) / (x1 - x0)) * (W - m.g - m.d);
  const Y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.h - m.b);
  for (const t of yTicks) {
    svg.append(el("line", { x1: m.g, x2: W - m.d, y1: Y(t), y2: Y(t), stroke: LIGNE, "stroke-width": 1 }));
    svg.append(el("text", { x: m.g - 8, y: Y(t) + 4, "text-anchor": "end", class: "g-tick" }, fy(t)));
  }
  for (const t of xTicks) svg.append(el("text", { x: X(t), y: H - m.b + 20, "text-anchor": "middle", class: "g-tick" }, fx(t)));
  svg.append(el("line", { x1: m.g, x2: W - m.d, y1: H - m.b, y2: H - m.b, stroke: ENCRE, "stroke-width": 1.5 }));
  svg.append(el("text", { x: W - m.d, y: H - 6, "text-anchor": "end", class: "g-axe" }, xLabel));
  svg.append(el("text", { x: m.g, y: m.h - 4, "text-anchor": "start", class: "g-axe" }, yLabel));
  fig.prepend(svg);
  return { svg, X, Y };
}

const ligne = (pts) => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");

function grapheIndex(fig, d) {
  const ex = d.example;
  const ks = [{ k: 60, t: "k 60, easier" }, { k: ex.k, t: `k ${ex.k}${ex.exigence != null ? `, Demand ${ex.exigence}%` : ""}, sample race` }, { k: 90, t: "k 90, harder" }];
  const { svg, X, Y } = repere(fig, {
    x0: 5, x1: 12, y0: 300, y1: 1100, xTicks: [5, 6, 7, 8, 9, 10, 11, 12], yTicks: [300, 500, 700, 900, 1100],
    xLabel: "average speed, km/h", yLabel: "index", label: "Index equals k times speed: straight lines, steeper for a higher k.",
  });
  for (const { k, t } of ks) {
    const principal = k === ex.k;
    svg.append(el("path", { d: ligne([[X(5), Y(5 * k)], [X(12), Y(12 * k)]]), fill: "none", stroke: principal ? ACCENT : GRIS, "stroke-width": principal ? 3 : 1.5, class: "g-courbe", pathLength: 1 }));
    const xt = 12 * k > 1100 ? 1100 / k : 12;
    svg.append(el("text", { x: X(xt) - 6, y: Y(xt * k) - 8, "text-anchor": "end", class: principal ? "g-lib fort" : "g-lib" }, t));
  }
  svg.append(el("circle", { cx: X(ex.kmh), cy: Y(ex.index), r: 7, fill: ACCENT, stroke: "#fff", "stroke-width": 2, class: "g-point" }));
  svg.append(el("text", { x: X(ex.kmh) + 12, y: Y(ex.index) + 22, class: "g-lib fort" }, `${ex.index} at ${ex.kmh} km/h`));
}

function grapheDplus(fig, d) {
  const pts = d.climbing.points;
  const { svg, X, Y } = repere(fig, {
    x0: 10, x1: 100, y0: 40, y1: 110, xTicks: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100], yTicks: [40, 60, 80, 100],
    xLabel: "metres of climbing per km", yLabel: "k (median)", label: "Median k rises with climbing per km.",
  });
  const larg = (X(20) - X(10)) * 0.72;
  pts.forEach(([x, k], i) => {
    svg.append(el("rect", { x: X(x) - larg / 2, y: Y(k), width: larg, height: Y(40) - Y(k), fill: ENCRE, rx: 2, class: "g-barre", style: `--i:${i}` }));
    svg.append(el("text", { x: X(x), y: Y(k) - 6, "text-anchor": "middle", class: "g-val" }, Math.round(k)));
  });
  const exX = d.example.dplus / d.example.km;
  svg.append(el("line", { x1: X(exX), x2: X(exX), y1: Y(40), y2: Y(108), stroke: ACCENT, "stroke-width": 2, "stroke-dasharray": "4 4" }));
  svg.append(el("text", { x: X(exX) + 6, y: Y(106), class: "g-lib fort" }, `sample race, ${Math.round(exX)} m/km`));
  const a = pts.find((p) => p[0] === 35) || pts[0], b = pts.find((p) => p[0] === 65) || pts[pts.length - 1];
  fig.querySelector("figcaption").textContent =
    `Median k of ${d.climbing.editions.toLocaleString("en")} race editions, by climbing per km. Around ${a[0]} m per km, k is ${Math.round(a[1])}. Around ${b[0]}, it is ${Math.round(b[1])}. Terrain, altitude and weather explain the rest.`;
}

function grapheMeteo(fig, d) {
  const w = d.weather, base = w.temp.find((p) => p[0] === 25) || w.temp[0];
  const { svg, X, Y } = repere(fig, {
    x0: 0, x1: 35, y0: 570, y1: 630, xTicks: [0, 5, 10, 15, 20, 25, 30, 35], yTicks: [570, 590, 610, 630],
    xLabel: "max temperature, °C", yLabel: "index, same run, same time", fx: (v) => `${v}°`,
    label: "Same run and time: the index rises with heat, from 577 at 10 degrees to 623 at 35 degrees.",
  });
  svg.append(el("path", { d: ligne(w.temp.map(([t, , i]) => [X(t), Y(i)])), fill: "none", stroke: ENCRE, "stroke-width": 2.5, class: "g-courbe", pathLength: 1 }));
  for (const [t, , i] of w.temp) svg.append(el("circle", { cx: X(t), cy: Y(i), r: 3.5, fill: ENCRE, class: "g-point" }));
  svg.append(el("circle", { cx: X(base[0]), cy: Y(base[2]), r: 7, fill: ACCENT, stroke: "#fff", "stroke-width": 2, class: "g-point" }));
  svg.append(el("text", { x: X(base[0]) - 10, y: Y(base[2]) - 14, "text-anchor": "end", class: "g-lib fort" }, `race day, ${Math.round(w.day_tmax)}°: ${base[2]}`));
  const pluie = w.rain[w.rain.length - 1], sec = w.rain[0];
  fig.querySelector("figcaption").textContent =
    `The sample race again, same finish time, other weather. Below 15 °C heat changes little. Above, every 5 °C adds 7 to 15 points. ${pluie[0]} mm of rain adds ${pluie[2] - sec[2]}.`;
}

function graphePrecision(fig, d) {
  const pts = d.precision;
  const { svg, X, Y } = repere(fig, {
    x0: 0, x1: 4, y0: 0, y1: 5, xTicks: [], yTicks: [0, 1, 2, 3, 4, 5],
    xLabel: "race distance", yLabel: "average error on k", fy: (v) => `±${v}`, label: "Error on k grows with distance, from 2.7 at 20 km to 4.2 at 100 miles.",
  });
  const noms = ["20 km", "50 km", "100 km", "100 miles"];
  pts.forEach(([, e], i) => {
    const cx = X(i + 0.5), l = (X(1) - X(0)) * 0.5;
    svg.append(el("rect", { x: cx - l / 2, y: Y(e), width: l, height: Y(0) - Y(e), fill: i === 0 ? ACCENT : ENCRE, rx: 2, class: "g-barre", style: `--i:${i}` }));
    svg.append(el("text", { x: cx, y: Y(e) - 8, "text-anchor": "middle", class: "g-val" }, `±${e.toFixed(1)}`));
    svg.append(el("text", { x: cx, y: Y(0) + 20, "text-anchor": "middle", class: "g-tick" }, noms[i]));
  });
}

const DESSINS = { index: grapheIndex, climbing: grapheDplus, weather: grapheMeteo, precision: graphePrecision };

fetch("/assets/methode.json")
  .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
  .then((d) => {
    document.querySelectorAll("[data-graphe]").forEach((fig) => {
      try {
        DESSINS[fig.dataset.graphe](fig, d);
        // barres qui montent, courbes qui se dessinent à l'entrée dans l'écran (mouvement.js)
        if (window.mouvement) window.mouvement.observerGraphe(fig);
      } catch (e) { console.error(e); }
    });
  })
  .catch(() => document.querySelectorAll("[data-graphe]").forEach((f) => { f.hidden = true; }));

// jauges de l'exemple : k et Demand de methode.json, rang de k dans distrib_k.json ; plus dur à droite
poserBulles();
Promise.all([
  fetch("/assets/methode.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
  fetch("/assets/distrib_k.json").then((r) => (r.ok ? r.json() : null)).catch(() => null),
]).then(([d, distrib]) => {
  if (!d) return;
  const ex = d.example, ech = document.getElementById("me-echelle"), jd = document.getElementById("me-exigence");
  const r = rangPin(distrib, ex.km, ex.k);
  if (ech && r != null) {
    placerPin(ech, r, "");
    ech.setAttribute("role", "img");
    ech.setAttribute("aria-label", libelleEchelle(texteK(ex.k, 1), r));
  }
  if (jd && ex.exigence != null) dessinerExigence(jd, ex.exigence);
});
