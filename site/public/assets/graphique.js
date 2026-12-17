// Graphique fait main (canvas) : vitesse et vitesse effort en haut, profil d'altitude en bas.
// Survol souris et doigt, bandes de passages durs, sélection d'une plage par glisser ou par deux taps.

const ACCENT = "#E2506B";
const ENCRE = "#14150F";
const GRIS = "#64635B";
const GRILLE = "#E9E7E1";

function joli(max, nbMax = 4) {
  const pas = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000];
  for (const p of pas) if (max / p <= nbMax) return { pas: p, max: Math.ceil(max / p) * p };
  return { pas: 5000, max: Math.ceil(max / 5000) * 5000 };
}

function pasKm(total) {
  for (const p of [0.5, 1, 2, 5, 10, 20, 25, 50]) if (total / p <= 8) return p;
  return 100;
}

export function creerGraphique(el, rappels) {
  const canvas = document.createElement("canvas");
  canvas.className = "graphique-canvas";
  canvas.setAttribute("role", "img");
  canvas.setAttribute("aria-label", "Chart of speed and elevation along the distance");
  el.appendChild(canvas);
  const ctx = canvas.getContext("2d");

  let P = null, serie = null, passages = [], aTemps = false;
  let curseur = null;            // indice de grille
  let selection = null;          // [i0, i1]
  let tentative = null;          // sélection en cours de glisser
  let ancre = null;              // premier tap
  let W = 0, H = 0, dpr = 1;
  const ML = 40, MR = 10, MT = 8, MB = 22;
  let zones = null;

  function mesurer() {
    const r = el.getBoundingClientRect();
    W = Math.max(200, Math.floor(r.width));
    H = Math.max(160, Math.floor(r.height));
    dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    canvas.style.width = W + "px";
    canvas.style.height = H + "px";
    const hauteur = H - MT - MB;
    if (aTemps) {
      const h1 = Math.round(hauteur * 0.56);
      zones = { haut: { y0: MT, y1: MT + h1 - 8 }, bas: { y0: MT + h1 + 6, y1: MT + hauteur } };
    } else {
      zones = { haut: null, bas: { y0: MT, y1: MT + hauteur } };
    }
  }

  const xDe = (km) => ML + (km / P.kmTotal) * (W - ML - MR);
  const kmDe = (x) => ((x - ML) / (W - ML - MR)) * P.kmTotal;
  function indiceDe(x) {
    const km = Math.min(P.kmTotal, Math.max(0, kmDe(x)));
    let lo = 0, hi = P.n - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (P.km[m] < km) lo = m + 1; else hi = m; }
    return lo;
  }

  function dessiner() {
    if (!P) return;
    const f = getComputedStyle(el).fontFamily || "system-ui, sans-serif";
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.font = `11px ${f}`;
    ctx.textBaseline = "middle";
    const haut = zones.haut, bas = zones.bas;

    // échelles
    let vmax = { pas: 5, max: 10 };
    if (aTemps) {
      const vals = [];
      for (let i = 0; i < P.n; i += 3) { if (isFinite(serie.ve[i])) vals.push(serie.ve[i]); if (isFinite(serie.v[i])) vals.push(serie.v[i]); }
      vals.sort((a, b) => a - b);
      const p98 = vals.length ? vals[Math.min(vals.length - 1, Math.floor(vals.length * 0.98))] : 10;
      vmax = joli(Math.max(4, p98 * 1.05), 4);
    }
    let zmin = Infinity, zmax = -Infinity;
    for (let i = 0; i < P.n; i++) { if (P.z[i] < zmin) zmin = P.z[i]; if (P.z[i] > zmax) zmax = P.z[i]; }
    if (zmax - zmin < 40) { const c = (zmax + zmin) / 2; zmin = c - 20; zmax = c + 20; }
    const marge = (zmax - zmin) * 0.08;
    zmin = Math.floor((zmin - marge) / 10) * 10;
    zmax = Math.ceil((zmax + marge) / 10) * 10;
    const yV = (v) => haut.y1 - (v / vmax.max) * (haut.y1 - haut.y0);
    const yZ = (z) => bas.y1 - ((z - zmin) / (zmax - zmin)) * (bas.y1 - bas.y0);

    // bandes de passages durs
    for (const p of passages) {
      const x0 = xDe(p.km_debut), x1 = xDe(p.km_fin);
      ctx.fillStyle = "rgba(226,80,107,0.16)";
      const yTop = haut ? haut.y0 : bas.y0;
      ctx.fillRect(x0, yTop, Math.max(2, x1 - x0), bas.y1 - yTop);
    }

    // grilles et axes
    ctx.strokeStyle = GRILLE; ctx.lineWidth = 1; ctx.fillStyle = GRIS; ctx.textAlign = "right";
    if (haut) {
      for (let v = 0; v <= vmax.max + 1e-9; v += vmax.pas) {
        const y = Math.round(yV(v)) + 0.5;
        ctx.beginPath(); ctx.moveTo(ML, y); ctx.lineTo(W - MR, y); ctx.stroke();
        ctx.fillText(String(v), ML - 6, y);
      }
    }
    const pasZ = joli(zmax - zmin, 3).pas;
    for (let z = Math.ceil(zmin / pasZ) * pasZ; z <= zmax; z += pasZ) {
      const y = Math.round(yZ(z)) + 0.5;
      ctx.beginPath(); ctx.moveTo(ML, y); ctx.lineTo(W - MR, y); ctx.stroke();
      ctx.fillText(String(Math.round(z)), ML - 6, y);
    }
    ctx.textAlign = "center";
    const pk = pasKm(P.kmTotal);
    for (let k = 0; k <= P.kmTotal + 1e-9; k += pk) {
      const x = Math.round(xDe(k)) + 0.5;
      ctx.beginPath(); ctx.moveTo(x, bas.y1); ctx.lineTo(x, bas.y1 + 4); ctx.strokeStyle = "#B9B7AE"; ctx.stroke();
      ctx.fillStyle = GRIS;
      ctx.fillText(String(k), Math.min(W - 12, Math.max(ML, x)), bas.y1 + 13);
    }
    ctx.textAlign = "right";
    ctx.fillText("km", W - 2, bas.y1 + 13);

    const pas = Math.max(1, Math.floor(P.n / ((W - ML - MR) * 1.5)));

    // profil
    ctx.beginPath();
    ctx.moveTo(xDe(0), bas.y1);
    for (let i = 0; i < P.n; i += pas) ctx.lineTo(xDe(P.km[i]), yZ(P.z[i]));
    ctx.lineTo(xDe(P.km[P.n - 1]), yZ(P.z[P.n - 1]));
    ctx.lineTo(xDe(P.km[P.n - 1]), bas.y1);
    ctx.closePath();
    ctx.fillStyle = "#E2E0D8"; ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < P.n; i += pas) { const x = xDe(P.km[i]), y = yZ(P.z[i]); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.lineTo(xDe(P.km[P.n - 1]), yZ(P.z[P.n - 1]));
    ctx.strokeStyle = "#3A3A35"; ctx.lineWidth = 1.4; ctx.stroke();

    // vitesses
    if (haut) {
      const trait = (tab, couleur, largeur) => {
        ctx.beginPath(); ctx.strokeStyle = couleur; ctx.lineWidth = largeur; ctx.lineJoin = "round";
        let ouvert = false;
        for (let i = 0; i < P.n; i += pas) {
          const v = tab[i];
          if (!isFinite(v)) { ouvert = false; continue; }
          const x = xDe(P.km[i]), y = yV(Math.min(v, vmax.max));
          if (!ouvert) { ctx.moveTo(x, y); ouvert = true; } else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      trait(serie.v, "#9A9A92", 1.3);
      trait(serie.ve, ACCENT, 2);
    }

    // numéros des passages
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const p of passages) {
      const x = (xDe(p.km_debut) + xDe(p.km_fin)) / 2;
      const y = (haut ? haut.y0 : bas.y0) + 9;
      ctx.fillStyle = ACCENT; ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = `bold 11px ${f}`; ctx.fillText(String(p.rang), x, y + 0.5);
    }
    ctx.font = `11px ${f}`;

    // sélection : comme sur la carte, ce qui est hors section passe sous un voile clair, la section reste nette
    const sel = tentative || selection;
    if (sel) {
      const xa = xDe(P.km[sel[0]]), xb = xDe(P.km[sel[1]]);
      const yTop = haut ? haut.y0 : bas.y0;
      ctx.fillStyle = "rgba(251,250,246,0.72)";
      ctx.fillRect(ML, yTop, Math.max(0, xa - ML), bas.y1 - yTop);
      ctx.fillRect(xb, yTop, Math.max(0, W - MR - xb), bas.y1 - yTop);
      ctx.strokeStyle = ENCRE; ctx.lineWidth = 1.5;
      for (const x of [xa, xb]) { ctx.beginPath(); ctx.moveTo(x, yTop); ctx.lineTo(x, bas.y1); ctx.stroke(); }
    }
    if (ancre != null) {
      const x = xDe(P.km[ancre]);
      ctx.strokeStyle = ENCRE; ctx.lineWidth = 2; ctx.setLineDash([4, 3]);
      ctx.beginPath(); ctx.moveTo(x, haut ? haut.y0 : bas.y0); ctx.lineTo(x, bas.y1); ctx.stroke(); ctx.setLineDash([]);
    }

    // curseur
    if (curseur != null) {
      const x = Math.round(xDe(P.km[curseur])) + 0.5;
      ctx.strokeStyle = ENCRE; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, haut ? haut.y0 : bas.y0); ctx.lineTo(x, bas.y1); ctx.stroke();
      const point = (y, couleur) => { ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fillStyle = "#fff"; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = couleur; ctx.stroke(); };
      point(yZ(P.z[curseur]), ENCRE);
      if (haut && isFinite(serie.ve[curseur])) point(yV(Math.min(serie.ve[curseur], vmax.max)), ACCENT);
    }
  }

  // ----- interactions -----
  let appui = null;
  const posX = (e) => e.clientX - canvas.getBoundingClientRect().left;

  function bouger(i) {
    curseur = i;
    dessiner();
    rappels.survol(i);
  }

  canvas.style.touchAction = "pan-y";
  canvas.addEventListener("pointerdown", (e) => {
    if (!P || (e.pointerType === "mouse" && e.button !== 0)) return;
    const i = indiceDe(posX(e));
    appui = { x: posX(e), y: e.clientY, i, type: e.pointerType, glisse: false };
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignoré */ }
    bouger(i);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!P) return;
    const x = posX(e);
    const i = indiceDe(x);
    if (appui) {
      if (Math.abs(x - appui.x) > (appui.type === "mouse" ? 4 : 10)) appui.glisse = true;
      if (appui.glisse && appui.type === "mouse") {
        tentative = [Math.min(appui.i, i), Math.max(appui.i, i)];
      }
    }
    if (e.pointerType === "mouse" || appui) bouger(i);
  });
  function fin(e, annule) {
    if (!appui) return;
    const a = appui;
    appui = null;
    if (annule) { tentative = null; dessiner(); return; }
    if (a.type === "mouse") {
      if (tentative && tentative[1] - tentative[0] > 5) {
        const s = tentative;
        tentative = null; selection = s; ancre = null; dessiner();
        rappels.selection(s[0], s[1]);
      } else {
        tentative = null;
        if (selection) { selection = null; dessiner(); rappels.selection(null); }
      }
    } else if (!a.glisse) {
      // tap : deux taps = une plage
      if (ancre == null) {
        if (selection) { selection = null; rappels.selection(null); }
        ancre = a.i; dessiner(); rappels.indice("Tap a second point to pick the section.");
      } else if (Math.abs(P.km[a.i] - P.km[ancre]) < 0.2) {
        ancre = null; dessiner(); rappels.indice("");
      } else {
        selection = [Math.min(ancre, a.i), Math.max(ancre, a.i)];
        ancre = null; dessiner(); rappels.indice("");
        rappels.selection(selection[0], selection[1]);
      }
    }
  }
  canvas.addEventListener("pointerup", (e) => fin(e, false));
  canvas.addEventListener("pointercancel", (e) => fin(e, true));
  canvas.addEventListener("pointerleave", (e) => {
    if (e.pointerType === "mouse" && !appui) { curseur = null; dessiner(); rappels.survol(null); }
  });

  new ResizeObserver(() => { if (P) { mesurer(); dessiner(); } }).observe(el);

  return {
    maj(profil, series, liste) {
      const meme = P && profil.n === P.n;
      P = profil; serie = series; passages = liste || []; aTemps = profil.aTemps;
      curseur = null; tentative = null; ancre = null;
      if (!meme) selection = null;
      mesurer(); dessiner();
    },
    majPassages(liste) { passages = liste; dessiner(); },
    curseur(i) { curseur = i; dessiner(); },
    selection(i0, i1) { selection = i0 == null ? null : [i0, i1]; ancre = null; tentative = null; dessiner(); },
  };
}
