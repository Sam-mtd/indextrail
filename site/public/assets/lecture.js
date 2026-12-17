// Lecture des fichiers de sortie (GPX, TCX, FIT) dans le navigateur.
// Sortie : { type, points: [[lat, lon, ele|null, t|null], ...], sport, avertissements }
// t = secondes Unix (flottant) ou null. Aucune dépendance, utilisable aussi sous Node.

export const TAILLE_MAX = 10 * 1024 * 1024;
const EPOCH_FIT = 631065600; // 1989-12-31T00:00:00Z en secondes Unix
const FIT_SEMICERCLE = 180 / 2147483648;

export class ErreurLecture extends Error {}

function octetsVersTexte(octets) {
  return new TextDecoder("utf-8").decode(octets);
}

export function detecterType(nom, octets) {
  const ext = (nom || "").toLowerCase().split(".").pop();
  const estFit = octets.length >= 12 && octets[8] === 0x2e && octets[9] === 0x46 && octets[10] === 0x49 && octets[11] === 0x54;
  if (estFit) return "fit";
  if (ext === "fit") return "fit";
  if (ext === "gpx" || ext === "tcx") return ext;
  const debut = octetsVersTexte(octets.subarray(0, 2000));
  if (/<TrainingCenterDatabase/i.test(debut)) return "tcx";
  if (/<gpx/i.test(debut)) return "gpx";
  return null;
}

export function lireOctets(nom, tampon) {
  const octets = new Uint8Array(tampon);
  const type = detecterType(nom, octets);
  if (!type) throw new ErreurLecture("Unknown format. Drop a GPX, FIT or TCX file.");
  let res;
  if (type === "fit") res = decoderFit(tampon);
  else if (type === "gpx") res = lireGpx(octetsVersTexte(octets));
  else res = lireTcx(octetsVersTexte(octets));
  res.type = type;
  const nettoyes = res.points.filter((p) => isFinite(p[0]) && isFinite(p[1]) && Math.abs(p[0]) <= 90 && Math.abs(p[1]) <= 180);
  res.points = nettoyes;
  if (nettoyes.length < 2) throw new ErreurLecture("This file has no GPS track.");
  res.avertissements = res.avertissements || [];
  if (res.sport === "velo") {
    res.avertissements.push("This looks like a bike ride. The model is built for running, so the result would not mean anything.");
  }
  return res;
}

export async function lireFichier(fichier) {
  const tampon = await fichier.arrayBuffer();
  return lireOctets(fichier.name, tampon);
}

// ---------- Utilitaires texte ----------

function tempsIso(s) {
  if (!s) return null;
  let t = s.trim();
  if (!/(Z|[+-]\d\d:?\d\d)$/i.test(t)) t += "Z";
  const ms = Date.parse(t);
  return isFinite(ms) ? ms / 1000 : null;
}

function nombre(s) {
  if (s == null) return null;
  const v = parseFloat(s);
  return isFinite(v) ? v : null;
}

function attribut(chaine, nom) {
  const m = new RegExp("\\b" + nom + "\\s*=\\s*[\"']([^\"']*)[\"']").exec(chaine);
  return m ? m[1] : null;
}

function balise(contenu, nom) {
  const m = new RegExp("<(?:\\w+:)?" + nom + "(?:\\s[^>]*)?>\\s*([^<]*?)\\s*</(?:\\w+:)?" + nom + ">").exec(contenu);
  return m ? m[1] : null;
}

const RE_VELO = /cycl|bik|ride|velo|vélo/i;

// ---------- GPX ----------

export function lireGpx(texte) {
  const points = [];
  for (const balisePt of ["trkpt", "rtept"]) {
    const re = new RegExp("<(?:\\w+:)?" + balisePt + "\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?" + balisePt + ">)", "g");
    let m;
    while ((m = re.exec(texte))) {
      const lat = nombre(attribut(m[1], "lat"));
      const lon = nombre(attribut(m[1], "lon"));
      if (lat == null || lon == null) continue;
      const corps = m[2] || "";
      points.push([lat, lon, nombre(balise(corps, "ele")), tempsIso(balise(corps, "time"))]);
    }
    if (points.length) break;
  }
  let sport = null;
  const i = texte.search(/<(?:\w+:)?trk\b/);
  if (i >= 0) {
    const type = /<(?:\w+:)?type>([^<]*)</.exec(texte.slice(i, i + 3000));
    if (type && RE_VELO.test(type[1])) sport = "velo";
  }
  return { points, sport };
}

// ---------- TCX ----------

export function lireTcx(texte) {
  const points = [];
  const re = /<Trackpoint\b[^>]*>([\s\S]*?)<\/Trackpoint>/g;
  let m;
  while ((m = re.exec(texte))) {
    const c = m[1];
    const lat = nombre(balise(c, "LatitudeDegrees"));
    const lon = nombre(balise(c, "LongitudeDegrees"));
    if (lat == null || lon == null) continue;
    points.push([lat, lon, nombre(balise(c, "AltitudeMeters")), tempsIso(balise(c, "Time"))]);
  }
  const s = /<Activity\b[^>]*\bSport\s*=\s*["']([^"']*)["']/.exec(texte);
  return { points, sport: s && RE_VELO.test(s[1]) ? "velo" : null };
}

// ---------- FIT ----------
// Décodeur minimal : en-tête 12/14 octets, définitions locales, messages record (20) et session (18),
// en-têtes à horodatage compressé, champs développeur sautés, big/little endian, fichiers chaînés.

