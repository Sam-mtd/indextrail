// Jauge Difficulty : barre k vert -> rouge : k classe parmi les sorties de meme distance
// (quantiles distrib_k.json), droite = plus dur, meme sens que la jauge Demand (09/12). dessinerEchelle(el, km, [{k, cls, texte}]) -> { maj(pins), rang(k) }.
// Jauge Demand (exigence_0912) : dessinerExigence(el, e) ; 40 a 160, 100 au milieu, 4 zones avec leur mot.
import { rangK } from "./menu.js";
import { texteK, zoneExigence, ZONES_EXIGENCE } from "./indice_k100.js";
import { libelleBulle } from "./bulles.js";

let distribP = null;
export function chargerDistrib() {
  if (!distribP) distribP = fetch("/assets/distrib_k.json").then((r) => (r.ok ? r.json() : null)).catch(() => null);
  return distribP;
}

// rang 0 = plus facile (gauche), 1 = plus dur (droite) ; rangK (menu.js) compte dans l'autre sens
export function rangPin(distrib, km, k) {
  const r = rangK(distrib, km, k);
  return r == null ? null : 1 - r;
}
const libelle = (txt, r) => `${txt}: harder than ${Math.round(r * 100)} % of runs this long`;

const pos = (rang) => `${(4 + rang * 92).toFixed(1)}%`;

export { libelle as libelleEchelle };

export function dessinerEchelle(el, km, pins) {
  el.replaceChildren();
  el.hidden = true;
  const haut = document.createElement("div");
  haut.className = "haut";
  const rail = document.createElement("div");
  rail.className = "rail";
  const bornes = document.createElement("div");
  bornes.className = "bornes";
  bornes.innerHTML = "<span>easier</span><span>harder</span>";
  el.append(haut, rail, bornes);
  el.setAttribute("role", "img");

  let distrib = null;
  let courant = pins || [];
  const noeuds = new Map();

  // pose la position (left) ; un pin déjà visible glisse jusqu'à sa nouvelle place (translate, mouvement.js)
  const placer = (n, x) => { if (window.mouvement) window.mouvement.deplacer(n, x); else n.style.left = x; };

  function rendre() {
    // sans distrib_k (pas encore chargee ou absente), rien a poser
    if (!distrib) return;
    const premier = el.hidden;
    el.hidden = false;                   // visible avant de mesurer les libellés (bornés au rail, plus bas)
    const vus = new Set();
    const libelles = [];
    for (const p of courant) {
      if (p.k == null) continue;
      const cle = p.cls || "pin";
      vus.add(cle);
      let n = noeuds.get(cle);
      if (!n) {
        const pin = document.createElement("span");
        pin.className = `pin ${cle}`;
        const val = document.createElement("span");
        val.className = `valeur ${cle}`;
        rail.appendChild(pin);
        haut.appendChild(val);
        n = { pin, val };
        noeuds.set(cle, n);
      }
      const r = rangPin(distrib, km, p.k);
      if (r == null) continue;
      placer(n.pin, pos(r));
      n.val.textContent = p.texte != null ? p.texte : texteK(p.k, 1);
      n.val.hidden = p.texte === "";
      // libellé centré sur le pin mais gardé dans la largeur de l'échelle (« k 49.1 » au bord, à 390 px)
      const W = haut.clientWidth, w = n.val.offsetWidth;
      let xv = pos(r);
      if (W > 0 && w > 0) {
        const c = Math.min(Math.max(((4 + r * 92) / 100) * W, w / 2), W - w / 2);
        xv = `${((c / W) * 100).toFixed(1)}%`;
      }
      placer(n.val, xv);
      libelles.push(libelle(p.texte || texteK(p.k, 1), r));
    }
    for (const [cle, n] of noeuds) {
      if (!vus.has(cle)) { n.pin.remove(); n.val.remove(); noeuds.delete(cle); }
    }
    el.setAttribute("aria-label", libelles.join(". "));
    el.hidden = false;
    // première pose : le pin glisse depuis la gauche (côté « easier »)
    if (premier && window.mouvement) window.mouvement.glisser([...noeuds.values()].flatMap((x) => [x.pin, x.val]), { delai: 250 });
  }

  rendre();
  chargerDistrib().then((d) => { distrib = d; rendre(); });

  return {
    maj(nouveaux) { courant = nouveaux || []; rendre(); },
    rang(k) { return rangPin(distrib, km, k); },
  };
}

// ---------------------------------------------------------------- jauge Demand (Exigence, %)
const E_MIN = 40, E_MAX = 160;
export const posExigence = (e) => ((Math.max(E_MIN, Math.min(E_MAX, e)) - E_MIN) / (E_MAX - E_MIN)) * 100;

// titre « Difficulty ? » au-dessus de la jauge k
export function titreDifficulty() {
  const t = document.createElement("p");
  t.className = "jauge-titre";
  t.appendChild(libelleBulle("difficulty"));
  return t;
}

// el reçoit : titre « Demand ? » + valeur « 79 % runnable », rail à 4 zones (100 au milieu), pin, mots des zones.
// Valeur hors 40..160 : pin collé au bord, valeur exacte affichée. e null : el caché.
export function dessinerExigence(el, e) {
  el.replaceChildren();
  el.classList.add("jauge-exigence");
  el.hidden = e == null || !isFinite(e);
  if (el.hidden) return;
  const z = zoneExigence(e);
  const tete = document.createElement("p");
  tete.className = "jauge-titre";
  const val = document.createElement("span");
  val.className = "je-valeur";
  const b = document.createElement("b");
  b.textContent = `${e}%`;
  const mot = document.createElement("span");
  mot.className = `je-zone ${z.cls}`;
  mot.textContent = z.mot;
  val.append(b, " ", mot);
  tete.append(libelleBulle("demand"), val);

  const rail = document.createElement("div");
  rail.className = "je-rail";
  const mots = document.createElement("div");
  mots.className = "je-mots";
  mots.setAttribute("aria-hidden", "true");
  let bas = E_MIN;
  for (const zz of ZONES_EXIGENCE) {
    const haut = Math.min(E_MAX, zz.max);
    const l = ((haut - bas) / (E_MAX - E_MIN)) * 100;
    const seg = document.createElement("span");
    seg.className = `je-seg ${zz.cls}`;
    seg.style.width = `${l}%`;
    rail.appendChild(seg);
    const m = document.createElement("span");
    m.className = `je-mot ${zz.cls}`;
    m.style.width = `${l}%`;
    m.textContent = zz.mot;
    mots.appendChild(m);
    bas = haut;
  }
  const centre = document.createElement("span");
  centre.className = "je-centre";
  const pin = document.createElement("span");
  pin.className = "je-pin";
  pin.style.left = `${posExigence(e).toFixed(1)}%`;
  rail.append(centre, pin);
  rail.setAttribute("role", "img");
  rail.setAttribute("aria-label", `Demand ${e}%, ${z.mot}. 100 is a typical trail of the same length.`);
  el.append(tete, rail, mots);
}
