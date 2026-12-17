// Accounts (an account is the Strava connection). Everything here stays off unless GET /strava/compte/etat says
// accounts are active: no history is written, no link is shown, no request other than that status call is made.
//
// History of results: localStorage "it_runs" = { v: 1, runs: { "strava:<id>" | "file:<key>": entry } }.
// Entry: source, id or cle, date, nom, km, dplus, index, demand, k, version, calcule_le, sent (sent to the account).
// When connected: on each page load, unsent entries go to the account (this is how the history kept in this browser
// joins the account at the first connection), then the account's runs (Strava runs of the last 7 days, other results)
// are merged here, and runs deleted on Strava are removed. Strava results older than 7 days live in this browser only.

const CLE = "it_runs";
const MAX_LOCAL = 2000;
const LOT = 50;
const SEPT_J = 7 * 86400;

let etatP = null;
let syncP = null;

async function appel(chemin, init) {
  try {
    const r = await fetch(chemin, { credentials: "same-origin", cache: "no-store", ...(init || {}) });
    let d = null;
    try { d = await r.json(); } catch (_) { d = null; }
    return { statut: r.status, d: d || {} };
  } catch (_) {
    return { statut: 0, d: {} };
  }
}

const poster = (route, corps) => appel("/strava/compte/" + route, {
  method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps || {}),
});

// The status is asked only where it matters (Analyze, Privacy, My runs), or on any page once this browser has been
// seen connected (marker "it_compte"). Elsewhere, anonymous visitors make no extra request.
const MARQUE = "it_compte";
const PAGES_ETAT = new Set(["/analyze", "/analyze.html", "/privacy", "/privacy.html", "/runs", "/runs.html"]);
function marque(oui) {
  try { if (oui) localStorage.setItem(MARQUE, "1"); else localStorage.removeItem(MARQUE); } catch (_) { /* private mode */ }
}
function marqueVue() {
  try { return localStorage.getItem(MARQUE) === "1"; } catch (_) { return false; }
}

// { actif, connecte }. actif false: accounts are off (variable absent, Strava closed, or service without accounts).
export function etatCompte() {
  if (!etatP) {
    if (!PAGES_ETAT.has(location.pathname) && !marqueVue()) {
      etatP = Promise.resolve({ actif: false, connecte: false, preprod: false });
    } else {
      etatP = appel("/strava/compte/etat").then(({ statut, d }) => {
        const e = {
          actif: statut === 200 && d.actif === true && d.ouvert !== false,
          connecte: statut === 200 && d.actif === true && d.connecte === true,
          preprod: d.preprod === true,
        };
        if (statut === 200) marque(e.actif && e.connecte);
        return e;
      });
    }
  }
  return etatP;
}

// ---------- local history ----------

function lire() {
  try {
    const d = JSON.parse(localStorage.getItem(CLE) || "null");
    if (d && d.v === 1 && d.runs && typeof d.runs === "object") return d;
  } catch (_) { /* unreadable: start again */ }
  return { v: 1, runs: {} };
}

function ecrire(d) {
  const cles = Object.keys(d.runs);
  if (cles.length > MAX_LOCAL) {
    cles.sort((a, b) => (d.runs[a].calcule_le || 0) - (d.runs[b].calcule_le || 0));
    for (const c of cles.slice(0, cles.length - MAX_LOCAL)) delete d.runs[c];
  }
  try { localStorage.setItem(CLE, JSON.stringify(d)); return true; } catch (_) { return false; }
}

export const cleStrava = (id) => "strava:" + String(id);
export const cleFichier = (cle) => "file:" + String(cle);

// Key of a dropped file: start time and distance, so the same run dropped again is recognised.
export function cleDepot(departUtc, km) {
  const t = Date.parse(departUtc || "");
  if (!Number.isFinite(t) || !(km > 0)) return null;
  return `f_${Math.round(t / 1000)}_${Math.round(km * 10)}`;
}

export function historique() { return Object.values(lire().runs); }

export function effacerHistorique() {
  try { localStorage.removeItem(CLE); } catch (_) { /* private mode */ }
  marque(false);
}

function cleDe(r) {
  return r.source === "strava" ? cleStrava(r.id) : cleFichier(r.cle);
}

function ligneServeur(r, source) {
  const e = {
    source, date: r.date || "", nom: r.nom || "", km: r.km ?? null, dplus: r.dplus ?? null, index: r.index,
    demand: r.demand ?? null, k: r.k ?? null, version: r.version || null, calcule_le: r.calcule_le || 0, sent: true,
  };
  if (source === "strava") e.id = String(r.id); else e.cle = String(r.cle);
  return e;
}

// ---------- known results ----------

