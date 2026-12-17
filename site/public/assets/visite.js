// Mesure d'audience anonyme, sur ce site seulement : une page vue = un envoi à /api/v. Rien d'un autre service.
// Identifiant aléatoire jalon_nav (le même que celui des calculs), renouvelé au bout de 13 mois. « Don't count me »
// sur /privacy pose jalon_compter = non : plus rien n'est envoyé. jalon_interne = 1 : navigateur de l'équipe.
// Lien d'une description Strava (/s/<code> -> /?src=strava&a=<code>) : la marque part avec la page vue, puis elle est
// retirée de l'adresse affichée (rien d'autre ne change).
(function () {
  function stock(k, v) { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (_) { return null; } return null; }

  // bouton d'opposition (/privacy) : relié avant tout envoi, même si le navigateur n'est déjà plus compté
  function bouton() {
    var b = document.getElementById("ne-pas-compter"), e = document.getElementById("ne-pas-compter-etat");
    if (!b) return;
    function montrer() {
      var non = stock("jalon_compter") === "non";
      b.textContent = non ? "Count me again" : "Don't count me";
      if (e) e.textContent = non ? "This browser is not counted." : "This browser is counted.";
    }
    b.addEventListener("click", function () {
      if (stock("jalon_compter") === "non") { stock("jalon_compter", null); }
      else { stock("jalon_compter", "non"); stock("jalon_nav", null); stock("jalon_nav_t", null); }
      montrer();
    });
    montrer();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bouton); else bouton();

  // la marque du lien Strava n'est jamais laissée dans l'adresse (même si ce navigateur n'est pas compté)
  function sansMarque() {
    try {
      var u = new URL(location.href);
      if (!u.searchParams.has("src") && !u.searchParams.has("a")) return;
      u.searchParams.delete("src"); u.searchParams.delete("a");
      history.replaceState(history.state, "", u.pathname + (u.searchParams.toString() ? "?" + u.searchParams.toString() : "") + u.hash);
    } catch (_) { /* rien */ }
  }

  try {
    if (stock("jalon_compter") === "non" || navigator.webdriver) { sansMarque(); return; }
    var maint = Date.now();
    var n = stock("jalon_nav");
    var t = Number(stock("jalon_nav_t") || 0);
    if (!n || n.length !== 12 || (t && maint - t > 395 * 864e5)) {
      var a = "abcdefghijklmnopqrstuvwxyz0123456789", c = new Uint8Array(12);
      crypto.getRandomValues(c);
      n = Array.prototype.map.call(c, function (x) { return a[x % a.length]; }).join("");
      stock("jalon_nav", n);
      t = 0;
    }
    if (!t) stock("jalon_nav_t", String(maint));
    if (stock("jalon_nav") !== n) { sansMarque(); return; }   // stockage bloqué : rien n'est compté
    var r = "";
    try { var h = document.referrer ? new URL(document.referrer).hostname : ""; if (h && h !== location.hostname) r = h; } catch (_) { /* rien */ }
    var q = "", s = "", ac = "";
    try {
      var u = new URLSearchParams(location.search);
      q = (u.get("ref") || "").slice(0, 32);
      s = (u.get("src") || "").slice(0, 10);
      ac = (u.get("a") || "").slice(0, 8);
    } catch (_) { /* rien */ }
    var d = JSON.stringify({ nav: n, p: location.pathname, r: r, q: q, s: s, a: ac, i: stock("jalon_interne") === "1" ? 1 : 0 });
    sansMarque();
    if (navigator.sendBeacon && navigator.sendBeacon("/api/v", new Blob([d], { type: "application/json" }))) return;
    fetch("/api/v", { method: "POST", body: d, keepalive: true, headers: { "content-type": "application/json" } }).catch(function () {});
  } catch (_) { /* rien n'est compté */ }
})();
