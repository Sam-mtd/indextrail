// Connecteur IN COROS : le coureur connecte SON compte COROS par le MCP officiel
// (https://mcpeu.coros.com/mcp, OAuth 2.1 + PKCE, client public inscrit par inscription dynamique : COROS_CLIENT_ID).
// Lecture seule : seuls querySportRecords (liste), getActivityDetail (résumé texte d'une sortie, pour sa montée) et
// downloadActivityFitFiles (FIT d'une sortie) sont appelés. COROS limite les FIT à 50 par jour et par compte :
// la liste n'en télécharge jamais, seul « Analyze » le fait (getActivityDetail ne compte pas dans ce quota).
// Le jeton reste chez le coureur, chiffré dans un cookie HttpOnly (lib/coffre.js, SOURCES_CLE). Rien n'est stocké ici :
// le FIT est relayé tel quel au navigateur, qui fait le même calcul qu'un fichier déposé, puis l'oublie.
//   GET  /coros/etat         { ouvert, connecte }
//   GET  /coros/connect      -> page « Autoriser » de COROS
//   GET  /coros/callback     retour de COROS, pose le cookie, renvoie vers /analyze?source=coros
//   GET  /coros/sorties      sorties de course des 30 derniers jours (?fin=AAAAMMJJ pour remonter)
//   GET  /coros/resume       { ok, dplus, km } d'une sortie (?label=&sport=), sans FIT
//   GET  /coros/fit          FIT d'une sortie (?label=&sport=)
//   POST /coros/deconnecter  révoque le jeton chez COROS et efface le cookie
import { pkce, aleatoire, sceller, ouvrir, lireCookie, cookie, effacer, json, redirection } from "../../lib/coffre.js";

const COROS_OFFICIEL = "https://mcpeu.coros.com";
const RESSOURCE = COROS_OFFICIEL;              // /.well-known/oauth-protected-resource
// Banc de test local seulement : COROS_BASE_TEST n'est lu que si le site tourne sur 127.0.0.1 (faux COROS de recette).
let COROS = COROS_OFFICIEL;
function baseCoros(env, request) {
  const local = new URL(request.url).hostname === "127.0.0.1";
  return local && env.COROS_BASE_TEST ? env.COROS_BASE_TEST : COROS_OFFICIEL;
}
const SCOPE = "openid mcp.tools";              // sans offline_access : pas de jeton de rafraîchissement
const SCOPE_LARGE = "openid mcp.tools offline_access";
const OUTILS_PERMIS = new Set(["querySportRecords", "getActivityDetail", "downloadActivityFitFiles"]);
const SPORTS_COURSE = new Set([100, 102, 103, 104]);   // course, trail, piste, randonnée (101 tapis : pas de GPS)
const DUREE_MAX_S = 2 * 3600;                  // la connexion ne dure pas plus de 2 h
const C_JETON = "it_coros", C_ETAT = "it_coros_etat", CHEMIN = "/coros";

function ouvert(env) { return Boolean(env.COROS_CLIENT_ID && env.SOURCES_CLE); }
function retourUri(request) { return new URL(request.url).origin + "/coros/callback"; }

async function jeton(request, env) {
  return ouvrir(env, "coros-jeton", lireCookie(request, C_JETON));
}

// ------------------------------------------------------------------ client MCP minimal (Streamable HTTP)
class ErreurCoros extends Error { constructor(m, statut = 502) { super(m); this.statut = statut; } }

async function rpc(at, sid, corps) {
  const h = { Authorization: "Bearer " + at, "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
  if (sid) { h["Mcp-Session-Id"] = sid; h["MCP-Protocol-Version"] = "2025-06-18"; }
  let r;
  try {
    r = await fetch(COROS + "/mcp", { method: "POST", headers: h, body: JSON.stringify(corps), signal: AbortSignal.timeout(45000) });
  } catch (_) { throw new ErreurCoros("COROS is not responding. Try again in a minute.", 504); }
  if (r.status === 401 || r.status === 403) throw new ErreurCoros("Your COROS connection has expired. Connect again.", 401);
  if (r.status === 202) return { sid: r.headers.get("mcp-session-id") || sid, msg: null };
  if (!r.ok) throw new ErreurCoros(`COROS answered ${r.status}.`, 502);
  const type = r.headers.get("content-type") || "";
  const texte = await r.text();
  let msg = null;
  if (type.includes("text/event-stream")) {
    for (const bloc of texte.split(/\r?\n\r?\n/)) {
      const data = bloc.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
      if (!data) continue;
      try { const m = JSON.parse(data); if (m && m.id === corps.id) msg = m; } catch (_) { /* bloc non JSON */ }
    }
  } else if (texte) {
    msg = JSON.parse(texte);
  }
  return { sid: r.headers.get("mcp-session-id") || sid, msg };
}

async function session(at) {
  const { sid, msg } = await rpc(at, null, { jsonrpc: "2.0", id: 1, method: "initialize", params: {
    protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "indextrail", version: "1.0" } } });
  if (!msg || msg.error) throw new ErreurCoros("COROS refused to open a session.", 502);
  await rpc(at, sid, { jsonrpc: "2.0", method: "notifications/initialized" });
  return sid;
}