// Saved result of a run, or null. Strava: this browser first, then the account (its 7-day cache, else the
// IndexTrail line in the Strava description: 1 read, no calculation). Files: this browser only.
export async function resultatConnu(meta) {
  if (!meta) return null;
  const e = await etatCompte();
  if (!e.actif) return null;
  const cle = meta.source === "strava" ? cleStrava(meta.id) : meta.cle ? cleFichier(meta.cle) : null;
  if (!cle) return null;
  const local = lire().runs[cle];
  if (local && local.index != null) return local;
  if (meta.source !== "strava" || !e.connecte || !/^\d{1,20}$/.test(String(meta.id))) return null;
  const { statut, d } = await appel("/strava/compte/ligne?id=" + encodeURIComponent(meta.id));
  if (statut !== 200 || !d.trouve || !d.run) return null;
  const r = ligneServeur(d.run, "strava");
  const h = lire();
  h.runs[cle] = r;
  ecrire(h);
  return r;
}

// After a successful calculation: kept in this browser, and sent to the account when connected.
export async function garderResultat(meta, rep) {
  if (!meta || !rep || rep.index == null) return;
  const e = await etatCompte();
  if (!e.actif) return;
  const tr = rep.trace || {};
  const r = {
    source: meta.source === "strava" ? "strava" : "file", date: meta.date || "", nom: meta.nom || "",
    km: tr.km ?? null, dplus: tr.dplus ?? null, index: Math.round(rep.index), demand: rep.exigence ?? null,
    k: rep.k ?? null, version: rep.version || null, calcule_le: Math.floor(Date.now() / 1000), sent: false,
  };
  if (r.source === "strava") r.id = String(meta.id); else r.cle = String(meta.cle || "");
  if (r.source === "file" && !r.cle) return;
  const h = lire();
  h.runs[cleDe(r)] = r;
  ecrire(h);
  if (e.connecte) await envoyer([r]);
}

// Strava results older than 7 days never go to the account: they stay here.
const envoyable = (r, maintenant) => r.source !== "strava" || (r.calcule_le || 0) >= maintenant - SEPT_J + 60;

async function envoyer(liste) {
  const maintenant = Date.now() / 1000;
  const a = liste.filter((r) => !r.sent && envoyable(r, maintenant));
  for (let i = 0; i < a.length; i += LOT) {
    const lot = a.slice(i, i + LOT);
    const { statut } = await poster("resultat", { runs: lot.map(({ sent, ...x }) => x) });
    if (statut !== 200) return false;
    const h = lire();
    for (const r of lot) if (h.runs[cleDe(r)]) h.runs[cleDe(r)].sent = true;
    ecrire(h);
  }
  return true;
}

// Once per page: unsent results go to the account, then the account's runs come back here.
export function synchroniser() {
  if (!syncP) syncP = (async () => {
    const e = await etatCompte();
    if (!e.actif || !e.connecte) return { ok: false, compte: e };
    await envoyer(historique());
    const { statut, d } = await appel("/strava/compte/runs");
    if (statut !== 200 || d.connecte === false) return { ok: false, compte: e };
    const h = lire();
    for (const r of d.strava || []) {
      const c = cleStrava(r.id);
      if (!h.runs[c] || (h.runs[c].calcule_le || 0) <= (r.calcule_le || 0)) h.runs[c] = ligneServeur(r, "strava");
    }
    for (const r of d.hors || []) {
      const c = cleFichier(r.cle);
      if (!h.runs[c]) h.runs[c] = ligneServeur(r, "file");
    }
    for (const id of d.supprimees || []) delete h.runs[cleStrava(id)];
    ecrire(h);
    return { ok: true, compte: e };
  })();
  return syncP;
}

export async function supprimerCompte() {
  const { statut, d } = await poster("supprimer", {});
  if (statut === 200 && d.ok) {
    effacerHistorique();
    return { ok: true, efface: d.efface || [], strava: d.strava || "" };
  }
  return { ok: false, message: d.message || "Your account could not be deleted. Try again in a minute." };
}

// ---------- page elements ----------

// [data-compte] / [data-sans-compte] blocks when accounts are on; "My runs" link in the header once connected.
export async function initCompte() {
  const e = await etatCompte();
  document.querySelectorAll("[data-compte]").forEach((x) => { x.hidden = !e.actif; });
  document.querySelectorAll("[data-sans-compte]").forEach((x) => { x.hidden = e.actif; });
  if (!e.actif || !e.connecte) return e;        // anonymous visitors see the site exactly as before
  document.documentElement.classList.add("avec-compte");
  const nav = document.querySelector(".entete nav");
  if (nav && !nav.querySelector(".nav-compte")) {
    const a = document.createElement("a");
    a.className = "nav-texte nav-compte";
    a.href = "/runs";
    a.textContent = "My runs";
    if (location.pathname === "/runs" || location.pathname === "/runs.html") a.setAttribute("aria-current", "page");
    const cta = nav.querySelector(".cta");
    nav.insertBefore(a, cta || null);
  }
  const pied = document.querySelector(".pied nav");
  if (pied && !pied.querySelector("a[href='/runs']")) {
    const a = document.createElement("a");
    a.href = "/runs";
    a.textContent = "My runs";
    pied.insertBefore(a, pied.children[1] || null);
  }
  synchroniser();
  return e;
}
