// Coffre des connecteurs IN (COROS, Polar) : jetons gardés dans le navigateur du coureur, jamais chez nous.
// Le jeton OAuth est chiffré (AES-GCM 256, clé SOURCES_CLE des variables Pages) dans un cookie HttpOnly, Secure,
// SameSite=Lax, limité au chemin du connecteur. Le serveur ne stocke rien : sans le cookie, plus de jeton.
// Importé par functions/coros/[[route]].js et functions/polar/[[route]].js (hors de functions/ : pas une route).

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(octets) {
  let s = "";
  const t = new Uint8Array(octets);
  for (let i = 0; i < t.length; i += 0x8000) s += String.fromCharCode(...t.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function deB64url(texte) {
  const s = atob(texte.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((texte.length + 3) % 4));
  const t = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) t[i] = s.charCodeAt(i);
  return t;
}

export function aleatoire(n = 32) {
  return b64url(crypto.getRandomValues(new Uint8Array(n)));
}

// PKCE S256 (RFC 7636)
export async function pkce() {
  const verifier = aleatoire(48);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", enc.encode(verifier)));
  return { verifier, challenge };
}

async function cle(env) {
  const brut = env.SOURCES_CLE;
  if (!brut) throw new Error("SOURCES_CLE absente");
  const octets = deB64url(brut);
  if (octets.length !== 32) throw new Error("SOURCES_CLE doit faire 32 octets");
  return crypto.subtle.importKey("raw", octets, "AES-GCM", false, ["encrypt", "decrypt"]);
}

// usage = étiquette liée au chiffrement (un cookie COROS ne s'ouvre pas comme cookie Polar)
export async function sceller(env, usage, obj, dureeS) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const corps = enc.encode(JSON.stringify({ v: obj, exp: Math.floor(Date.now() / 1000) + dureeS }));
  const chiffre = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(usage) }, await cle(env), corps);
  const tout = new Uint8Array(12 + chiffre.byteLength);
  tout.set(iv, 0);
  tout.set(new Uint8Array(chiffre), 12);
  return b64url(tout);
}

export async function ouvrir(env, usage, texte) {
  if (!texte) return null;
  try {
    const tout = deB64url(texte);
    const clair = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: tout.subarray(0, 12), additionalData: enc.encode(usage) }, await cle(env), tout.subarray(12));
    const d = JSON.parse(dec.decode(clair));
    if (!d || typeof d.exp !== "number" || d.exp < Date.now() / 1000) return null;
    return d.v;
  } catch (_) {
    return null;
  }
}

export function lireCookie(request, nom) {
  const c = request.headers.get("Cookie") || "";
  const m = c.match(new RegExp("(?:^|;\\s*)" + nom + "=([^;]*)"));
  return m ? m[1] : "";
}

export function cookie(nom, valeur, { chemin = "/", dureeS = 0 } = {}) {
  return `${nom}=${valeur}; Path=${chemin}; HttpOnly; Secure; SameSite=Lax; Max-Age=${Math.max(0, Math.floor(dureeS))}`;
}

export function effacer(nom, chemin = "/") {
  return cookie(nom, "", { chemin, dureeS: 0 });
}

export function json(corps, statut = 200, entetes = {}) {
  const h = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  for (const [k, v] of Object.entries(entetes)) {
    if (Array.isArray(v)) v.forEach((x) => h.append(k, x));
    else h.set(k, v);
  }
  return new Response(JSON.stringify(corps), { status: statut, headers: h });
}

export function redirection(url, cookies = []) {
  const h = new Headers({ Location: url, "cache-control": "no-store" });
  cookies.forEach((c) => h.append("Set-Cookie", c));
  return new Response(null, { status: 302, headers: h });
}