let compteur = 10;
async function outil(at, sid, nom, args) {
  if (!OUTILS_PERMIS.has(nom)) throw new ErreurCoros("tool not allowed", 500);   // lecture seule, par construction
  const { msg } = await rpc(at, sid, { jsonrpc: "2.0", id: ++compteur, method: "tools/call", params: { name: nom, arguments: args } });
  if (!msg) throw new ErreurCoros("Empty answer from COROS.", 502);
  if (msg.error) throw new ErreurCoros("COROS : " + String(msg.error.message || "error").slice(0, 160), 502);
  return msg.result || {};
}

function texteDe(res) {
  // COROS renvoie souvent le texte encodé une seconde fois en chaîne JSON ("\"Found 3 ...\\n1. ...\"")
  return (res.content || []).filter((c) => c.type === "text").map((c) => {
    const t = String(c.text || "").trim();
    if (t.startsWith("\"")) { try { const v = JSON.parse(t); if (typeof v === "string") return v; } catch (_) { /* texte brut */ } }
    return t;
  }).join("\n");
}

// ------------------------------------------------------------------ lecture de la liste COROS (texte)
function lireListe(texte) {
  const out = [];
  for (const bloc of texte.split(/\n\s*\d+\.\s+/).slice(1)) {
    const g = (re) => { const m = bloc.match(re); return m ? m[1].trim() : null; };
    const label = g(/LabelId:\s*(\d+)/);
    if (!label) continue;
    const sport = Number(g(/SportType:\s*(\d+)/));
    const debut = Number(g(/startTimestamp=(\d+)/));
    const km = Number(g(/Distance:\s*([\d.]+)/) || 0);
    const dplus = g(/(?:Elevation Gain|Ascent|Total Ascent|elevGain)\D{0,6}([\d.]+)/i);
    out.push({
      label, sport,
      // « Location » porte en fait le titre donné à la sortie (« Paris Course », « Footing souple »)
      nom: (g(/Location:\s*(.*)/) || bloc.split("\n")[0].replace(/\s+[—-]\s+\d{4}-\d\d-\d\d.*$/, "")).trim().slice(0, 120),
      type: bloc.split("\n")[0].replace(/\s+[—-]\s+\d{4}-\d\d-\d\d.*$/, "").trim().slice(0, 60),
      debut: Number.isFinite(debut) && debut > 0 ? debut : null,
      duree: g(/Duration:\s*([\d:]+)/),
      km: Number.isFinite(km) ? km : null,
      dplus: dplus ? Number(dplus) : null,
    });
  }
  return out;
}

function jourCoros(d) {
  return d.toISOString().slice(0, 10).replace(/-/g, "");
}

async function listeFenetre(at, sid, debut, fin) {
  const base = { startDate: jourCoros(debut), endDate: jourCoros(fin) };
  let res = await outil(at, sid, "querySportRecords", base);
  let t = texteDe(res);
  if (res.isError && /required|missing|None is not/i.test(t)) {
    res = await outil(at, sid, "querySportRecords", { ...base, sportTypeCodes: [100, 101, 102, 103, 104], minDistanceKm: 0, maxDistanceKm: 500,
      minDurationMinutes: 0, maxDurationMinutes: 6000, maxAveragePace: "60:00", locationKeyword: "", limit: 50 });
    t = texteDe(res);
  }
  if (res.isError) throw new ErreurCoros("COROS : " + t.slice(0, 160), 502);
  return lireListe(t);
}

// ------------------------------------------------------------------ routes
async function etat(request, env) {
  const j = ouvert(env) ? await jeton(request, env) : null;
  return json({ ouvert: ouvert(env), connecte: Boolean(j), expire: j ? j.exp : null });
}

