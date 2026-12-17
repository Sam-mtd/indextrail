// Point d'entrée : lecture du fichier, analyse locale, appel au calcul, affichage.
// Le nom du site et son adresse viennent de marque.js, généré depuis site/marque.json (seule source, renommer.py).
import { lireFichier, ErreurLecture, TAILLE_MAX } from "./lecture.js";
import {
  preparer, construireProfil, serieVitesses, penteLocale, quantiles5, classeParSeuils, SEUILS_PENTE_CARTE,
  passagesDurs, portionsFixes, portionsMontees, statsPlage, indexLocal, pointsDePlage, isoSansMs,
} from "./analyse.js";
import { creerCarte, COULEURS_VITESSE, COULEURS_PENTE, NOMS_PENTE } from "./carte.js";
import { creerGraphique } from "./graphique.js";
import { fabriquerImage, textePartage, enBlob } from "./partage.js";
import { nb, signe, duree, chrono, echapper } from "./format.js";
import { initSources, sortieDemandee } from "./sources.js";
import { initStrava } from "./strava.js";

import { NOM_SITE, PROJET, SITE_URL } from "./marque.js";
import { dessinerEchelle, dessinerExigence, titreDifficulty } from "./echelle.js";
import { exigence, texteExigence } from "./indice_k100.js";
import { libelleBulle } from "./bulles.js";
import { dessinerCascade, dessinerAttente } from "./cascade.js";
import { initMenu } from "./menu.js";
import { reprendre } from "./attente.js";
import { initCompte, resultatConnu, garderResultat, cleDepot } from "./compte.js";
export { NOM_SITE, SITE_URL };

const MSG_INDISPO = "The index is unavailable right now. The map and speed below are still valid.";
const MSG_INDISPO_K = "k is unavailable right now. The map and profile below are still valid.";
const MSG_ATTENTE = "Scoring your run against the terrain and that day's weather…";
const MSG_ATTENTE_K = "Rating the course against the terrain and that day's weather…";
const MSG_LENT = "Still working. Weather and terrain sources are slow right now.";
const MSG_COURTE = "Too short for the full model (7 km minimum): local index from effort speed.";
// bulle « Local index » (analyse.js indexLocal ; relancerPortion pour Score this section)
const TEXTE_LOCAL = "Your run index, scaled by your effort speed on this section against your average for the run. Instant, for any length. Score this section runs the full model on the section alone, as its own run: its terrain, the weather at that time, 7\u00a0km minimum.";
const KM_MIN_PORTION = 7;
// waterfall (lot waterfall_1112) : demandé après le résultat principal, jamais attendu par lui
const AIDE_CASCADE = "In index points. Pink adds points, green takes some off.";
const AIDE_TYPIQUE = "Typical trail: races of the same km, D+ and D\u2212, at the same location.";
const MSG_CASCADE_ATTENTE = "Working it out. It takes about a minute.";
const MSG_CASCADE_LENT = "Still working. The model is busy right now.";
const MSG_CASCADE_INDISPO = "This breakdown is unavailable right now. Your index above is still valid.";

const $ = (id) => document.getElementById(id);

// Exigence (Demand, %) : 100 x k / k médian des courses de même distance. Celle de la réponse du service, sinon
// calculée ici avec les km du calcul (même module et même table que le service). Forme "k 73.9, Demand 79%".
function exigenceDe(k, r) {
  if (r && r.k === k && r.exigence != null) return r.exigence;
  const tr = (r && r.trace) || (S && S.rep && S.rep.trace) || {};
  return exigence(k, tr.km);
}

// ---------- éléments communs à toutes les pages ----------

function initCommun() {
  document.querySelectorAll("[data-nom]").forEach((e) => { e.textContent = NOM_SITE; });
  document.title = `${document.title} | ${NOM_SITE}`;
  document.querySelectorAll("[data-url-site]").forEach((e) => { e.textContent = SITE_URL; });
  document.querySelectorAll("[data-courriel]").forEach((e) => { e.href = "mailto:" + e.textContent.trim(); });
}

function aleatoire(n) {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const tab = new Uint8Array(n);
  window.crypto.getRandomValues(tab);
  return Array.from(tab, (x) => alphabet[x % alphabet.length]).join("");
}

function lireRef() {
  try {
    const r = new URLSearchParams(location.search).get("ref");
    if (r) sessionStorage.setItem("jalon_ref", r.slice(0, 32));
    return sessionStorage.getItem("jalon_ref");
  } catch (_) { return null; }
}

function identifiantNav() {
  try {
    if (localStorage.getItem("jalon_compter") === "non") return "";   // « Don't count me » (/privacy) : aucun identifiant
    let n = localStorage.getItem("jalon_nav");
    if (!n || n.length !== 12) { n = aleatoire(12); localStorage.setItem("jalon_nav", n); }
    return n;
  } catch (_) { return aleatoire(12); }
}

// ---------- état de l'analyse ----------

let S = null;
let session = 0;
let carteObj = null;
let graphObj = null;
let ref = null;
let nav = null;

function nouvelEtat(nomFichier, lu, prep) {
  return {
    nomFichier, lu, prep, P: null, serie: null, passages: [], classes: null, couleurs: null, seuils: null,
    etat: "calcul",          // calcul | ok | erreur | formulaire
    rep: null, messageErreur: "", departLocal: null,
    sel: null, modePortions: "mont", portionRes: {}, lignes: [],
    sim: null, imageCanvas: null,
    session: ++session,
  };
}

function indexTotal() { return S && S.rep && S.rep.index != null ? S.rep.index : null; }

// ---------- dépôt ----------

function erreurDepot(texte) {
  const e = $("erreur-depot");
  e.hidden = !texte;
  e.textContent = texte || "";
}

async function traiter(fichier, nomAffiche, meta) {
  erreurDepot("");
  if (fichier.size > TAILLE_MAX) {
    erreurDepot(`This file is ${nb(fichier.size / 1048576, 1)} MB. Files over 10 MB are not read. Export a lighter version of your run and try again.`);
    return;
  }
  let lu;
  try {
    lu = await lireFichier(fichier);
  } catch (e) {
    erreurDepot(e instanceof ErreurLecture ? e.message : "This file could not be read. Check that it is a GPX, FIT or TCX file.");
    return;
  }
  ouvrirResultat(nomAffiche || fichier.name, lu, meta);
}

function initDepot() {
  const depot = $("depot");
  for (const ev of ["dragenter", "dragover"]) depot.addEventListener(ev, (e) => { e.preventDefault(); depot.classList.add("survol"); });
  for (const ev of ["dragleave", "drop"]) depot.addEventListener(ev, () => depot.classList.remove("survol"));
  depot.addEventListener("drop", (e) => {
    e.preventDefault();
    const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (f) traiter(f);
  });
  // éviter que le navigateur ouvre le fichier s'il tombe à côté de la zone
  for (const ev of ["dragover", "drop"]) window.addEventListener(ev, (e) => { if (!depot.contains(e.target)) e.preventDefault(); });
  $("champ-fichier").addEventListener("change", (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) traiter(f);
    e.target.value = "";
  });
  $("autre-sortie").addEventListener("click", retourAccueil);
}

