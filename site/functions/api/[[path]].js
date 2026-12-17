// Relais /api/* -> service de calcul (tunnel, chemin secret), contrat dans site/API.md.
// Variables du projet Pages : JALON_API_URL (tunnel + chemin), JALON_SECRET (secret). Jamais dans le dépôt.
// Suivi (API.md) : calcul et simuler avec "suivi": 1 rendent 202 + jeton au bout de 20 s, puis POST suivi le relance.
// Délai de 60 s sur l'appel au service : une coupure rend le 503 JSON habituel (le service répond en 20 s au plus).
import { exigence } from "../../lib/indice_k100.js";

const ROUTES = { calcul: "POST", simuler: "POST", suivi: "POST", sante: "GET" };
const CORPS_MAX = 2 * 1024 * 1024;
const DELAI_MS = 60000;
// navigateur automatisé ou outil (nos essais : Playwright, curl...) : signalé au service, qui note le calcul « essai »
// et ne le compte pas dans les stats. Le calcul est fait pareil.
const AUTO = /HeadlessChrome|Playwright|PhantomJS|Puppeteer|Selenium|curl\/|Wget|python-requests|python-urllib|aiohttp|node-fetch|undici|axios|Go-http-client/i;

// exigence_0912 : Exigence (%) ajoutée quand le service ne l'a pas mise (service d'avant la pose) et que k et km y sont ;
// l'ancien champ indice_k100 (lot précédent) n'est jamais rendu. Calcul et suivi : k + trace.km. Simuler : jour,
// scenario, ideal + trace (si le service la rend).
export function completerIndice(d) {
  if (!d || typeof d !== "object" || d.ok === false) return d;
  delete d.indice_k100;
  for (const b of ["jour", "scenario", "ideal"]) if (d[b] && typeof d[b] === "object") delete d[b].indice_k100;
  const km = (d.trace || {}).km;
  if (km == null) return d;
  if (d.k != null && d.exigence == null) d.exigence = exigence(d.k, km);
  for (const b of ["jour", "scenario", "ideal"]) {
    if (d[b] && d[b].k != null && d[b].exigence == null) d[b].exigence = exigence(d[b].k, km);
  }
  return d;
}

function reponse(code, corps) {
  return new Response(JSON.stringify(corps), {
    status: code,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export async function onRequest({ request, env, params }) {
  const route = (params.path || []).join("/");
  if (!(route in ROUTES) || request.method !== ROUTES[route]) {
    return reponse(404, { ok: false, erreur: "absent" });
  }
  if (!env.JALON_API_URL || !env.JALON_SECRET) {
    return reponse(503, { ok: false, erreur: "indisponible", message: "The index is unavailable for a moment." });
  }
  let corps;
  if (request.method === "POST") {
    const n = Number(request.headers.get("content-length") || 0);
    if (n > CORPS_MAX) {
      return reponse(413, { ok: false, erreur: "trop_gros", message: "File too large (2 MB at most)." });
    }
    corps = await request.arrayBuffer();
    if (corps.byteLength > CORPS_MAX) {
      return reponse(413, { ok: false, erreur: "trop_gros", message: "File too large (2 MB at most)." });
    }
  }
  try {
    const r = await fetch(env.JALON_API_URL + "/" + route, {
      method: request.method,
      body: corps,
      headers: {
        "content-type": "application/json",
        "x-jalon-secret": env.JALON_SECRET,
        "x-jalon-ip": request.headers.get("CF-Connecting-IP") || "",
        "x-jalon-canal": "site",
        "x-jalon-auto": AUTO.test(request.headers.get("User-Agent") || "") ? "1" : "0",
      },
      signal: AbortSignal.timeout(DELAI_MS),
    });
    const texte = await r.text();
    if (route === "sante") return reponse(r.ok ? 200 : 503, { ok: r.ok });
    // 202 (calcul en cours) et 410 (suivi inconnu ou expiré) passent tels quels, comme les autres réponses JSON
    if (r.status === 404 || !(r.headers.get("content-type") || "").includes("json")) {
      return reponse(503, { ok: false, erreur: "indisponible", message: "The index is unavailable for a moment." });
    }
    let sortie = texte;
    if (r.status === 200 && route !== "sante") {
      try {
        const d = JSON.parse(texte);
        if (d && typeof d === "object") sortie = JSON.stringify(completerIndice(d));
      } catch (e) { /* réponse rendue telle quelle */ }
    }
    return new Response(sortie, {
      status: r.status,
      headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
    });
  } catch (e) {
    return reponse(503, { ok: false, erreur: "indisponible", message: "The index is unavailable for a moment." });
  }
}
