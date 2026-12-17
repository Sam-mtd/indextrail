import MARQUE from "../marque.json";
import { decoderFit } from "../public/assets/lecture.js";
import { exigence } from "../lib/indice_k100.js";
// Serveur MCP public : /mcp, Streamable HTTP SANS état.
// JSON-RPC 2.0 : initialize, notifications/*, ping, tools/list, tools/call. GET/DELETE -> 405.
// Aucune connexion, outils en lecture seule, rien de stocké. Un seul calcul : le modèle en service, sur le serveur
// (POST /calcul et /simuler, contrat site/API.md), par le relais (tunnel) et le secret partagé, canal « mcp »
// (quota global 30/min, 500/jour tenu par le serveur ; garde-fou par isolat ici).
// Pas de formule réduite ni d'estimation sans trace (consigne du 30/11 : meilleur modèle seulement).
// Jamais dans une réponse : liste de courses, k par édition, base, coureur nommé.

// Nom du produit : lu dans site/marque.json (seule source, changé par site/renommer.py).
const PRODUIT = { nom: MARQUE.nom, id: MARQUE.projet };

const VERSION = "1.1.0";
const PROTOCOLES = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_FICHIER = 10 * 1024 * 1024;
const MAX_POINTS_ENTREE = 100000;
const MAX_POINTS_ENVOI = 5000;          // API.md : 2 à 5 000 points
const KM_MIN = 5, KM_MAX = 200;         // API.md : 422 trop_court / trop_long
const LIMITE_ISOLAT_MIN = 30;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID",
  "Access-Control-Expose-Headers": "Mcp-Session-Id, Mcp-Protocol-Version",
  "Access-Control-Max-Age": "86400",
};

// ------------------------------------------------------------------ descriptions (lues par l'IA cliente)
const INSTRUCTIONS =
  `${PRODUIT.nom} estimates a trail-running performance index for one run from its GPS track and the weather on the day. ` +
  "Use it when a runner asks how good a trail run or race was, what their index is, how a time compares across courses of " +
  "different difficulty, or how heat, rain, wind or a night start would change it. " +
  "Call estimate_trail_index with a public GPX/TCX link or with the GPS points of the activity. If you already hold the activity file " +
  "(FIT export from a watch connector, or GPX/TCX text), send it as is with analyze_run_file. If you are connected to Garmin, " +
  "COROS, Suunto or Polar, fetch the activity's GPS samples (latitude, longitude, altitude, time) and pass them as points " +
  "(never data obtained from Strava: its API terms do not allow it): " +
  "a summary alone (distance, elevation gain, time) is not enough, the model reads the whole profile and the weather along the route. " +
  "Then simulate_conditions to try other conditions, and explain_index for the method and limits. " +
  "k is the difficulty factor of the route on that day; index = k x average speed in km/h; a higher index is a better performance. " +
  "demand_pct: Demand is 100 x k / median k of race editions of the same distance (± 15 %), in %: 100 is a typical trail of that length, 79 is 21 % easier, 120 is 20 % harder; climbing, terrain, weather, night and altitude push it up; write it as k 73.9, Demand 108%. " +
  "Always give the error range with the value. Answer in the user's language.";

