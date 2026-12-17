// Calculs de profil, vitesses, passages durs et portions, dans le navigateur.
// Mêmes définitions que le service de calcul (voir API.md) :
//  - distance haversine, R = 6371,0088 km
//  - km effort = km + D+ / 100
//  - temps en mouvement : on retire les segments à moins de 0,5 km/h qui durent 10 s ou plus
//  - profil rééchantillonné tous les 20 m, altitude lissée sur 5 points, D+ et D- avec hystérésis de 1 m

const R_TERRE = 6371.0088;
export const PAS_KM = 0.02;
export const MAX_POINTS = 5000;

export function haversine(lat1, lon1, lat2, lon2) {
  const r = Math.PI / 180;
  const dp = (lat2 - lat1) * r;
  const dl = (lon2 - lon1) * r;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dl / 2) ** 2;
  return 2 * R_TERRE * Math.asin(Math.min(1, Math.sqrt(a)));
}

// ---------- Simplification et préparation de l'envoi ----------

// Pas régulier en distance, au plus `max` points (le premier et le dernier sont conservés).
export function simplifier(points, max = MAX_POINTS) {
  const n = points.length;
  if (n <= max) return points.slice();
  const cum = new Float64Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + haversine(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
  const total = cum[n - 1];
  const sortie = [points[0]];
  if (total <= 0) {
    const pas = (n - 1) / (max - 1);
    for (let k = 1; k < max - 1; k++) sortie.push(points[Math.round(k * pas)]);
  } else {
    const pas = total / (max - 2);
    let prochain = pas;
    for (let i = 1; i < n - 1; i++) {
      if (cum[i] >= prochain) {
        sortie.push(points[i]);
        prochain = (Math.floor(cum[i] / pas) + 1) * pas;
      }
    }
  }
  sortie.push(points[n - 1]);
  return sortie;
}

// Prépare ce qui part au calcul : points [lat, lon, ele, t relatif], départ UTC, durée écoulée.
// kmTrace : distance du tracé complet (avant simplification), envoyée en km_trace : sur un long tracé sinueux,
// les cordes de la simplification coupent les lacets et la distance des points envoyés fond.
// kmBrut[i] : distance du tracé complet jusqu'au point envoyé i (distance exacte d'une portion).
export function preparer(brut) {
  const pts = simplifier(brut);
  let kmBrut = new Float64Array(pts.length);
  let cumul = 0, j = 0;
  for (let i = 0; i < brut.length; i++) {
    if (i > 0) cumul += haversine(brut[i - 1][0], brut[i - 1][1], brut[i][0], brut[i][1]);
    if (j < pts.length && brut[i] === pts[j]) kmBrut[j++] = cumul;   // simplifier garde les points eux-mêmes, dans l'ordre
  }
  if (j !== pts.length) kmBrut = null;
  const kmTrace = Math.round(cumul * 1000) / 1000;
  const avec = pts.filter((p) => p[3] != null).length;
  let aHoraires = avec >= 0.9 * pts.length && pts.length > 1;
  let t0 = null;
  let dureeS = null;
  let rel = null;
  if (aHoraires) {
    // compléter les horaires manquants par interpolation sur l'indice, puis forcer la croissance
    const t = pts.map((p) => p[3]);
    let dernier = null;
    for (let i = 0; i < t.length; i++) {
      if (t[i] == null) {
        let j = i + 1;
        while (j < t.length && t[j] == null) j++;
        const a = dernier;
        const b = j < t.length ? t[j] : null;
        t[i] = a != null && b != null ? a + ((b - a) * (i - (i - 1))) / (j - i + 1) : a != null ? a : b;
      }
      if (dernier != null && t[i] < dernier) t[i] = dernier;
      dernier = t[i];
    }
    t0 = t[0];
    dureeS = Math.round(t[t.length - 1] - t0);
    if (!(dureeS >= 60)) aHoraires = false;
    else rel = t.map((x) => Math.round((x - t0) * 10) / 10);
  }
  const envoi = pts.map((p, i) => [
    Math.round(p[0] * 1e6) / 1e6,
    Math.round(p[1] * 1e6) / 1e6,
    p[2] == null ? null : Math.round(p[2] * 10) / 10,
    aHoraires ? rel[i] : null,
  ]);
  return {
    pts: envoi,
    aHoraires,
    t0Ms: aHoraires ? Math.round(t0 * 1000) : null,
    departUtc: aHoraires ? isoSansMs(Math.round(t0 * 1000)) : null,
    dureeS: aHoraires ? dureeS : null,
    kmTrace,
    kmBrut,
  };
}

export function isoSansMs(ms) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
}

// ---------- Profil ----------

