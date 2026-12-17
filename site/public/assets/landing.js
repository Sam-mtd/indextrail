// Landing : vraie carte (relief gris, sans libellés), score sur un aplat sous la carte, dépôt -> /analyze.
import { NOM_SITE } from "./marque.js";
import { initMenu, initNom, placerPin } from "./menu.js";
import { rangPin, libelleEchelle, dessinerExigence } from "./echelle.js";
import { poserBulles } from "./bulles.js";
import { deposer } from "./attente.js";
import { exigence, texteK } from "./indice_k100.js";
import { initCompte } from "./compte.js";

const $ = (id) => document.getElementById(id);
const TAILLE_MAX = 10 * 1024 * 1024;

initNom(NOM_SITE);
initMenu();
poserBulles();

async function exemple() {
  const [ex, distrib] = await Promise.all([
    fetch("/assets/exemple.json").then((r) => r.json()),
    fetch("/assets/distrib_k.json").then((r) => r.json()).catch(() => null),
  ]);
  // l'index est déjà dans le HTML (lecteurs d'écran, sans JS) et mouvement.js le compte ; on ne le remplace que s'il diffère
  const idx = $("ex-index"), v = String(Math.round(ex.index));
  if ((idx.dataset.final || idx.textContent.trim()) !== v) { window.mouvement?.arreter(idx); idx.textContent = v; }
  if (ex.marge != null) $("ex-marge").textContent = `± ${Math.round(ex.marge)}`;
  const rEx = rangPin(distrib, ex.km, ex.k);
  placerPin($("ex-echelle"), rEx, texteK(ex.k, 1));
  if (rEx != null) {
    $("ex-echelle").setAttribute("role", "img");
    $("ex-echelle").setAttribute("aria-label", libelleEchelle(texteK(ex.k, 1), rEx));
  }
  // jauge Demand : Exigence de l'exemple (exemple.json), sinon recalculée avec la même table
  dessinerExigence($("ex-exigence"), ex.exigence != null ? ex.exigence : exigence(ex.k, ex.km));
  window.mouvement?.glisser([$("ex-pin"), $("ex-k-val")], { delai: 200 });

  if (!window.L) return;
  const el = $("carte-exemple");
  // carte d'exemple figée : ni glisser, ni zoom, ni clavier ; le doigt fait défiler la page
  const carte = L.map(el, { dragging: false, touchZoom: false, doubleClickZoom: false, scrollWheelZoom: false, boxZoom: false,
    keyboard: false, zoomControl: false, tap: false, attributionControl: false });
  L.control.attribution({ prefix: false, position: "topright" }).addTo(carte);
  L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}",
    { maxNativeZoom: 16, maxZoom: 17, className: "fond-relief", attribution: "Relief © Esri" }).addTo(carte);
  const lisere = L.polyline(ex.pts, { color: "#14150F", weight: 7, opacity: 0.9, lineJoin: "round", interactive: false }).addTo(carte);
  const ligne = L.polyline(ex.pts, { color: "#E2506B", weight: 4, opacity: 1, lineJoin: "round", interactive: false }).addTo(carte);
  const depart = L.circleMarker(ex.pts[0], { radius: 6, color: "#14150F", weight: 2.5, fillColor: "#FFFFFF", fillOpacity: 1, interactive: false }).addTo(carte);
  const cadrer = () => {
    const large = el.clientWidth > 640;
    carte.fitBounds(ligne.getBounds(), large
      ? { padding: [48, 48], maxZoom: 14, animate: false }
      : { padding: [24, 24], maxZoom: 14, animate: false });
  };
  cadrer();
  // le tracé rose se dessine (stroke-dashoffset, 1,2 s), le départ apparaît d'abord
  window.mouvement?.apparaitre(depart.getElement(), { duree: 250 });
  window.mouvement?.tracer([lisere.getElement(), ligne.getElement()], { duree: 1200, delai: 200 });
  new ResizeObserver(() => { carte.invalidateSize(); cadrer(); }).observe(el);
}

function erreur(t) {
  const e = $("depot-erreur");
  e.textContent = t; e.hidden = !t;
}

async function partir(fichier) {
  if (!fichier) return;
  if (!/\.(gpx|fit|tcx)$/i.test(fichier.name)) return erreur("This file is not a FIT, GPX or TCX file.");
  if (fichier.size > TAILLE_MAX) return erreur("This file is over 10 MB.");
  try {
    await deposer(fichier);
    location.href = "/analyze?depuis=accueil";
  } catch (_e) {
    erreur("Your browser blocked local storage. Open Analyze and drop the file there.");
  }
}

function initDepot() {
  const d = $("depot");
  ["dragenter", "dragover"].forEach((t) => d.addEventListener(t, (e) => { e.preventDefault(); d.classList.add("survol"); }));
  ["dragleave", "drop"].forEach((t) => d.addEventListener(t, () => d.classList.remove("survol")));
  d.addEventListener("drop", (e) => { e.preventDefault(); partir(e.dataTransfer.files[0]); });
  // la page entiere accepte le fichier
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => { e.preventDefault(); if (e.target.closest && !e.target.closest("#depot")) partir(e.dataTransfer.files[0]); });
  $("champ-fichier").addEventListener("change", (e) => partir(e.target.files[0]));
}

initDepot();
exemple().catch(() => {});

initCompte();
