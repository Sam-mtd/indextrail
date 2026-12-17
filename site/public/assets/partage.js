// Partage : image carrée 1080 x 1080 et texte à copier.
import { nb, dateLongue } from "./format.js";

const ENCRE = "#14150F";
const GRIS = "#64635B";
const ACCENT = "#E2506B";

// d : { nomSite, url, P, classes, couleurs, k, index, marge, km, dplus, dateIso }
export function fabriquerImage(d) {
  const T = 1080;
  const c = document.createElement("canvas");
  c.width = T; c.height = T;
  const x = c.getContext("2d");
  const police = getComputedStyle(document.body).fontFamily || "system-ui, sans-serif";
  const affiche = `"Big Shoulders", ${police}`;
  x.fillStyle = "#F3F2EC"; x.fillRect(0, 0, T, T);

  // marque
  x.fillStyle = ACCENT; x.fillRect(72, 72, 14, 44);
  x.fillStyle = ENCRE; x.fillRect(86, 72, 6, 44);
  x.font = `800 44px ${affiche}`; x.textBaseline = "alphabetic"; x.textAlign = "left";
  x.fillText(d.nomSite, 108, 108);

  // trace
  const P = d.P;
  const zone = { x: 72, y: 150, w: T - 144, h: 470 };
  let minLat = Infinity, maxLat = -Infinity, minLon = Infinity, maxLon = -Infinity;
  for (let i = 0; i < P.n; i++) {
    if (P.lat[i] < minLat) minLat = P.lat[i]; if (P.lat[i] > maxLat) maxLat = P.lat[i];
    if (P.lon[i] < minLon) minLon = P.lon[i]; if (P.lon[i] > maxLon) maxLon = P.lon[i];
  }
  const cosLat = Math.cos(((minLat + maxLat) / 2) * Math.PI / 180);
  const largeur = Math.max(1e-6, (maxLon - minLon) * cosLat);
  const hauteur = Math.max(1e-6, maxLat - minLat);
  const echelle = Math.min(zone.w / largeur, zone.h / hauteur);
  const ox = zone.x + (zone.w - largeur * echelle) / 2;
  const oy = zone.y + (zone.h - hauteur * echelle) / 2;
  const px = (i) => ox + (P.lon[i] - minLon) * cosLat * echelle;
  const py = (i) => oy + (maxLat - P.lat[i]) * echelle;
  x.lineCap = "round"; x.lineJoin = "round";
  // liseré, puis segments colorés
  x.strokeStyle = ENCRE; x.lineWidth = 13;
  x.beginPath(); for (let i = 0; i < P.n; i++) { if (i === 0) x.moveTo(px(i), py(i)); else x.lineTo(px(i), py(i)); } x.stroke();
  x.lineWidth = 7;
  let deb = 0;
  for (let i = 1; i <= P.n; i++) {
    if (i === P.n || d.classes[i] !== d.classes[deb]) {
      x.strokeStyle = d.classes[deb] >= 0 ? d.couleurs[d.classes[deb]] : "#868E96";
      x.beginPath();
      for (let k = deb; k <= Math.min(i, P.n - 1); k++) { if (k === deb) x.moveTo(px(k), py(k)); else x.lineTo(px(k), py(k)); }
      x.stroke();
      deb = i;
    }
  }
  const rond = (i, couleur) => { x.beginPath(); x.arc(px(i), py(i), 11, 0, Math.PI * 2); x.fillStyle = "#fff"; x.fill(); x.lineWidth = 6; x.strokeStyle = couleur; x.stroke(); };
  rond(0, "#2B8A3E"); rond(P.n - 1, ENCRE);

  // chiffre principal
  const yBase = 820;
  if (d.index != null) {
    x.fillStyle = ENCRE; x.font = `800 260px ${affiche}`;
    const chiffre = nb(d.index);
    x.fillText(chiffre, 66, yBase);
    const l = x.measureText(chiffre).width;
    x.fillStyle = GRIS; x.font = `500 72px ${police}`;
    x.fillText(`± ${nb(d.marge)}`, 66 + l + 28, yBase);
    x.fillStyle = ENCRE; x.font = `500 38px ${police}`;
    x.fillText(d.exigence != null ? kTexte(d) : `${kTexte(d)}: how hard the course was that day`, 72, yBase + 62);
  } else {
    x.fillStyle = ENCRE; x.font = `800 260px ${affiche}`;
    const chiffre = "k " + nb(d.k, 1);
    x.fillText(chiffre, 66, yBase);
    const l = x.measureText(chiffre).width;
    x.fillStyle = GRIS; x.font = `500 72px ${police}`;
    x.fillText(`± ${nb(d.marge, 1)}`, 66 + l + 28, yBase);
    x.fillStyle = ENCRE; x.font = `500 38px ${police}`;
    x.fillText(d.exigence != null ? `Demand ${d.exigence}%: how hard the course was for its distance` : "How hard the course was that day", 72, yBase + 62);
  }

  // ligne de chiffres
  x.fillStyle = ENCRE; x.font = `600 42px ${police}`;
  const ligne = `${nb(d.km, 1)} km   ${nb(d.dplus)} m D+   ${dateLongue(d.dateIso)}`;
  x.fillText(ligne, 72, yBase + 128);

  // adresse
  x.fillStyle = "#8C8B83"; x.font = `500 30px ${police}`; x.textAlign = "right";
  x.fillText(d.url, T - 72, T - 40);
  x.textAlign = "left";
  return c;
}

// "k 73.9, Demand 79%" : même forme que les pages (Exigence de la réponse, sinon k seul)
function kTexte(d) {
  return `k ${nb(d.k, 1)}` + (d.exigence != null ? `, Demand ${d.exigence}%` : "");
}

export function textePartage(d) {
  const tete = d.index != null
    ? `${d.nomSite} ${nb(d.index)} (± ${nb(d.marge)}), ${kTexte(d)}`
    : `${d.nomSite}: ${kTexte(d)}, how hard the course was that day`;
  return `${tete}, ${nb(d.km, 1)} km, ${nb(d.dplus)} m D+. ${d.url}`;
}

export function enBlob(canvas) {
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
}
