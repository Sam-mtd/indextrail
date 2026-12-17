// Strava sur /connectors : une seule voie, l'appli partagée IndexTrail, en Beta fermée : le testeur
// saisit son code Beta, le bouton Connect Strava s'ouvre. « Use your own Strava app » retiré le 09/12 (the owner,
// ) : formulaire enlevé, functions/strava/own fermé (copie : *.avant_methode_0912).
const $ = (id) => document.getElementById(id);

function dire(el, texte, erreur = false) {
  if (!el) return;
  el.textContent = texte;
  el.classList.toggle("erreur", erreur);
}

function ouvrir(li, bouton, form, msg, pret) {
  li.classList.remove("inactif");
  form.hidden = true;
  if (pret) {
    bouton.hidden = false;
    dire(msg, "Beta code accepted. Connect your Strava account.");
  } else {
    dire(msg, "Beta code accepted. The shared Strava app opens in a few days, come back here then.");
  }
}

export function initStrava() {
  const li = $("via-strava");
  if (!li) return;
  const bouton = $("src-strava"), form = $("beta-form"), msg = $("beta-msg");
  // /analyze : ligne compacte sans formulaire. « Connect » mène à /strava/connect, qui renvoie vers /connectors
  // (code Beta) quand il manque quelque chose.
  if (!form) return;
  const q = new URLSearchParams(location.search);
  document.querySelectorAll("[data-domaine]").forEach((n) => { n.textContent = location.host; });

  if (q.get("beta") === "requis") dire(msg, "Enter your Beta code first.", true);
  if (q.get("beta") === "bientot") dire(msg, "The shared Strava app is not open yet.", true);

  fetch("/strava/beta", { credentials: "same-origin", cache: "no-store" })
    .then((r) => r.json()).then((d) => {
      if (d.ouvert === false) { dire(msg, d.message || "Strava is not open yet."); return; }
      $("strava-etat").textContent = "Beta";
      // 10 athlètes au plus : un navigateur lié à un athlète déjà connecté ne voit jamais « full ».
      if (d.plein) { form.hidden = true; dire(msg, "The Strava beta is full."); return; }
      if (d.beta) ouvrir(li, bouton, form, msg, d.pret);
    })
    .catch(() => { /* page utilisable sans */ });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const code = $("beta-code").value.trim();
    if (!code) { dire(msg, "Enter your Beta code.", true); return; }
    const b = form.querySelector("button");
    b.disabled = true;
    try {
      const r = await fetch("/strava/beta", { method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) });
      const d = await r.json().catch(() => ({}));
      if (d.ok) ouvrir(li, bouton, form, msg, d.pret);
      else dire(msg, d.message || "This code is not valid.", true);
    } catch (_) {
      dire(msg, "The server is not answering. Try again in a minute.", true);
    } finally {
      b.disabled = false;
    }
  });
}
