// /admin/strava : administration de l'appli Strava partagée d'IndexTrail.
// Protégé par Basic Auth (utilisateur « admin », mot de passe = secret ADMIN_STRAVA_MDP du projet Pages, copie dans
// the server's secrets file). La page est rendue ici, jamais servie depuis public/.
//   GET  /admin/strava         page : état de l'appli, identifiants, « N / 10 athletes connected », code Beta unique
//   POST /admin/strava/api     { action: app, ... } relayé au service jalon-strava (/codes)
import { relais, relaisPret, stravaOuvert } from "../../../lib/beta.js";
import { json } from "../../../lib/coffre.js";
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

const refus = () => new Response("Authentication required.", {
  status: 401,
  headers: { "WWW-Authenticate": 'Basic realm="IndexTrail admin", charset="UTF-8"', "cache-control": "no-store",
             "X-Robots-Tag": "noindex, nofollow" },
});

export async function onRequest({ request, env, params }) {
  const apercu = refusApercu(request);   // k100_0812 : hote d'apercu refuse
  if (apercu) return apercu;
  if (!autorise(request, env)) return refus();
  const route = (params.route || []).join("/");
  if (!relaisPret(env)) return json({ ok: false, erreur: "relay not configured" }, 503);

  if (route === "api" && request.method === "POST") {
    const o = request.headers.get("Origin");
    if (o && o !== new URL(request.url).origin) return json({ ok: false, erreur: "forbidden" }, 403);
    let d = {};
    try { d = await request.json(); } catch (_) { /* vide */ }
    try {
      const r = await relais(env, "/codes", d);
      return json(r.d, r.statut);
    } catch (_) {
      return json({ ok: false, erreur: "server unreachable" }, 503);
    }
  }
  if (route === "etat") {
    try { const r = await relais(env, "/admin"); return json({ ...r.d, ouvert: stravaOuvert(env) }, r.statut); }
    catch (_) { return json({ ok: false, erreur: "server unreachable" }, 503); }
  }
  if (route !== "") return json({ ok: false }, 404);
  return new Response(PAGE.replace("__ORIGINE__", new URL(request.url).host), {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store",
               "X-Robots-Tag": "noindex, nofollow", "X-Frame-Options": "DENY" },
  });
}

