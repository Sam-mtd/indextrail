// FERMÉ le 09/12 (« enlève le own app pour Strava ») : seule l'appli partagée (Beta) reste.
// Toute route répond 410 et efface les cookies de cette voie, sauf POST /deconnecter qui garde son code (révoque le
// jeton chez Strava s'il en reste un). Rouvrir : OWN_FERME = false, remettre le formulaire de connectors.html, l'entrée
// de assets/sources.js et la fin de assets/strava.js (copies : public.avant_methode_0912, functions.avant_methode_0912).
const OWN_FERME = true;
// « Use your own Strava app » (décision du 01/12 : voie gardée à côté de la Beta partagée).
// Le coureur crée sa propre appli API sur strava.com/settings/api (Strava demande un abonnement pour ça), domaine de
// rappel indextrail.pages.dev, puis colle ici son Client ID et son Client Secret. IndexTrail lit alors ses sorties
// avec SON appli et les analyse dans /analyze. Lecture seule, rien n'est écrit sur Strava.
// Rien n'est stocké chez nous : identifiants de l'appli et jetons sont chiffrés (lib/coffre.js, clé SOURCES_CLE) dans
// des cookies HttpOnly limités à /strava/own.
//   GET  /strava/own/etat  /strava/own/connect  /strava/own/callback  /strava/own/sorties?fin=  /strava/own/fichier?id=&t=
//   POST /strava/own/app {client_id, client_secret}   POST /strava/own/deconnecter
import { stravaOuvert, MSG_FERME } from "../../../lib/beta.js";
import { aleatoire, sceller, ouvrir, lireCookie, cookie, effacer, json, redirection } from "../../../lib/coffre.js";
import { gpx, hms, SPORTS_COURSE } from "../../../lib/strava_gpx.js";
import { refusApercu } from "../../../lib/apercu.js";

const AUTH = "https://www.strava.com/oauth/authorize";
const TOKEN = "https://www.strava.com/oauth/token";
const API = "https://www.strava.com/api/v3";
const CHEMIN = "/strava/own";
const C_APP = "it_strava_app", C_JETON = "it_strava_own", C_ETAT = "it_strava_own_etat";
const DUREE_S = 30 * 24 * 3600;
const FENETRE_S = 30 * 24 * 3600;

class ErreurStrava extends Error { constructor(m, statut = 502) { super(m); this.statut = statut; } }

const ouvert = (env) => Boolean(env.SOURCES_CLE);
const retourUri = (request) => new URL(request.url).origin + CHEMIN + "/callback";
const retourSite = (request, quoi) => new URL("/connectors?via=strava&source=strava&strava=" + quoi, request.url).toString();

async function jetonFrais(request, env) {
  const app = await ouvrir(env, "strava-app", lireCookie(request, C_APP));
  const j = await ouvrir(env, "strava-own", lireCookie(request, C_JETON));
  if (!app || !j) return { app, j: null, cookies: [] };
  if (j.exp > Date.now() / 1000 + 120) return { app, j, cookies: [] };
  const r = await fetch(TOKEN, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_id: app.id, client_secret: app.s, grant_type: "refresh_token", refresh_token: j.rt }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok || !d.access_token) return { app, j: null, cookies: [effacer(C_JETON, CHEMIN)] };
  const n = { at: d.access_token, rt: d.refresh_token, exp: d.expires_at };
  return { app, j: n, cookies: [cookie(C_JETON, await sceller(env, "strava-own", n, DUREE_S), { chemin: CHEMIN, dureeS: DUREE_S })] };
}

