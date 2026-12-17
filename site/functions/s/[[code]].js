// /s et /s/<code> : lien écrit sous la ligne IndexTrail des descriptions Strava. Renvoie vers
// l'accueil avec la marque ?src=strava&a=<code> ; /assets/visite.js la note avec la page vue (si ce navigateur est
// compté), puis la retire de l'adresse. Code = court, par athlète Bêta, sans nom (fiche « lien », logs/strava/athletes.json).
// Rien n'est compté ici : pas de journal, pas d'IP.
export function onRequest({ request, params }) {
  const brut = Array.isArray(params.code) ? params.code[0] || "" : String(params.code || "");
  const code = brut.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8);
  const cible = new URL("/", request.url);
  cible.searchParams.set("src", "strava");
  if (code) cible.searchParams.set("a", code);
  return new Response(null, {
    status: 302,
    headers: { Location: cible.pathname + cible.search, "cache-control": "no-store", "X-Robots-Tag": "noindex" },
  });
}
