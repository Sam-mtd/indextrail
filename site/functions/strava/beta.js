// /strava/beta : code Beta des testeurs.
//   GET  -> { beta, pret, plein }   beta = ce navigateur a le code ; pret = l'appli Strava est branchée ;
//                                   plein = plus de place pour ce navigateur (athlète déjà connecté : jamais plein)
//   POST { code } -> { ok } + cookie it_beta, ou { ok: false, plein?, message }
import { relais, relaisPret, betaValide, cookieBeta, clientId, stravaOuvert, athleteLie, places, MSG_FERME, MSG_PLEIN }
  from "../../lib/beta.js";
import { json } from "../../lib/coffre.js";
import { refusApercu } from "../../lib/apercu.js";

export async function onRequestGet({ request, env }) {
  const apercu = refusApercu(request, env);   // k100_0812 : hote d'apercu refuse
  if (apercu) return apercu;
  if (!stravaOuvert(env)) return json({ ok: true, ouvert: false, beta: false, pret: false, message: MSG_FERME });
  const beta = await betaValide(request, env);
  const p = relaisPret(env) ? await places(env, await athleteLie(request, env)) : null;
  return json({ ok: true, beta, pret: relaisPret(env) && Boolean(await clientId(env)), plein: Boolean(p && p.plein) });
}

export async function onRequestPost({ request, env }) {
  const apercu = refusApercu(request, env);   // k100_0812 : hote d'apercu refuse
  if (apercu) return apercu;
  if (!stravaOuvert(env)) return json({ ok: false, ouvert: false, message: MSG_FERME });
  if (!relaisPret(env) || !env.SOURCES_CLE) return json({ ok: false, message: "The Strava beta is closed for a moment." }, 503);
  const origine = request.headers.get("Origin");
  if (origine && origine !== new URL(request.url).origin) return json({ ok: false, message: "Forbidden." }, 403);
  let code = "";
  try { code = String((await request.json()).code || "").slice(0, 40); } catch (_) { /* corps vide */ }
  if (!code.trim()) return json({ ok: false, message: "Enter your Beta code." }, 400);
  let r;
  try {
    r = await relais(env, "/beta", { code, ip: request.headers.get("CF-Connecting-IP") || "", compter: true,
                                     athlete: await athleteLie(request, env) });
  } catch (_) {
    return json({ ok: false, message: "The server is not answering. Try again in a minute." }, 503);
  }
  if (r.d.statut === "trop") return json({ ok: false, message: "Too many tries. Wait 15 minutes." }, 429);
  if (r.d.statut === "plein") return json({ ok: false, plein: true, message: MSG_PLEIN }, 409);
  if (!r.d.ok) return json({ ok: false, message: "This code is not valid." }, 403);
  const normal = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  return json({ ok: true, pret: Boolean(await clientId(env)) }, 200, { "Set-Cookie": await cookieBeta(env, normal) });
}