function retourAccueil() {
  session++;
  S = null;
  $("resultat").hidden = true;
  $("accueil").hidden = false;
  erreurDepot("");
  window.scrollTo(0, 0);
}

// ---------- ouverture d'un résultat ----------

function ouvrirResultat(nom, lu, meta) {
  const prep = preparer(lu.points);
  S = nouvelEtat(nom, lu, prep);
  S.meta = meta || { source: "file", nom: lu.nom || nom };
  $("accueil").hidden = true;
  $("resultat").hidden = false;
  $("nom-fichier").textContent = nom;
  $("depart-form").hidden = true;
  $("detail-portion").hidden = true;
  $("bloc-sim").hidden = true;
  $("bloc-partage").hidden = true;
  $("bloc-effets").hidden = true;
  $("note-kpis").hidden = true;
  $("plus-loin").open = false;
  $("indice-graphique").textContent = "";
  $("mode-5km").setAttribute("aria-pressed", "false");
  $("mode-mont").setAttribute("aria-pressed", "true");
  window.scrollTo(0, 0);

  if (!carteObj) {
    carteObj = creerCarte($("carte"), { survol: (i) => survol(i, "carte") });
    graphObj = creerGraphique($("graphique"), {
      survol: (i) => survol(i, "graphique"),
      selection: (i0, i1) => (i0 == null ? effacerSelection(true) : choisir(i0, i1, "graphique")),
      indice: (t) => { $("indice-graphique").textContent = t; },
    });
  }
  graphObj.selection(null);            // même fichier relancé : pas de bande de sélection héritée
  fermerBulle();
  S.P = construireProfil(prep.pts);
  rafraichirVues(true);
  rendreAvertissements();

  if (prep.aHoraires) {
    if (S.meta.source !== "strava") S.meta.cle = cleDepot(prep.departUtc, prep.kmTrace > 0 ? prep.kmTrace : S.P.kmTotal);
    if (!S.meta.date) S.meta.date = prep.departUtc || "";
    demarrer();
  } else {
    S.etat = "formulaire";
    const f = $("depart-form");
    f.hidden = false;
    if (!$("depart-date").value) $("depart-date").value = new Date().toISOString().slice(0, 10);
    f.onsubmit = (e) => {
      e.preventDefault();
      const d = $("depart-date").value, h = $("depart-heure").value;
      if (!d || !h) return;
      S.departLocal = `${d}T${h}`;
      f.hidden = true;
      lancerCalcul();
    };
    rendreSynthese();
  }
}

// Accounts on and run already scored (history of this browser, 7-day cache of the account, or the IndexTrail line
// of the Strava description): the saved result is shown, no model call. Otherwise: calculation as before.
async function demarrer() {
  const courant = S;
  rendreSynthese();
  let connu = null;
  try { connu = await resultatConnu(S.meta); } catch (_) { connu = null; }
  if (S !== courant) return;
  if (connu) montrerConnu(connu); else lancerCalcul();
}

function montrerConnu(r) {
  const p = S.prep, P = S.P;
  const km = r.km != null ? Number(r.km) : p.kmTrace > 0 ? p.kmTrace : P.kmTotal;
  const dplus = r.dplus != null ? Number(r.dplus) : P.dplus;
  S.rep = { ok: true, connu: true, index: r.index, marge_index: null, k: r.k ?? null, exigence: r.demand ?? null,
            version: r.version || null, trace: { km, dplus, km_effort: km + dplus / 100, nuit: 0 } };
  S.etat = "ok";
  rendreSynthese();
  rendreAvertissements();
  rendrePortions();
  $("bloc-sim").hidden = true;
  $("bloc-effets").hidden = true;
  const c = $("synthese-contenu");
  const n = el("p", "res-note res-connu", r.version ? `Saved result (model ${r.version}). No new calculation.`
                                                   : "Saved result, read from your Strava description. No new calculation.");
  const b = el("button", "bouton clair", "Recalculate");
  b.type = "button";
  b.addEventListener("click", () => lancerCalcul());
  c.append(n, b);
}

// ---------- appels réseau ----------

// Calcul en deux temps (API.md, suivi) : /api/calcul et /api/simuler partent avec suivi: 1. Un 202 rend un jeton,
// relancé sur /api/suivi tant que le service calcule (8 min au plus). Coupure réseau pendant le suivi : 3 essais à 2 s.
const SUIVI_ROUTES = new Set(["/api/calcul", "/api/simuler"]);
const SUIVI_MAX_MS = 8 * 60 * 1000;
const SUIVI_ESSAIS = 3, SUIVI_PAUSE_MS = 2000;
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
const enCours = (res) => res.status === 202 && !!res.json && res.json.en_cours === true && typeof res.json.suivi === "string";

async function appeler(chemin, corps, delaiMs = 120000) {
  if (!SUIVI_ROUTES.has(chemin)) return appelerUne(chemin, corps, delaiMs);
  const debut = Date.now();
  let res = await appelerUne(chemin, Object.assign({}, corps, { suivi: 1 }), delaiMs);
  let jeton = null, essais = 0;
  for (;;) {
    if (enCours(res)) { jeton = res.json.suivi; essais = 0; }
    else if (jeton && (res.reseau || res.status === 502 || res.status === 504) && essais < SUIVI_ESSAIS) { essais++; await pause(SUIVI_PAUSE_MS); }
    else return res;
    if (Date.now() - debut > SUIVI_MAX_MS) return { status: 504, ok: false, json: null, reseau: false };
    res = await appelerUne("/api/suivi", { suivi: jeton }, 70000);
  }
}

async function appelerUne(chemin, corps, delaiMs) {
  const ctl = new AbortController();
  const minuteur = setTimeout(() => ctl.abort(), delaiMs);
  try {
    const r = await fetch(chemin, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps), signal: ctl.signal });
    let json = null;
    try { json = await r.json(); } catch (_) { /* corps non JSON */ }
    return { status: r.status, ok: r.ok && !!json && json.ok !== false, json, reseau: false };
  } catch (_) {
    return { status: 0, ok: false, json: null, reseau: true };
  } finally {
    clearTimeout(minuteur);
  }
}

function texteErreur(res, sansHoraires) {
  if (res.reseau || res.status === 503 || res.status === 502 || res.status === 504) return sansHoraires ? MSG_INDISPO_K : MSG_INDISPO;
  if (res.json && res.json.message) return res.json.message;
  return sansHoraires ? MSG_INDISPO_K : MSG_INDISPO;
}

// provenance (?ref=) et identifiant aléatoire du navigateur : compteurs du journal, pour /calcul et /simuler
function marquer(c) {
  if (ref) c.ref = ref;
  c.nav = nav;
  return c;
}

function corpsCalcul(points, extra) {
  return marquer(Object.assign({ points }, extra));
}