function cumulKm(pts) {
  const c = new Float64Array(pts.length);
  for (let i = 1; i < pts.length; i++) c[i] = c[i - 1] + haversine(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
  return c;
}

function altitudesRemplies(pts, alts) {
  const n = pts.length;
  const z = new Array(n);
  let aucune = true;
  for (let i = 0; i < n; i++) {
    const v = alts && alts[i] != null && isFinite(alts[i]) ? alts[i] : pts[i][2];
    z[i] = v != null && isFinite(v) ? v : null;
    if (z[i] != null) aucune = false;
  }
  if (aucune) return { z: z.fill(0), hasAlt: false };
  let prec = null;
  for (let i = 0; i < n; i++) { if (z[i] != null) prec = z[i]; else if (prec != null) z[i] = prec; }
  let suiv = null;
  for (let i = n - 1; i >= 0; i--) { if (z[i] != null) suiv = z[i]; else z[i] = suiv; }
  return { z, hasAlt: true };
}

function hysteresis(z, seuil) {
  const n = z.length;
  const cp = new Float64Array(n);
  const cm = new Float64Array(n);
  let ref = z[0];
  let p = 0, m = 0;
  for (let i = 0; i < n; i++) {
    const d = z[i] - ref;
    if (d >= seuil) { p += d; ref = z[i]; }
    else if (-d >= seuil) { m += -d; ref = z[i]; }
    cp[i] = p;
    cm[i] = m;
  }
  return { cp, cm };
}

// pts : [lat, lon, ele, t] ; alts : tableau d'altitudes du calcul (même ordre) ou null.
export function construireProfil(pts, alts = null) {
  const n = pts.length;
  const srcKm = cumulKm(pts);
  const { z: zs, hasAlt } = altitudesRemplies(pts, alts);
  const aTemps = pts[0][3] != null && pts[n - 1][3] != null;

  // temps en mouvement cumulé aux points sources
  const srcMv = new Float64Array(n);
  if (aTemps) {
    for (let i = 1; i < n; i++) {
      const dt = pts[i][3] - pts[i - 1][3];
      const dk = srcKm[i] - srcKm[i - 1];
      const v = dt > 0 ? (dk / dt) * 3600 : Infinity;
      const arret = v < 0.5 && dt >= 10;
      srcMv[i] = srcMv[i - 1] + (arret ? 0 : dt);
    }
  }

  const total = srcKm[n - 1];
  const nb = Math.max(2, Math.floor(total / PAS_KM + 1e-9) + 1 + (total - Math.floor(total / PAS_KM + 1e-9) * PAS_KM > 0.002 ? 1 : 0));
  const km = new Float64Array(nb), lat = new Float64Array(nb), lon = new Float64Array(nb);
  const zr = new Float64Array(nb), tm = new Float64Array(nb), te = new Float64Array(nb);
  let s = 0;
  for (let j = 0; j < nb; j++) {
    const g = j === nb - 1 ? total : j * PAS_KM;
    while (s < n - 2 && srcKm[s + 1] < g) s++;
    const a = srcKm[s], b = srcKm[s + 1];
    const f = b - a > 1e-12 ? Math.min(1, Math.max(0, (g - a) / (b - a))) : 0;
    km[j] = g;
    lat[j] = pts[s][0] + (pts[s + 1][0] - pts[s][0]) * f;
    lon[j] = pts[s][1] + (pts[s + 1][1] - pts[s][1]) * f;
    zr[j] = zs[s] + (zs[s + 1] - zs[s]) * f;
    if (aTemps) {
      tm[j] = srcMv[s] + (srcMv[s + 1] - srcMv[s]) * f;
      te[j] = pts[s][3] + (pts[s + 1][3] - pts[s][3]) * f;
    }
  }
  const z = new Float64Array(nb);
  for (let j = 0; j < nb; j++) {
    let somme = 0, c = 0;
    for (let k = Math.max(0, j - 2); k <= Math.min(nb - 1, j + 2); k++) { somme += zr[k]; c++; }
    z[j] = somme / c;
  }
  const { cp, cm } = hysteresis(z, 1);
  const dplus = cp[nb - 1], dmoins = cm[nb - 1];
  return {
    n: nb, km, lat, lon, z, zr, tm, te, cp, cm, srcKm, aTemps, hasAlt,
    kmTotal: total, dplus, dmoins, kmEffort: total + dplus / 100,
    tmTotal: aTemps ? tm[nb - 1] : null,
    teTotal: aTemps ? te[nb - 1] - te[0] : null,
  };
}

export function indexAuKm(P, km) {
  let lo = 0, hi = P.n - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (P.km[mid] < km) lo = mid + 1; else hi = mid;
  }
  if (lo > 0 && Math.abs(P.km[lo - 1] - km) < Math.abs(P.km[lo] - km)) lo--;
  return lo;
}