async function appel(j, chemin) {
  let r;
  try {
    r = await fetch(API + chemin, { headers: { Authorization: "Bearer " + j.at }, signal: AbortSignal.timeout(30000) });
  } catch (_) { throw new ErreurStrava("Strava is not responding. Try again in a minute.", 504); }
  if (r.status === 401) throw new ErreurStrava("Your Strava connection has expired. Connect again.", 401);
  if (r.status === 429) throw new ErreurStrava("Your Strava app hit its rate limit. Try again in 15 minutes.", 429);
  if (r.status === 404) throw new ErreurStrava("Activity not found on Strava.", 404);
  if (!r.ok) throw new ErreurStrava(`Strava answered ${r.status}.`);
  return r.json();
}

export async function onRequest({ request, env, params }) {
  const apercu = refusApercu(request);   // k100_0812 : hote d'apercu refuse
  if (apercu) return apercu;
  const route = (params.route || []).join("/");
  const m = request.method;
  const url = new URL(request.url);
  try {
    if (OWN_FERME && !(m === "POST" && route === "deconnecter")) {
      const vider = [effacer(C_JETON, CHEMIN), effacer(C_APP, CHEMIN), effacer(C_ETAT, CHEMIN)];
      if (m === "GET" && (route === "connect" || route === "callback"))
        return redirection(new URL("/connectors?via=strava", request.url).toString(), vider);
      return json({ ok: false, ouvert: false, connecte: false, message: "Use the shared Strava app on the Connectors page." }, 410, { "Set-Cookie": vider });
    }
    if (!ouvert(env) || !stravaOuvert(env))
      return json({ ok: false, ouvert: false, message: MSG_FERME }, (m === "GET" && route === "etat") || route === "app" ? 200 : 503);

    if (m === "GET" && route === "etat") {
      const { app, j, cookies } = await jetonFrais(request, env);
      return json({ ouvert: true, app: Boolean(app), connecte: Boolean(j) }, 200, cookies.length ? { "Set-Cookie": cookies } : {});
    }

    if (m === "POST" && route === "app") {
      const o = request.headers.get("Origin");
      if (o && o !== url.origin) return json({ ok: false, message: "Forbidden." }, 403);
      let d = {};
      try { d = await request.json(); } catch (_) { /* vide */ }
      const id = String(d.client_id || "").trim(), s = String(d.client_secret || "").trim();
      if (!/^\d{1,12}$/.test(id)) return json({ ok: false, message: "The Client ID is a number, on strava.com/settings/api." }, 400);
      if (!/^[A-Za-z0-9]{20,80}$/.test(s)) return json({ ok: false, message: "The Client Secret looks wrong. Copy it again from strava.com/settings/api." }, 400);
      const c = cookie(C_APP, await sceller(env, "strava-app", { id, s }, DUREE_S), { chemin: CHEMIN, dureeS: DUREE_S });
      return json({ ok: true, suite: CHEMIN + "/connect" }, 200, { "Set-Cookie": c });
    }

    if (m === "GET" && route === "connect") {
      const app = await ouvrir(env, "strava-app", lireCookie(request, C_APP));
      if (!app) return redirection(retourSite(request, "app"));
      const state = aleatoire(24);
      const u = new URL(AUTH);
      u.searchParams.set("client_id", app.id);
      u.searchParams.set("redirect_uri", retourUri(request));
      u.searchParams.set("response_type", "code");
      u.searchParams.set("approval_prompt", "auto");
      u.searchParams.set("scope", "activity:read_all");
      u.searchParams.set("state", state);
      return redirection(u.toString(), [cookie(C_ETAT, await sceller(env, "strava-own-etat", { state }, 600), { chemin: CHEMIN, dureeS: 600 })]);
    }

    if (m === "GET" && route === "callback") {
      const q = url.searchParams;
      const nettoyer = effacer(C_ETAT, CHEMIN);
      const e = await ouvrir(env, "strava-own-etat", lireCookie(request, C_ETAT));
      const app = await ouvrir(env, "strava-app", lireCookie(request, C_APP));
      if (q.get("error")) return redirection(retourSite(request, q.get("error") === "access_denied" ? "refus" : "erreur"), [nettoyer]);
      if (!e || !app || !q.get("code") || q.get("state") !== e.state) return redirection(retourSite(request, "expire"), [nettoyer]);
      if (!/activity:read/.test(q.get("scope") || "")) return redirection(retourSite(request, "refus"), [nettoyer]);
      const r = await fetch(TOKEN, { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ client_id: app.id, client_secret: app.s, code: q.get("code"), grant_type: "authorization_code" }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.access_token) return redirection(retourSite(request, "erreur"), [nettoyer]);
      const j = { at: d.access_token, rt: d.refresh_token, exp: d.expires_at };
      return redirection(retourSite(request, "ok"), [nettoyer, cookie(C_JETON, await sceller(env, "strava-own", j, DUREE_S), { chemin: CHEMIN, dureeS: DUREE_S })]);
    }

    if (m === "POST" && route === "deconnecter") {
      const { j } = await jetonFrais(request, env);
      if (j) { try { await fetch(TOKEN.replace("/token", "/deauthorize"), { method: "POST", headers: { Authorization: "Bearer " + j.at } }); } catch (_) { /* cookies effacés quand même */ } }
      return json({ ok: true, connecte: false }, 200, { "Set-Cookie": [effacer(C_JETON, CHEMIN), effacer(C_APP, CHEMIN), effacer(C_ETAT, CHEMIN)] });
    }

    const { j, cookies } = await jetonFrais(request, env);
    const h = cookies.length ? { "Set-Cookie": cookies } : {};
    if (!j) return json({ ok: false, connecte: false, message: "Not connected to Strava." }, 401, h);

    if (m === "GET" && route === "sorties") {
      const fin = Math.min(Number(url.searchParams.get("fin")) || Math.floor(Date.now() / 1000), Math.floor(Date.now() / 1000) + 3600);
      const debut = fin - FENETRE_S;
      const liste = await appel(j, `/athlete/activities?before=${fin}&after=${debut}&per_page=100`);
      const sorties = (liste || []).map((x) => ({
        label: String(x.id), sport: x.sport_type || x.type || "", nom: x.name || "Run",
        debut: Math.floor(Date.parse(x.start_date) / 1000), duree: hms(x.elapsed_time || 0),
        km: x.distance ? x.distance / 1000 : null, dplus: x.total_elevation_gain || null,
        course: SPORTS_COURSE.test(x.sport_type || x.type || "") && Boolean(x.start_latlng && x.start_latlng.length),
      })).sort((a, b) => b.debut - a.debut);
      return json({ ok: true, connecte: true, sorties, suivant: debut }, 200, h);
    }

    if (m === "GET" && route === "fichier") {
      const id = url.searchParams.get("id") || "";
      if (!/^\d{1,20}$/.test(id)) return json({ ok: false, message: "Unknown activity." }, 400, h);
      let t0 = Number(url.searchParams.get("t")), nom = "Strava run";
      if (!(t0 > 0)) { const a = await appel(j, `/activities/${id}`); t0 = Math.floor(Date.parse(a.start_date) / 1000); nom = a.name || nom; }
      const f = await appel(j, `/activities/${id}/streams?keys=latlng,altitude,time&key_by_type=true`);
      if (!f.latlng || !f.latlng.data || f.latlng.data.length < 10) return json({ ok: false, message: "This activity has no GPS track on Strava." }, 422, h);
      return new Response(gpx(nom, t0, f), { headers: { "content-type": "application/gpx+xml; charset=utf-8", "cache-control": "no-store", ...h } });
    }
    return json({ ok: false, message: "Not found." }, 404, h);
  } catch (e) {
    if (e instanceof ErreurStrava) {
      const h = e.statut === 401 ? { "Set-Cookie": effacer(C_JETON, CHEMIN) } : {};
      return json({ ok: false, message: e.message }, e.statut, h);
    }
    console.log("strava own erreur", String((e && e.stack) || e).slice(0, 400));
    return json({ ok: false, message: "Internal error, try again." }, 500);
  }
}
