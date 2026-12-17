// /admin/stats : statistiques d'IndexTrail. Même accès que /admin/strava :
// Basic Auth, utilisateur « admin », mot de passe = secret ADMIN_STRAVA_MDP du projet Pages (copie dans
// the server's secrets file). La page est rendue ici, jamais servie depuis public/.
//   GET  /admin/stats          page
//   GET  /admin/stats/donnees  résumé JSON, relayé au service jalon-api (GET /stats, site/serveur/audience.py) ;
//                              ?depuis=AAAA-MM-JJ[THH:MM] (UTC) : autre date de départ (défaut 09/12 12h40 Paris,
//                              ). La page /admin/stats?depuis=... le transmet.
//   POST /admin/stats/equipe   { nav, oui } : marque ce navigateur « équipe » (nous), relayé à jalon-api (/equipe)
import { refusApercu } from "../../../lib/apercu.js";

function egal(a, b) {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

function autorise(request, env) {
  if (!env.ADMIN_STRAVA_MDP) return false;
  const h = request.headers.get("Authorization") || "";
  if (!h.startsWith("Basic ")) return false;
  let t = "";
  try { t = atob(h.slice(6)); } catch (_) { return false; }
  const i = t.indexOf(":");
  return i > 0 && t.slice(0, i) === "admin" && egal(t.slice(i + 1), env.ADMIN_STRAVA_MDP);
}

const ENTETES = { "cache-control": "no-store", "X-Robots-Tag": "noindex, nofollow" };
const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s, headers: { ...ENTETES, "content-type": "application/json" } });
const refus = () => new Response("Authentication required.", {
  status: 401, headers: { ...ENTETES, "WWW-Authenticate": 'Basic realm="IndexTrail admin", charset="UTF-8"' },
});

async function service(env, chemin, corps) {
  const r = await fetch(env.JALON_API_URL + chemin, {
    method: corps === undefined ? "GET" : "POST",
    body: corps === undefined ? undefined : JSON.stringify(corps),
    headers: { "content-type": "application/json", "x-jalon-secret": env.JALON_SECRET },
    signal: AbortSignal.timeout(20000),
  });
  if (!(r.headers.get("content-type") || "").includes("json")) throw new Error("réponse");
  return { statut: r.status, d: await r.json() };
}