async function lancerCalcul() {
  const courant = S;
  S.etat = "calcul";
  S.messageErreur = "";
  $("bloc-effets").hidden = true;
  rendreSynthese();
  rendrePortions();
  const p = S.prep;
  const extra = { type: S.lu.type };
  if (p.kmTrace > 0) extra.km_trace = p.kmTrace;   // distance du tracé complet (API.md) : vitesse et index
  if (p.aHoraires) { extra.depart_utc = p.departUtc; extra.duree_s = p.dureeS; } else { extra.depart_local = S.departLocal; }
  // calcul long : une ligne discrète sous l'état de calcul au-delà de 15 s
  const lent = setTimeout(() => {
    if (S !== courant || S.etat !== "calcul") return;
    S.lent = true;
    const a = document.querySelector("#synthese-contenu .attente");
    if (a && !a.querySelector(".attente-lent")) a.appendChild(el("p", "attente-lent", MSG_LENT));
  }, 15000);
  const res = await appeler("/api/calcul", corpsCalcul(p.pts, extra));
  clearTimeout(lent);
  courant.lent = false;
  if (S !== courant) return;
  if (!res.ok) {
    S.etat = "erreur";
    S.messageErreur = texteErreur(res, !p.aHoraires);
    rendreSynthese();
    rendrePortions();
    rendreAvertissements();
    return;
  }
  S.rep = res.json;
  S.etat = "ok";
  garderResultat(S.meta, res.json).catch(() => {});
  const alts = res.json.altitudes;
  if (Array.isArray(alts) && alts.length === p.pts.length) S.P = construireProfil(p.pts, alts);
  rafraichirVues(false);
  rendreSynthese();
  rendreAvertissements();
  initSimulateur();
  demanderCascade();
  preparerPartage();
}

// ---------- avertissements ----------

function rendreAvertissements() {
  const liste = [];
  if (S) {
    for (const a of S.lu.avertissements || []) liste.push(a);
    if (S.etat !== "ok" && S.P && !S.P.hasAlt) liste.push("This file has no altitude. It will be rebuilt from the terrain model during scoring.");
    if (S.rep && S.rep.avertissements) for (const a of S.rep.avertissements) liste.push(a);
  }
  const ul = $("avertissements");
  ul.hidden = !liste.length;
  ul.replaceChildren(...liste.map((t) => { const li = document.createElement("li"); li.textContent = t; return li; }));
}

// ---------- synthèse ----------

function kpi(lib, val, unite) {
  const bloc = document.createElement("div");
  bloc.className = "kpi";
  const dt = document.createElement("dt");
  dt.textContent = lib;
  const dd = document.createElement("dd");
  dd.textContent = val;
  if (unite) { const s = document.createElement("small"); s.textContent = unite; dd.appendChild(s); }
  bloc.append(dt, dd);
  return bloc;
}

function el(tag, classe, texte) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texte != null) e.textContent = texte;
  return e;
}

// ---------- bulle d'aide « Local index » ----------
// Un bouton rond « ? » à côté du libellé. Survol et focus clavier l'ouvrent, un tap ou un clic l'épingle,
// un tap ailleurs ou Échap la ferme. Une seule bulle dans <body> (position fixe, jamais coupée par un tableau qui
// défile), gardée dans l'écran.
let bulle = null, bulleBouton = null, bulleEpinglee = false;

function initBulle() {
  bulle = el("div", "bulle", TEXTE_LOCAL);
  bulle.id = "bulle-local";
  bulle.setAttribute("role", "tooltip");
  bulle.hidden = true;
  document.body.appendChild(bulle);
  document.addEventListener("pointerdown", (e) => { if (bulleBouton && !e.target.closest(".aide-bulle")) fermerBulle(); }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !bulleBouton) return;
    const b = bulleBouton;
    fermerBulle();
    b.focus({ preventScroll: true });
  });
  const suivre = () => { if (bulleBouton) placerBulle(); };
  window.addEventListener("scroll", suivre, { passive: true, capture: true });
  window.addEventListener("resize", suivre);
}

function placerBulle() {
  const b = bulleBouton;
  if (!b || !b.isConnected) { fermerBulle(); return; }
  const r = b.getBoundingClientRect();
  if (r.bottom < 0 || r.top > window.innerHeight) { fermerBulle(); return; }
  const vw = document.documentElement.clientWidth, marge = 12;
  const largeur = Math.min(300, vw - 2 * marge);
  bulle.style.width = largeur + "px";
  bulle.hidden = false;
  const x = Math.max(marge, Math.min(vw - marge - largeur, r.left + r.width / 2 - largeur / 2));
  const h = bulle.offsetHeight;
  let y = r.bottom + 8;
  if (y + h > window.innerHeight - marge && r.top - 8 - h > marge) y = r.top - 8 - h;
  bulle.style.left = Math.round(x) + "px";
  bulle.style.top = Math.round(y) + "px";
}

function ouvrirBulle(b, epingler) {
  if (bulleBouton && bulleBouton !== b) bulleBouton.setAttribute("aria-expanded", "false");
  bulleBouton = b;
  bulleEpinglee = epingler;
  b.setAttribute("aria-expanded", "true");
  placerBulle();
}

function fermerBulle() {
  if (bulleBouton) bulleBouton.setAttribute("aria-expanded", "false");
  bulleBouton = null;
  bulleEpinglee = false;
  if (bulle) bulle.hidden = true;
}

function boutonAide() {
  const b = el("button", "aide-bulle");
  b.type = "button";
  b.setAttribute("aria-label", "What is the local index?");
  b.setAttribute("aria-describedby", "bulle-local");
  b.setAttribute("aria-expanded", "false");
  b.appendChild(el("span", null, "?")).setAttribute("aria-hidden", "true");
  b.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse" && !bulleEpinglee) ouvrirBulle(b, false); });
  b.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && bulleBouton === b && !bulleEpinglee) fermerBulle(); });
  b.addEventListener("focus", () => { if (bulleBouton !== b) ouvrirBulle(b, false); });
  b.addEventListener("blur", () => { if (bulleBouton === b && !bulleEpinglee) fermerBulle(); });
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    if (bulleBouton === b && bulleEpinglee) fermerBulle(); else ouvrirBulle(b, true);
  });
  b.addEventListener("keydown", (e) => { if (e.key === "Enter") e.stopPropagation(); });
  return b;
}

// libellé « Local index » suivi de son bouton d'aide
function libelleLocal(texte = "Local index") {
  const s = el("span", "lib-aide");
  s.append(texte, boutonAide());
  return s;
}

function texteMeteo(m, nuit) {
  if (!m) return "";
  const morceaux = [];
  if (m.tmax_c != null) morceaux.push(`${nb(m.tmax_c)} °C`);
  if (m.pluie_mm != null) morceaux.push(m.pluie_mm < 0.5 ? "dry" : m.pluie_mm < 3 ? `a few drops (${nb(m.pluie_mm, 1)} mm)` : `${nb(m.pluie_mm)} mm of rain`);
  if (m.vent_kmh != null) morceaux.push(m.vent_kmh < 12 ? "light wind" : m.vent_kmh < 30 ? `wind ${nb(m.vent_kmh)} km/h` : `strong wind ${nb(m.vent_kmh)} km/h`);
  if (nuit > 0) morceaux.push(`${nb(nuit <= 1 ? nuit * 100 : nuit)} % at night`);
  return morceaux.join(", ");
}

