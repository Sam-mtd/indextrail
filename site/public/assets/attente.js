// Fichier depose sur la landing, repris par /analyze (IndexedDB, jamais envoye ailleurs).
const BASE = "indextrail", MAG = "attente", CLE = "fichier";

function ouvrir() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open(BASE, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(MAG);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}

export async function deposer(fichier) {
  const tampon = await fichier.arrayBuffer();
  const db = await ouvrir();
  await new Promise((ok, ko) => {
    const t = db.transaction(MAG, "readwrite");
    t.objectStore(MAG).put({ nom: fichier.name, type: fichier.type, tampon, quand: Date.now() }, CLE);
    t.oncomplete = ok; t.onerror = () => ko(t.error);
  });
  db.close();
}

export async function reprendre() {
  if (!("indexedDB" in window)) return null;
  const db = await ouvrir();
  const v = await new Promise((ok, ko) => {
    const t = db.transaction(MAG, "readwrite");
    const s = t.objectStore(MAG);
    const g = s.get(CLE);
    g.onsuccess = () => { s.delete(CLE); ok(g.result || null); };
    g.onerror = () => ko(g.error);
  });
  db.close();
  if (!v || Date.now() - v.quand > 10 * 60 * 1000) return null;
  return new File([v.tampon], v.nom, { type: v.type || "application/octet-stream" });
}
