// Bulles d'aide des trois chiffres (IndexTrail, Difficulty, Demand). Bouton rond « ? » à côté du nom : survol souris
// et focus clavier l'ouvrent, un tap ou un clic l'épingle, un second tap, un tap ailleurs ou Échap la ferme.
// Une bulle par terme dans <body> (position fixe, role tooltip, reliée par aria-describedby), gardée dans l'écran.
// waterfall_1112 : boutonInfo() pose un bouton (i) dont le texte est donné par le code (bulles du waterfall de
// /analyze). Même état partagé : une seule bulle ouverte à la fois sur la page, termes et waterfall compris.
export const TEXTES_BULLES = {
  indextrail: { nom: "IndexTrail", texte: "Your level of the day: your speed corrected for difficulty. Comparable from one run to the next." },
  difficulty: { nom: "Difficulty", texte: "What this run cost you, distance, climbing, terrain and weather included. A flat 10 km is about 45, a mountain ultra goes over 100." },
  demand: { nom: "Demand", texte: "How hard the course and conditions were for its distance. 100 = a typical trail of the same length. 79 = 21 % easier, 120 = 20 % harder. It lets you compare a 13 km and a 100 km run." },
};

const bulles = new Map();
const textesDonnes = new Map();          // cle -> texte des bulles posées par boutonInfo
let ouvert = null, epingle = false, pret = false, retourFocus = false;

const texteDe = (cle) => (textesDonnes.has(cle) ? textesDonnes.get(cle) : TEXTES_BULLES[cle].texte);

function bulleDe(cle) {
  let b = bulles.get(cle);
  if (!b) {
    b = document.createElement("div");
    b.className = "bulle bulle-terme";
    b.id = `bulle-${cle}`;
    b.setAttribute("role", "tooltip");
    b.textContent = texteDe(cle);
    b.hidden = true;
    document.body.appendChild(b);
    bulles.set(cle, b);
  }
  return b;
}

function placer() {
  const bt = ouvert;
  if (!bt || !bt.isConnected) { fermer(); return; }
  const bl = bulleDe(bt.dataset.bulle);
  const r = bt.getBoundingClientRect();
  if (r.bottom < 0 || r.top > window.innerHeight) { fermer(); return; }
  const vw = document.documentElement.clientWidth, marge = 12;
  const largeur = Math.min(300, vw - 2 * marge);
  bl.style.width = largeur + "px";
  bl.hidden = false;
  const x = Math.max(marge, Math.min(vw - marge - largeur, r.left + r.width / 2 - largeur / 2));
  const h = bl.offsetHeight;
  let y = r.bottom + 8;
  if (y + h > window.innerHeight - marge && r.top - 8 - h > marge) y = r.top - 8 - h;
  bl.style.left = Math.round(x) + "px";
  bl.style.top = Math.round(y) + "px";
}

function ouvrir(bt, epingler) {
  if (ouvert && ouvert !== bt) fermer();
  ouvert = bt;
  epingle = epingler;
  bt.setAttribute("aria-expanded", "true");
  placer();
}

function fermer() {
  if (ouvert) {
    ouvert.setAttribute("aria-expanded", "false");
    const bl = bulles.get(ouvert.dataset.bulle);
    if (bl) bl.hidden = true;
  }
  ouvert = null;
  epingle = false;
}

function init() {
  if (pret) return;
  pret = true;
  document.addEventListener("pointerdown", (e) => { if (ouvert && !e.target.closest(".aide-terme")) fermer(); }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || !ouvert) return;
    const bt = ouvert;
    fermer();
    retourFocus = true;                  // le focus rendu au bouton ne doit pas rouvrir la bulle (ouverte au survol)
    bt.focus({ preventScroll: true });
    retourFocus = false;
  });
  const suivre = () => { if (ouvert) placer(); };
  window.addEventListener("scroll", suivre, { passive: true, capture: true });
  window.addEventListener("resize", suivre);
}

function creerBouton(cle, etiquette, signe, classe) {
  init();
  bulleDe(cle);
  const b = document.createElement("button");
  b.type = "button";
  b.className = `${classe} aide-terme`;
  b.dataset.bulle = cle;
  b.setAttribute("aria-label", etiquette);
  b.setAttribute("aria-describedby", `bulle-${cle}`);
  b.setAttribute("aria-expanded", "false");
  const s = document.createElement("span");
  s.textContent = signe;
  s.setAttribute("aria-hidden", "true");
  b.appendChild(s);
  b.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse" && !epingle) ouvrir(b, false); });
  b.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse" && ouvert === b && !epingle) fermer(); });
  b.addEventListener("focus", () => { if (ouvert !== b && !retourFocus) ouvrir(b, false); });
  b.addEventListener("blur", () => { if (ouvert === b && !epingle) fermer(); });
  b.addEventListener("click", (e) => {
    e.stopPropagation();
    if (ouvert === b && epingle) fermer(); else ouvrir(b, true);
  });
  b.addEventListener("keydown", (e) => { if (e.key === "Enter") e.stopPropagation(); });
  return b;
}

// bouton « ? » pour le terme cle (indextrail, difficulty, demand)
export function boutonBulle(cle) {
  return creerBouton(cle, `What is ${TEXTES_BULLES[cle].nom}?`, "?", "aide-bulle");
}

// bouton (i) à texte donné (waterfall de /analyze) : cle unique sur la page, nom de la barre pour l'étiquette.
// Un nouvel appel avec la même cle (autre sortie) remplace le texte de la bulle.
export function boutonInfo(cle, nom, texte, classe = "aide-info") {
  textesDonnes.set(cle, texte);
  const bl = bulles.get(cle);
  if (bl) bl.textContent = texte;
  const b = creerBouton(cle, `About ${nom}`, "i", classe);
  b.setAttribute("aria-controls", `bulle-${cle}`);
  return b;
}

// libellé « nom ? » : <span class="lib-aide">nom<button></span>
export function libelleBulle(cle, texte, classe = "lib-terme") {
  const s = document.createElement("span");
  s.className = `lib-aide ${classe}`;
  s.append(texte != null ? texte : TEXTES_BULLES[cle].nom, boutonBulle(cle));
  return s;
}

// ajoute le bouton « ? » à chaque [data-bulle-pour] des pages statiques
export function poserBulles(racine = document) {
  racine.querySelectorAll("[data-bulle-pour]").forEach((x) => { if (!x.querySelector(".aide-terme")) x.appendChild(boutonBulle(x.dataset.bullePour)); });
}