function rendreSynthese() {
  const c = $("synthese-contenu");
  const P = S.P, p = S.prep, rep = S.rep;
  c.replaceChildren();
  const avecIndex = p.aHoraires;
  const tr = rep && rep.trace;
  // distance retenue : celle du serveur, sinon celle du tracé complet (km_trace), comme le serveur la retiendra
  const km = tr ? tr.km : p.kmTrace > 0 ? p.kmTrace : P.kmTotal;

  c.appendChild(el("p", "res-marque")).appendChild(libelleBulle("indextrail", NOM_SITE));
  if (S.etat === "ok" && rep) {
    const l = el("div", "res-index");
    let chiffre = null;
    if (avecIndex && rep.index != null) {
      chiffre = el("span", "res-chiffre", nb(rep.index));
      if (rep.marge_index != null) l.append(chiffre, el("span", "res-marge", `± ${nb(rep.marge_index)}`));
      else l.append(chiffre);
    } else {
      l.classList.add("sans-index");
      l.append(el("span", "res-chiffre", "No index"));
    }
    c.appendChild(l);
    // l'index se compte de 0 à sa valeur (mouvement.js ; rien sous mouvement réduit)
    if (chiffre && window.mouvement) window.mouvement.compter(chiffre);
    const tk = titreDifficulty();
    tk.classList.add("res-echelle-titre");
    const ech = el("div", "echelle-k");
    if (rep.k != null) {
      c.append(tk, ech);
      S.echelle = dessinerEchelle(ech, km, [{ k: rep.k, cls: "pin-jour" }]);
    }
    const je = el("div", "res-exigence");
    c.appendChild(je);
    dessinerExigence(je, exigenceDe(rep.k, rep));
    if (!avecIndex) c.appendChild(el("p", "res-note", "No timestamps in this file, so no index. k still rates the course on that day."));
  } else if (S.etat === "erreur") {
    const e = el("div", "erreur-calcul", S.messageErreur);
    e.setAttribute("role", "alert");
    c.appendChild(e);
    if (!S.refusDefinitif) {
      const b = el("button", "bouton clair", "Try again");
      b.type = "button";
      b.addEventListener("click", () => lancerCalcul());
      c.appendChild(b);
    }
  } else if (S.etat === "calcul") {
    const a = el("div", "attente");
    a.appendChild(el("p", null, avecIndex ? MSG_ATTENTE : MSG_ATTENTE_K));
    const barre = el("div", "barre-attente");
    barre.setAttribute("role", "progressbar");
    barre.setAttribute("aria-label", "Scoring");
    a.appendChild(barre);
    if (S.lent) a.appendChild(el("p", "attente-lent", MSG_LENT));
    c.appendChild(a);
  } else if (S.etat === "formulaire") {
    c.appendChild(el("p", "res-note", "This file has no timestamps. Tell us when you started so we can load that day's weather."));
  }

  const k = $("kpis");
  k.hidden = false;
  k.replaceChildren();
  const dplus = tr ? tr.dplus : P.dplus;
  const kmEff = tr ? tr.km_effort : km + P.dplus / 100;
  k.appendChild(kpi("Distance", nb(km, 1), "km"));
  k.appendChild(kpi("Gain", nb(dplus), "m"));
  if (avecIndex) {
    k.appendChild(kpi("Time", duree(p.dureeS)));
    k.appendChild(kpi("Speed", nb(km / (p.dureeS / 3600), 1), "km/h"));
    k.appendChild(kpi("Effort speed", nb(kmEff / (p.dureeS / 3600), 1), "km/h"));
  }
  k.appendChild(kpi("Effort km", nb(kmEff, 1)));
  const note = $("note-kpis");
  const meteo = rep ? texteMeteo(rep.meteo, tr ? tr.nuit : 0) : "";
  note.hidden = !meteo;
  note.textContent = meteo;
}

// ---------- vues locales (carte, graphique, passages, portions) ----------

function pastille(couleur, texte) {
  const s = document.createElement("span");
  const p = el("span", "pastille");
  p.style.background = couleur;
  s.append(p, texte);
  return s;
}

function rafraichirVues(premier) {
  const P = S.P;
  S.serie = serieVitesses(P);
  S.passages = []; // passages durs retirés (décision du 01/12)
  const n = P.n;
  const classes = new Int8Array(n);
  let legende;
  if (P.aTemps) {
    S.seuils = quantiles5(S.serie.ve);
    for (let i = 0; i < n; i++) classes[i] = classeParSeuils(S.serie.ve[i], S.seuils);
    S.couleurs = COULEURS_VITESSE;
    legende = { echelle: true };
  } else {
    const pente = penteLocale(P);
    for (let i = 0; i < n; i++) classes[i] = classeParSeuils(pente[i], SEUILS_PENTE_CARTE);
    S.couleurs = COULEURS_PENTE;
    legende = { titre: "Grade", noms: NOMS_PENTE };
  }
  S.classes = classes;
  carteObj.tracer(P, classes, S.couleurs, premier);
  const lg = $("legende");
  if (legende.echelle) {
    const bande = el("span", "echelle");
    bande.setAttribute("aria-hidden", "true");
    S.couleurs.forEach((c) => { const p = el("span", "pastille"); p.style.background = c; bande.appendChild(p); });
    lg.replaceChildren(el("span", "titre", "slower"), bande, el("span", "titre", "faster"));
  } else {
    lg.replaceChildren(el("span", "titre", legende.titre));
    legende.noms.forEach((nom, i) => lg.appendChild(pastille(S.couleurs[i], nom)));
  }
  $("aide-carte").textContent = P.aTemps ? "Colour follows your effort speed." : "Colour follows the grade.";

  graphObj.maj(P, S.serie, S.passages);
  const lgg = $("legende-graphique");
  lgg.replaceChildren();
  if (P.aTemps) {
    lgg.appendChild(pastille("#9A9A92", "Speed (km/h)"));
    lgg.appendChild(pastille("#E2506B", "Effort speed (effort km/h)"));
  }
  lgg.appendChild(pastille("#CFCDC4", "Elevation (m)"));
  lecture(null);

  rendrePassages();
  rendrePortions();
  if (S.sel) { carteObj.surligner(S.sel.i0, S.sel.i1); rendreDetail(); }
}

function lecture(i) {
  const zone = $("lecture");
  const P = S.P;
  zone.replaceChildren();
  if (i == null) {
    zone.appendChild(el("span", "conseil", matchMedia("(hover: none)").matches
      ? "Touch the chart to read values. Drag, or tap two points, to pick a section."
      : "Hover the chart to read values. Drag to pick a section."));
    return;
  }
  const ajoute = (html) => { const s = document.createElement("span"); s.innerHTML = html; zone.appendChild(s); };
  ajoute(`<b>km ${nb(P.km[i], 1)}</b>`);
  ajoute(`${nb(P.z[i])} m`);
  ajoute(`grade ${signe(S.serie.pente[i])} %`);
  if (P.aTemps) {
    if (isFinite(S.serie.v[i])) ajoute(`${nb(S.serie.v[i], 1)} km/h`);
    if (isFinite(S.serie.ve[i])) ajoute(`<b>${nb(S.serie.ve[i], 1)}</b> effort km/h`);
  }
}

