// Code Beta de l'appli Strava partagée. Un seul code, le même pour tout le monde, vérifié
// sur le serveur (strava/beta.py, service jalon-strava) ; ici on relaie et on garde, chez le testeur, un cookie scellé
// qui dit « ce navigateur a donné le code ». Le cookie est revérifié auprès du serveur à chaque connexion.
// Places : 10 athlètes connectés au plus, comptés sur le serveur (jetons stockés). Vérifiées à la saisie du code et
// au stockage des jetons ; un athlète déjà connecté (cookie it_strava_lie) garde sa place.
import { sceller, ouvrir, lireCookie, cookie, effacer } from "./coffre.js";

// Interrupteur du flux Strava (note DEMANDE_CAPACITE.md §5.3) : tant que la variable du projet
// STRAVA_OUVERT n'est pas "1", aucune voie Strava n'appelle l'API Strava (Beta, propre appli, rappel, webhook).
export const stravaOuvert = (env) => env.STRAVA_OUVERT === "1";
export const MSG_FERME = "Strava is not open yet. It will be soon.";
export const MSG_PLEIN = "The Strava beta is full.";

export const C_BETA = "it_beta";
// lien navigateur -> athlète de l'appli partagée (posé par /strava/callback, lu par /strava/shared)
export const C_LIE = "it_strava_lie";
export const USAGE_LIE = "strava-lie";
const USAGE = "strava-beta";
const DUREE_S = 90 * 24 * 3600;

export function relaisPret(env) {
  return Boolean(env.JALON_STRAVA_URL && env.JALON_STRAVA_SECRET);
}

export async function relais(env, chemin, corps) {
  const r = await fetch(env.JALON_STRAVA_URL + chemin, {
    method: corps === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "x-jalon-secret": env.JALON_STRAVA_SECRET },
    body: corps === undefined ? undefined : JSON.stringify(corps),
    signal: AbortSignal.timeout(15000),
  });
  const d = await r.json().catch(() => ({}));
  return { statut: r.status, d };
}

// code présent dans le cookie et toujours actif côté serveur
export async function betaValide(request, env) {
  if (!relaisPret(env) || !env.SOURCES_CLE) return false;
  const v = await ouvrir(env, USAGE, lireCookie(request, C_BETA));
  if (!v || !v.c) return false;
  try {
    const { d } = await relais(env, "/beta", { code: v.c, compter: false });
    return Boolean(d.ok);
  } catch (_) {
    return false;
  }
}

// athlète lié à ce navigateur (cookie scellé posé par /strava/callback), "" sinon
export async function athleteLie(request, env) {
  if (!env.SOURCES_CLE) return "";
  const v = await ouvrir(env, USAGE_LIE, lireCookie(request, C_LIE));
  return v && v.a ? String(v.a) : "";
}

// { pris, max, restantes, plein } ; plein = plus de place pour CE navigateur (un athlète déjà connecté n'en prend pas)
export async function places(env, athlete) {
  try {
    const { d } = await relais(env, "/places", { athlete: athlete || "" });
    return d.ok ? d : null;
  } catch (_) {
    return null;
  }
}

export async function cookieBeta(env, code) {
  return cookie(C_BETA, await sceller(env, USAGE, { c: code }, DUREE_S), { chemin: "/", dureeS: DUREE_S });
}

export const effacerBeta = () => effacer(C_BETA, "/");

// client_id de l'appli partagée, réglé sur /admin/strava (variable STRAVA_CLIENT_ID du projet en secours)
export async function clientId(env) {
  try {
    const { d } = await relais(env, "/app");
    if (d.client_id) return String(d.client_id);
  } catch (_) { /* repli sur la variable */ }
  return env.STRAVA_CLIENT_ID || "";
}
