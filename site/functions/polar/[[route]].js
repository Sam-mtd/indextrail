// Connecteur IN Polar, prêt mais fermé tant que POLAR_CLIENT_ID et POLAR_CLIENT_SECRET ne sont pas posés.
// Polar AccessLink v3 (https://www.polar.com/accesslink-api/) : client créé en libre service sur admin.polaraccesslink.com
// avec un compte Polar Flow, URL de retour https://indextrail.pages.dev/polar/callback.
// Lecture seule : liste des séances (GET /v3/exercises) et FIT d'une séance (GET /v3/exercises/{id}/fit).
// Limite Polar : seules les séances synchronisées APRÈS la connexion sont visibles, sur 30 jours.
// Le jeton reste chez le coureur, chiffré dans un cookie HttpOnly (lib/coffre.js). Rien n'est stocké ici.
//   GET  /polar/etat  /polar/connect  /polar/callback  /polar/sorties  /polar/fit?id=   POST /polar/deconnecter
import { aleatoire, sceller, ouvrir, lireCookie, cookie, effacer, json, redirection } from "../../lib/coffre.js";

const AUTH = "https://flow.polar.com/oauth2/authorization";
const TOKEN = "https://polarremote.com/v2/oauth2/token";
const API = "https://www.polaraccesslink.com/v3";
const DUREE_MAX_S = 2 * 3600;
const C_JETON = "it_polar", C_ETAT = "it_polar_etat", CHEMIN = "/polar";
const SPORTS_COURSE = /RUN|TRAIL|HIK|MOUNTAIN|ORIENTEER/i;

function ouvert(env) { return Boolean(env.POLAR_CLIENT_ID && env.POLAR_CLIENT_SECRET && env.SOURCES_CLE); }
function retourUri(request) { return new URL(request.url).origin + "/polar/callback"; }
function retourSite(request, quoi) { return new URL("/connectors?source=polar" + (quoi ? "&polar=" + quoi : ""), request.url).toString(); }
async function jeton(request, env) { return ouvrir(env, "polar-jeton", lireCookie(request, C_JETON)); }

class ErreurPolar extends Error { constructor(m, statut = 502) { super(m); this.statut = statut; } }

async function appel(j, chemin, init = {}) {
  let r;
  try {
    r = await fetch(API + chemin, { ...init, headers: { Authorization: "Bearer " + j.at, Accept: init.accept || "application/json", ...(init.headers || {}) },
      signal: AbortSignal.timeout(30000) });
  } catch (_) { throw new ErreurPolar("Polar is not responding. Try again in a minute.", 504); }
  if (r.status === 401) throw new ErreurPolar("Your Polar connection has expired. Connect again.", 401);
  if (r.status === 403) throw new ErreurPolar("Polar asks you to accept its sharing terms on account.polar.com.", 403);
  if (r.status === 429) throw new ErreurPolar("Polar is limiting calls for now. Try again in 15 minutes.", 429);
  return r;
}