async function connecter(request, env) {
  if (!ouvert(env)) return json({ ok: false, message: "The COROS connection is not open yet." }, 503);
  const q = new URL(request.url).searchParams;
  const large = q.get("large") === "1";
  const { verifier, challenge } = await pkce();
  const state = aleatoire(24);
  const scelle = await sceller(env, "coros-etat", { state, verifier, large }, 600);
  const u = new URL(COROS + "/oauth2/authorize");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", env.COROS_CLIENT_ID);
  u.searchParams.set("redirect_uri", retourUri(request));
  u.searchParams.set("scope", large ? SCOPE_LARGE : SCOPE);
  u.searchParams.set("state", state);
  u.searchParams.set("code_challenge", challenge);
  u.searchParams.set("code_challenge_method", "S256");
  u.searchParams.set("resource", RESSOURCE);
  return redirection(u.toString(), [cookie(C_ETAT, scelle, { chemin: CHEMIN, dureeS: 600 })]);
}

function retourSite(request, quoi) {
  return new URL("/connectors?source=coros" + (quoi ? "&coros=" + quoi : ""), request.url).toString();
}

async function rappel(request, env) {
  const q = new URL(request.url).searchParams;
  const e = await ouvrir(env, "coros-etat", lireCookie(request, C_ETAT));
  const nettoyer = effacer(C_ETAT, CHEMIN);
  if (q.get("error")) {
    if (q.get("error") === "invalid_scope" && e && !e.large) return redirection(new URL("/coros/connect?large=1", request.url).toString(), [nettoyer]);
    return redirection(retourSite(request, q.get("error") === "access_denied" ? "refus" : "erreur"), [nettoyer]);
  }
  const code = q.get("code");
  if (!e || !code || q.get("state") !== e.state) return redirection(retourSite(request, "expire"), [nettoyer]);
  let r, d;
  try {
    r = await fetch(COROS + "/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: retourUri(request),
        client_id: env.COROS_CLIENT_ID, code_verifier: e.verifier, resource: RESSOURCE }),
      signal: AbortSignal.timeout(20000),
    });
    d = await r.json();
  } catch (_) {
    return redirection(retourSite(request, "erreur"), [nettoyer]);
  }
  if (!r.ok || !d.access_token) {
    console.log("coros echange refuse", r.status, String(d && d.error));
    return redirection(retourSite(request, "erreur"), [nettoyer]);
  }
  // on ne garde que le jeton d'accès, jamais le jeton de rafraîchissement
  const duree = Math.min(DUREE_MAX_S, Number(d.expires_in) > 60 ? Number(d.expires_in) - 30 : DUREE_MAX_S);
  const scelle = await sceller(env, "coros-jeton", { at: d.access_token, exp: Math.floor(Date.now() / 1000) + duree }, duree);
  // un navigateur jette sans rien dire un cookie de plus de 4 Ko : on le dit plutôt que d'afficher « connecté » pour rien
  if (scelle.length > 3800) {
    console.log("coros jeton trop long pour un cookie", d.access_token.length);
    return redirection(retourSite(request, "trop-long"), [nettoyer]);
  }
  return redirection(retourSite(request, "ok"), [nettoyer, cookie(C_JETON, scelle, { chemin: CHEMIN, dureeS: duree })]);
}

async function sorties(request, env) {
  const j = await jeton(request, env);
  if (!j) return json({ ok: false, connecte: false, message: "Not connected to COROS." }, 401);
  const q = new URL(request.url).searchParams;
  const finTxt = q.get("fin");
  let fin = new Date(Date.now() + 86400000);     // demain (UTC) : couvre la journée en cours à Paris
  if (finTxt && /^\d{8}$/.test(finTxt)) fin = new Date(`${finTxt.slice(0, 4)}-${finTxt.slice(4, 6)}-${finTxt.slice(6)}T12:00:00Z`);
  if (!Number.isFinite(fin.getTime())) fin = new Date();
  const sid = await session(j.at);
  const vus = new Map();
  // trois fenêtres de 10 jours (la liste COROS est paginée par période)
  for (let k = 0; k < 3; k++) {
    const f = new Date(fin.getTime() - k * 10 * 86400000);
    const d = new Date(f.getTime() - 9 * 86400000);
    for (const s of await listeFenetre(j.at, sid, d, f)) vus.set(s.label, s);
  }
  const debutFenetre = new Date(fin.getTime() - 29 * 86400000);
  const liste = [...vus.values()]
    .map((s) => ({ ...s, course: SPORTS_COURSE.has(s.sport) }))
    .sort((a, b) => (b.debut || 0) - (a.debut || 0));
  return json({ ok: true, connecte: true, du: jourCoros(debutFenetre), au: jourCoros(fin),
    suivant: jourCoros(new Date(debutFenetre.getTime() - 86400000)), sorties: liste });
}

// label et sport d'une sortie, contrôlés pareil pour /fit et /resume (null si invalides)
function activite(request) {
  const q = new URL(request.url).searchParams;
  const label = q.get("label") || "", sport = Number(q.get("sport"));
  if (!/^\d{6,30}$/.test(label) || !Number.isInteger(sport) || sport < 0 || sport > 100000) return null;
  return { label, sport };
}