export function indexSource(P, km, cote) {
  // premier index source avec srcKm >= km (cote "debut") ou dernier avec srcKm <= km (cote "fin")
  const s = P.srcKm;
  if (cote === "debut") {
    let i = 0;
    while (i < s.length - 1 && s[i] < km - 0.0005) i++;
    return i;
  }
  let i = s.length - 1;
  while (i > 0 && s[i] > km + 0.0005) i--;
  return i;
}

// Statistiques d'une plage [i0, i1] de la grille.
export function statsPlage(P, i0, i1) {
  const km = P.km[i1] - P.km[i0];
  const dplus = P.cp[i1] - P.cp[i0];
  const dmoins = P.cm[i1] - P.cm[i0];
  const kmEff = km + dplus / 100;
  const r = { i0, i1, kmDebut: P.km[i0], kmFin: P.km[i1], km, dplus, dmoins, kmEffort: kmEff, penteMoy: km > 0 ? ((P.z[i1] - P.z[i0]) / (km * 1000)) * 100 : 0 };
  if (P.aTemps) {
    r.tm = P.tm[i1] - P.tm[i0];
    r.te = P.te[i1] - P.te[i0];
    r.v = r.tm > 0 ? (km / r.tm) * 3600 : NaN;
    r.ve = r.tm > 0 ? (kmEff / r.tm) * 3600 : NaN;
  }
  return r;
}

// ---------- Séries lissées sur 500 m (centrées), temps en mouvement ----------

export function serieVitesses(P, demiFenetreKm = 0.25) {
  const n = P.n;
  const v = new Float64Array(n).fill(NaN);
  const ve = new Float64Array(n).fill(NaN);
  const pente = new Float64Array(n).fill(0);
  let lo = 0, hi = 0;
  for (let i = 0; i < n; i++) {
    while (P.km[lo] < P.km[i] - demiFenetreKm - 1e-9) lo++;
    while (hi < n - 1 && P.km[hi + 1] <= P.km[i] + demiFenetreKm + 1e-9) hi++;
    const dk = P.km[hi] - P.km[lo];
    if (dk > 0) pente[i] = ((P.z[hi] - P.z[lo]) / (dk * 1000)) * 100;
    if (P.aTemps) {
      const dt = P.tm[hi] - P.tm[lo];
      if (dt > 0 && dk > 0) {
        v[i] = (dk / dt) * 3600;
        ve[i] = ((dk + (P.cp[hi] - P.cp[lo]) / 100) / dt) * 3600;
      }
    }
  }
  return { v, ve, pente };
}

// Pente sur ±100 m, pour la carte sans horaires.
export function penteLocale(P) {
  const n = P.n;
  const p = new Float64Array(n);
  const w = 5;
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - w), b = Math.min(n - 1, i + w);
    const dk = P.km[b] - P.km[a];
    p[i] = dk > 0 ? ((P.z[b] - P.z[a]) / (dk * 1000)) * 100 : 0;
  }
  return p;
}

export function quantiles5(valeurs) {
  const tri = Array.from(valeurs).filter((x) => isFinite(x)).sort((a, b) => a - b);
  if (!tri.length) return [0, 0, 0, 0];
  return [0.2, 0.4, 0.6, 0.8].map((q) => tri[Math.min(tri.length - 1, Math.floor(q * tri.length))]);
}

export function classeParSeuils(x, seuils) {
  if (!isFinite(x)) return -1;
  let c = 0;
  while (c < seuils.length && x >= seuils[c]) c++;
  return c;
}

export const SEUILS_PENTE_CARTE = [-8, -2, 2, 8];

// ---------- Passages durs ----------

const CLASSES_PENTE = [-100, -25, -15, -8, -3, 3, 8, 15, 25, 100];

function classePente(p) {
  for (let c = 0; c < CLASSES_PENTE.length - 1; c++) if (p < CLASSES_PENTE[c + 1]) return c;
  return CLASSES_PENTE.length - 2;
}

function mediane(a) {
  const t = a.slice().sort((x, y) => x - y);
  const m = t.length >> 1;
  return t.length % 2 ? t[m] : (t[m - 1] + t[m]) / 2;
}

