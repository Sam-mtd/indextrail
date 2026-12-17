// Sources connectées (Strava, COROS, Polar) : état des connecteurs et liste centrale des sorties trail.
// La liste ne vit que sur /analyze (bloc #seances, hauteur fixe, défilement interne). Sur /connectors, pas de #seances :
// on montre l'état de connexion et un lien vers /analyze, sans aucun appel de liste.
// Le serveur ne fait que relayer : la liste des sorties, puis le fichier choisi, lu ici comme un fichier déposé.
// Règle du 01/12 : on ne montre que les sorties à 10 m de D+ par km ou plus (seuil trail du projet).
// COROS : 50 fichiers par jour et par compte. La liste n'en télécharge aucun (D+ lu dans le résumé texte de la
// sortie, /coros/resume) ; seul « Analyze » télécharge, une fois : le fichier reste ensuite dans ce navigateur.
import { nb, dateLongue, echapper } from "./format.js";
import { SEUIL_TRAIL_M_KM } from "./marque.js";
import { lireFichier, garderFichier } from "./cache_fit.js";

const SOURCES = [
  // appli Strava partagée IndexTrail (code Beta), jeton côté serveur ; ici lecture seulement (l'écriture de la ligne,
  // si l'athlète l'a acceptée, se fait sur le serveur par le webhook)
  { id: "strava-beta", li: "via-strava", nom: "Strava", base: "/strava/shared", ext: "gpx",
    fichier: (s) => `/strava/shared/fichier?id=${encodeURIComponent(s.label)}` },
  // « Use your own Strava app » retiré le 09/12 : seule l'appli partagée reste.
  { id: "coros", li: "via-coros", nom: "COROS", base: "/coros", ext: "fit", garde: true,
    fichier: (s) => `/coros/fit?label=${encodeURIComponent(s.label)}&sport=${encodeURIComponent(s.sport)}`,
    resume: (s) => `/coros/resume?label=${encodeURIComponent(s.label)}&sport=${encodeURIComponent(s.sport)}` },
  { id: "polar", li: "via-polar", nom: "Polar", base: "/polar", ext: "fit",
    fichier: (s) => `/polar/fit?id=${encodeURIComponent(s.label)}` },
];
const PAR_ID = Object.fromEntries(SOURCES.map((s) => [s.id, s]));

// What the result page needs to find a saved result of a Strava run (accounts, compte.js). Other sources: none.
function metaDe(src, s) {
  if (src.id !== "strava-beta") return undefined;
  return { source: "strava", id: String(s.label), nom: s.nom || "", date: s.debut ? new Date(s.debut * 1000).toISOString() : "" };
}

// Pastille de source de la liste des sorties : vrai logo (Strava : toujours le lockup « Compatible with Strava »).
const LOGOS = {
  Strava: `<span class="lm lm-strava-pile"><img src="/assets/logos/strava-compatible-stack-orange.svg" alt="Compatible with Strava" width="69" height="23"></span>`,
  COROS: `<span class="lm lm-coros"><span class="an-co-marque">COROS</span></span>`,
  Polar: `<span class="lm lm-polar"><span class="an-co-marque">Polar</span></span>`,
};

const MESSAGES_RETOUR = {
  ok: (n, avecListe) => (avecListe ? `${n} is connected. Your recent trail runs are listed here.` : `${n} is connected. Your recent trail runs are waiting on Analyze.`),
  refus: (n) => `You declined access at ${n}. Nothing was read.`,
  expire: (n) => `Connecting to ${n} took too long. Try again.`,
  erreur: (n) => `${n} did not confirm the connection. Try again in a moment.`,
  "trop-long": (n) => `${n} said yes, but its access key is too long for your browser. The problem is on our side, nothing was read.`,
};

