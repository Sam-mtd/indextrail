// Mouvement du site (refonte du 02/12) : petit module sans dépendance, chargé dans <head> (script classique,
// avant le premier rendu) pour poser html.js. Règles : transform et opacity seulement (sauf le tracé SVG,
// stroke-dashoffset), ease-out, jamais de boucle, jamais d'animation sur une action au clavier, rien sous
// prefers-reduced-motion. Sans JS ou en mouvement réduit, tout est visible tout de suite.
(function () {
  "use strict";
  const racine = document.documentElement;
  racine.classList.add("js");

  const reduit = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: true };
  const permis = () => !reduit.matches;
  const SORTIE = "cubic-bezier(.22, 1, .36, 1)";
  const sortieCubique = (t) => 1 - Math.pow(1 - t, 3);
  const vueNative = !!(window.CSS && CSS.supports && CSS.supports("(animation-timeline: view()) and (animation-range: entry)"));

  // ---------- compteur : 0 -> valeur finale, chiffres tabulaires, valeur finale lue par les lecteurs d'écran ----------
  function compter(el, opts) {
    if (!el) return;
    const o = opts || {};
    const texte = (el.textContent || "").trim();
    el.classList.add("compte");
    if (!permis() || !/^\d[\d,]*$/.test(texte)) return;
    const final = parseInt(texte.replace(/,/g, ""), 10);
    if (!isFinite(final) || final <= 0) return;
    const virgule = texte.indexOf(",") >= 0;
    const ecrire = (n) => { el.textContent = virgule ? n.toLocaleString("en") : String(n); };
    const lu = document.createElement("span");
    lu.className = "vh";
    lu.textContent = texte;
    el.setAttribute("aria-hidden", "true");
    el.after(lu);
    el.style.minWidth = texte.length + "ch";
    el.dataset.final = texte;
    const jeton = (el._compteur = {});
    const duree = o.duree || 900;
    const debut = performance.now() + (o.delai || 0);
    ecrire(0);
    const fin = () => {
      el.removeAttribute("aria-hidden");
      el.style.minWidth = "";
      delete el.dataset.final;
      lu.remove();
    };
    function pas(t) {
      if (el._compteur !== jeton) { fin(); return; }
      const p = Math.min(1, Math.max(0, (t - debut) / duree));
      if (p < 1) { ecrire(Math.round(final * sortieCubique(p))); requestAnimationFrame(pas); }
      else { el.textContent = texte; el._compteur = null; fin(); }
    }
    requestAnimationFrame(pas);
  }
  // arrête un compteur en cours (valeur remplacée par la page)
  function arreter(el) { if (el && el._compteur) { el._compteur = null; } }

  // ---------- échelle k : le pin glisse depuis le côté « plus dur » (translate, la position reste en left) ----------
  function glisser(noeuds, opts) {
    if (!permis()) return;
    const o = opts || {};
    noeuds.forEach((n) => {
      if (!n || !n.offsetParent || !n.animate) return;
      const largeur = n.parentElement.clientWidth;
      const x = parseFloat(getComputedStyle(n).left);
      if (!isFinite(x) || !largeur) return;
      const dx = largeur * 0.04 - x;
      n.animate([{ translate: dx + "px 0" }, { translate: "0 0" }],
        { duration: o.duree || 900, delay: o.delai || 120, easing: SORTIE, fill: "backwards" });
    });
  }
  // déplacement d'un pin déjà posé (simulateur) : FLIP en translate, 250 ms
  function deplacer(n, gauche) {
    const visible = n.offsetParent && n.style.left;
    const avant = visible ? parseFloat(getComputedStyle(n).left) : NaN;
    n.style.left = gauche;
    if (!permis() || !isFinite(avant) || !n.animate) return;
    const apres = parseFloat(getComputedStyle(n).left);
    const d = avant - apres;
    if (!isFinite(d) || Math.abs(d) < 0.5) return;
    n.animate([{ translate: d + "px 0" }, { translate: "0 0" }], { duration: 250, easing: "ease-out" });
  }

  // ---------- tracé SVG qui se dessine (stroke-dashoffset sur un chemin de longueur 1) ----------
  function tracer(chemins, opts) {
    if (!permis()) return;
    const o = opts || {};
    chemins.forEach((p) => {
      if (!p || !p.animate) return;
      p.setAttribute("pathLength", "1");
      p.style.strokeDasharray = "1";
      const a = p.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }],
        { duration: o.duree || 1200, delay: o.delai || 0, easing: "cubic-bezier(.45, .05, .25, 1)", fill: "backwards" });
      const fin = () => { p.style.strokeDasharray = ""; p.removeAttribute("pathLength"); };
      a.finished.then(fin, fin);
    });
  }
  // un élément qui apparaît en fondu (marqueur de départ, par exemple)
  function apparaitre(el, opts) {
    if (!permis() || !el || !el.animate) return;
    const o = opts || {};
    el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: o.duree || 300, delay: o.delai || 0, easing: "ease-out", fill: "backwards" });
  }

  // ---------- graphiques de Method : barres et courbes à l'entrée dans l'écran ----------
  let ioGraphes = null;
  function observerGraphe(fig) {
    if (!permis() || !fig || !("IntersectionObserver" in window)) return;
    if (!ioGraphes) {
      ioGraphes = new IntersectionObserver((entrees) => {
        entrees.forEach((e) => {
          if (!e.isIntersecting) return;
          e.target.classList.add("en-vue");
          ioGraphes.unobserve(e.target);
        });
      }, { threshold: 0.35 });
    }
    fig.classList.add("anime");
    ioGraphes.observe(fig);
  }

  // ---------- défilement : repli IntersectionObserver quand la timeline de vue n'existe pas ----------
  function initRevele() {
    if (vueNative || !permis() || !("IntersectionObserver" in window)) return;
    const io = new IntersectionObserver((entrees) => {
      entrees.forEach((e) => {
        if (!e.isIntersecting) return;
        e.target.classList.add("revele-vu");
        e.target.classList.remove("revele-attente");
        io.unobserve(e.target);
      });
    }, { rootMargin: "0px 0px -8% 0px" });
    document.querySelectorAll(".revele").forEach((el) => {
      if (el.getBoundingClientRect().top > window.innerHeight) { el.classList.add("revele-attente"); io.observe(el); }
    });
  }

  // ---------- cascade : index de rang quand sibling-index() n'existe pas ----------
  function initCascade() {
    if (window.CSS && CSS.supports && CSS.supports("animation-delay: calc(sibling-index() * 0.1s)")) return;
    document.querySelectorAll(".cascade").forEach((liste) => {
      Array.prototype.forEach.call(liste.children, (c, i) => c.style.setProperty("--sibling-index", i + 1));
    });
  }

  // ---------- plan des pages longues : section courante surlignée, aria-current ----------
  function initPlan() {
    const plan = document.querySelector("[data-plan]");
    if (!plan) return;
    const liens = Array.prototype.slice.call(plan.querySelectorAll('a[href^="#"]'));
    const paires = liens.map((a) => ({ a, s: document.getElementById(decodeURIComponent(a.hash.slice(1))) })).filter((p) => p.s);
    if (!paires.length) return;
    const entete = document.querySelector(".entete");
    const barre = matchMedia("(max-width: 960px)");
    const liste = plan.querySelector("ol");
    let actif = null, clique = null, verrou = false, minuteur = 0;

    function poser(p) {
      if (actif === p) return;
      actif = p;
      paires.forEach((x) => {
        if (x === p) x.a.setAttribute("aria-current", "true");
        else x.a.removeAttribute("aria-current");
      });
      if (barre.matches && liste && p) {
        const g = p.a.offsetLeft - 16;
        liste.scrollTo({ left: Math.max(0, g), behavior: permis() ? "smooth" : "auto" });
      }
    }
    function haut() {
      let h = entete ? entete.getBoundingClientRect().bottom : 0;
      if (barre.matches) h = Math.max(h, plan.getBoundingClientRect().bottom);
      return h;
    }
    function calculer() {
      if (verrou) return;
      const limite = haut() + 48;
      let courant = paires[0];
      for (const p of paires) if (p.s.getBoundingClientRect().top <= limite) courant = p;
      // en bas de page, les dernières sections ne peuvent plus monter sous l'en-tête :
      // on garde l'entrée cliquée si sa section est visible, sinon la dernière
      const fond = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4;
      if (fond) {
        const r = clique ? clique.s.getBoundingClientRect() : null;
        courant = r && r.top < window.innerHeight && r.bottom > haut() ? clique : paires[paires.length - 1];
      }
      poser(courant);
    }
    let attente = false;
    window.addEventListener("scroll", () => {
      if (attente) return;
      attente = true;
      requestAnimationFrame(() => { attente = false; calculer(); });
    }, { passive: true });
    const liberer = () => { verrou = false; clearTimeout(minuteur); };
    window.addEventListener("scrollend", () => { if (verrou) { verrou = false; clearTimeout(minuteur); } });
    paires.forEach((p) => p.a.addEventListener("click", () => {
      clique = p;
      poser(p);
      verrou = true;
      clearTimeout(minuteur);
      minuteur = setTimeout(liberer, 1200);
    }));
    window.addEventListener("resize", calculer);
    if (location.hash) {
      const p = paires.find((x) => "#" + x.s.id === location.hash);
      if (p) poser(p);
    }
    calculer();
  }

  function demarrer() {
    initCascade();
    document.querySelectorAll("[data-compteur]").forEach((el) => compter(el, { delai: 150 }));
    initRevele();
    initPlan();
  }

  window.mouvement = { permis, compter, arreter, glisser, deplacer, tracer, apparaitre, observerGraphe };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", demarrer);
  else demarrer();
})();
