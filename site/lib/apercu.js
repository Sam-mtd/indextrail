// Garde d'apercu (k100_0812) : deployer.sh pose les memes variables en preview et en production (relais Strava,
// secret, ouverture). Toute Function qui peut mener a une ecriture Strava ou toucher au service Strava refuse donc
// quand l'hote n'est pas l'hote de production, derive de marque.json (seule source du nom) : 403 {"erreur":"apercu"}.
import MARQUE from "../marque.json";

export const HOTE_PROD = MARQUE.projet + ".pages.dev";

export function estProduction(request) {
  try { return new URL(request.url).hostname === HOTE_PROD; } catch (_) { return false; }
}

// Preprod of the accounts: a branch preview <branch>.<project>.pages.dev is let through ONLY when the
// variable APERCU_PREPROD is "1" (set by hand on the Preview environment, with JALON_STRAVA_URL pointing to the
// preprod instance). Without it: refused as before.
export function apercuPreprod(request, env) {
  if (!env || env.APERCU_PREPROD !== "1") return false;
  try { return new URL(request.url).hostname.endsWith("." + HOTE_PROD); } catch (_) { return false; }
}

export function refusApercu(request, env) {
  if (estProduction(request) || apercuPreprod(request, env)) return null;
  return new Response(JSON.stringify({ erreur: "apercu" }), {
    status: 403,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
