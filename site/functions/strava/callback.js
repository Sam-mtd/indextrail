import MARQUE from "../../marque.json";
import { stravaOuvert, C_LIE, USAGE_LIE } from "../../lib/beta.js";
import { sceller, cookie } from "../../lib/coffre.js";
import { refusApercu } from "../../lib/apercu.js";
// GET /strava/callback : retour de Strava après « Authorize ». Vérifie l'état (cookie), puis relaie le code au
// serveur (JALON_STRAVA_URL + /echange, en-tête X-Jalon-Secret) qui l'échange avec le secret client et garde le
// jeton. Rien n'est stocké côté Pages. Variables : JALON_STRAVA_URL, JALON_STRAVA_SECRET (secret).
const page = (titre, texte, statut = 200) =>
  new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${MARQUE.nom} x Strava</title><style>body{font:17px/1.5 system-ui,sans-serif;max-width:34rem;margin:12vh auto;padding:0 1.2rem;color:#1d2a24}
h1{font-size:1.3rem}a{color:#A3304A}</style></head><body><h1>${titre}</h1><p>${texte}</p><p><a href="/">Back to ${MARQUE.nom}</a></p></body></html>`,
    {
      status: statut,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Set-Cookie": "jalon_strava_etat=; Path=/strava; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
      },
    },
  );

function lireCookie(request, nom) {
  const c = request.headers.get("Cookie") || "";
  const m = c.match(new RegExp("(?:^|;\\s*)" + nom + "=([^;]+)"));
  return m ? m[1] : "";
}

export async function onRequestGet({ request, env }) {
  const apercu = refusApercu(request, env);   // k100_0812 : hote d'apercu refuse
  if (apercu) return apercu;
  if (!stravaOuvert(env)) return page("Not open yet", "The Strava connection is not open yet.", 503);
  const q = new URL(request.url).searchParams;
  if (q.get("error")) return page("Connection cancelled", "Nothing was authorized. You can close this page.");
  const code = q.get("code") || "";
  const etat = q.get("state") || "";
  if (!code || !etat || etat !== lireCookie(request, "jalon_strava_etat"))
    return page("Link expired", "Start again from <a href=\"/strava/connect\">the connection page</a>.", 400);
  if (!env.JALON_STRAVA_URL || !env.JALON_STRAVA_SECRET)
    return page("Not open yet", "The Strava connection is not live yet.", 503);
  let r, d;
  try {
    r = await fetch(env.JALON_STRAVA_URL + "/echange", {
      method: "POST",
      headers: { "content-type": "application/json", "x-jalon-secret": env.JALON_STRAVA_SECRET },
      body: JSON.stringify({ code, scope: q.get("scope") || "" }),
    });
    d = await r.json();
  } catch (e) {
    return page("Server unreachable", "Try again in a minute.", 503);
  }
  if (!r.ok || !d.ok) {
    const pourquoi = r.status === 403 ? (d.erreur || "access refused") : "Strava refused the exchange";
    return page(d.plein ? "The Strava beta is full" : "Connection refused", `${pourquoi}. Nothing was kept.`,
                r.status === 403 ? 403 : 502);
  }
  // Le serveur a gardé le scope réellement accepté (écriture ou lecture seule). Ce navigateur est lié à l'athlète
  // (cookie scellé, 90 jours), puis retour sur Connectors où ses sorties s'affichent.
  const lie = d.athlete && env.SOURCES_CLE
    ? cookie(C_LIE, await sceller(env, USAGE_LIE, { a: String(d.athlete) }, 90 * 24 * 3600), { chemin: "/strava", dureeS: 90 * 24 * 3600 }) : null;
  const h = new Headers({ Location: new URL("/connectors?source=strava-beta&strava-beta=ok", request.url).toString(), "Cache-Control": "no-store" });
  h.append("Set-Cookie", "jalon_strava_etat=; Path=/strava; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
  if (lie) h.append("Set-Cookie", lie);
  return new Response(null, { status: 302, headers: h });
}
