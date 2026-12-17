// Appli Strava partagée IndexTrail (Beta). Ces routes ne font que LIRE. Le jeton reste sur le serveur
// (service jalon-strava, routes /lecture et /oublier, en-tête X-Jalon-Secret). Ce navigateur prouve qu'il est celui
// qui s'est connecté grâce au cookie scellé it_strava_lie (id d'athlète), posé par /strava/callback.
// Rien n'est écrit sur Strava ici, rien n'est gardé ici. La seule écriture (une ligne en tête de description, si
// l'athlète a laissé activity:write) se fait sur le serveur, par le webhook.
//   GET /strava/shared/etat   GET /strava/shared/sorties?fin=   GET /strava/shared/fichier?id=   POST /strava/shared/deconnecter
import { stravaOuvert, relaisPret, MSG_FERME, C_LIE, USAGE_LIE } from "../../../lib/beta.js";
import { ouvrir, lireCookie, effacer, json } from "../../../lib/coffre.js";
import { gpx, hms, SPORTS_COURSE } from "../../../lib/strava_gpx.js";
import { refusApercu } from "../../../lib/apercu.js";


async function lecture(env, corps) {
  let r;
  try {
    r = await fetch(env.JALON_STRAVA_URL + "/lecture", {
      method: "POST",
      headers: { "content-type": "application/json", "x-jalon-secret": env.JALON_STRAVA_SECRET },
      body: JSON.stringify(corps),
      signal: AbortSignal.timeout(40000),
    });
  } catch (_) {
    return { statut: 504, d: { ok: false, message: "The IndexTrail server is not responding. Try again in a minute." } };
  }
  const d = await r.json().catch(() => ({ ok: false, message: "Unexpected answer from the server." }));
  return { statut: r.status, d };
}

export async function onRequest({ request, env, params }) {
  const apercu = refusApercu(request, env);   // k100_0812 : hote d'apercu refuse
  if (apercu) return apercu;
  const route = (params.route || []).join("/");
  const m = request.method;
  const url = new URL(request.url);
  if (!stravaOuvert(env) || !relaisPret(env) || !env.SOURCES_CLE)
    return json({ ok: false, ouvert: false, message: MSG_FERME }, route === "etat" ? 200 : 503);

  const lie = await ouvrir(env, USAGE_LIE, lireCookie(request, C_LIE));
  const athlete = lie && lie.a ? String(lie.a) : "";

  if (m === "POST" && route === "deconnecter") {
    const o = request.headers.get("Origin");
    if (o && o !== url.origin) return json({ ok: false, message: "Forbidden." }, 403);
    if (athlete) {
      try {
        await fetch(env.JALON_STRAVA_URL + "/oublier", { method: "POST", signal: AbortSignal.timeout(15000),
          headers: { "content-type": "application/json", "x-jalon-secret": env.JALON_STRAVA_SECRET }, body: JSON.stringify({ athlete }) });
      } catch (_) { /* cookie effacé quand même */ }
    }
    return json({ ok: true, connecte: false }, 200, { "Set-Cookie": effacer(C_LIE, "/strava") });
  }
  if (m !== "GET") return json({ ok: false, message: "Not found." }, 404);

  if (!athlete) return route === "etat" ? json({ ouvert: true, connecte: false }) : json({ ok: false, connecte: false, message: "Not connected to Strava." }, 401);

  if (route === "etat") {
    const { d } = await lecture(env, { quoi: "etat", athlete });
    const h = d.connecte ? {} : { "Set-Cookie": effacer(C_LIE, "/strava") };
    return json({ ouvert: true, connecte: Boolean(d.connecte) }, 200, h);
  }

  if (route === "sorties") {
    const fin = Number(url.searchParams.get("fin")) || 0;
    const { statut, d } = await lecture(env, { quoi: "sorties", athlete, fin });
    if (statut !== 200 || !d.ok) return json({ ok: false, message: d.message || "Strava is not responding." }, statut === 200 ? 502 : statut);
    if (!d.connecte) return json({ ok: false, connecte: false, message: "Your Strava connection has ended. Connect again." }, 401, { "Set-Cookie": effacer(C_LIE, "/strava") });
    const sorties = (d.sorties || []).map((x) => ({
      label: x.id, sport: x.sport, nom: x.nom, debut: Math.floor(Date.parse(x.start_date) / 1000), duree: hms(x.elapsed || 0),
      km: x.distance ? x.distance / 1000 : null, dplus: x.dplus || null, course: SPORTS_COURSE.test(x.sport || "") && Boolean(x.gps),
    })).sort((a, b) => b.debut - a.debut);
    return json({ ok: true, connecte: true, sorties, suivant: d.suivant || null });
  }

  if (route === "fichier") {
    const id = url.searchParams.get("id") || "";
    if (!/^\d{1,20}$/.test(id)) return json({ ok: false, message: "Unknown activity." }, 400);
    const { statut, d } = await lecture(env, { quoi: "fichier", athlete, id });
    if (statut !== 200 || !d.ok) return json({ ok: false, message: d.message || "Strava did not return this run." }, statut === 200 ? 502 : statut);
    if (!d.connecte) return json({ ok: false, connecte: false, message: "Your Strava connection has ended. Connect again." }, 401);
    const f = d.flux || {};
    if (!f.latlng || !f.latlng.data || f.latlng.data.length < 10) return json({ ok: false, message: "This activity has no GPS track on Strava." }, 422);
    return new Response(gpx(d.nom, Math.floor(Date.parse(d.start_date) / 1000), f),
      { headers: { "content-type": "application/gpx+xml; charset=utf-8", "cache-control": "no-store" } });
  }
  return json({ ok: false, message: "Not found." }, 404);
}