const OUTILS = [
  {
    name: "estimate_trail_index",
    title: "Estimate the trail index of a run",
    description:
      "Estimate the course difficulty factor k and the performance index of one trail run or race (5 to 200 km) from its GPS track. " +
      "Input: either gpx_url (public direct link to a .gpx or .tcx file, not an activity web page) or points " +
      "([latitude, longitude, altitude_m or null, ISO 8601 time or null], in order; take them from the activity's GPS samples " +
      "when you can read the runner's Garmin, COROS, Suunto or Polar activities; never Strava data). " +
      "If the points have no times, give date and the local start time (start_time). The finish time defaults to the elapsed time of the " +
      "track; give finish_time to use another one (official race time, or a target time to see the index it would be worth). " +
      "The server fetches the weather of that day (Open-Meteo) and the terrain itself and runs the full model. " +
      "Returns k with its typical error, demand_pct (k against the median k of races of the same distance, in %, 100 typical), the index, distance, elevation, effort-km, weather, share at night, and simulation_base " +
      " for simulate_conditions. A calculation takes a few seconds. Read-only, nothing is stored.",
    inputSchema: {
      type: "object",
      properties: {
        gpx_url: { type: "string", description: "Public direct https link to a GPX or TCX file." },
        points: {
          type: "array",
          description: "GPS points [lat, lon, altitude_m|null, time ISO 8601|null], in order. Up to 100,000 points (thinned to 5,000 before the calculation).",
          items: { type: "array", minItems: 2, maxItems: 4, items: { type: ["number", "string", "null"] } },
        },
        finish_time: { type: "string", description: "Finish time as H:MM:SS or seconds. Defaults to the elapsed time of the track." },
        date: { type: "string", description: "Local start date YYYY-MM-DD. Required only when the track has no times." },
        start_time: { type: "string", description: "Local start time HH:MM. Required only when the track has no times." },
      },
      additionalProperties: false,
    },
    annotations: { title: "Estimate the trail index of a run", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "analyze_run_file",
    title: "Analyse a run file (FIT, GPX or TCX)",
    description:
      "Same calculation as estimate_trail_index, for an activity file you already have: a FIT file from a watch connector " +
      "(COROS downloadActivityFitFiles, Garmin, Polar, Suunto export...) as base64 in fit_base64, or the text of a GPX or TCX file in file_text. " +
      "Give exactly one of the two. The file is decoded in memory on the server, the GPS samples go through the same model, then everything is dropped. " +
      "Cycling files are refused. finish_time, date and start_time work as in estimate_trail_index. Max 10 MB. Read-only, nothing is stored.",
    inputSchema: {
      type: "object",
      properties: {
        fit_base64: { type: "string", description: "The .fit file, base64 encoded (standard or URL-safe alphabet)." },
        file_text: { type: "string", description: "Full text of a .gpx or .tcx file." },
        name: { type: "string", description: "Optional name of the activity, echoed back." },
        finish_time: { type: "string", description: "Finish time as H:MM:SS or seconds. Defaults to the elapsed time of the file." },
        date: { type: "string", description: "Local start date YYYY-MM-DD. Required only when the file has no times." },
        start_time: { type: "string", description: "Local start time HH:MM. Required only when the file has no times." },
      },
      additionalProperties: false,
    },
    annotations: { title: "Analyse a run file (FIT, GPX or TCX)", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "simulate_conditions",
    title: "Simulate other weather or another start time",
    description:
      "Re-run the same model on a previous estimate with other conditions: maximum temperature, rain, wind, local start time " +
      "(a night start changes the share run at night) or date. Pass the simulation_base object returned by estimate_trail_index " +
      "unchanged, plus at least one of tmax_c, rain_mm, wind_kmh, start_time, date. A new date or start time reloads the real weather of that day " +
      "(archive, forecast up to 15 days, or the same day of the last year further ahead). Returns k and index on the actual day and in the scenario, " +
      "the change, the main factor, the index the same time would be worth in ideal conditions, and the points each condition (heat, wind, rain, night, altitude) " +
      "adds or removes versus that ideal. Read-only, nothing is stored.",
    inputSchema: {
      type: "object",
      properties: {
        simulation_base: { type: "object", description: "The simulation_base object from estimate_trail_index, unchanged." },
        tmax_c: { type: "number", description: "Maximum temperature of the day, °C." },
        rain_mm: { type: "number", description: "Rain over the day, mm." },
        wind_kmh: { type: "number", description: "Mean wind, km/h." },
        start_time: { type: "string", description: "Local start time HH:MM (e.g. 22:00 for a night start)." },
        date: { type: "string", description: "Start date YYYY-MM-DD. Reloads the real weather of that day." },
      },
      required: ["simulation_base"],
      additionalProperties: false,
    },
    annotations: { title: "Simulate other weather or another start time", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
  },
  {
    name: "explain_index",
    title: "Explain the trail index",
    description:
      `Explain what the ${PRODUIT.nom} index and the difficulty factor k measure, what the model reads, its accuracy and limits, ` +
      "privacy, and the website link. No input. Call it when the runner asks how the index works or how reliable it is.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { title: "Explain the trail index", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

// ------------------------------------------------------------------ utilitaires
class ErreurOutil extends Error {}

function rpcOk(id, result) { return { jsonrpc: "2.0", id, result }; }
function rpcErr(id, code, message) { return { jsonrpc: "2.0", id: id ?? null, error: { code, message } }; }
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json; charset=utf-8", ...CORS } });
}

function secondes(t) {
  if (t === undefined || t === null || t === "") return null;
  if (typeof t === "number") { if (t > 0) return t; throw new ErreurOutil("finish_time must be positive"); }
  const s = String(t).trim();
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const p = s.split(":").map(Number);
  if (p.length < 2 || p.length > 3 || p.some((x) => !Number.isFinite(x) || x < 0)) throw new ErreurOutil(`finish_time "${t}" not understood: use H:MM:SS or seconds`);
  return p.reduce((a, x) => a * 60 + x, 0);
}

function hms(s) {
  s = Math.round(s);
  return `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

function dist(a, b) {  // haversine, R = 6 371,0088 km (API.md)
  const R = 6371.0088, r = Math.PI / 180;
  const dl = (b[0] - a[0]) * r, dn = (b[1] - a[1]) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function verifDate(d) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d)) || Number.isNaN(Date.parse(d))) throw new ErreurOutil("date must be YYYY-MM-DD");
  return String(d);
}
function verifHeure(h) {
  const m = String(h).trim().match(/^(\d{1,2})[:hH](\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) throw new ErreurOutil("start_time must be local time HH:MM");
  return `${m[1].padStart(2, "0")}:${m[2]}`;
}

// ------------------------------------------------------------------ lecture de trace (GPX, TCX)
function lireFichier(txt) {
  const pts = [];
  const attr = (a, n) => { const m = a.match(new RegExp(`\\b${n}\\s*=\\s*["']([^"']+)["']`)); return m ? Number(m[1]) : NaN; };
  const tag = (c, n) => { const m = c.match(new RegExp(`<(?:\\w+:)?${n}>\\s*([^<]+?)\\s*</(?:\\w+:)?${n}>`)); return m ? m[1] : null; };
  for (const nom of ["trkpt", "rtept"]) {
    const re = new RegExp(`<(?:\\w+:)?${nom}\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?${nom}>)`, "g");
    let m;
    while ((m = re.exec(txt)) && pts.length <= MAX_POINTS_ENTREE) {
      const la = attr(m[1], "lat"), lo = attr(m[1], "lon");
      if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
      const e = tag(m[2] || "", "ele");
      pts.push([la, lo, e === null ? null : Number(e), tag(m[2] || "", "time")]);
    }
    if (pts.length) return pts;
  }
  const re = /<(?:\w+:)?Trackpoint>([\s\S]*?)<\/(?:\w+:)?Trackpoint>/g;  // TCX
  let m;
  while ((m = re.exec(txt)) && pts.length <= MAX_POINTS_ENTREE) {
    const v = (n) => { const x = m[1].match(new RegExp(`<(?:\\w+:)?${n}>\\s*([^<]+?)\\s*<`)); return x ? x[1] : null; };
    const la = Number(v("LatitudeDegrees")), lo = Number(v("LongitudeDegrees"));
    if (!Number.isFinite(la) || !Number.isFinite(lo)) continue;
    const e = v("AltitudeMeters");
    pts.push([la, lo, e === null ? null : Number(e), v("Time")]);
  }
  return pts;
}

function hoteInterdit(h) {
  h = h.toLowerCase().replace(/\.$/, "");
  return h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".ts.net") ||
    /^(127\.|10\.|192\.168\.|169\.254\.|0\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) ||
    h.startsWith("[") || /^\d+$/.test(h);
}

async function chargerFichier(url) {
  let u;
  try { u = new URL(String(url)); } catch { throw new ErreurOutil("gpx_url is not a valid URL"); }
  if (!["https:", "http:"].includes(u.protocol) || hoteInterdit(u.hostname)) throw new ErreurOutil("gpx_url must be a public http(s) link");
  let r;
  try {
    r = await fetch(u.toString(), { redirect: "follow", headers: { "User-Agent": `${PRODUIT.id}-mcp/${VERSION}`, Accept: "application/gpx+xml, application/xml, text/xml, */*" }, signal: AbortSignal.timeout(15000) });
  } catch { throw new ErreurOutil("could not download gpx_url (timeout or network error)"); }
  if (!r.ok) throw new ErreurOutil(`gpx_url answered HTTP ${r.status}: give a public direct link to the file`);
  if (Number(r.headers.get("content-length") || 0) > MAX_FICHIER) throw new ErreurOutil("file larger than 10 MB");
  const buf = await r.arrayBuffer();
  if (buf.byteLength > MAX_FICHIER) throw new ErreurOutil("file larger than 10 MB");
  const txt = new TextDecoder().decode(buf);
  const pts = lireFichier(txt);
  if (!pts.length) {
    if (/<html[\s>]/i.test(txt.slice(0, 3000))) throw new ErreurOutil("gpx_url is a web page, not a GPX/TCX file: give the direct file link, or pass the GPS points");
    throw new ErreurOutil("no track points found (GPX or TCX expected; FIT files can be uploaded on the website)");
  }
  return pts;
}

function nettoyer(brut) {
  if (!Array.isArray(brut) || brut.length < 2) throw new ErreurOutil("points must be a list of at least 2 [lat, lon, altitude, time]");
  if (brut.length > MAX_POINTS_ENTREE) throw new ErreurOutil(`too many points (max ${MAX_POINTS_ENTREE})`);
  const pts = [];
  for (const p of brut) {
    if (!Array.isArray(p)) continue;
    const la = Number(p[0]), lo = Number(p[1]);
    if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180 || (la === 0 && lo === 0)) continue;
    const e = p[2] === null || p[2] === undefined || p[2] === "" ? null : Number(p[2]);
    pts.push([la, lo, Number.isFinite(e) ? e : null, p[3] ?? null]);
  }
  if (pts.length < 2) throw new ErreurOutil("no valid point (expected [lat, lon, altitude_m|null, ISO time|null])");
  return pts;
}

// points du contrat : [lat, lon, alt|null, t|null] avec t = secondes depuis le premier point ; ≤ 5 000, pas régulier en distance
function preparer(pts) {
  const ms = pts.map((p) => (p[3] === null || p[3] === undefined ? NaN : typeof p[3] === "number" ? p[3] * 1000 : Date.parse(p[3])));
  const avecTemps = Number.isFinite(ms[0]) && ms.filter(Number.isFinite).length >= 0.9 * pts.length;
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const km = cum[cum.length - 1];
  let idx = pts.map((_, i) => i);
  if (pts.length > MAX_POINTS_ENVOI) {
    idx = [];
    let j = 0;
    for (let n = 0; n < MAX_POINTS_ENVOI; n++) {
      const cible = (km * n) / (MAX_POINTS_ENVOI - 1);
      while (j < pts.length - 1 && cum[j + 1] <= cible) j++;
      const k = j < pts.length - 1 && cum[j + 1] - cible < cible - cum[j] ? j + 1 : j;
      if (!idx.length || idx[idx.length - 1] !== k) idx.push(k);
    }
    if (idx[idx.length - 1] !== pts.length - 1) idx.push(pts.length - 1);
  }
  const t0 = ms[0];
  const points = idx.map((i) => [
    Math.round(pts[i][0] * 1e6) / 1e6, Math.round(pts[i][1] * 1e6) / 1e6,
    pts[i][2] === null ? null : Math.round(pts[i][2] * 10) / 10,
    avecTemps && Number.isFinite(ms[i]) ? Math.round((ms[i] - t0) / 100) / 10 : null,
  ]);
  let tf = NaN;
  if (avecTemps) for (const x of ms) if (Number.isFinite(x) && !(x <= tf)) tf = x;
  return { points, km, depart_utc: avecTemps ? new Date(t0).toISOString().replace(/\.\d{3}Z$/, "Z") : null, ecoule_s: avecTemps && tf > t0 ? (tf - t0) / 1000 : null };
}

// ------------------------------------------------------------------ service de calcul (site/API.md)
const fenetre = { debut: 0, n: 0 };
function gardeIsolat() {
  const t = Date.now();
  if (t - fenetre.debut > 60000) { fenetre.debut = t; fenetre.n = 0; }
  if (++fenetre.n > LIMITE_ISOLAT_MIN) throw new ErreurOutil("busy: the shared limit for AI assistants is reached, try again in about a minute");
}

// Suivi (API.md) : le service rend 202 + jeton au bout de 20 s, relancé sur /suivi jusqu'à 8 min. Les relances ne
// comptent ni dans gardeIsolat ni dans les quotas du service (comptés une fois, au POST initial).
const SUIVI_MAX_MS = 8 * 60 * 1000;
const enCours = (r, d) => r.status === 202 && d && d.en_cours === true && typeof d.suivi === "string";

async function appelService(env, request, chemin, corps) {
  const r = await fetch(env.JALON_API_URL.replace(/\/$/, "") + chemin, {
    method: "POST",
    body: JSON.stringify(corps),
    headers: { "content-type": "application/json", "x-jalon-secret": env.JALON_SECRET,
               "x-jalon-ip": request.headers.get("CF-Connecting-IP") || "", "x-jalon-canal": "mcp" },
    signal: AbortSignal.timeout(60000),
  });
  let d = null;
  try { d = await r.json(); } catch { /* corps non JSON */ }
  return { r, d };
}

async function service(env, request, chemin, corps) {
  if (!env.JALON_API_URL || !env.JALON_SECRET) throw new ErreurOutil("the calculation service is not configured yet, try again later");
  gardeIsolat();
  const debut = Date.now();
  let r, d;
  try {
    ({ r, d } = await appelService(env, request, chemin, { ...corps, suivi: 1 }));
  } catch { throw new ErreurOutil("the calculation server is unreachable right now, try again in a few minutes"); }
  let essais = 0;
  while (enCours(r, d)) {
    const jeton = d.suivi;
    if (Date.now() - debut > SUIVI_MAX_MS) throw new ErreurOutil("the calculation took too long (slow weather or terrain sources), try again in a few minutes");
    try {
      ({ r, d } = await appelService(env, request, "/suivi", { suivi: jeton }));
      essais = 0;
    } catch {
      if (++essais > 3) throw new ErreurOutil("the calculation server is unreachable right now, try again in a few minutes");
      await new Promise((ok) => setTimeout(ok, 2000));
      d = { en_cours: true, suivi: jeton };
      r = { status: 202 };
    }
  }
  if (r.status === 410) throw new ErreurOutil("the analysis expired before it finished, run it again");
  if (r.ok && d && d.ok !== false) return d;
  const code = d?.erreur, msg = d?.message;
  if (r.status === 429) {
    const quand = code === "quota_jour" ? "tomorrow" : code === "file_pleine" ? "in a minute" : "in a few minutes";
    throw new ErreurOutil(`busy (${code || "quota"}): try again ${quand}` + (msg ? `. Server: ${msg}` : ""));
  }
  if (r.status === 404) throw new ErreurOutil("the calculation service is not configured correctly, try again later");
  if (r.status >= 500) throw new ErreurOutil("weather, terrain or model temporarily unavailable, try again in a few minutes" + (msg ? `. Server: ${msg}` : ""));
  throw new ErreurOutil((code ? `${code}: ` : "") + (msg || `input refused (HTTP ${r.status})`));
}

// ------------------------------------------------------------------ mise en forme (rien d'autre que le contrat public)
const r1 = (x) => (x === null || x === undefined || !Number.isFinite(Number(x)) ? null : Math.round(Number(x) * 10) / 10);
const r0 = (x) => (x === null || x === undefined || !Number.isFinite(Number(x)) ? null : Math.round(Number(x)));
const signe = (x) => (x === null ? "n/a" : (x >= 0 ? "+" : "") + x);

function resultat(d, duree_s, site) {
  const t = d.trace || {}, m = d.meteo || {};
  const o = {
    k: r1(d.k), demand_pct: d.exigence ?? exigence(d.k, t.km), k_error: r1(d.marge_k), k_low: r1(d.k_bas), k_high: r1(d.k_haut),
    index: r0(d.index), index_error: r0(d.marge_index),
    time: duree_s ? hms(duree_s) : null, speed_kmh: r1(d.vitesse_kmh),
    distance_km: r1(t.km), elevation_gain_m: r0(t.dplus), elevation_loss_m: r0(t.dmoins), effort_km: r1(t.km_effort),
    altitude_min_m: r0(t.alt_min), altitude_max_m: r0(t.alt_max), night_share: r1(t.nuit),
    start_local: t.depart_local ?? null, timezone: t.fuseau ?? null,
    weather: { tmax_c: r1(m.tmax_c), tmin_c: r1(m.tmin_c), mean_c: r1(m.t_moy_c), rain_mm: r1(m.pluie_mm), wind_kmh: r1(m.vent_kmh),
               gusts_kmh: r1(m.rafales_kmh), humidity_pct: r0(m.humidite), source: "Open-Meteo" },
    warnings: d.avertissements || [],
    model_version: d.version ?? null,
    website: site,
  };
  // km et dplus : seulement pour l'Exigence des réponses de simulate_conditions (le service ne lit que contexte)
  if (d.contexte) o.simulation_base = { contexte: d.contexte, duree_s: duree_s ?? null, km: t.km ?? null, dplus: t.dplus ?? null };
  return o;
}

function texteResultat(o) {
  const L = [`${PRODUIT.nom} estimate (full model, weather of the day from Open-Meteo).`];
  if (o.demand_pct !== null) L.push(`Difficulty factor: k ${o.k} ± ${o.k_error} (typical model error at this distance), Demand ${o.demand_pct}%. ` +
    "Demand compares k with the median k of races of the same distance: 100 is typical, 120 is 20 % harder.");
  else L.push(`Difficulty factor k = ${o.k} ± ${o.k_error} (typical model error at this distance).`);
  if (o.index !== null) L.push(`Index for ${o.time} (${o.speed_kmh} km/h): ${o.index} ± ${o.index_error}.`);
  else L.push("No finish time: index = k x average speed (km/h) once a time is known.");
  L.push(`Route: ${o.distance_km} km, +${o.elevation_gain_m} m / -${o.elevation_loss_m} m (${o.effort_km} effort-km), altitude ${o.altitude_min_m} to ${o.altitude_max_m} m.`);
  const w = o.weather;
  L.push(`Day: start ${o.start_local ?? "?"} (${o.timezone ?? "?"}), max ${w.tmax_c} °C, rain ${w.rain_mm} mm, wind ${w.wind_kmh} km/h, ${Math.round((o.night_share || 0) * 100)}% at night.`);
  if (o.warnings.length) L.push("Warnings: " + o.warnings.join(" "));
  L.push(`Website: ${o.website} (map, profile, speed, climbs and descents, weather simulator). Method and limits: tool explain_index.`);
  return L.join("\n");
}

// ------------------------------------------------------------------ outils
async function estimerTrace(a, env, request, site) {
  if (!a.gpx_url && !a.points) throw new ErreurOutil("give gpx_url or points");
  if (a.gpx_url && a.points) throw new ErreurOutil("give gpx_url or points, not both");
  const brut = a.gpx_url ? await chargerFichier(a.gpx_url) : nettoyer(a.points);
  const p = preparer(brut);
  if (p.km > KM_MAX * 1.02) throw new ErreurOutil(`track of ${Math.round(p.km)} km: over 200 km, outside what the model was trained on`);
  if (p.km < KM_MIN * 0.98) throw new ErreurOutil(`track of ${p.km.toFixed(1)} km: under 5 km, outside what the model was trained on`);
  // km_trace : distance du tracé complet avant simplification (API.md) ; le serveur s'en sert pour vitesse et index
  const corps = { points: p.points, type: "mcp", duree_s: secondes(a.temps) ?? p.ecoule_s, km_trace: Math.round(p.km * 1000) / 1000 };
  if (a.date && a.heure) corps.depart_local = `${verifDate(a.date)}T${verifHeure(a.heure)}`;
  else if (p.depart_utc) corps.depart_utc = p.depart_utc;
  else throw new ErreurOutil("the track has no times: give date (YYYY-MM-DD) and start_time (local start time HH:MM)");
  const d = await service(env, request, "/calcul", corps);
  const o = resultat(d, corps.duree_s, site);
  return { o, txt: texteResultat(o) };
}

// ------------------------------------------------------------------ MCP IN : fichier de séance envoyé par une IA
function base64VersOctets(b64) {
  const propre = String(b64).replace(/^data:[^,]*,/, "").replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*=*$/.test(propre)) throw new ErreurOutil("fit_base64 is not valid base64");
  const bin = atob(propre + "===".slice((propre.length + 3) % 4));
  if (bin.length > MAX_FICHIER) throw new ErreurOutil("file larger than 10 MB");
  const t = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) t[i] = bin.charCodeAt(i);
  return t;
}

function lireSeance(a) {
  if (!a.fit_base64 === !a.fichier_texte) throw new ErreurOutil("give fit_base64 or file_text (exactly one)");
  if (a.fichier_texte) {
    const txt = String(a.fichier_texte);
    if (txt.length > MAX_FICHIER) throw new ErreurOutil("file larger than 10 MB");
    if (/<sport\b[^>]*>\s*(cycling|biking|ride)/i.test(txt) || /Sport\s*=\s*"Biking"/i.test(txt)) throw new ErreurOutil("this looks like a cycling activity: the model is for trail running only");
    const pts = lireFichier(txt);
    if (!pts.length) throw new ErreurOutil("no track points found in file_text (GPX or TCX expected; send FIT files as fit_base64)");
    return { pts, type: /<TrainingCenterDatabase/i.test(txt.slice(0, 3000)) ? "tcx" : "gpx" };
  }
  const octets = base64VersOctets(a.fit_base64);
  if (!(octets.length >= 12 && octets[8] === 0x2e && octets[9] === 0x46 && octets[10] === 0x49 && octets[11] === 0x54))
    throw new ErreurOutil("fit_base64 is not a FIT file (missing .FIT header)");
  let res;
  try { res = decoderFit(octets.buffer); } catch (e) { throw new ErreurOutil("FIT file could not be decoded: " + String(e.message || e).slice(0, 120)); }
  if (res.sport === "velo") throw new ErreurOutil("this FIT file is a cycling activity: the model is for trail running only");
  const pts = (res.points || []).filter((p) => Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180);
  if (pts.length < 2) throw new ErreurOutil("no GPS position in this FIT file (indoor or treadmill run?)");
  return { pts, type: "fit" };
}

async function analyserSeance(a, env, request, site) {
  const { pts, type } = lireSeance(a);
  const r = await estimerTrace({ points: nettoyer(pts.length > MAX_POINTS_ENTREE ? pts.filter((_, i) => i % Math.ceil(pts.length / MAX_POINTS_ENTREE) === 0) : pts),
    temps: a.temps, date: a.date, heure: a.heure }, env, request, site);
  r.o.file = { type, points_read: pts.length, name: a.nom ? String(a.nom).slice(0, 120) : null };
  r.txt = `File read: ${type.toUpperCase()}, ${pts.length} points${a.nom ? ` (${String(a.nom).slice(0, 120)})` : ""}, dropped after the calculation.\n` + r.txt;
  return r;
}

const NOMS_CLES = {
  tmax_c: (v, mj) => `max temperature ${mj.tmax_c ?? "?"} -> ${v} °C`,
  pluie_mm: (v, mj) => `rain ${mj.pluie_mm ?? "?"} -> ${v} mm`,
  vent_kmh: (v, mj) => `wind ${mj.vent_kmh ?? "?"} -> ${v} km/h`,
  heure: (v, mj) => `start time ${mj.heure ?? "?"} -> ${v}`,
  date: (v, mj) => `date ${mj.date ?? "?"} -> ${v}`,
};

async function simuler(a, env, request, site) {
  const b = a.simulation_base;
  if (!b || typeof b !== "object" || typeof b.contexte !== "string" || !b.contexte)
    throw new ErreurOutil("simulation_base missing: pass the simulation_base object returned by estimate_trail_index, unchanged");
  const sc = {};
  const num = (n, lo, hi) => {
    if (a[n] === undefined || a[n] === null || a[n] === "") return;
    const x = Number(a[n]);
    if (!Number.isFinite(x) || x < lo || x > hi) throw new ErreurOutil(`${n} must be between ${lo} and ${hi}`);
    sc[n] = x;
  };
  // noms anglais publics ; les anciens noms (pluie_mm, vent_kmh, heure) restent acceptés
  if (a.rain_mm !== undefined && a.pluie_mm === undefined) a.pluie_mm = a.rain_mm;
  if (a.wind_kmh !== undefined && a.vent_kmh === undefined) a.vent_kmh = a.wind_kmh;
  if (a.start_time !== undefined && a.heure === undefined) a.heure = a.start_time;
  num("tmax_c", -30, 50); num("pluie_mm", 0, 300); num("vent_kmh", 0, 150);
  if (a.heure) sc.heure = verifHeure(a.heure);
  if (a.date) sc.date = verifDate(a.date);
  if (!Object.keys(sc).length) throw new ErreurOutil("give at least one of tmax_c, rain_mm, wind_kmh, start_time, date");
  const corps = { contexte: b.contexte, scenario: sc };
  if (b.duree_s) corps.duree_s = b.duree_s;
  const d = await service(env, request, "/simuler", corps);
  const j = d.jour || {}, s = d.scenario || {}, mj = d.meteo_jour || {};
  // Exigence : celle du service, sinon calculée avec les km du calcul (trace de /simuler, sinon simulation_base)
  const kmI = d.trace?.km ?? b.km;
  const i100 = (x) => (x && x.exigence != null ? x.exigence : x && x.k != null && kmI != null ? exigence(x.k, kmI) : null);
  const kTxt = (x, i) => (i !== null ? `${x}, Demand ${i}%` : `${x}`);
  // facteur principal : une seule clé -> c'est elle ; plusieurs -> chaque clé seule, même modèle (comptées au quota)
  const cles = Object.keys(sc);
  let parts = [];
  if (cles.length === 1) parts = [{ cle: cles[0], dk: Number(s.k) - Number(j.k) }];
  else {
    const seuls = await Promise.all(cles.map((c) => service(env, request, "/simuler", { ...corps, scenario: { [c]: sc[c] } })));
    parts = cles.map((c, i) => ({ cle: c, dk: Number(seuls[i].scenario?.k) - Number(j.k) }));
  }
  parts = parts.filter((p) => Number.isFinite(p.dk)).sort((a, b) => Math.abs(b.dk) - Math.abs(a.dk));
  const kv = Number(j.k) > 0 ? Number(j.index) / Number(j.k) : null;   // vitesse : index = k x vitesse
  const contributions = parts.map((p) => ({ change: NOMS_CLES[p.cle](sc[p.cle], mj), k_change: r1(p.dk),
    index_change: kv && Number.isFinite(Number(j.index)) ? r0(p.dk * kv) : null }));
  const o = {
    scenario: { tmax_c: sc.tmax_c ?? null, rain_mm: sc.pluie_mm ?? null, wind_kmh: sc.vent_kmh ?? null, start_local_time: sc.heure ?? null, date: sc.date ?? null },
    actual_day: { k: r1(j.k), demand_pct: i100(j), index: r0(j.index), tmax_c: r1(mj.tmax_c), rain_mm: r1(mj.pluie_mm), wind_kmh: r1(mj.vent_kmh), start_local_time: mj.heure ?? null, date: mj.date ?? null },
    simulated: { k: r1(s.k), demand_pct: i100(s), k_error: r1(s.marge_k), index: r0(s.index), index_error: r0(s.marge_index) },
    k_change: Number.isFinite(Number(j.k)) && Number.isFinite(Number(s.k)) ? r1(s.k - j.k) : null,
    index_change: j.index !== null && j.index !== undefined && s.index !== null && s.index !== undefined ? r0(s.index - j.index) : null,
    main_factor: contributions[0]?.change ?? null,
    contributions,
    ideal_conditions: { k: r1(d.ideal?.k), demand_pct: i100(d.ideal), index: r0(d.ideal?.index),
      meaning: "the same time in ideal conditions (about 10 °C, no wind, dry ground, daylight, sea level)" },
    versus_ideal: (d.ecarts || []).map((e) => ({ condition: e.nom, k_change: r1(e.dk), index_points: r0(e.dindex) })),
    weather_simulated: d.meteo_scenario ? { tmax_c: r1(d.meteo_scenario.tmax_c), rain_mm: r1(d.meteo_scenario.pluie_mm),
      wind_kmh: r1(d.meteo_scenario.vent_kmh), night_share: d.meteo_scenario.nuit ?? null, source: d.meteo_scenario.source ?? null } : null,
    website: site,
  };
  const L = ["Simulation with the same model, same track and same time."];
  L.push(`k: ${kTxt(o.actual_day.k, o.actual_day.demand_pct)} on the actual day -> k ${o.simulated.k} ± ${o.simulated.k_error} (${signe(o.k_change)})` +
    (o.simulated.demand_pct !== null ? `, Demand ${o.simulated.demand_pct}%.` : "."));
  if (o.simulated.index !== null) L.push(`Index for the same time: ${o.actual_day.index} -> ${o.simulated.index} ± ${o.simulated.index_error} (${signe(o.index_change)}). Harder conditions raise k, so the same time is worth a higher index.`);
  if (contributions.length) L.push(`Main factor: ${o.main_factor}` + (contributions.length > 1
    ? ` (each change alone: ${contributions.map((c) => `${c.change} k ${signe(c.k_change)}`).join("; ")}; they do not add up exactly).` : "."));
  if (o.weather_simulated && sc.date) L.push(`Weather reloaded for ${sc.date} (${o.weather_simulated.source || "Open-Meteo"}): max ${o.weather_simulated.tmax_c} °C, rain ${o.weather_simulated.rain_mm} mm, wind ${o.weather_simulated.wind_kmh} km/h.`);
  if (o.ideal_conditions.index !== null && o.ideal_conditions.index !== undefined) L.push(`In ideal conditions the same time is worth ${o.ideal_conditions.index} (k ${kTxt(o.ideal_conditions.k, o.ideal_conditions.demand_pct)}). ` +
    "Points each condition adds versus that ideal (one at a time): " +
    o.versus_ideal.map((e) => `${e.condition} ${signe(e.index_points)}`).join("; ") + ".");
  return { o, txt: L.join("\n") };
}

function expliquer(site) {
  const o = {
    what: `${PRODUIT.nom} estimates a trail-running performance index for one run from its GPS track and the conditions of the day.`,
    k: "k is the difficulty factor of the route on that day: how many index points one km/h of average speed is worth there. Longer, steeper, higher, hotter, wetter, windier or at night means a higher k. " +
      "Demand, as in k 73.9, Demand 108%, is 100 x k / median k of race editions of the same distance (± 15 %). 100 is a typical trail of that length, 79 is 21 % easier, 120 is 20 % harder. It lets you compare a 13 km and a 100 km run. Climbing, terrain, weather, night and altitude all push it up.",
    index: "index = k x average speed in km/h (distance / elapsed time, stops included, as in a race). The same index on two different courses means a comparable performance. Higher is better.",
    inputs: "The track (distance, elevation gain and loss, slopes, altitude from a terrain model, surface from OpenStreetMap) and the day (temperature, rain, wind, gusts, humidity from Open-Meteo, share of the run at night). Nothing about the runner.",
    model: "One model, the one in service on the website: learned from thousands of public trail race results between 5 and 200 km. Mean error on k about 2.7 at 20 km, 2.9 at 50 km, 3.7 at 100 km, 4.2 at 160 km; each answer gives the error at its distance.",
    limits: [
      "Calibrated on races: a training run with long stops gets a lower index than the effort deserved.",
      "Outside 5 to 200 km the estimate is refused.",
      "Very technical terrain is only partly captured.",
      "Road running, cycling and hiking are out of scope.",
      "It is an estimate: read it with its error.",
    ],
    privacy: "Nothing is stored: the track is read in memory, used for the calculation and dropped. No account, no tracking. Data sent here is never used to train the model.",
    website: site,
    attribution: "Weather: Open-Meteo. Map data: © OpenStreetMap contributors.",
  };
  const txt = [o.what, o.k, o.index, "Reads: " + o.inputs, o.model, "Limits: " + o.limits.join(" "), "Privacy: " + o.privacy,
    `Website (upload a GPX, FIT or TCX: map, profile, speed, climbs and descents, replay, weather simulator): ${site}.`, o.attribution].join("\n");
  return { o, txt };
}

async function appelOutil(nom, a, env, request, site) {
  if (a !== undefined && a !== null && (typeof a !== "object" || Array.isArray(a))) a = {};
  a = a || {};
  // paramètres publics en anglais, anciens noms français acceptés en interne
  const alias = { finish_time: "temps", start_time: "heure", file_text: "fichier_texte", name: "nom" };
  for (const [en, fr] of Object.entries(alias)) if (a[en] !== undefined && a[fr] === undefined) a[fr] = a[en];
  // anciens noms d'outils (clients configurés avant le 01/12)
  nom = { estimer_index_trace: "estimate_trail_index", analyser_seance: "analyze_run_file",
    simuler_conditions: "simulate_conditions", expliquer_index: "explain_index" }[nom] || nom;
  try {
    let r;
    if (nom === "estimate_trail_index") r = await estimerTrace(a, env, request, site);
    else if (nom === "analyze_run_file") r = await analyserSeance(a, env, request, site);
    else if (nom === "simulate_conditions") r = await simuler(a, env, request, site);
    else if (nom === "explain_index") r = expliquer(site);
    else return null;
    // le JSON aussi en texte : certains clients ne montrent au modèle que le texte, et simulation_base doit lui parvenir
    return { content: [{ type: "text", text: r.txt }, { type: "text", text: JSON.stringify(r.o) }], structuredContent: r.o, isError: false };
  } catch (e) {
    if (!(e instanceof ErreurOutil)) console.log("mcp erreur", nom, String((e && e.stack) || e));
    const msg = e instanceof ErreurOutil ? e.message : "internal error, try again later";
    return { content: [{ type: "text", text: `${PRODUIT.nom}: ${msg}` }], isError: true };
  }
}

// ------------------------------------------------------------------ JSON-RPC
async function traiter(msg, env, request, site) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") return rpcErr(msg?.id, -32600, "Invalid Request");
  if (msg.method === undefined && ("result" in msg || "error" in msg)) return null;   // réponse d'un client : rien à rendre
  if (typeof msg.method !== "string") return rpcErr(msg.id, -32600, "Invalid Request");
  const notif = !("id" in msg);
  const { id, method, params } = msg;
  if (method.startsWith("notifications/")) return null;
  let res;
  switch (method) {
    case "initialize": {
      const demande = params?.protocolVersion;
      res = rpcOk(id, {
        protocolVersion: PROTOCOLES.includes(demande) ? demande : PROTOCOLES[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: PRODUIT.id, title: PRODUIT.nom, version: VERSION, websiteUrl: site },
        instructions: INSTRUCTIONS,
      });
      break;
    }
    case "ping": res = rpcOk(id, {}); break;
    case "tools/list": res = rpcOk(id, { tools: OUTILS }); break;
    case "tools/call": {
      const r = await appelOutil(params?.name, params?.arguments, env, request, site);
      res = r ? rpcOk(id, r) : rpcErr(id, -32602, `Unknown tool: ${params?.name}`);
      break;
    }
    case "resources/list": res = rpcOk(id, { resources: [] }); break;
    case "resources/templates/list": res = rpcOk(id, { resourceTemplates: [] }); break;
    case "prompts/list": res = rpcOk(id, { prompts: [] }); break;
    default: res = rpcErr(id, -32601, `Method not found: ${method}`);
  }
  return notif ? null : res;
}

export async function onRequestPost({ request, env }) {
  const site = (env.SITE_URL || new URL(request.url).origin).replace(/\/$/, "");
  const pv = request.headers.get("Mcp-Protocol-Version");
  if (pv && !PROTOCOLES.includes(pv)) return json(rpcErr(null, -32600, `Unsupported protocol version ${pv}`), 400);
  if (Number(request.headers.get("content-length") || 0) > 12 * 1024 * 1024) return json(rpcErr(null, -32600, "Request too large"), 413);
  let corps;
  try { corps = await request.json(); } catch { return json(rpcErr(null, -32700, "Parse error"), 400); }
  if (Array.isArray(corps)) {
    if (!corps.length || corps.length > 20) return json(rpcErr(null, -32600, "Invalid Request"), 400);
    const out = [];
    for (const m of corps) { const r = await traiter(m, env, request, site); if (r) out.push(r); }
    return out.length ? json(out) : new Response(null, { status: 202, headers: CORS });
  }
  const r = await traiter(corps, env, request, site);
  return r ? json(r) : new Response(null, { status: 202, headers: CORS });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS });
}

// GET (flux SSE) et DELETE (fin de session) : serveur sans état, rien à ouvrir ni à fermer
function nonPermis() {
  return new Response(JSON.stringify(rpcErr(null, -32000, "Method not allowed: this MCP server is stateless, use POST")), {
    status: 405, headers: { "Content-Type": "application/json", Allow: "POST, OPTIONS", ...CORS },
  });
}
export const onRequestGet = nonPermis;
export const onRequestDelete = nonPermis;
export const onRequestPut = nonPermis;
export const onRequestPatch = nonPermis;
