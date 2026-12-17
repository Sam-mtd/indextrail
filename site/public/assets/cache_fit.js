// Fichiers de sorties déjà téléchargés (COROS), gardés dans ce navigateur pour ne pas les retélécharger.
// COROS limite les fichiers à 50 par jour et par compte. IndexedDB, comme attente.js, mais une base à part.
// Clé « coros:<label> ». 14 jours au plus, 20 fichiers au plus : les plus anciens sortent. Jamais envoyé ailleurs.
const BASE = "indextrail_fichiers", MAG = "fichiers";
const DUREE_MS = 14 * 86400000, MAX = 20;

function ouvrir() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(MAG);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}

function transaction(db, mode, travail) {
  return new Promise((ok, ko) => {
    const t = db.transaction(MAG, mode);
    let res = null;
    travail(t.objectStore(MAG), (v) => { res = v; });
    t.oncomplete = () => ok(res);
    t.onerror = () => ko(t.error);
    t.onabort = () => ko(t.error);
  });
}

// File gardé pour cette clé, ou null (absent, trop vieux, navigateur sans IndexedDB)
export async function lireFichier(cle) {
  try {
    if (!("indexedDB" in window)) return null;
    const db = await ouvrir();
    const v = await transaction(db, "readonly", (s, rendre) => { const g = s.get(cle); g.onsuccess = () => rendre(g.result || null); });
    db.close();
    if (!v || !(Date.now() - v.quand < DUREE_MS)) return null;
    return new File([v.tampon], v.nom, { type: v.type || "application/octet-stream" });
  } catch (_) {
    return null;
  }
}

// garde le fichier, puis retire les fichiers trop vieux et les plus anciens au-delà de 20
export async function garderFichier(cle, fichier) {
  try {
    if (!("indexedDB" in window)) return;
    const tampon = await fichier.arrayBuffer();
    const db = await ouvrir();
    await transaction(db, "readwrite", (s) => {
      s.put({ nom: fichier.name, type: fichier.type, tampon, quand: Date.now() }, cle);
    });
    await transaction(db, "readwrite", (s) => {
      const tous = [];
      const c = s.openCursor();
      c.onsuccess = () => {
        const cur = c.result;
        if (cur) { tous.push({ cle: cur.key, quand: cur.value?.quand || 0 }); cur.continue(); return; }
        const maint = Date.now();
        tous.sort((a, b) => b.quand - a.quand);
        tous.forEach((x, i) => { if (i >= MAX || !(maint - x.quand < DUREE_MS)) s.delete(x.cle); });
      };
    });
    db.close();
  } catch (_) { /* navigation privée, quota du navigateur : on retéléchargera, rien de plus */ }
}