// Types de base : taille et valeur invalide (null = pas de valeur invalide utile)
const TYPES_FIT = {
  0: { t: 1, lire: "u8", inv: 0xff },       // enum
  1: { t: 1, lire: "i8", inv: 0x7f },       // sint8
  2: { t: 1, lire: "u8", inv: 0xff },       // uint8
  3: { t: 2, lire: "i16", inv: 0x7fff },    // sint16
  4: { t: 2, lire: "u16", inv: 0xffff },    // uint16
  5: { t: 4, lire: "i32", inv: 0x7fffffff },// sint32
  6: { t: 4, lire: "u32", inv: 0xffffffff },// uint32
  7: { t: 1, lire: null, inv: null },       // string
  8: { t: 4, lire: "f32", inv: null },      // float32
  9: { t: 8, lire: "f64", inv: null },      // float64
  10: { t: 1, lire: "u8", inv: 0 },         // uint8z
  11: { t: 2, lire: "u16", inv: 0 },        // uint16z
  12: { t: 4, lire: "u32", inv: 0 },        // uint32z
  13: { t: 1, lire: "u8", inv: 0xff },      // byte
};

function lireValeur(dv, pos, type, le) {
  switch (type.lire) {
    case "u8": return dv.getUint8(pos);
    case "i8": return dv.getInt8(pos);
    case "u16": return dv.getUint16(pos, le);
    case "i16": return dv.getInt16(pos, le);
    case "u32": return dv.getUint32(pos, le);
    case "i32": return dv.getInt32(pos, le);
    case "f32": return dv.getFloat32(pos, le);
    case "f64": return dv.getFloat64(pos, le);
    default: return null;
  }
}

export function decoderFit(tampon) {
  const dv = new DataView(tampon);
  const u8 = new Uint8Array(tampon);
  const n = u8.length;
  const points = [];
  const sports = [];
  let debut = 0;
  let fichiers = 0;

  while (debut + 12 <= n) {
    const tailleEntete = u8[debut];
    const signe = u8[debut + 8] === 0x2e && u8[debut + 9] === 0x46 && u8[debut + 10] === 0x49 && u8[debut + 11] === 0x54;
    if ((tailleEntete !== 12 && tailleEntete !== 14) || !signe) break;
    const tailleDonnees = dv.getUint32(debut + 4, true);
    const fin = Math.min(debut + tailleEntete + tailleDonnees, n);
    let pos = debut + tailleEntete;
    const defs = new Array(16).fill(null);
    let dernierTs = null;
    fichiers++;

    while (pos < fin) {
      const h = u8[pos++];
      let local;
      let decalage = null;
      if (h & 0x80) {
        local = (h >> 5) & 0x03;
        decalage = h & 0x1f;
      } else if (h & 0x40) {
        // définition
        local = h & 0x0f;
        if (pos + 5 > fin) { pos = fin; break; }
        pos++; // réservé
        const le = u8[pos++] === 0;
        const global = dv.getUint16(pos, le);
        pos += 2;
        const nbChamps = u8[pos++];
        const champs = [];
        let taille = 0;
        if (pos + nbChamps * 3 > fin) { pos = fin; break; }
        for (let i = 0; i < nbChamps; i++) {
          champs.push({ num: u8[pos], taille: u8[pos + 1], base: u8[pos + 2] & 0x1f });
          taille += u8[pos + 1];
          pos += 3;
        }
        if (h & 0x20) {
          if (pos >= fin) { pos = fin; break; }
          const nbDev = u8[pos++];
          if (pos + nbDev * 3 > fin) { pos = fin; break; }
          for (let i = 0; i < nbDev; i++) { taille += u8[pos + 1]; pos += 3; }
        }
        defs[local] = { le, global, champs, taille };
        continue;
      } else {
        local = h & 0x0f;
      }

      const d = defs[local];
      if (!d || pos + d.taille > fin) { pos = fin; break; }

      let ts = null;
      let lat = null, lon = null, alt = null, altEnh = null, sport = null;
      let p = pos;
      for (const c of d.champs) {
        const type = TYPES_FIT[c.base];
        if (type && type.lire && c.taille >= type.t) {
          if (c.num === 253) {
            if (c.base === 6 && c.taille >= 4) {
              const v = dv.getUint32(p, d.le);
              if (v !== 0xffffffff) ts = v;
            }
          } else if (d.global === 20) {
            if (c.num === 0 || c.num === 1) {
              const v = dv.getInt32(p, d.le);
              if (c.base === 5 && v !== 0x7fffffff) { if (c.num === 0) lat = v * FIT_SEMICERCLE; else lon = v * FIT_SEMICERCLE; }
            } else if (c.num === 2 && c.base === 4) {
              const v = dv.getUint16(p, d.le);
              if (v !== 0xffff) alt = v / 5 - 500;
            } else if (c.num === 78 && c.base === 6) {
              const v = dv.getUint32(p, d.le);
              if (v !== 0xffffffff) altEnh = v / 5 - 500;
            }
          } else if (d.global === 18 && c.num === 5 && c.taille === 1) {
            const v = u8[p];
            if (v !== 0xff) sport = v;
          }
        }
        p += c.taille;
      }
      pos += d.taille;

      if (decalage !== null) {
        if (dernierTs !== null) {
          ts = (dernierTs & ~0x1f) + decalage;
          if (decalage < (dernierTs & 0x1f)) ts += 0x20;
        }
      }
      if (ts !== null) dernierTs = ts;

      if (d.global === 20) {
        if (lat !== null && lon !== null) {
          const z = altEnh !== null ? altEnh : alt;
          points.push([lat, lon, z, ts !== null ? ts + EPOCH_FIT : null]);
        }
      } else if (d.global === 18 && sport !== null) {
        sports.push(sport);
      }
    }
    debut = fin + 2; // CRC
  }
  if (!fichiers) throw new ErreurLecture("Fichier FIT illisible.");
  return { points, sport: sports.includes(2) ? "velo" : null, sports };
}
