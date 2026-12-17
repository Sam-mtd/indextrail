// Accounts = Strava connection. Live only when the project variable COMPTES_ACTIF is "1": without it,
// every route here answers 404 and nothing else changes, except GET etat which says { actif: false } with a 200 (a 404
// would print an error in the browser console of every visitor). Under /strava/ because the cookie that links a browser to an
// athlete (it_strava_lie, set by /strava/callback) has Path=/strava.
//   GET  /strava/compte/etat       { actif, connecte, cree_le }       (the front shows My runs only if actif)
//   GET  /strava/compte/runs       { strava: [...7-day cache], hors: [...file results], supprimees: [ids] }
//   POST /strava/compte/resultat   { runs: [...] }  results computed in this browser (or its local history)
//   GET  /strava/compte/ligne?id=  result already known for a Strava run (cache, or the IndexTrail line of its
//                                  description, 1 read): no calculation
//   POST /strava/compte/supprimer  delete the account and all its data, then the cookie
// The athlete id never comes from the browser: it is read from the sealed cookie only.
import { stravaOuvert, relaisPret, C_LIE, USAGE_LIE } from "../../../lib/beta.js";
import { ouvrir, lireCookie, effacer, json } from "../../../lib/coffre.js";
import { refusApercu } from "../../../lib/apercu.js";

const BODY_MAX = 64 * 1024;
const BATCH = 50;

const comptesActifs = (env) => env.COMPTES_ACTIF === "1";

async function service(env, body) {
  try {
    const r = await fetch(env.JALON_STRAVA_URL + "/compte", {
      method: "POST",
      headers: { "content-type": "application/json", "x-jalon-secret": env.JALON_STRAVA_SECRET },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30000),
    });
    const d = await r.json().catch(() => ({ ok: false, message: "Unexpected answer from the server." }));
    return { status: r.status, d };
  } catch (_) {
    return { status: 504, d: { ok: false, message: "The IndexTrail server is not responding. Try again in a minute." } };
  }
}

export async function onRequest({ request, env, params }) {
  const route = (params.route || []).join("/");
  const m = request.method;
  if (!comptesActifs(env)) {
    if (route === "etat" && m === "GET") return json({ ok: true, actif: false });
    return json({ ok: false, message: "Not found." }, 404);
  }
  const apercu = refusApercu(request, env);
  if (apercu) return apercu;
  const url = new URL(request.url);
  if (!stravaOuvert(env) || !relaisPret(env) || !env.SOURCES_CLE)
    return json({ ok: true, actif: true, ouvert: false, connecte: false }, route === "etat" ? 200 : 503);

  const lie = await ouvrir(env, USAGE_LIE, lireCookie(request, C_LIE));
  const athlete = lie && lie.a ? String(lie.a) : "";
  if (m === "POST") {
    const o = request.headers.get("Origin");
    if (o && o !== url.origin) return json({ ok: false, message: "Forbidden." }, 403);
  }
  if (!athlete) {
    if (route === "etat") return json({ ok: true, actif: true, ouvert: true, connecte: false });
    return json({ ok: false, connecte: false, message: "Connect Strava to use your account." }, 401);
  }
  // 404 from the server = accounts not live there (COMPTES off): say so, keep the cookie. The cookie is cleared only
  // when the server answers that this athlete is no longer connected.
  const fin = (status, d) => {
    if (status === 404 && !(d && d.message))
      return json({ ok: route === "etat", actif: false, message: "Accounts are not available." }, route === "etat" ? 200 : 404);
    if (status === 200 && d && d.connecte === false)
      return json({ ...d, actif: true }, route === "etat" ? 200 : 401, { "Set-Cookie": effacer(C_LIE, "/strava") });
    return json(d, status);
  };

  if (m === "GET" && route === "etat") {
    const { status, d } = await service(env, { quoi: "etat", athlete });
    if (status !== 200) return fin(status, { ok: false, actif: true, ouvert: true, connecte: null, message: d.message });
    return fin(status, { ok: Boolean(d.ok), actif: true, ouvert: true, connecte: Boolean(d.connecte),
                         cree_le: d.cree_le || null, preprod: Boolean(d.preprod) });
  }
  if (m === "GET" && route === "runs") {
    const { status, d } = await service(env, { quoi: "runs", athlete });
    return fin(status, d);
  }
  if (m === "GET" && route === "ligne") {
    const id = url.searchParams.get("id") || "";
    if (!/^\d{1,20}$/.test(id)) return json({ ok: false, message: "Unknown activity." }, 400);
    const { status, d } = await service(env, { quoi: "ligne", athlete, id });
    return fin(status, d);
  }
  if (m === "POST" && route === "resultat") {
    const n = Number(request.headers.get("content-length") || 0);
    if (n > BODY_MAX) return json({ ok: false, message: "Too much at once." }, 413);
    let runs = [];
    try {
      const texte = await request.text();
      if (texte.length > BODY_MAX) return json({ ok: false, message: "Too much at once." }, 413);
      const b = JSON.parse(texte || "{}");
      runs = Array.isArray(b.runs) ? b.runs : [];
    } catch (_) {
      return json({ ok: false, message: "Unreadable request." }, 400);
    }
    const garde = { strava: 0, file: 0, ignores: 0 };
    for (let i = 0; i < runs.length && i < 400; i += BATCH) {
      const { status, d } = await service(env, { quoi: "resultat", athlete, runs: runs.slice(i, i + BATCH) });
      if (status !== 200 || !d.ok) return fin(status === 200 ? 502 : status, d);
      for (const k of Object.keys(garde)) garde[k] += (d.garde && d.garde[k]) || 0;
    }
    return json({ ok: true, connecte: true, garde });
  }
  if (m === "POST" && route === "supprimer") {
    const { status, d } = await service(env, { quoi: "supprimer", athlete });
    if (status === 404 && !d.message) return fin(status, d);
    if (status !== 200 || !d.ok) return json({ ok: false, message: d.message || "Your account could not be deleted. Try again in a minute." }, status === 200 ? 502 : status);
    return json({ ok: true, connecte: false, efface: d.efface || [], strava: d.strava || "" }, 200,
                { "Set-Cookie": effacer(C_LIE, "/strava") });
  }
  return json({ ok: false, message: "Not found." }, 404);
}
