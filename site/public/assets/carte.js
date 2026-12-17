// Carte Leaflet : fond relief gris sans libellés (Esri World Hillshade),  trace colorée par classe, passages durs, survol lié au graphique.
// Section choisie (surligner) : le reste du tracé passe en gris clair, la section garde ses couleurs au premier plan,
// bornes A et B nettes. surligner(null) rend les couleurs d'origine.
/* global L */

export const COULEURS_VITESSE = ["#B42318", "#E2506B", "#E3A008", "#5C940D", "#1971C2"];
export const COULEURS_PENTE = ["#1864AB", "#74A9E0", "#8A8F96", "#E2506B", "#B42318"];
export const NOMS_PENTE = ["steep descent", "descent", "flat", "climb", "steep climb"];

export function creerCarte(el, rappels) {
  // jamais de zoom à la molette ni au pincement trackpad ; boutons +/- partout. Au doigt : le glisser à un doigt fait
  // défiler la page (dragging coupé), deux doigts zooment et déplacent la carte ; attribution courte, sur une ligne
  const tactile = matchMedia("(pointer: coarse)").matches;
  const carte = L.map(el, { preferCanvas: true, zoomControl: true, scrollWheelZoom: false, dragging: !tactile, touchZoom: true, attributionControl: false, maxZoom: 17 });
  L.control.attribution({ prefix: false }).addTo(carte);
  // fond sobre (décision du 01/12) : relief seul, gris, sans libellés ni couleurs ; le tracé porte toute la couleur
  L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/{z}/{y}/{x}", {
    maxNativeZoom: 16,
    maxZoom: 17,
    className: "fond-relief",
    attribution: tactile ? "Relief © Esri" : "Relief © Esri, USGS, NASA and the GIS user community | Leaflet",
  }).addTo(carte);
  carte.setView([46.6, 2.5], 5);

  carte.createPane("halo").style.zIndex = 395;
  carte.createPane("section").style.zIndex = 405;          // au-dessus du tracé (overlayPane 400), sous les repères
  const rendu = L.canvas({ padding: 0.3 });
  const renduHalo = L.canvas({ pane: "halo", padding: 0.3 });
  const renduSection = L.canvas({ pane: "section", padding: 0.3 });
  carte.createPane("curseur").style.zIndex = 420;           // le point survolé reste visible au-dessus de la section
  const renduCurseur = L.canvas({ pane: "curseur", padding: 0.3 });
  const GRIS_HORS = "#B9B7AE", GRIS_FOND = "#8E8C84";

  let P = null;
  let classesTrace = null, couleursTrace = null;
  let morceauxTrace = [];                                   // [{ ligne, couleur }] du tracé complet, fond compris
  let marqueursTrace = [];
  const section = L.layerGroup().addTo(carte);
  let couches = L.layerGroup().addTo(carte);
  let marqueursPassages = [];
  let halo = null;
  let curseur = null;
  let enCours = false;

  function pointProche(e, rayonPx) {
    if (!P) return -1;
    const pt = e.containerPoint;
    let meilleur = -1, dMin = rayonPx * rayonPx;
    const pas = P.n > 6000 ? 2 : 1;
    for (let i = 0; i < P.n; i += pas) {
      const q = carte.latLngToContainerPoint([P.lat[i], P.lon[i]]);
      const dx = q.x - pt.x, dy = q.y - pt.y;
      const d = dx * dx + dy * dy;
      if (d < dMin) { dMin = d; meilleur = i; }
    }
    return meilleur;
  }

  carte.on("mousemove", (e) => {
    if (enCours) return;
    enCours = true;
    requestAnimationFrame(() => {
      enCours = false;
      const i = pointProche(e, 24);
      rappels.survol(i >= 0 ? i : null);
    });
  });
  carte.on("click", (e) => {
    const i = pointProche(e, 36);
    if (i >= 0) rappels.survol(i);
  });
  el.addEventListener("mouseleave", () => rappels.survol(null));

  let dessin = 0;
  function dessiner(morceaux, n) {
    const duree = 1200, t0 = performance.now();
    const etat = morceaux.map(() => -1);
    const poser = (m, j, k) => { if (etat[j] !== k) { etat[j] = k; m.ligne.setLatLngs(k >= 2 ? m.pts.slice(0, k) : []); } };
    morceaux.forEach((m, j) => poser(m, j, 0));
    const pas = (t) => {
      const p = Math.min(1, (t - t0) / duree);
      const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      const fin = Math.ceil(e * (n - 1)) + 1;
      morceaux.forEach((m, j) => poser(m, j, Math.max(0, Math.min(m.pts.length, fin - m.debut))));
      dessin = p < 1 ? requestAnimationFrame(pas) : 0;
    };
    dessin = requestAnimationFrame(pas);
  }

  function icone(classe, texte) {
    return L.divIcon({ className: "", html: `<span class="${classe}">${texte}</span>`, iconSize: [26, 26], iconAnchor: [13, 13], popupAnchor: [0, -12] });
  }

  return {
    leaflet: carte,

    tracer(profil, classes, couleurs, recadrer = true) {
      P = profil;
      classesTrace = classes; couleursTrace = couleurs;
      if (dessin) { cancelAnimationFrame(dessin); dessin = 0; }
      couches.clearLayers();
      section.clearLayers();
      if (halo) { halo.remove(); halo = null; }
      morceauxTrace = []; marqueursTrace = [];
      el.classList.remove("avec-section");
      // liseré clair sous la trace pour la lisibilité sur le fond topo
      const toutes = [];
      for (let i = 0; i < P.n; i++) toutes.push([P.lat[i], P.lon[i]]);
      const morceaux = [];
      const fond = L.polyline(toutes, { renderer: rendu, color: "#14150F", weight: 7.5, opacity: 0.9, lineCap: "round", lineJoin: "round", interactive: false }).addTo(couches);
      morceaux.push({ ligne: fond, pts: toutes, debut: 0 });
      morceauxTrace.push({ ligne: fond, fond: true });
      let debut = 0;
      for (let i = 1; i <= P.n; i++) {
        if (i === P.n || classes[i] !== classes[debut]) {
          const fin = Math.min(P.n - 1, i);
          const seg = [];
          for (let k = debut; k <= fin; k++) seg.push([P.lat[k], P.lon[k]]);
          const c = classes[debut];
          const ligne = L.polyline(seg, { renderer: rendu, color: c >= 0 ? couleurs[c] : "#868E96", weight: 4.5, opacity: 1, lineCap: "round", lineJoin: "round", interactive: false }).addTo(couches);
          morceaux.push({ ligne, pts: seg, debut });
          morceauxTrace.push({ ligne, couleur: c >= 0 ? couleurs[c] : "#868E96" });
          debut = i;
        }
      }
      const dep = L.marker([P.lat[0], P.lon[0]], { icon: icone("repere repere-depart", "S"), keyboard: false, title: "Start" }).addTo(couches);
      dep.bindPopup("Start");
      const arr = L.marker([P.lat[P.n - 1], P.lon[P.n - 1]], { icon: icone("repere repere-arrivee", "F"), keyboard: false, title: "Finish" }).addTo(couches);
      arr.bindPopup(`Finish, km ${P.kmTotal.toFixed(1)}`);
      marqueursTrace = [dep, arr];
      curseur = L.circleMarker([P.lat[0], P.lon[0]], { renderer: renduCurseur, pane: "curseur", radius: 7, color: "#14150F", weight: 3, fillColor: "#FFFFFF", fillOpacity: 1, interactive: false });
      carte.invalidateSize();
      if (recadrer) this.ajusterVue(0, P.n - 1, false);
      // à l'ouverture d'un résultat, le tracé se dessine du départ à l'arrivée (~1,2 s, canvas : on allonge
      // chaque morceau image par image). Rien sous mouvement réduit.
      if (recadrer && window.mouvement && window.mouvement.permis()) dessiner(morceaux, P.n);
    },

    ajusterVue(i0, i1, anime = true) {
      const pts = [];
      const pas = Math.max(1, Math.floor((i1 - i0) / 400));
      for (let i = i0; i <= i1; i += pas) pts.push([P.lat[i], P.lon[i]]);
      pts.push([P.lat[i1], P.lon[i1]]);
      carte.fitBounds(L.latLngBounds(pts), { padding: [28, 28], maxZoom: 16, animate: anime });
    },

    surligner(i0, i1) {
      if (halo) { halo.remove(); halo = null; }
      section.clearLayers();
      const choisie = i0 != null && P;
      // tracé complet : couleurs d'effort retirées et opacité réduite hors section, rendues sans section
      for (const m of morceauxTrace) {
        if (m.fond) m.ligne.setStyle(choisie ? { color: GRIS_FOND, opacity: 0.35, weight: 6.5 } : { color: "#14150F", opacity: 0.9, weight: 7.5 });
        else m.ligne.setStyle(choisie ? { color: GRIS_HORS, opacity: 0.55 } : { color: m.couleur, opacity: 1 });
      }
      for (const m of marqueursTrace) m.setOpacity(choisie ? 0.45 : 1);
      el.classList.toggle("avec-section", Boolean(choisie));
      if (!choisie) return;
      const pts = [];
      for (let i = i0; i <= i1; i++) pts.push([P.lat[i], P.lon[i]]);
      halo = L.polyline(pts, { renderer: renduHalo, pane: "halo", color: "#14150F", weight: 14, opacity: 0.22, lineCap: "round", lineJoin: "round", interactive: false }).addTo(carte);
      // la section, avec ses couleurs d'origine, au premier plan
      L.polyline(pts, { renderer: renduSection, pane: "section", color: "#14150F", weight: 7.5, opacity: 0.9, lineCap: "round", lineJoin: "round", interactive: false }).addTo(section);
      let debut = i0;
      for (let i = i0 + 1; i <= i1 + 1; i++) {
        if (i === i1 + 1 || classesTrace[i] !== classesTrace[debut]) {
          const seg = [];
          for (let k = debut; k <= Math.min(i, i1); k++) seg.push([P.lat[k], P.lon[k]]);
          const c = classesTrace[debut];
          if (seg.length > 1) L.polyline(seg, { renderer: renduSection, pane: "section", color: c >= 0 ? couleursTrace[c] : "#868E96", weight: 4.5, opacity: 1, lineCap: "round", lineJoin: "round", interactive: false }).addTo(section);
          debut = i;
        }
      }
      const kmA = P.km[i0].toFixed(1), kmB = P.km[i1].toFixed(1);
      L.marker([P.lat[i0], P.lon[i0]], { icon: icone("repere repere-section", "A"), keyboard: false, zIndexOffset: 800, title: `Section start, km ${kmA}` }).bindPopup(`Section start, km ${kmA}`).addTo(section);
      L.marker([P.lat[i1], P.lon[i1]], { icon: icone("repere repere-section", "B"), keyboard: false, zIndexOffset: 800, title: `Section end, km ${kmB}` }).bindPopup(`Section end, km ${kmB}`).addTo(section);
    },

    placerCurseur(i) {
      if (!curseur) return;
      if (i == null) { curseur.remove(); return; }
      curseur.setLatLng([P.lat[i], P.lon[i]]);
      if (!carte.hasLayer(curseur)) curseur.addTo(carte);
      curseur.bringToFront();
    },

    passages(liste, fabriquerPopup) {
      for (const m of marqueursPassages) m.remove();
      marqueursPassages = liste.map((p) => {
        const m = L.marker([p.lat, p.lon], { icon: icone("repere repere-dur", String(p.rang)), keyboard: false, zIndexOffset: 500 }).addTo(carte);
        m.bindPopup(fabriquerPopup(p), { closeButton: true, maxWidth: 260 });
        m._passage = p;
        return m;
      });
    },

    ouvrirPassage(rang) {
      const m = marqueursPassages.find((x) => x._passage.rang === rang);
      if (m) m.openPopup();
    },

    // point de la course rejouée ; suivre : recentre quand le point approche du bord

    redimensionner() { carte.invalidateSize(); },
  };
}