const PAGE = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Strava admin, IndexTrail</title>
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/assets/style.css"><link rel="stylesheet" href="/assets/v2.css">
<style>
 main{max-width:760px;margin:0 auto;padding:40px 24px 80px}
 h1{font-size:30px;margin:0 0 6px} h2{font-size:19px;margin:36px 0 12px;padding-bottom:8px;border-bottom:1px solid var(--trait,#e4ddd2)}
 .etat{display:grid;grid-template-columns:auto 1fr;gap:6px 18px;font-size:15px}
 .etat b{font-weight:600} .oui{color:#2f7d32} .non{color:#b3261e}
 form{display:flex;flex-wrap:wrap;gap:10px;align-items:end;margin:8px 0}
 label{display:flex;flex-direction:column;gap:4px;font-size:13px;color:var(--gris,#6b645b)}
 input{font:inherit;font-size:15px;padding:9px 11px;border:1px solid #cfc6b8;border-radius:6px;background:#fff;min-width:200px}
 button{font:inherit;font-size:15px;padding:9px 16px;border:0;border-radius:6px;background:var(--orange,#E2506B);color:#14150F;cursor:pointer}
 button.lien{background:none;color:#b3261e;padding:4px 6px;text-decoration:underline}
 table{width:100%;border-collapse:collapse;font-size:14px;margin-top:8px} td,th{text-align:left;padding:8px 6px;border-bottom:1px solid #ece6dc}
 th{font-weight:500;color:var(--gris,#6b645b)} code{font:600 14px/1 var(--mono,monospace)}
 .note{font-size:14px;color:var(--gris,#6b645b);margin:6px 0} #msg{min-height:22px;font-size:14px;margin-top:10px}
 ol{padding-left:20px;font-size:15px;line-height:1.55}
</style></head>
<body class="v2"><header class="entete"><a class="marque" href="/"><img src="/logo.svg" alt="IndexTrail" width="127" height="21"></a></header>
<main>
<h1>Strava admin</h1>
<p class="note">Shared IndexTrail app on Strava. Testers get in with the Beta code, entered on <a href="/connectors?via=strava">/connectors</a>.</p>
<h2>App status</h2><div class="etat" id="etat">Loading…</div>
<h2>Strava app credentials</h2>
<ol><li>Create the app on <a href="https://www.strava.com/settings/api" target="_blank" rel="noopener">strava.com/settings/api</a> (Strava asks for a subscription to create an API app).</li>
<li>Authorization Callback Domain: <code>__ORIGINE__</code></li>
<li>Paste the Client ID and the Client Secret here. The secret stays on the IndexTrail server.</li></ol>
<form id="f-app"><label>Client ID<input name="client_id" inputmode="numeric" autocomplete="off" required></label>
<label>Client Secret<input name="client_secret" type="password" autocomplete="off" required></label><button>Save</button></form>
<h2>Beta code</h2>
<div class="etat" id="code-beta">Loading…</div>
<p class="note">One code for everyone. Case and spaces do not matter. It lets in new athletes while places are left.</p>
<div id="msg" role="status"></div>
</main>
<script>
const $ = (s) => document.querySelector(s);
const jour = (t) => t ? new Date(t * 1000).toLocaleString("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "-";
const dire = (t, ok) => { const m = $("#msg"); m.textContent = t; m.style.color = ok ? "#2f7d32" : "#b3261e"; };
async function api(corps) {
  const r = await fetch("/admin/strava/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corps) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.ok) throw new Error(d.erreur || "error " + r.status);
  return d;
}
function ligne(k, v, ok) { const a = document.createElement("b"); a.textContent = k; const b = document.createElement("span"); b.textContent = v; if (ok !== undefined) b.className = ok ? "oui" : "non"; $("#etat").append(a, b); }
async function charger() {
  const r = await fetch("/admin/strava/etat"); const d = await r.json().catch(() => ({}));
  $("#etat").textContent = "";
  if (!d.ok) { ligne("Server", "unreachable", false); return; }
  ligne("Strava flow online", d.ouvert ? "open" : "closed (STRAVA_OUVERT not set: no call to the Strava API)", d.ouvert);
  ligne("App credentials", d.app ? "saved (Client ID " + d.client_id + ")" : "not set yet", d.app);
  if (d.athletes !== undefined)
    ligne("Athletes", d.athletes + " / " + d.athletes_max + " athletes connected, " + (d.athletes_ecriture || 0) + " with the write box ticked", d.athletes < d.athletes_max);
  ligne("Webhook", d.abonnement ? "subscribed" : "not subscribed", d.abonnement);
  ligne("Write to Strava", d.ecriture ? "on" : "off (read only)");
  const cb = $("#code-beta"); cb.textContent = "";
  const p = d.partage || {};
  const cle = (k, v) => { const a = document.createElement("b"); a.textContent = k; const b = document.createElement("span"); if (k === "Code") { const c = document.createElement("code"); c.textContent = v; b.append(c); } else b.textContent = v; cb.append(a, b); };
  cle("Code", p.code || "-");
  cle("Uses", String(p.utilisations || 0) + ", last " + jour(p.derniere));
  if (d.athletes !== undefined) cle("Places left", String(Math.max(0, d.athletes_max - d.athletes)));
  if (d.anciens_codes) cle("Old codes", d.anciens_codes + " individual codes, no longer accepted");
}
$("#f-app").onsubmit = async (e) => { e.preventDefault(); const f = new FormData(e.target);
  try { await api({ action: "app", client_id: f.get("client_id"), client_secret: f.get("client_secret") }); dire("Credentials saved.", true); e.target.reset(); charger(); } catch (x) { dire(x.message); } };
charger();
</script></body></html>`;
