// Pincement trackpad : sans ce garde, il zoome toute la page (zoom navigateur) ou une carte, où que soit le pointeur.
// Chrome, Edge, Firefox : le pincement arrive en wheel avec ctrlKey (Ctrl + molette aussi), bloqué partout.
// Safari macOS : gesturestart/change/end, bloqués seulement sans écran tactile ; téléphones et tablettes gardent le
// pincement (accessibilité). Le zoom clavier (Ctrl ou Cmd + et -) et la balise viewport ne sont pas touchés.
(function () {
  document.addEventListener("wheel", function (e) { if (e.ctrlKey) e.preventDefault(); }, { passive: false });
  if (navigator.maxTouchPoints === 0) {
    ["gesturestart", "gesturechange", "gestureend"].forEach(function (t) {
      document.addEventListener(t, function (e) { e.preventDefault(); }, { passive: false });
    });
  }
})();