function survol(i, source) {
  if (!S || !S.P) return;
  if (i == null) {
    if (source === "carte") graphObj.curseur(null);
    carteObj.placerCurseur(null);
    lecture(null);
    return;
  }
  lecture(i);
  if (source !== "graphique") graphObj.curseur(i);
  carteObj.placerCurseur(i);
}

// ---------- passages durs ----------

function textePassage(p) {
  return [
    `km ${nb(p.km_debut, 1)} to ${nb(p.km_fin, 1)}, grade ${nb(p.pente_pct)} %`,
    `${nb(p.v_effort, 1)} effort km/h, vs ${nb(p.v_attendue, 1)} usually on this grade (-${nb(p.perte_pct)} %)`,
  ];
}

function rendrePassages() {
  const liste = S.passages;
  $("bloc-passages").hidden = !liste.length;
  const ol = $("liste-passages");
  ol.replaceChildren();
  for (const p of liste) {
    const [a, b] = textePassage(p);
    const li = document.createElement("li");
    li.tabIndex = 0;
    const corps = el("div");
    corps.append(el("div", "t", a), el("div", "d", b));
    li.append(el("span", "num", String(p.rang)), corps);
    const ouvrir = () => {
      choisir(p.i0, p.i1, "passage");
      $("bloc-carte").scrollIntoView({ block: "start", behavior: "smooth" });
      setTimeout(() => carteObj.ouvrirPassage(p.rang), 500);
    };
    li.addEventListener("click", ouvrir);
    li.addEventListener("keydown", (e) => { if (e.key === "Enter") ouvrir(); });
    ol.appendChild(li);
  }
  carteObj.passages(liste, (p) => {
    const [a, b] = textePassage(p);
    return `<div class="popup-titre">Hard section ${p.rang}</div>${echapper(a)}<br>${echapper(b)}`;
  });
}

// ---------- portions ----------

function rendrePortions() {
  const P = S.P;
  const t = $("table-portions");
  const lignes = S.modePortions === "5km" ? portionsFixes(P, 5) : portionsMontees(P, 50);
  S.lignes = lignes;
  const tot = indexTotal();
  const entete = P.aTemps
    ? ["Section (km)", "Gain", "Loss", "Time", "Effort speed", "Local index"]
    : ["Section (km)", "Dist.", "Gain", "Loss", "Grade"];
  const thead = `<thead><tr>${entete.map((h) => `<th scope="col"${h === "Local index" ? ' class="th-local"' : ""}>${h}</th>`).join("")}</tr></thead>`;
  const corps = lignes.map((s, j) => {
    const choisie = S.sel && S.sel.i0 === s.i0 && S.sel.i1 === s.i1;
    const sens = s.sens ? `<span class="sens">${s.sens === "montee" ? "climb" : "descent"}</span>` : "";
    const debut = `<td>${nb(s.kmDebut, 1)} to ${nb(s.kmFin, 1)}${sens}</td>`;
    let reste;
    if (P.aTemps) {
      let idx = "";
      if (tot != null) { const v = indexLocal(P, s, tot); idx = v != null ? nb(v) : ""; } else if (S.etat === "calcul") idx = "…";
      reste = `<td>${nb(s.dplus)}</td><td>${nb(s.dmoins)}</td><td>${chrono(s.te)}</td><td>${isFinite(s.ve) ? nb(s.ve, 1) : ""}</td><td class="fort">${idx}</td>`;
    } else {
      reste = `<td>${nb(s.km, 1)}</td><td>${nb(s.dplus)}</td><td>${nb(s.dmoins)}</td><td>${signe(s.penteMoy, 1)} %</td>`;
    }
    return `<tr class="ligne${choisie ? " choisie" : ""}" data-j="${j}" tabindex="0">${debut}${reste}</tr>`;
  }).join("");
  if (bulleBouton && t.contains(bulleBouton)) fermerBulle();
  t.innerHTML = thead + `<tbody>${corps}</tbody>`;
  const thLocal = t.querySelector("th.th-local");
  if (thLocal) thLocal.replaceChildren(libelleLocal());
  t.querySelectorAll("tr.ligne").forEach((tr) => {
    const s = lignes[+tr.dataset.j];
    tr.addEventListener("click", () => choisir(s.i0, s.i1, "tableau"));
    tr.addEventListener("keydown", (e) => { if (e.key === "Enter") choisir(s.i0, s.i1, "tableau"); });
  });
  $("note-portions").textContent = P.aTemps
    ? "Time: elapsed, stops included. Local index: your index, scaled by your effort speed on the section against your average."
    : "Without timestamps, only terrain and grade are shown.";
}

function initPortions() {
  const basculer = (mode) => {
    if (!S) return;
    S.modePortions = mode;
    $("mode-5km").setAttribute("aria-pressed", String(mode === "5km"));
    $("mode-mont").setAttribute("aria-pressed", String(mode === "mont"));
    rendrePortions();
  };
  $("mode-5km").addEventListener("click", () => basculer("5km"));
  $("mode-mont").addEventListener("click", () => basculer("mont"));
}

// ---------- sélection d'une portion ----------

function choisir(i0, i1, source) {
  if (i1 <= i0) return;
  S.sel = { i0, i1 };
  if (source !== "graphique") graphObj.selection(i0, i1);
  carteObj.surligner(i0, i1);
  carteObj.ajusterVue(i0, i1, true);
  rendrePortions();
  rendreDetail();
  if (source === "graphique") {
    const s = statsPlage(S.P, i0, i1);
    const ind = indexTotal() != null ? indexLocal(S.P, s, indexTotal()) : null;
    const zone = $("indice-graphique");
    zone.replaceChildren(`Section km ${nb(s.kmDebut, 1)} to ${nb(s.kmFin, 1)}`);
    if (ind != null) zone.append(", ", libelleLocal("local index"), ` ${nb(ind)}`);
    zone.append(". ");
    const b = el("button", "lien", "See details");
    b.type = "button";
    b.addEventListener("click", () => $("detail-portion").scrollIntoView({ block: "center", behavior: "smooth" }));
    zone.appendChild(b);
  }
}

function effacerSelection(deGraphe) {
  if (!S) return;
  S.sel = null;
  if (!deGraphe) graphObj.selection(null);
  carteObj.surligner(null);
  carteObj.ajusterVue(0, S.P.n - 1, true);
  $("detail-portion").hidden = true;
  $("indice-graphique").textContent = "";
  rendrePortions();
}

