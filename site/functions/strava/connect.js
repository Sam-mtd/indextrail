// GET /strava/connect : envoie vers la page d'autorisation Strava de l'appli partagée IndexTrail.
// Beta : réservé aux navigateurs qui ont donné un code Beta actif (cookie it_beta, revérifié
// auprès du serveur). Sans code : retour sur /connectors?via=strava, où se saisit le code.
// client_id réglé sur /admin/strava (relais /app). Le secret client n'est jamais ici : l'échange du code se
// fait sur le serveur (functions/strava/callback.js -> service jalon-strava).
import { betaValide, clientId, stravaOuvert } from "../../lib/beta.js";
import { refusApercu } from "../../lib/apercu.js";

export async function onRequestGet({ request, env }) {
  const apercu = refusApercu(request, env);   // k100_0812 : hote d'apercu refuse
  if (apercu) return apercu;
  const origine = new URL(request.url).origin;
  if (!stravaOuvert(env)) return Response.redirect(origine + "/connectors?via=strava&beta=bientot", 302);
  if (!(await betaValide(request, env)))
    return Response.redirect(origine + "/connectors?via=strava&beta=requis", 302);
  const id = await clientId(env);
  if (!id) return Response.redirect(origine + "/connectors?via=strava&beta=bientot", 302);
  const etat = crypto.randomUUID();
  const u = new URL("https://www.strava.com/oauth/authorize");
  u.searchParams.set("client_id", id);
  u.searchParams.set("redirect_uri", origine + "/strava/callback");
  u.searchParams.set("response_type", "code");
  // force : un athlète déjà autorisé en lecture seule revoit l'écran Strava et peut cocher l'écriture (04/12).
  u.searchParams.set("approval_prompt", "force");
  // Lecture exigée (activity:read_all). Écriture facultative (activity:write) : une case que l'athlète peut décocher
  // chez Strava. Avec elle, le serveur ajoute 2 lignes en tête de la description de ses nouvelles sorties trail (score, adresse du site).
  u.searchParams.set("scope", "read,activity:read_all,activity:write");
  u.searchParams.set("state", etat);
  return new Response(null, {
    status: 302,
    headers: {
      Location: u.toString(),
      "Set-Cookie": `jalon_strava_etat=${etat}; Path=/strava; HttpOnly; Secure; SameSite=Lax; Max-Age=600`,
      "Cache-Control": "no-store",
    },
  });
}