export async function onRequest({ request, env, params }) {
  const apercu = refusApercu(request);
  if (apercu) return apercu;
  if (!autorise(request, env)) return refus();
  const route = (params.route || []).join("/");
  if (route === "donnees" || route === "equipe") {
    if (!env.JALON_API_URL || !env.JALON_SECRET) return json({ ok: false, erreur: "relay not configured" }, 503);
    try {
      if (route === "donnees") {
        const dep = new URL(request.url).searchParams.get("depuis") || "";
        const q = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(dep) ? "?depuis=" + dep : "";
        const r = await service(env, "/stats" + q);
        return json(r.d, r.statut);
      }
      if (request.method !== "POST") return json({ ok: false }, 405);
      const o = request.headers.get("Origin");
      if (o && o !== new URL(request.url).origin) return json({ ok: false, erreur: "forbidden" }, 403);
      let d = {};
      try { d = await request.json(); } catch (_) { /* vide */ }
      const r = await service(env, "/equipe", { nav: String(d.nav || ""), oui: d.oui !== false });
      return json(r.d, r.statut);
    } catch (_) {
      return json({ ok: false, erreur: "server unreachable" }, 503);
    }
  }
  if (route !== "") return json({ ok: false }, 404);
  return new Response(PAGE, {
    headers: { ...ENTETES, "content-type": "text/html; charset=utf-8", "X-Frame-Options": "DENY" },
  });
}

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Stats, IndexTrail</title>
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/style.css"><link rel="stylesheet" href="/assets/v2.css">
<style>
 main{max-width:960px;margin:0 auto;padding:40px 24px 80px}
 h1{font-size:30px;margin:0 0 6px} h2{font-size:19px;margin:40px 0 12px;padding-bottom:8px;border-bottom:1px solid var(--trait,#e4ddd2)}
 .note{font-size:14px;color:var(--gris,#6b645b);margin:6px 0}
 .onglets{display:flex;gap:6px;margin:22px 0 14px;flex-wrap:wrap}
 .onglets button{font:inherit;font-size:14px;padding:7px 14px;border:1px solid #cfc6b8;border-radius:999px;background:#fff;color:#14150F;cursor:pointer}
 .onglets button[aria-pressed=true]{background:#14150F;border-color:#14150F;color:#fff}
 .cartes{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
 .carte{border:1px solid #e4ddd2;border-radius:10px;padding:14px 16px;background:#fff}
 .carte b{display:block;font-size:30px;font-weight:600;line-height:1.1;font-variant-numeric:tabular-nums}
 .carte span{font-size:13px;color:var(--gris,#6b645b)} .carte i{font-style:normal;font-size:13px;color:var(--gris,#6b645b);display:block;margin-top:4px}
 .courbe{width:100%;height:180px;display:block}
 .axe{display:flex;justify-content:space-between;font-size:12px;color:var(--gris,#6b645b);margin-top:2px}
 .leg{display:flex;gap:16px;font-size:13px;color:var(--gris,#6b645b);margin-top:6px}
 .leg i{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;vertical-align:-1px}
 .grille{display:grid;grid-template-columns:repeat(3,1fr);gap:24px}
 .grille h3{font-size:15px;margin:0 0 8px;font-weight:600}
 .barre{display:grid;grid-template-columns:1fr auto;gap:2px 10px;font-size:14px;margin-bottom:7px}
 .barre em{grid-column:1/3;height:6px;border-radius:3px;background:#f1ece4;overflow:hidden;font-style:normal}
 .barre em s{display:block;height:100%;background:var(--orange,#E2506B);text-decoration:none}
 .barre b{font-weight:500;font-variant-numeric:tabular-nums}
 table{width:100%;border-collapse:collapse;font-size:14px;margin-top:8px} td,th{text-align:left;padding:8px 6px;border-bottom:1px solid #ece6dc}
 th{font-weight:500;color:var(--gris,#6b645b)} td{white-space:normal} td.n{text-align:right;font-variant-numeric:tabular-nums} th.n{text-align:right}
 .oui{color:#2f7d32} .non{color:#b3261e} .vide{color:var(--gris,#6b645b);font-size:14px}
 button.equipe{font:inherit;font-size:14px;padding:8px 14px;border:0;border-radius:6px;background:var(--orange,#E2506B);color:#14150F;cursor:pointer}
 #msg{min-height:20px;font-size:14px;margin-top:8px}
 .strava-tete{border:1px solid #f0c9d1;background:#fff7f8;border-radius:12px;padding:18px 18px 14px;margin:22px 0 6px}
 .strava-tete h2{margin:0 0 4px;border:0;padding:0;font-size:21px} .strava-tete .cartes{margin-top:12px}
 .strava-tete .carte{border-color:#f0c9d1}
 .jours{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;font-size:13px;color:var(--gris,#6b645b)}
 .jours span{border:1px solid #ece6dc;border-radius:999px;padding:3px 10px;background:#fff} .jours b{color:#14150F;font-weight:600}
 @media (max-width:760px){ .cartes{grid-template-columns:repeat(2,1fr)} .grille{grid-template-columns:1fr} main{padding:28px 16px 60px} .carte b{font-size:26px} .tab-large{overflow-x:auto} }
</style></head><body><main>
<h1>Stats</h1>
<p class="note">IndexTrail, anonymous audience measure: no IP, no third party. Days in UTC. <span id="maj"></span></p>
<p class="note" id="depart"></p>

<section class="strava-tete" aria-labelledby="t-strava">
<h2 id="t-strava">From Strava</h2>
<p class="note">Visits that came through the link under the IndexTrail line of a Strava description (indextrail.pages.dev/s/…), since the start.</p>
<div class="cartes" id="cartes-strava"></div>
<p class="note" id="strava-nous"></p>
<div class="tab-large"><table id="liens"></table></div>
<div class="jours" id="strava-jours"></div>
</section>
<div class="onglets" role="group" aria-label="Period">
 <button type="button" data-p="jour">Today</button><button type="button" data-p="semaine" aria-pressed="true">7 days</button>
 <button type="button" data-p="mois">30 days</button><button type="button" data-p="total">Since start</button>
</div>
<div class="cartes" id="cartes"></div>
<p class="note" id="nous"></p>

<h2>Last 30 days</h2>
<p class="note" id="max"></p>
<svg class="courbe" id="courbe" viewBox="0 0 900 180" preserveAspectRatio="none" role="img" aria-label="Visitors and calculations per day"></svg>
<div class="axe"><span id="ax0"></span><span id="ax1"></span></div>
<div class="leg"><span><i style="background:#14150F"></i>Visitors (excluding us)</span><span><i style="background:#E2506B"></i>Calculations (all channels)</span></div>

<h2>Calculations by channel</h2>
<div class="tab-large"><table id="canaux"></table></div>

<h2>Strava, Beta athletes</h2>
<p class="note" id="strava-resume"></p>
<div class="tab-large"><table id="strava"></table></div>

<h2>Visitors, last 30 days</h2>
<div class="grille">
 <div><h3>Countries</h3><div id="pays"></div></div>
 <div><h3>Sources</h3><div id="sources"></div></div>
 <div><h3>Pages viewed</h3><div id="pages"></div></div>
 <div><h3>Devices</h3><div id="appareils"></div></div>
 <div><h3>Browsers</h3><div id="navigateurs"></div></div>
 <div><h3>Regions</h3><div id="regions"></div></div>
</div>

<h2>Us vs others</h2>
<p class="note">Browsers marked “team” are counted apart (the team). Mark each of your browsers once, from this page.</p>
<p><button type="button" class="equipe" id="equipe"></button></p>
<p id="msg" role="status"></p>
</main>
<script>
const $ = (s) => document.querySelector(s);
const NOMS = { site: "Website", strava: "Strava", mcp: "AI assistant (MCP)", autre: "Other" };
const NOMS_APP = { mobile: "Mobile", desktop: "Computer", tablet: "Tablet" };
let R = null, P = "semaine";
const nf = (n) => Number(n || 0).toLocaleString("en-GB");
const MOIS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const jr = (j) => j ? Number(j.slice(8, 10)) + " " + MOIS[Number(j.slice(5, 7)) - 1] + (j.slice(0, 4) === R.jour.slice(0, 4) ? "" : " " + j.slice(0, 4)) : "-";
function el(t, txt, cls) { const e = document.createElement(t); if (txt !== undefined) e.textContent = txt; if (cls) e.className = cls; return e; }
function carte(v, nom, sous) { const c = el("div", undefined, "carte"); c.append(el("b", nf(v)), el("span", nom)); if (sous) c.append(el("i", sous)); return c; }
function barres(id, liste, noms) {
  const z = $(id); z.textContent = "";
  if (!liste || !liste.length) { z.append(el("p", "Nothing yet.", "vide")); return; }
  const max = Math.max(...liste.map((x) => x[1]));
  for (const [k, v] of liste) {
    const b = el("div", undefined, "barre");
    const s = el("s"); s.style.width = (100 * v / max) + "%"; const e = el("em"); e.append(s);
    b.append(el("span", (noms && noms[k]) || k), el("b", nf(v)), e); z.append(b);
  }
}
function periode() {
  const p = R.periodes[P];
  document.querySelectorAll(".onglets button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.p === P)));
  const c = $("#cartes"); c.textContent = "";
  c.append(carte(p.visiteurs_autres, "visitors", nf(p.visiteurs) + " with us"),
           carte(p.visites_autres, "visits", nf(p.pages_autres) + " pages viewed"),
           carte(p.calculs, "calculations", nf(p.calculs_autres) + " by others"),
           carte(p.calculateurs_autres, "people who calculated", "distinct browsers, excluding us"));
  $("#nous").textContent = "Since " + (p.depuis || "-").replace("T", " ") + (p.depuis && p.depuis.includes("T") ? " UTC" : "") + ". "
    + nf(p.simulations) + " simulations. “Others” excludes team browsers, our test calls and the Strava Beta athletes.";
  const t = $("#canaux"); t.textContent = "";
  const h = el("tr"); ["Channel", "Calculations", "Share"].forEach((x, i) => h.append(el("th", x, i ? "n" : ""))); t.append(h);
  const ent = Object.entries(p.par_canal).sort((a, b) => b[1] - a[1]);
  if (!ent.length) { const r = el("tr"); const d = el("td", "No calculation in this period.", "vide"); d.colSpan = 3; r.append(d); t.append(r); }
  for (const [k, v] of ent) { const r = el("tr"); r.append(el("td", NOMS[k] || k), el("td", nf(v), "n"), el("td", Math.round(100 * v / p.calculs) + " %", "n")); t.append(r); }
  if (ent.length) { const r = el("tr"); r.append(el("td", "Total"), el("td", nf(p.calculs), "n"), el("td", "", "n")); r.style.fontWeight = "600"; t.append(r); }
}
function courbe() {
  const s = $("#courbe"), d = R.courbe, W = 900, H = 180, m = 4;
  const max = Math.max(1, ...d.map((x) => Math.max(x.visiteurs, x.calculs)));
  const x = (i) => (i * (W - 2 * m)) / (d.length - 1) + m, y = (v) => H - m - (v * (H - 2 * m)) / max;
  const ligne = (k) => d.map((p, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p[k]).toFixed(1)).join(" ");
  s.innerHTML = '<line x1="' + m + '" x2="' + (W - m) + '" y1="' + (H - m) + '" y2="' + (H - m) + '" stroke="#e4ddd2"/>'
    + '<path d="' + ligne("calculs") + '" fill="none" stroke="#E2506B" stroke-width="2.5" vector-effect="non-scaling-stroke"/>'
    + '<path d="' + ligne("visiteurs") + '" fill="none" stroke="#14150F" stroke-width="2.5" vector-effect="non-scaling-stroke"/>';
  $("#max").textContent = "Top of the chart: " + max + " per day.";
  $("#ax0").textContent = d[0].jour.slice(5); $("#ax1").textContent = d[d.length - 1].jour.slice(5);
}
function heure(k) {        // « AAAA-MM-JJTHH:MM » UTC -> « 9 Dec, 12:40 Paris »
  const d = new Date(k + ":00Z");
  if (isNaN(d)) return k;
  return d.toLocaleString("en-GB", { timeZone: "Europe/Paris", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) + " Paris";
}
function depart() {
  const x = R.essais_exclus || {};
  $("#depart").textContent = "Counting from " + heure(R.depart) + (R.depart !== R.depart_defaut ? " (custom start, ?depuis=)" : "")
    + ". Earlier logs are kept but not counted. Test calls excluded: " + nf(x.calculs) + " calculations, " + nf(x.pages) + " pages.";
}
function depuisStrava() {
  const s = R.depuis_strava;
  const c = $("#cartes-strava"); c.textContent = "";
  c.append(carte(s.visites_autres, "visits from Strava", nf(s.pages_autres) + " pages viewed"),
           carte(s.visiteurs_autres, "visitors from Strava", "distinct browsers"),
           carte(s.calculs_apres_autres, "calculations after", "same browser, after arriving"),
           carte(s.calculateurs_apres_autres, "visitors who calculated", "out of " + nf(s.visiteurs_autres)));
  $("#strava-nous").textContent = "Excluding team browsers. With us: " + nf(s.visites) + " visits, " + nf(s.visiteurs)
    + " visitors, " + nf(s.calculs_apres) + " calculations after.";
  const t = $("#liens"); t.textContent = "";
  const h = el("tr"); ["Description link", "Visits", "Visitors", "Calculations after"].forEach((x, i) => h.append(el("th", x, i ? "n" : ""))); t.append(h);
  for (const x of s.par_lien) {
    const r = el("tr");
    r.append(el("td", x.nom + (x.code && x.code !== "-" ? " · /s/" + x.code : "")), el("td", nf(x.visites), "n"),
             el("td", nf(x.visiteurs), "n"), el("td", nf(x.calculs_apres), "n"));
    t.append(r);
  }
  if (!s.par_lien.length) { const r = el("tr"); const d = el("td", "No link yet.", "vide"); d.colSpan = 4; r.append(d); t.append(r); }
  const j = $("#strava-jours"); j.textContent = "";
  if (!s.par_jour.length) { j.append(el("span", "No visit from Strava yet.")); return; }
  for (const x of s.par_jour) { const e = el("span"); e.append(el("b", nf(x.visites)), document.createTextNode(" on " + jr(x.jour))); j.append(e); }
}
function strava() {
  const s = R.strava;
  $("#strava-resume").textContent = "Since the start: " + nf(s.calculs_depart) + " calculations through the Strava channel, "
    + nf(s.lignes) + " IndexTrail lines written. Since the integration: " + nf(s.calculs_canal) + " calculations (from "
    + jr(s.debut) + "), " + nf(s.lignes_total) + " lines (from " + jr(s.debut_ecriture) + ").";
  const t = $("#strava"); t.textContent = "";
  const h = el("tr"); ["Athlete", "Link", "Connected", "Lines since start", "All lines", "Last line", "Status"].forEach((x, i) => h.append(el("th", x, i === 3 || i === 4 ? "n" : ""))); t.append(h);
  for (const a of s.athletes) {
    const r = el("tr");
    r.append(el("td", a.nom + (a.principal ? " (main)" : "")), el("td", a.lien ? "/s/" + a.lien : "-"),
             el("td", (a.premiere && a.premiere !== a.connecte_le ? jr(a.premiere) + ", again " : "") + jr(a.connecte_le)),
             el("td", nf(a.lignes), "n"), el("td", nf(a.lignes_total), "n"), el("td", jr(a.derniere)),
             el("td", !a.connecte ? "disconnected" : a.ecriture ? "writing" : "read only", a.connecte ? "oui" : "non"));
    t.append(r);
  }
  if (!s.athletes.length) { const r = el("tr"); const d = el("td", "No athlete connected.", "vide"); d.colSpan = 7; r.append(d); t.append(r); }
}
function equipe() {
  const oui = localStorage.getItem("jalon_interne") === "1";
  $("#equipe").textContent = oui ? "This browser is marked “team”: unmark" : "Mark this browser as “team”";
}
async function marquer() {
  const oui = localStorage.getItem("jalon_interne") !== "1";
  let n = localStorage.getItem("jalon_nav");
  if (!n || n.length !== 12) { $("#msg").textContent = "Open the home page once in this browser first, then come back."; return; }
  const r = await fetch("/admin/stats/equipe", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ nav: n, oui }) });
  const d = await r.json().catch(() => ({}));
  if (!d.ok) { $("#msg").textContent = "Not saved, try again."; return; }
  if (oui) localStorage.setItem("jalon_interne", "1"); else localStorage.removeItem("jalon_interne");
  $("#msg").textContent = oui ? "Done: this browser now counts as “us”." : "Done: this browser counts as a visitor again.";
  equipe(); charger();
}
async function charger() {
  try {
    const dep = new URLSearchParams(location.search).get("depuis");
    const r = await fetch("/admin/stats/donnees" + (dep ? "?depuis=" + encodeURIComponent(dep) : ""), { cache: "no-store" });
    R = await r.json();
    if (!R.ok) throw new Error();
  } catch (_) { $("#maj").textContent = "Data unavailable, the server does not answer."; return; }
  $("#maj").textContent = "Updated " + R.maj.replace("T", " ").slice(0, 16) + " UTC.";
  depart(); depuisStrava(); periode(); courbe(); strava();
  barres("#pays", R.pays); barres("#sources", R.sources); barres("#pages", R.pages);
  barres("#appareils", R.appareils, NOMS_APP); barres("#navigateurs", R.navigateurs); barres("#regions", R.regions);
}
document.querySelectorAll(".onglets button").forEach((b) => b.addEventListener("click", () => { P = b.dataset.p; if (R) periode(); }));
$("#equipe").addEventListener("click", marquer);
equipe(); charger();
</script></body></html>`;