function rendreDetail() {
  const d = $("detail-portion");
  if (!S.sel) { d.hidden = true; return; }
  const P = S.P;
  const { i0, i1 } = S.sel;
  const s = statsPlage(P, i0, i1);
  const tot = indexTotal();
  const local = tot != null ? indexLocal(P, s, tot) : null;
  d.hidden = false;
  if (bulleBouton && d.contains(bulleBouton)) fermerBulle();
  d.replaceChildren();
  d.appendChild(el("h3", null, `Section km ${nb(s.kmDebut, 1)} to ${nb(s.kmFin, 1)}`));
  const dl = el("dl", "kpis");
  // l'index de la section d'abord : c'est le chiffre que l'on vient chercher
  if (P.aTemps && local != null) {
    const k = kpi("Local index", nb(local));
    k.classList.add("kpi-local");
    k.querySelector("dt").replaceChildren(libelleLocal());
    dl.appendChild(k);
  }
  dl.appendChild(kpi("Distance", nb(s.km, 1), "km"));
  dl.appendChild(kpi("Gain / loss", `${nb(s.dplus)} / ${nb(s.dmoins)}`, "m"));
  if (P.aTemps) {
    dl.appendChild(kpi("Time", duree(s.te)));
    dl.appendChild(kpi("Effort speed", isFinite(s.ve) ? nb(s.ve, 1) : "", "km/h"));
  } else {
    dl.appendChild(kpi("Average grade", signe(s.penteMoy, 1), "%"));
  }
  d.appendChild(dl);

  const actions = el("div", "actions");
  const courte = s.km < KM_MIN_PORTION;
  if (P.aTemps && !courte) {
    const b = el("button", "bouton accent", "Score this section");
    b.type = "button"; b.id = "relancer";
    b.addEventListener("click", () => relancerPortion(i0, i1));
    actions.appendChild(b);
  }
  const voir = el("button", "bouton clair", "Show on map");
  voir.type = "button";
  voir.addEventListener("click", () => { carteObj.ajusterVue(i0, i1, true); $("bloc-carte").scrollIntoView({ block: "start", behavior: "smooth" }); });
  const eff = el("button", "bouton clair", "Clear selection");
  eff.type = "button";
  eff.addEventListener("click", () => effacerSelection(false));
  actions.append(voir, eff);
  d.appendChild(actions);
  // section trop courte pour le modèle complet : on le dit avant le clic, plutôt qu'après
  if (P.aTemps && courte) d.appendChild(el("p", "note-portion", `Score this section needs ${KM_MIN_PORTION}\u00a0km or more. Pick a longer section to score it with the full model.`));

  const zone = el("div");
  zone.id = "resultat-portion";
  zone.hidden = true;
  d.appendChild(zone);
  const r = S.portionRes[`${i0}-${i1}`];
  if (r) afficherResultatPortion(zone, r);
}

function afficherResultatPortion(zone, r) {
  zone.className = "resultat-portion" + (r.attente ? " attente-p" : "");
  zone.textContent = r.texte;
  zone.hidden = false;
}

async function relancerPortion(i0, i1) {
  const courant = S;
  const P = S.P;
  const s = statsPlage(P, i0, i1);
  const cle = `${i0}-${i1}`;
  const tot = indexTotal();
  const local = tot != null ? indexLocal(P, s, tot) : null;
  if (s.km < 7) {
    S.portionRes[cle] = { texte: (local != null ? `Local index ${nb(local)}. ` : "") + MSG_COURTE };
    rendreDetail();
    return;
  }
  S.portionRes[cle] = { attente: true, texte: "Scoring this section…" };
  rendreDetail();
  const b = $("relancer");
  if (b) b.disabled = true;
  const sous = pointsDePlage(P, S.prep.pts, i0, i1);
  const departMs = S.prep.t0Ms + Math.round(sous.debutS * 1000);
  const extra = { depart_utc: isoSansMs(departMs), duree_s: sous.dureeS, type: "portion" };
  // distance de la portion sur le tracé complet : écart des distances brutes cumulées à ses deux points envoyés
  const kb = S.prep.kmBrut;
  if (kb) extra.km_trace = Math.round((kb[sous.b] - kb[sous.a]) * 1000) / 1000;
  const res = await appeler("/api/calcul", corpsCalcul(sous.points, extra));
  if (S !== courant) return;
  if (res.ok) {
    const r = res.json;
    S.portionRes[cle] = { texte: `${nb(r.trace ? r.trace.km : s.km, 1)} km section scored as its own run: k ${nb(r.k, 1)}${exigenceDe(r.k, r) != null ? `, ${texteExigence(exigenceDe(r.k, r))}` : ""}${r.index != null ? `, index ${nb(r.index)} ± ${nb(r.marge_index)}` : ""}. It can differ from the local index: the model does not know what you ran before this section.` };
  } else {
    S.portionRes[cle] = { texte: texteErreur(res, false) };
  }
  if (S.sel && S.sel.i0 === i0 && S.sel.i1 === i1) rendreDetail();
}

// ---------- simulateur ----------

function creneau(heure) {
  const m = /^(\d\d):(\d\d)/.exec(heure || "");
  if (!m) return 16;
  return Math.min(47, Math.round((parseInt(m[1], 10) * 60 + parseInt(m[2], 10)) / 30));
}
function texteCreneau(c) { return `${String(Math.floor(c / 2)).padStart(2, "0")}:${c % 2 ? "30" : "00"}`; }
const borner = (v, a, b) => Math.min(b, Math.max(a, Math.round(v)));
const CURSEURS = [["s-tmax", "tmax_c"], ["s-vent", "vent_kmh"], ["s-pluie", "pluie_mm"]];

function baseDepuisCalcul(rep) {
  const m = rep.meteo || {};
  const dl = (rep.trace && rep.trace.depart_local) || "";
  return {
    tmax_c: borner(m.tmax_c != null ? m.tmax_c : 15, -10, 40),
    pluie_mm: borner(m.pluie_mm != null ? m.pluie_mm : 0, 0, 40),
    vent_kmh: borner(m.vent_kmh != null ? m.vent_kmh : 0, 0, 60),
    heure: texteCreneau(creneau(dl.slice(11, 16))),
    date: dl.slice(0, 10),
  };
}

function baseDepuisMeteo(mj, repli) {
  if (!mj) return repli;
  return {
    tmax_c: mj.tmax_c != null ? borner(mj.tmax_c, -10, 40) : repli.tmax_c,
    pluie_mm: mj.pluie_mm != null ? borner(mj.pluie_mm, 0, 40) : repli.pluie_mm,
    vent_kmh: mj.vent_kmh != null ? borner(mj.vent_kmh, 0, 60) : repli.vent_kmh,
    heure: mj.heure ? texteCreneau(creneau(mj.heure)) : repli.heure,
    date: mj.date || repli.date,
  };
}

function poserCurseurs(b) {
  $("s-tmax").value = b.tmax_c;
  $("s-pluie").value = b.pluie_mm;
  $("s-vent").value = b.vent_kmh;
  $("s-heure").value = creneau(b.heure);
  $("s-date").value = b.date;
  majSorties();
}

function majSorties() {
  $("o-tmax").textContent = `${nb($("s-tmax").value)} °C`;
  $("o-pluie").textContent = `${nb($("s-pluie").value)} mm`;
  $("o-vent").textContent = `${nb($("s-vent").value)} km/h`;
  $("o-heure").textContent = texteCreneau(+$("s-heure").value);
}

// vitesse (km/h) qui fait passer de k à l'index : index = k × v
function vitesseIndex() {
  const rep = S.rep;
  if (!S.prep.aHoraires || rep.index == null || !rep.k) return null;
  return rep.index / rep.k;
}