export function passagesDurs(P) {
  if (!P.aTemps || P.n < 27) return [];
  const L = 25; // 500 m
  const fen = [];
  for (let i0 = 0; i0 + L < P.n; i0 += 5) {
    const i1 = i0 + L;
    const dt = P.tm[i1] - P.tm[i0];
    if (!(dt > 0)) continue;
    const dk = P.km[i1] - P.km[i0];
    const ve = ((dk + (P.cp[i1] - P.cp[i0]) / 100) / dt) * 3600;
    const pente = ((P.z[i1] - P.z[i0]) / (dk * 1000)) * 100;
    fen.push({ i0, i1, ve, pente, c: classePente(pente) });
  }
  if (!fen.length) return [];
  const toutes = mediane(fen.map((f) => f.ve));
  const parClasse = {};
  for (const f of fen) (parClasse[f.c] = parClasse[f.c] || []).push(f.ve);
  const att = {};
  for (const c in parClasse) att[c] = parClasse[c].length < 8 ? toutes : mediane(parClasse[c]);
  for (const f of fen) { f.att = att[f.c]; f.perte = 1 - f.ve / f.att; }
  const tri = fen.filter((f) => f.perte > 0).sort((a, b) => b.perte - a.perte);
  const retenus = [];
  for (const f of tri) {
    if (retenus.every((r) => Math.abs(P.km[r.i0] - P.km[f.i0]) >= 1)) retenus.push(f);
    if (retenus.length === 5) break;
  }
  return retenus.map((f, k) => {
    const mid = (f.i0 + f.i1) >> 1;
    return {
      rang: k + 1, i0: f.i0, i1: f.i1,
      km_debut: P.km[f.i0], km_fin: P.km[f.i1],
      pente_pct: f.pente, v_effort: f.ve, v_attendue: f.att, perte_pct: f.perte * 100,
      lat: P.lat[mid], lon: P.lon[mid],
    };
  });
}

// ---------- Portions ----------

export function portionsFixes(P, pasKm = 5) {
  const bornes = [0];
  for (let k = pasKm; k < P.kmTotal - 1e-9; k += pasKm) bornes.push(k);
  bornes.push(P.kmTotal);
  if (bornes.length > 2 && bornes[bornes.length - 1] - bornes[bornes.length - 2] < 2) bornes.splice(bornes.length - 2, 1);
  const idx = bornes.map((k, j) => (j === 0 ? 0 : j === bornes.length - 1 ? P.n - 1 : indexAuKm(P, k)));
  const res = [];
  for (let j = 0; j + 1 < idx.length; j++) if (idx[j + 1] > idx[j]) res.push(statsPlage(P, idx[j], idx[j + 1]));
  return res;
}

export function portionsMontees(P, seuil = 50) {
  const z = P.z, n = P.n;
  const pivots = [0];
  let dir = 0, hi = 0, lo = 0;
  for (let i = 1; i < n; i++) {
    if (dir === 0) {
      if (z[i] - z[lo] >= seuil) { dir = 1; if (lo > 0) pivots.push(lo); hi = i; }
      else if (z[hi] - z[i] >= seuil) { dir = -1; if (hi > 0) pivots.push(hi); lo = i; }
      else { if (z[i] > z[hi]) hi = i; if (z[i] < z[lo]) lo = i; }
    } else if (dir === 1) {
      if (z[i] > z[hi]) hi = i;
      else if (z[hi] - z[i] >= seuil) { pivots.push(hi); dir = -1; lo = i; }
    } else {
      if (z[i] < z[lo]) lo = i;
      else if (z[i] - z[lo] >= seuil) { pivots.push(lo); dir = 1; hi = i; }
    }
  }
  if (pivots[pivots.length - 1] !== n - 1) pivots.push(n - 1);
  const res = [];
  for (let j = 0; j + 1 < pivots.length; j++) {
    if (pivots[j + 1] <= pivots[j]) continue;
    const s = statsPlage(P, pivots[j], pivots[j + 1]);
    s.sens = P.z[pivots[j + 1]] >= P.z[pivots[j]] ? "montee" : "descente";
    res.push(s);
  }
  return res;
}

// Index d'une plage : index x v effort de la plage / v effort moyenne (temps en mouvement).
export function indexLocal(P, stats, indexTotal) {
  if (!P.aTemps || indexTotal == null || !(stats.ve > 0)) return null;
  const moyenne = (P.kmEffort / P.tmTotal) * 3600;
  return (indexTotal * stats.ve) / moyenne;
}

// Points à envoyer pour une plage de la grille (indices sources), temps rebasé à 0.
export function pointsDePlage(P, pts, i0, i1) {
  const a = indexSource(P, P.km[i0], "debut");
  const b = Math.max(a + 1, indexSource(P, P.km[i1], "fin"));
  const sous = pts.slice(a, b + 1);
  const t0 = sous[0][3];
  return {
    a, b,
    points: sous.map((p) => [p[0], p[1], p[2], p[3] == null ? null : Math.round((p[3] - t0) * 10) / 10]),
    debutS: t0,
    dureeS: Math.round(sous[sous.length - 1][3] - t0),
  };
}
