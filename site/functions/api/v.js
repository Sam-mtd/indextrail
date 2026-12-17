// POST /api/v : une page vue, mesure d'audience anonyme. Envoyée par /assets/visite.js.
// Gardé : identifiant aléatoire du navigateur, page, site d'où vient le lien (nom d'hôte), ?ref=, marque du lien
// (src, a : lien d'une description Strava, ), pays et région de
// Cloudflare, appareil, navigateur et système déduits du User-Agent. Jamais l'IP ni le User-Agent lui-même.
// Relayé au service (JALON_API_URL + /vue, secret JALON_SECRET) après la réponse : le visiteur n'attend rien.
// Hôte d'aperçu, robots et corps illisibles : ignorés, toujours 204.
import { estProduction } from "../../lib/apercu.js";

const ROBOT = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|embedly|curl|wget|python|node-fetch|axios/i;

export function appareil(ua) {
  if (/iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i.test(ua)) return "tablet";
  if (/Mobi|iPhone|iPod|Android|Windows Phone/i.test(ua)) return "mobile";
  return "desktop";
}

export function navigateur(ua) {
  if (/Edg(e|A|iOS)?\//.test(ua)) return "Edge";
  if (/OPR\/|Opera/.test(ua)) return "Opera";
  if (/SamsungBrowser/.test(ua)) return "Samsung";
  if (/Firefox\/|FxiOS/.test(ua)) return "Firefox";
  if (/Chrome\/|CriOS/.test(ua)) return "Chrome";
  if (/Safari\//.test(ua)) return "Safari";
  return "other";
}

export function systeme(ua) {
  if (/iPhone|iPad|iPod/.test(ua)) return "iOS";
  if (/Android/.test(ua)) return "Android";
  if (/Windows/.test(ua)) return "Windows";
  if (/Mac OS X|Macintosh/.test(ua)) return "macOS";
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Linux/.test(ua)) return "Linux";
  return "other";
}

const rien = () => new Response(null, { status: 204, headers: { "cache-control": "no-store" } });

export async function onRequest({ request, env, waitUntil }) {
  if (request.method !== "POST") return rien();
  if (!estProduction(request) || !env.JALON_API_URL || !env.JALON_SECRET) return rien();
  const o = request.headers.get("Origin");
  if (o && o !== new URL(request.url).origin) return rien();
  const ua = request.headers.get("User-Agent") || "";
  if (!ua || ROBOT.test(ua)) return rien();
  let d;
  try {
    const t = await request.text();
    if (t.length > 2000) return rien();
    d = JSON.parse(t);
  } catch (_) { return rien(); }
  if (!d || typeof d !== "object") return rien();
  const cf = request.cf || {};
  const corps = {
    nav: String(d.nav || "").slice(0, 32), p: String(d.p || "/").slice(0, 60), r: String(d.r || "").slice(0, 80),
    q: String(d.q || "").slice(0, 32), s: String(d.s || "").slice(0, 10), a: String(d.a || "").slice(0, 8), i: d.i === 1 ? 1 : 0,
    pays: String(cf.country || "").slice(0, 2), region: String(cf.region || "").slice(0, 40),
    app: appareil(ua), nav_b: navigateur(ua), os: systeme(ua),
  };
  waitUntil(fetch(env.JALON_API_URL + "/vue", {
    method: "POST", body: JSON.stringify(corps),
    headers: { "content-type": "application/json", "x-jalon-secret": env.JALON_SECRET },
    signal: AbortSignal.timeout(10000),
  }).catch(() => {}));
  return rien();
}