function interpGrille(points, x) {
  if (!points || !points.length) return null;
  if (x <= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [x1, k1] = points[i];
    const [x0, k0] = points[i - 1];
    if (x <= x1) return k0 + ((k1 - k0) * (x - x0)) / (x1 - x0 || 1);
  }
  return points[points.length - 1][1];
}

// k estimé tout de suite, à partir de la grille posée pour ce jour et cette heure
function estimerK() {
  const sim = S.sim, g = sim.grille;
  if (!g || g.date !== $("s-date").value || g.heure !== texteCreneau(+$("s-heure").value)) return null;
  let k = g.k;
  for (const [id, cle] of CURSEURS) {
    const a = interpGrille(g.points[cle], +$(id).value);
    const b = interpGrille(g.points[cle], g.base[cle]);
    if (a == null || b == null) return null;
    k += a - b;
  }
  return k;
}

function initSimulateur() {
  const rep = S.rep;
  if (!rep || !rep.contexte) { $("bloc-sim").hidden = true; return; }
  const base = baseDepuisCalcul(rep);
  S.sim = { base, jour: { k: rep.k, index: rep.index }, grille: null, exact: null, estime: null, ideal: null,
            ecarts: null, seq: 0, minuteur: null, pret: false };
  $("bloc-sim").hidden = false;
  $("sim-etat").textContent = "Loading the weather grid…";
  poserCurseurs(base);
  basculerCurseurs(false);
  const ech = $("sim-echelle");
  const km = rep.trace ? rep.trace.km : S.P.kmTotal;
  S.sim.echelle = dessinerEchelle(ech, km, []);
  rendreSim();
  demanderGrille({}, true);
}

function basculerCurseurs(actifs) {
  for (const id of ["s-tmax", "s-vent", "s-pluie", "s-heure", "s-date"]) $(id).disabled = !actifs;
}

async function demanderGrille(scenario, premier) {
  const courant = S, sim = S.sim;
  const seq = ++sim.seq;
  const corps = marquer({ contexte: S.rep.contexte, scenario, grille: 1 });
  if (S.prep.aHoraires) corps.duree_s = S.prep.dureeS;
  const res = await appeler("/api/simuler", corps);
  if (S !== courant || seq !== sim.seq) return;
  basculerCurseurs(true);
  if (!res.ok) { $("sim-etat").textContent = messageSim(res); return; }
  const j = res.json;
  const b = baseDepuisMeteo(premier ? j.meteo_jour : j.meteo_scenario, sim.base);
  if (premier) { sim.base = b; sim.jour = j.jour || sim.jour; }
  poserCurseurs(b);
  sim.grille = { k: j.scenario.k, base: b, points: j.grille || {}, date: b.date, heure: b.heure };
  sim.ideal = j.ideal;
  sim.ecarts = j.ecarts || [];
  sim.exact = premier ? null : j.scenario;
  sim.estime = null;
  sim.pret = true;
  $("sim-etat").textContent = "";
  rendreSim();
}

function messageSim(res) {
  if (res.json && res.json.message && !res.reseau) return res.json.message;
  return "The simulator is unavailable right now.";
}

function scenarioCourant() {
  const sc = {};
  const b = S.sim.base;
  const v = { tmax_c: +$("s-tmax").value, vent_kmh: +$("s-vent").value, pluie_mm: +$("s-pluie").value };
  const g = S.sim.grille ? S.sim.grille.base : b;
  for (const c of Object.keys(v)) if (v[c] !== g[c]) sc[c] = v[c];
  const h = texteCreneau(+$("s-heure").value), d = $("s-date").value;
  if (h !== b.heure) sc.heure = h;
  if (d && d !== b.date) sc.date = d;
  return sc;
}

function auCurseur() {
  if (!S || !S.sim || !S.sim.pret) return;
  majSorties();
  const sim = S.sim;
  sim.estime = estimerK();
  sim.exact = null;
  rendreSim();
  clearTimeout(sim.minuteur);
  sim.minuteur = setTimeout(confirmerSim, 350);
}

function aLaDate() {
  if (!S || !S.sim || !S.sim.pret) return;
  majSorties();
  const sim = S.sim;
  clearTimeout(sim.minuteur);
  sim.estime = null;
  sim.exact = null;
  $("sim-etat").textContent = "Loading that day's weather…";
  rendreSim();
  sim.minuteur = setTimeout(() => {
    const sc = {};
    const h = texteCreneau(+$("s-heure").value), d = $("s-date").value;
    if (h !== sim.base.heure) sc.heure = h;
    if (d && d !== sim.base.date) sc.date = d;
    if (!d) return;
    basculerCurseurs(false);
    demanderGrille(sc, false);
  }, 450);
}

async function confirmerSim() {
  const courant = S, sim = S.sim;
  const seq = ++sim.seq;
  const sc = scenarioCourant();
  const corps = marquer({ contexte: S.rep.contexte, scenario: sc });
  if (S.prep.aHoraires) corps.duree_s = S.prep.dureeS;
  const res = await appeler("/api/simuler", corps);
  if (S !== courant || seq !== sim.seq) return;
  if (!res.ok) { $("sim-etat").textContent = messageSim(res); return; }
  $("sim-etat").textContent = "";
  sim.exact = res.json.scenario;
  sim.ideal = res.json.ideal || sim.ideal;
  sim.ecarts = res.json.ecarts || sim.ecarts;
  sim.estime = null;
  rendreSim();
}

function enPoints(k) {
  const v = vitesseIndex();
  return v ? Math.round(k * v) : null;
}

function rendreSim() {
  const sim = S.sim, rep = S.rep;
  const v = vitesseIndex();
  const kSc = sim.exact ? sim.exact.k : sim.estime != null ? sim.estime : sim.grille ? sim.grille.k : rep.k;
  const enCours = !sim.exact && sim.estime != null;
  const chiffre = $("sim-chiffre"), delta = $("sim-delta"), lib = $("sim-lib");
  const ref = v ? sim.jour.index : sim.jour.k;
  const val = v ? (sim.exact && sim.exact.index != null ? sim.exact.index : enPoints(kSc)) : kSc;
  const eSc = v ? null : exigenceDe(kSc, sim.exact && sim.exact.k === kSc ? sim.exact : null);
  lib.textContent = v ? `${NOM_SITE} in these conditions` : eSc != null ? `k in these conditions, ${texteExigence(eSc)}` : "k in these conditions";
  chiffre.textContent = v ? nb(val) : nb(val, 1);
  chiffre.classList.toggle("estime", enCours);
  const d = val - ref;
  const seuil = v ? 0.5 : 0.05;
  delta.textContent = Math.abs(d) < seuil ? "same as your day" : `${signe(d, v ? 0 : 1)} vs your day`;
  delta.className = "sim-delta " + (Math.abs(d) < seuil ? "egal" : d > 0 ? "plus" : "moins");
  $("sim-retour").hidden = !(sim.exact || sim.estime != null || (sim.grille && sim.grille.date !== sim.base.date));
  const pins = [{ k: sim.jour.k, cls: "pin-jour", texte: "" }];
  if (sim.ideal && sim.ideal.k != null) pins.push({ k: sim.ideal.k, cls: "pin-ideal", texte: "" });
  if (Math.abs(kSc - sim.jour.k) >= 0.05) pins.push({ k: kSc, cls: "pin-sim", texte: "" });
  if (sim.echelle) sim.echelle.maj(pins);
}