// « Show more runs » : fenêtres de 30 jours remontées une à une jusqu'à 3 nouvelles sorties affichables, 4 fenêtres
// de plus, ou plus rien. Échec passager (réseau, 502, 503, 504) : un nouvel essai après 1,5 s.
const PLUS_LIBELLE = "Show more runs";
const PLUS_VISEES = 3, PLUS_FENETRES = 4;
const PASSAGERS = new Set([0, 502, 503, 504]);
const PAUSE_ESSAI_MS = 1500;
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));

const $ = (id) => document.getElementById(id);
const doux = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth");

async function lireJson(url, init) {
  const r = await fetch(url, { credentials: "same-origin", cache: "no-store", ...(init || {}) });
  let d = null;
  try { d = await r.json(); } catch (_) { /* pas de JSON */ }
  return { statut: r.status, d: d || {} };
}

function jourIso(debut) {
  const d = new Date(debut * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const dateDe = (s) => (s.debut ? dateLongue(jourIso(s.debut)) : "");
function dateCourte(s) {
  if (!s.debut) return "";
  const d = new Date(s.debut * 1000);
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

// ---------- D+ manquant (COROS ne le donne pas dans sa liste) : lu dans le résumé de la sortie, gardé en cache ----------
const fichiers = new Map();          // clé -> File, pour que « Analyze » parte sans second téléchargement
const cleDe = (src, s) => `${src.id}:${s.label}`;
function dplusCache(cle) {
  try { const v = localStorage.getItem("it_dplus_" + cle); return v == null ? null : Number(v); } catch (_) { return null; }
}
function garderDplus(cle, v) { try { localStorage.setItem("it_dplus_" + cle, String(Math.round(v))); } catch (_) { /* privé */ } }

// fichiers COROS téléchargés par ce navigateur, par jour UTC (pour expliquer la limite de COROS)
const CLE_COMPTE = "it_coros_fichiers_jour";
const jourUtc = () => new Date().toISOString().slice(0, 10);
function fichiersDuJour() {
  try { const v = JSON.parse(localStorage.getItem(CLE_COMPTE) || "null"); return v && v.jour === jourUtc() ? Number(v.n) || 0 : 0; } catch (_) { return 0; }
}
function compterFichier() {
  try { localStorage.setItem(CLE_COMPTE, JSON.stringify({ jour: jourUtc(), n: fichiersDuJour() + 1 })); } catch (_) { /* privé */ }
}
const messageQuota = () => `COROS limit reached: 50 run files per day per COROS account. This browser used ${fichiersDuJour()} today. Apps connected to your COROS account count too. Try again tomorrow.`;

// seul chemin vers un fichier de sortie : mémoire de la page, puis fichiers gardés (COROS), puis réseau
async function telecharger(src, s) {
  const cle = cleDe(src, s);
  if (fichiers.has(cle)) return fichiers.get(cle);
  const garde = src.garde ? await lireFichier(cle) : null;
  if (garde) { fichiers.set(cle, garde); return garde; }
  const r = await fetch(src.fichier(s), { credentials: "same-origin", cache: "no-store" });
  if (!r.ok) {
    let texte = `${src.nom} did not return the file for this run.`;
    try { const d = await r.json(); if (d.message) texte = d.message; } catch (_) { /* binaire */ }
    if (src.id === "coros" && r.status === 429) texte = messageQuota();
    const e = new Error(texte); e.statut = r.status; throw e;
  }
  const f = new File([await r.blob()], `${src.id}-${s.label}.${src.ext}`, { type: "application/octet-stream" });
  fichiers.set(cle, f);
  if (src.id === "coros") compterFichier();
  if (src.garde) await garderFichier(cle, f);
  return f;
}

// ---------- liste centrale ----------
export function initSources(ouvrir) {
  const zone = $("seances");
  const q = new URLSearchParams(location.search);
  const retourId = q.get("source");
  const avecListe = Boolean(zone);     // false sur /connectors : aucune liste, aucun appel de liste
  const etat = {};                     // id -> { connecte, suivant, fenetres, sorties: [], gen, lu }
  let generation = 0;                  // chaque rechargement de la liste d'une source change e.gen
  const message = (texte, erreur = false, lien = null) => {
    const m = $("source-message");
    if (!m) return;
    m.hidden = !texte;
    m.textContent = texte || "";
    m.classList.toggle("erreur", erreur);
    if (texte && lien) {
      const a = document.createElement("a");
      a.className = "lien";
      a.href = lien.href;
      a.textContent = lien.texte;
      m.append(" ", a);
    }
  };

  document.querySelectorAll("[data-mcp]").forEach((n) => { n.textContent = location.origin + "/mcp"; });

  function marquer(src, connecte) {
    const li = $(src.li);
    if (!li) return;
    const ids = new Set(li.dataset.connecte ? li.dataset.connecte.split(" ") : []);
    if (connecte) ids.add(src.id); else ids.delete(src.id);
    if (ids.size) li.dataset.connecte = [...ids].join(" "); else delete li.dataset.connecte;
    let b = li.querySelector(".an-co-connecte");
    if (ids.size && !b) {
      b = document.createElement("span");
      b.className = "an-co-connecte";
      b.innerHTML = `<span class="co-ok">Connected</span><button type="button" class="lien">Disconnect</button>`;
      b.querySelector("button").setAttribute("aria-label", `Disconnect ${src.nom}`);
      b.querySelector("button").addEventListener("click", () => deconnecter(li));
      li.querySelector(".an-co-tete")?.appendChild(b) || li.appendChild(b);
    }
    if (!ids.size && b) b.remove();
    // page Connectors : une source connectée mène à /analyze, où se trouve la liste
    let suite = li.querySelector(".an-co-suite");
    if (!avecListe && ids.size && !suite) {
      suite = document.createElement("div");
      suite.className = "an-co-suite";
      suite.innerHTML = `<a class="bouton accent" href="/analyze">Analyze your runs</a>`;
      li.appendChild(suite);
    }
    if (!ids.size && suite) suite.remove();
  }

  async function deconnecter(li) {
    for (const src of SOURCES.filter((x) => x.li === li.id && etat[x.id]?.connecte)) {
      await lireJson(`${src.base}/deconnecter`, { method: "POST" }).catch(() => null);
      etat[src.id] = { connecte: false, sorties: [], gen: ++generation };
      marquer(src, false);
      message(`Disconnected. ${src.nom} no longer gives us access to your account.`);
    }
    rendre();
  }

  function toutes() {
    const vues = new Set(), out = [];
    for (const src of SOURCES) {
      for (const s of etat[src.id]?.sorties || []) {
        const cle = src.nom + ":" + s.label;               // même activité via les deux voies Strava : une seule ligne
        if (vues.has(cle)) continue;
        vues.add(cle);
        out.push({ src, s });
      }
    }
    return out.sort((a, b) => (b.s.debut || 0) - (a.s.debut || 0));
  }

  const pente = (s) => (s.km > 0 && s.dplus != null ? s.dplus / s.km : null);
  // sorties trail que rendre() affiche (D+ inconnu compris : la ligne reste visible)
  const affichables = () => toutes().filter(({ s }) => s.course && !(pente(s) != null && pente(s) < SEUIL_TRAIL_M_KM)).length;

  function rendre() {
    if (!zone) return;
    const connectes = SOURCES.filter((x) => etat[x.id]?.connecte);
    // le bloc reste toujours là : état vide (connecter ou déposer un fichier) tant que rien n'est connecté
    zone.dataset.etat = connectes.length ? "liste" : "vide";
    zone.querySelector(".seances-sous").hidden = !connectes.length;
    const liste = zone.querySelector(".seances-liste");
    if (!connectes.length) {
      liste.replaceChildren();
      zone.querySelector(".seances-vide").hidden = true;
      zone.querySelector(".seances-note").hidden = true;
      zone.querySelector(".seances-plus").hidden = true;
      return;
    }
    const lignes = [];
    let plates = 0, attente = 0, autres = 0;
    for (const { src, s } of toutes()) {
      if (!s.course) { autres++; continue; }
      const p = pente(s);
      if (p == null && s.dplusEnCours) { attente++; continue; }
      if (p != null && p < SEUIL_TRAIL_M_KM) { plates++; continue; }
      lignes.push({ src, s, p });
    }
    const noms = [...new Set(connectes.map((x) => x.nom))];
    zone.querySelector(".seances-sources").textContent = noms.join(" and ");
    const haut = liste.scrollTop;          // la liste est redessinée à chaque D+ lu : on garde la position de lecture
    liste.replaceChildren(...lignes.map(({ src, s, p }) => ligne(src, s, p)));
    liste.scrollTop = haut;
    const vide = zone.querySelector(".seances-vide");
    const enLecture = connectes.some((x) => !etat[x.id].lu);
    vide.hidden = lignes.length > 0 || attente > 0;
    const fen = Math.max(...connectes.map((x) => etat[x.id].fenetres || 1));
    const encore = connectes.some((x) => etat[x.id].suivant);
    vide.textContent = enLecture ? "Loading your runs…" : `No trail run in the last ${30 * fen} days.${encore ? " Show more runs looks further back." : ""}`;
    const note = zone.querySelector(".seances-note");
    const morceaux = [];
    if (attente) morceaux.push(`Reading the climbing of ${attente} ${attente > 1 ? "runs" : "run"} from COROS.`);
    if (plates) morceaux.push(`${plates} flatter ${plates > 1 ? "runs" : "run"} hidden (under ${SEUIL_TRAIL_M_KM} m of climbing per km).`);
    if (autres) morceaux.push(`${autres} other ${autres > 1 ? "activities" : "activity"} hidden.`);
    note.textContent = morceaux.join(" ");
    note.hidden = !morceaux.length;
    zone.querySelector(".seances-periode").textContent = `Last ${30 * fen} days`;
    const plus = zone.querySelector(".seances-plus");
    plus.hidden = !encore;
  }

  function ligne(src, s, p) {
    const li = document.createElement("li");
    li.className = "seance";
    li.dataset.cle = cleDe(src, s);
    li.innerHTML = `
      <span class="seance-date"><time datetime="${s.debut ? jourIso(s.debut) : ""}">${echapper(dateCourte(s))}</time></span>
      <span class="seance-nom">${echapper(s.nom || "Run")}</span>
      <span class="seance-km"><b>${s.km != null ? nb(s.km, 1) : ""}</b> km</span>
      <span class="seance-dplus"><b>${s.dplus != null ? nb(s.dplus) : ""}</b> m D+</span>
      <span class="seance-pente">${p != null ? nb(p) + " m/km" : ""}</span>
      <span class="seance-source">${LOGOS[src.nom] || echapper(src.nom)}</span>
      <button type="button" class="bouton clair seance-go">Analyze</button>`;
    li.querySelector(".seance-nom").title = `${s.nom || "Run"}, ${dateDe(s)}`;
    li.querySelector("button").setAttribute("aria-label", `Analyze ${s.nom || "this run"}, ${dateDe(s)}`);
    li.querySelector("button").addEventListener("click", () => analyser(src, s, li));
    return li;
  }

  async function analyser(src, s, li) {
    const btn = li.querySelector("button");
    btn.disabled = true;
    btn.textContent = "Fetching…";
    message("");
    try {
      const f = await telecharger(src, s);
      await ouvrir(`${s.nom || "Run"}, ${dateDe(s)} (${src.nom})`, f, metaDe(src, s));
    } catch (e) {
      if (e.statut === 401) { etat[src.id].connecte = false; etat[src.id].sorties = []; marquer(src, false); rendre(); }
      message(e.statut ? e.message : `${src.nom} is not responding. Try again in a minute.`, true);
    } finally {
      btn.disabled = false;
      btn.textContent = "Analyze";
    }
  }

  // COROS : D+ absent de la liste, lu dans le résumé de chaque sortie (/coros/resume, jamais le fichier),
  // deux à la fois, mis en cache. Une sortie n'est demandée qu'une fois par page, même si la liste s'allonge.
  async function completer(src) {
    if (!src.resume) return;
    const e = etat[src.id];
    const file = (e.sorties || []).filter((s) => s.course && s.dplus == null && !s.dplusEnCours && !s.dplusLu);
    for (const s of file) {
      const c = dplusCache(cleDe(src, s));
      if (c != null) s.dplus = c; else s.dplusEnCours = true;
    }
    rendre();
    const restants = file.filter((s) => s.dplusEnCours);
    const travail = async () => {
      while (restants.length) {
        const s = restants.shift();
        if (etat[src.id] !== e || !e.connecte) { s.dplusEnCours = false; continue; }
        const { statut, d } = await lireJson(src.resume(s)).catch(() => ({ statut: 0, d: {} }));
        s.dplusEnCours = false;
        s.dplusLu = true;
        if (statut === 200 && d.ok) {
          if (d.dplus != null && Number.isFinite(Number(d.dplus))) { s.dplus = Number(d.dplus); garderDplus(cleDe(src, s), s.dplus); }
          if (!(s.km > 0) && Number(d.km) > 0) s.km = Number(d.km);
        } else if (statut === 401 && etat[src.id] === e) {
          e.connecte = false; e.sorties = []; marquer(src, false);
          message(d.message || `Your ${src.nom} connection expired. Connect again.`, true);
        }                                  // sinon : la ligne reste visible sans D+
        rendre();
      }
    };
    await Promise.all([travail(), travail()]);
  }

  // une fenêtre de 30 jours. Rend "ok", "echec", "expire" (401) ou "perime" (liste rechargée entre-temps : ignorée)
  async function charger(src, fin) {
    const e = etat[src.id];
    if (!fin) e.gen = ++generation;
    const gen = e.gen;
    const url = `${src.base}/sorties${fin ? "?fin=" + fin : ""}`;
    let { statut, d } = await lireJson(url).catch(() => ({ statut: 0, d: {} }));
    if (PASSAGERS.has(statut) && etat[src.id] === e && e.gen === gen) {
      await pause(PAUSE_ESSAI_MS);
      if (etat[src.id] === e && e.gen === gen) ({ statut, d } = await lireJson(url).catch(() => ({ statut: 0, d: {} })));
    }
    if (etat[src.id] !== e || e.gen !== gen) return "perime";
    if (statut === 401) { e.connecte = false; marquer(src, false); message(d.message || `Your ${src.nom} connection expired. Connect again.`, true); rendre(); return "expire"; }
    if (statut !== 200 || !d.ok) {
      e.lu = true;
      rendre();
      const texte = PASSAGERS.has(statut) || !d.message
        ? `${src.nom} is not responding. The runs already listed are still here. Try again in a minute.`
        : d.message;
      message(texte, true);
      return "echec";
    }
    const sorties = (d.sorties || []).map((s) => ({ ...s, km: s.km != null ? Number(s.km) : null, dplus: s.dplus != null ? Number(s.dplus) : null }));
    e.sorties = fin ? [...e.sorties, ...sorties] : sorties;
    e.fenetres = fin ? (e.fenetres || 1) + 1 : 1;
    e.suivant = d.suivant || null;
    e.lu = true;
    rendre();
    if (sorties.some((s) => s.dplus == null)) completer(src);
    return "ok";
  }

  let plusEnCours = false;
  async function plus(btn) {
    if (plusEnCours) return;
    plusEnCours = true;
    btn.disabled = true;
    btn.textContent = "Loading…";
    btn.setAttribute("aria-busy", "true");
    message("");
    const liste = zone.querySelector(".seances-liste");
    const deja = new Set([...liste.children].map((x) => x.dataset.cle));
    try {
      const avant = affichables();
      for (let i = 0; i < PLUS_FENETRES; i++) {
        const srcs = SOURCES.filter((x) => etat[x.id]?.connecte && etat[x.id].suivant);
        if (!srcs.length) break;
        const res = await Promise.all(srcs.map((x) => charger(x, etat[x.id].suivant)));
        if (res.some((r) => r !== "ok")) break;
        if (affichables() - avant >= PLUS_VISEES) break;
      }
      // les sorties arrivent sous les autres : la liste (pas la page) défile doucement jusqu'à la première nouvelle
      const nouvelle = [...liste.children].find((x) => !deja.has(x.dataset.cle));
      if (nouvelle) liste.scrollTo({ top: nouvelle.offsetTop - liste.firstElementChild.offsetTop, behavior: doux() });
    } finally {
      plusEnCours = false;
      btn.disabled = false;
      btn.textContent = PLUS_LIBELLE;
      btn.removeAttribute("aria-busy");   // pas de rendre() ici : charger() l'a fait si la liste a changé
    }
  }

  if (zone) {
    const b = zone.querySelector(".seances-plus");
    b.textContent = PLUS_LIBELLE;
    b.addEventListener("click", () => plus(b));
  }

  const pret = Promise.all(SOURCES.map(async (src) => {
    const { statut, d } = await lireJson(`${src.base}/etat`).catch(() => ({ statut: 0, d: {} }));
    const ouvert = statut === 200 && d.ouvert;
    if (!src.id.startsWith("strava")) {
      if ($(src.li)) $(src.li).classList.toggle("clos", !ouvert);
      document.querySelectorAll(`[data-src-lien="${src.id}"]`).forEach((a) => { a.hidden = !ouvert; });
    }
    if (!ouvert) return;                                    // connecteur fermé : rien à montrer
    const retour = retourId === src.id ? q.get(src.id) : null;
    if (retour && MESSAGES_RETOUR[retour]) {
      const lien = retour === "ok" && !avecListe ? { href: "/analyze", texte: "Analyze your runs" } : null;
      message(MESSAGES_RETOUR[retour](src.nom, avecListe), retour !== "ok", lien);
    }
    etat[src.id] = { connecte: Boolean(d.connecte), sorties: [], gen: ++generation };
    marquer(src, Boolean(d.connecte));
    if (d.connecte && avecListe) {
      rendre();                                             // « Loading your runs… » pendant la première fenêtre
      await charger(src, null);
      if (retour === "ok") zone.scrollIntoView({ block: "start", behavior: doux() });
    }
  }));
  rendre();

  if (q.has("source")) {
    const garder = new URLSearchParams(location.search);
    for (const k of ["source", ...SOURCES.map((s) => s.id)]) garder.delete(k);
    history.replaceState(null, "", location.pathname + (garder.toString() ? "?" + garder : "") + location.hash);
  }
  return pret;
}

// /analyze?run=coros:123&sport=100&t=…&nom=… : sortie choisie depuis la page Connectors
export async function sortieDemandee(ouvrir, erreur) {
  const q = new URLSearchParams(location.search);
  const run = q.get("run");
  if (!run) return false;
  const i = run.indexOf(":");
  const src = PAR_ID[run.slice(0, i)];
  history.replaceState(null, "", location.pathname);
  if (!src) return false;
  const s = { label: run.slice(i + 1), sport: q.get("sport") || "", debut: Number(q.get("t")) || null, nom: q.get("nom") || "Run" };
  try {
    const f = await telecharger(src, s);
    await ouvrir(`${s.nom}, ${dateDe(s)} (${src.nom})`, f, metaDe(src, s));
    return true;
  } catch (e) {
    erreur(e.statut ? e.message : `${src.nom} is not responding. Try again in a minute.`);
    return false;
  }
}
