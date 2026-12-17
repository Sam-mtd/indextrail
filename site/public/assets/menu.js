// Panneau Connectors : survol sur ordinateur, toucher sur mobile, Echap pour fermer.
export function initMenu() {
  const m = document.querySelector(".menu-connecteurs");
  if (!m) return;
  const b = m.querySelector("button");
  const basculer = (ouvert) => { m.classList.toggle("ouvert", ouvert); b.setAttribute("aria-expanded", String(ouvert)); };
  b.addEventListener("click", () => basculer(!m.classList.contains("ouvert")));
  document.addEventListener("click", (e) => { if (!m.contains(e.target)) basculer(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") basculer(false); });
}

export function initNom(nom) {
  document.querySelectorAll("[data-nom]").forEach((n) => { n.textContent = nom; });
  const t = document.querySelector("[data-titre]");
  if (t && !t.dataset.garde) t.textContent = nom;
}

// position du k parmi les sorties de meme distance : 0 = plus dur (rouge), 1 = plus facile (vert)
export function rangK(distrib, km, k) {
  if (!distrib || !distrib.bandes || k == null) return null;
  const b = distrib.bandes.find((x) => km >= x.km[0] && km < x.km[1]) || (km < distrib.bandes[0].km[0] ? distrib.bandes[0] : distrib.bandes[distrib.bandes.length - 1]);
  const q = b.q, n = q.length - 1;
  let p;
  if (k <= q[0]) p = 0;
  else if (k >= q[n]) p = 1;
  else {
    let i = 0;
    while (i < n && q[i + 1] < k) i++;
    p = (i + (k - q[i]) / Math.max(1e-9, q[i + 1] - q[i])) / n;
  }
  return 1 - p;
}

export function placerPin(echelle, rang, texte) {
  if (!echelle || rang == null) return;
  const x = `${(4 + rang * 92).toFixed(1)}%`;
  const pin = echelle.querySelector(".pin");
  const val = echelle.querySelector(".valeur");
  if (pin) pin.style.left = x;
  if (val) { val.style.left = x; val.textContent = texte; }
  echelle.hidden = false;
}