// ---------- waterfall : d'un trail typique (même km, D+, D-, même lieu) à l'index de la sortie (points d'index) ----------
// Une demande /api/simuler à part ("waterfall": 1, même jeton signé que le simulateur, suivi géré par appeler),
// envoyée une fois le résultat principal affiché ; 50 s à 2 min côté service. Attente : squelette de même hauteur.
// Service sans waterfall (réponse sans le champ) : bloc caché. Rien ne dépend des curseurs du simulateur.
async function demanderCascade() {
  const courant = S, rep = S.rep, bloc = $("bloc-effets"), aide = $("effets-aide"), etat = $("effets-etat"), zone = $("effets");
  if (!rep || !rep.contexte || !S.prep.aHoraires || rep.index == null || !(S.prep.dureeS > 0)) { bloc.hidden = true; return; }
  // attente : aide définitive dès le départ, message posé sur le squelette (position absolue) : rien ne bouge à l'arrivée
  bloc.hidden = false;
  zone.setAttribute("aria-busy", "true");
  aide.replaceChildren(el("span", "wf-aide-ligne", AIDE_CASCADE), el("span", "wf-aide-ligne", AIDE_TYPIQUE));
  etat.textContent = MSG_CASCADE_ATTENTE;
  dessinerAttente(zone);
  const lent = setTimeout(() => { if (S === courant && zone.getAttribute("aria-busy")) etat.textContent = MSG_CASCADE_LENT; }, 150000);
  const res = await appeler("/api/simuler", marquer({ contexte: rep.contexte, duree_s: S.prep.dureeS, scenario: {}, waterfall: 1 }));
  clearTimeout(lent);
  if (S !== courant) return;
  zone.removeAttribute("aria-busy");
  etat.textContent = "";
  const w = res.json && res.json.waterfall;
  if (res.ok && !w) { bloc.hidden = true; return; }
  if (!res.ok || !w || !w.ok || !Array.isArray(w.barres) || !w.barres.length) {
    aide.textContent = "";
    zone.classList.remove("attente");
    const e = el("p", "erreur-calcul", (w && w.message) || (res.json && res.json.message && !res.reseau && res.status !== 503 ? res.json.message : MSG_CASCADE_INDISPO));
    e.setAttribute("role", "alert");
    const b = el("button", "bouton clair", "Try again");
    b.type = "button";
    b.addEventListener("click", () => demanderCascade());
    zone.replaceChildren(e, b);
    return;
  }
  dessinerCascade(zone, w);
}

function initSimControles() {
  for (const [id] of CURSEURS) $(id).addEventListener("input", auCurseur);
  $("s-heure").addEventListener("input", () => { majSorties(); });
  $("s-heure").addEventListener("change", aLaDate);
  $("s-date").addEventListener("change", aLaDate);
  $("sim-retour").addEventListener("click", () => {
    if (!S || !S.sim) return;
    const sim = S.sim;
    clearTimeout(sim.minuteur);
    $("sim-etat").textContent = "";
    poserCurseurs(sim.base);
    sim.exact = null;
    sim.estime = null;
    if (sim.grille && sim.grille.date === sim.base.date && sim.grille.heure === sim.base.heure) {
      sim.seq++;
      rendreSim();
    } else {
      basculerCurseurs(false);
      rendreSim();
      demanderGrille({}, true);
    }
  });
}

function donneesPartage() {
  const r = S.rep, tr = r.trace || {};
  const avecIndex = S.prep.aHoraires && r.index != null;
  return {
    nomSite: NOM_SITE, url: SITE_URL, P: S.P, classes: S.classes, couleurs: S.couleurs,
    k: r.k, exigence: exigenceDe(r.k, r), marge: avecIndex ? r.marge_index : r.marge_k, index: avecIndex ? r.index : null,
    km: tr.km != null ? tr.km : S.P.kmTotal, dplus: tr.dplus != null ? tr.dplus : S.P.dplus,
    dateIso: tr.depart_local || (S.prep.t0Ms ? new Date(S.prep.t0Ms).toISOString() : ""),
  };
}

function preparerPartage() {
  const d = donneesPartage();
  S.imageCanvas = fabriquerImage(d);
  const ctx = $("apercu").getContext("2d");
  ctx.clearRect(0, 0, 1080, 1080);
  ctx.drawImage(S.imageCanvas, 0, 0);
  $("texte-partage").value = textePartage(d);
  $("bloc-partage").hidden = false;
  $("partage-partager").hidden = !navigator.share;
  $("partage-confirmation").textContent = "";
}

function confirmer(t) {
  const zone = $("partage-confirmation");
  zone.textContent = t;
  setTimeout(() => { if (zone.textContent === t) zone.textContent = ""; }, 3500);
}

function initPartage() {
  const nomImage = () => `${PROJET}.png`;
  $("partage-telecharger").addEventListener("click", async () => {
    if (!S || !S.imageCanvas) return;
    const blob = await enBlob(S.imageCanvas);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = nomImage();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    confirmer("Image downloaded.");
  });
  $("partage-partager").addEventListener("click", async () => {
    if (!S || !S.imageCanvas || !navigator.share) return;
    const texte = $("texte-partage").value;
    try {
      const blob = await enBlob(S.imageCanvas);
      const fichier = new File([blob], nomImage(), { type: "image/png" });
      if (navigator.canShare && navigator.canShare({ files: [fichier] })) await navigator.share({ files: [fichier], text: texte });
      else await navigator.share({ text: texte });
    } catch (e) {
      if (e && e.name !== "AbortError") confirmer("Sharing failed. Use the download button.");
    }
  });
  $("partage-copier").addEventListener("click", async () => {
    const champ = $("texte-partage");
    try {
      await navigator.clipboard.writeText(champ.value);
      confirmer("Text copied.");
    } catch (_) {
      champ.focus(); champ.select();
      try { document.execCommand("copy"); confirmer("Text copied."); } catch (_e) { confirmer("Select the text and copy it by hand."); }
    }
  });
}

// ---------- démarrage ----------

initCommun();
if ($("app") && $("depot")) {
  ref = lireRef();
  nav = identifiantNav();
  initDepot();
  initPortions();
  initSimControles();
  initPartage();
  initBulle();
  initSources((nom, fichier, meta) => traiter(fichier, nom, meta));
  initCompte();
  initStrava();
  initMenu();
  document.querySelectorAll("[data-mcp]").forEach((e) => { e.textContent = location.origin + "/mcp"; });
  const via = new URLSearchParams(location.search).get("via");
  const cible = via && document.getElementById("via-" + via);
  if (cible) { cible.classList.add("vise"); cible.scrollIntoView({ block: "center" }); }
  sortieDemandee((nom, fichier, meta) => traiter(fichier, nom, meta), erreurDepot)
    .then((pris) => (pris ? null : reprendre()))
    .then((f) => { if (f) traiter(f, f.name); })
    .catch(() => {});
}