// résumé texte de getActivityDetail : « Elevation Gain / Loss: 141 m / 142 m », « Distance: 21.26 km »
function lireResume(texte) {
  const nombre = (v) => Number(String(v).replace(/,/g, ""));
  let dplus = null, km = null;
  const m = texte.match(/Elevation Gain[^:\n]*:\s*([\d.,]+)\s*(m|ft)?\b/i);
  if (m && Number.isFinite(nombre(m[1]))) dplus = Math.round(nombre(m[1]) * (/ft/i.test(m[2] || "") ? 0.3048 : 1));
  const d = texte.match(/^\s*Distance:\s*([\d.,]+)\s*(km|mi)?\b/im);
  if (d && Number.isFinite(nombre(d[1]))) km = Math.round(nombre(d[1]) * (/mi/i.test(d[2] || "") ? 1.609344 : 1) * 100) / 100;
  return { dplus, km };
}

async function resume(request, env) {
  const j = await jeton(request, env);
  if (!j) return json({ ok: false, connecte: false, message: "Not connected to COROS." }, 401);
  const a = activite(request);
  if (!a) return json({ ok: false, message: "Unknown activity." }, 400);
  const sid = await session(j.at);
  const res = await outil(j.at, sid, "getActivityDetail", { labelId: a.label, sportType: a.sport });
  const t = texteDe(res);
  if (res.isError) return json({ ok: false, message: "COROS did not return the summary of this activity." }, 502);
  return json({ ok: true, ...lireResume(t) });
}

async function fit(request, env) {
  const j = await jeton(request, env);
  if (!j) return json({ ok: false, connecte: false, message: "Not connected to COROS." }, 401);
  const a = activite(request);
  if (!a) return json({ ok: false, message: "Unknown activity." }, 400);
  const { label, sport } = a;
  const sid = await session(j.at);
  const res = await outil(j.at, sid, "downloadActivityFitFiles", { labelId: label, sportType: sport });
  const blob = (res.content || []).map((c) => (c.resource || {}).blob).find(Boolean);
  if (!blob) {
    const t = texteDe(res);
    const quota = /daily limit/i.test(t);
    return json({ ok: false, quota, message: quota ? "COROS limit reached: 50 run files per day per COROS account. Apps connected to your COROS account count too. Try again tomorrow." : "COROS did not return the file of this activity." }, quota ? 429 : 502);
  }
  const bin = atob(blob.replace(/\s+/g, ""));
  const octets = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) octets[i] = bin.charCodeAt(i);
  return new Response(octets, { headers: { "content-type": "application/octet-stream", "cache-control": "no-store",
    "content-disposition": `attachment; filename="coros-${label}.fit"` } });
}

async function deconnecter(request, env) {
  const j = ouvert(env) ? await jeton(request, env) : null;
  if (j) {
    try {
      await fetch(COROS + "/oauth2/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token: j.at, token_type_hint: "access_token", client_id: env.COROS_CLIENT_ID }), signal: AbortSignal.timeout(10000) });
    } catch (_) { /* le cookie est effacé quoi qu'il arrive */ }
  }
  return json({ ok: true, connecte: false }, 200, { "Set-Cookie": [effacer(C_JETON, CHEMIN), effacer(C_ETAT, CHEMIN)] });
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const route = (params.route || []).join("/");
  const m = request.method;
  COROS = baseCoros(env, request);
  try {
    if (m === "GET" && route === "etat") return await etat(request, env);
    if (m === "GET" && route === "connect") return await connecter(request, env);
    if (m === "GET" && route === "callback") return await rappel(request, env);
    if (!ouvert(env)) return json({ ok: false, message: "The COROS connection is not open yet." }, 503);
    if (m === "GET" && route === "sorties") return await sorties(request, env);
    if (m === "GET" && route === "resume") return await resume(request, env);
    if (m === "GET" && route === "fit") return await fit(request, env);
    if (m === "POST" && route === "deconnecter") return await deconnecter(request, env);
    return json({ ok: false, message: "Not found." }, 404);
  } catch (e) {
    if (e instanceof ErreurCoros) {
      const h = e.statut === 401 ? { "Set-Cookie": effacer(C_JETON, CHEMIN) } : {};
      return json({ ok: false, connecte: e.statut !== 401, message: e.message }, e.statut, h);
    }
    console.log("coros erreur", String((e && e.stack) || e).slice(0, 400));
    return json({ ok: false, message: "Internal error, try again." }, 500);
  }
}