function dureeIso(s) {   // PT2H44M12.5S -> "2:44:12"
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(s || "");
  if (!m) return null;
  const t = Math.round((+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0));
  return `${Math.floor(t / 3600)}:${String(Math.floor((t % 3600) / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
}

export async function onRequest({ request, env, params }) {
  const route = (params.route || []).join("/");
  const m = request.method;
  try {
    if (m === "GET" && route === "etat") {
      const j = ouvert(env) ? await jeton(request, env) : null;
      return json({ ouvert: ouvert(env), connecte: Boolean(j) });
    }
    if (!ouvert(env)) return json({ ok: false, message: "The Polar connection is not open yet." }, 503);

    if (m === "GET" && route === "connect") {
      const state = aleatoire(24);
      const u = new URL(AUTH);
      u.searchParams.set("response_type", "code");
      u.searchParams.set("client_id", env.POLAR_CLIENT_ID);
      u.searchParams.set("redirect_uri", retourUri(request));
      u.searchParams.set("scope", "accesslink.read_all");
      u.searchParams.set("state", state);
      return redirection(u.toString(), [cookie(C_ETAT, await sceller(env, "polar-etat", { state }, 600), { chemin: CHEMIN, dureeS: 600 })]);
    }

    if (m === "GET" && route === "callback") {
      const q = new URL(request.url).searchParams;
      const e = await ouvrir(env, "polar-etat", lireCookie(request, C_ETAT));
      const nettoyer = effacer(C_ETAT, CHEMIN);
      if (q.get("error")) return redirection(retourSite(request, q.get("error") === "access_denied" ? "refus" : "erreur"), [nettoyer]);
      if (!e || !q.get("code") || q.get("state") !== e.state) return redirection(retourSite(request, "expire"), [nettoyer]);
      const r = await fetch(TOKEN, { method: "POST", headers: {
        Authorization: "Basic " + btoa(env.POLAR_CLIENT_ID + ":" + env.POLAR_CLIENT_SECRET),
        "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json;charset=UTF-8" },
        body: new URLSearchParams({ grant_type: "authorization_code", code: q.get("code"), redirect_uri: retourUri(request) }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d.access_token) return redirection(retourSite(request, "erreur"), [nettoyer]);
      const j = { at: d.access_token, uid: d.x_user_id };
      // inscription du coureur auprès de notre client (obligatoire chez Polar ; 409 = déjà inscrit)
      const ins = await appel(j, "/users", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ "member-id": "it-" + aleatoire(9) }) });
      if (!ins.ok && ins.status !== 409) return redirection(retourSite(request, "erreur"), [nettoyer]);
      const scelle = await sceller(env, "polar-jeton", j, DUREE_MAX_S);
      return redirection(retourSite(request, "ok"), [nettoyer, cookie(C_JETON, scelle, { chemin: CHEMIN, dureeS: DUREE_MAX_S })]);
    }

    const j = await jeton(request, env);
    if (m === "POST" && route === "deconnecter") {
      if (j && j.uid) { try { await appel(j, `/users/${encodeURIComponent(j.uid)}`, { method: "DELETE" }); } catch (_) { /* cookie effacé quand même */ } }
      return json({ ok: true, connecte: false }, 200, { "Set-Cookie": [effacer(C_JETON, CHEMIN), effacer(C_ETAT, CHEMIN)] });
    }
    if (!j) return json({ ok: false, connecte: false, message: "Not connected to Polar." }, 401);

    if (m === "GET" && route === "sorties") {
      const r = await appel(j, "/exercises");
      if (!r.ok) throw new ErreurPolar(`Polar answered ${r.status}.`);
      const liste = (await r.json()) || [];
      const sorties = liste.map((x) => ({
        label: x.id, sport: x.sport || x.detailed_sport_info || "",
        nom: (x.detailed_sport_info || x.sport || "Session").replace(/_/g, " ").toLowerCase(),
        debut: x.start_time ? Math.floor(Date.parse(x.start_time + "Z") / 1000) - 60 * (x.start_time_utc_offset || 0) : null,
        duree: dureeIso(x.duration), km: x.distance ? x.distance / 1000 : null, dplus: null,
        course: SPORTS_COURSE.test(`${x.sport} ${x.detailed_sport_info}`) && x.has_route !== false,
      })).sort((a, b) => (b.debut || 0) - (a.debut || 0));
      return json({ ok: true, connecte: true, sorties, note: "Polar only shows sessions synced after you connected, over 30 days." });
    }

    if (m === "GET" && route === "fit") {
      const id = new URL(request.url).searchParams.get("id") || "";
      if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) return json({ ok: false, message: "Unknown session." }, 400);
      const r = await appel(j, `/exercises/${id}/fit`, { accept: "*/*" });
      if (!r.ok) return json({ ok: false, message: r.status === 404 ? "Session not found at Polar." : `Polar answered ${r.status}.` }, 502);
      return new Response(r.body, { headers: { "content-type": "application/octet-stream", "cache-control": "no-store" } });
    }
    return json({ ok: false, message: "Not found." }, 404);
  } catch (e) {
    if (e instanceof ErreurPolar) {
      const h = e.statut === 401 ? { "Set-Cookie": effacer(C_JETON, CHEMIN) } : {};
      return json({ ok: false, message: e.message }, e.statut, h);
    }
    console.log("polar erreur", String((e && e.stack) || e).slice(0, 400));
    return json({ ok: false, message: "Internal error, try again." }, 500);
  }
}
