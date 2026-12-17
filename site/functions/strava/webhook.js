// /strava/webhook : abonnement webhook Strava.
// GET  : validation de l'abonnement, répond {"hub.challenge": ...} tout de suite (Strava exige < 2 s).
// POST : événement. Réponse 200 immédiate ; le relais vers le serveur part après la réponse (waitUntil).
// Variables : STRAVA_VERIFY_TOKEN (secret), JALON_STRAVA_URL, JALON_STRAVA_SECRET (secret).
import { stravaOuvert } from "../../lib/beta.js";
import { refusApercu } from "../../lib/apercu.js";

export async function onRequestGet({ request, env }) {
  const apercu = refusApercu(request);   // k100_0812 : hote d'apercu refuse
  if (apercu) return apercu;
  if (!stravaOuvert(env)) return new Response("not open", { status: 503 });
  const q = new URL(request.url).searchParams;
  if (
    q.get("hub.mode") === "subscribe" &&
    env.STRAVA_VERIFY_TOKEN &&
    q.get("hub.verify_token") === env.STRAVA_VERIFY_TOKEN &&
    q.get("hub.challenge")
  ) {
    return Response.json({ "hub.challenge": q.get("hub.challenge") });
  }
  return new Response("interdit", { status: 403 });
}

export async function onRequestPost({ request, env, waitUntil }) {
  const apercu = refusApercu(request);   // k100_0812 : hote d'apercu refuse
  if (apercu) return apercu;
  if (!stravaOuvert(env)) return new Response("ok");      // flux fermé : rien n'est relayé
  let ev = null;
  try {
    ev = await request.json();
  } catch (e) {
    return new Response("ok");
  }
  // Accounts: an activity deleted on Strava is relayed too, so its cached result goes.
  const supprime = env.COMPTES_ACTIF === "1" && ev && ev.object_type === "activity" && ev.aspect_type === "delete";
  const utile =
    ev &&
    ((ev.object_type === "activity" && ev.aspect_type === "create") || supprime ||
      (ev.object_type === "athlete" && ev.updates && String(ev.updates.authorized) === "false"));
  if (utile && env.JALON_STRAVA_URL && env.JALON_STRAVA_SECRET) {
    const evenement = {
      object_type: ev.object_type, aspect_type: ev.aspect_type, object_id: ev.object_id,
      owner_id: ev.owner_id, subscription_id: ev.subscription_id, updates: ev.updates || {},
    };
    waitUntil(
      fetch(env.JALON_STRAVA_URL + "/evenement", {
        method: "POST",
        headers: { "content-type": "application/json", "x-jalon-secret": env.JALON_STRAVA_SECRET },
        body: JSON.stringify(evenement),
      }).catch(() => null),
    );
  }
  return new Response("ok");
}
