// Pages d'accueil et connecteurs : nom et adresse du serveur MCP lus dans marque.js (généré depuis site/marque.json),
// boutons « Copier ». Aucune dépendance, aucune donnée envoyée.
import { NOM_SITE, PROJET, SITE_URL } from "./marque.js";
import { initCompte } from "./compte.js";

const URL_MCP = `https://${SITE_URL}/mcp`;

document.querySelectorAll("[data-nom]").forEach((e) => { e.textContent = NOM_SITE; });
document.querySelectorAll("[data-projet]").forEach((e) => { e.textContent = PROJET; });
document.querySelectorAll("[data-url-mcp]").forEach((e) => { e.textContent = URL_MCP; });
if (!document.title.includes(NOM_SITE)) document.title = `${document.title} | ${NOM_SITE}`;

async function copier(texte) {
  try {
    await navigator.clipboard.writeText(texte);
    return true;
  } catch {
    // repli : sélection + execCommand (navigateurs sans presse-papiers asynchrone)
    const t = document.createElement("textarea");
    t.value = texte; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    t.remove();
    return ok;
  }
}

document.querySelectorAll("[data-copier]").forEach((b) => {
  const libelle = b.textContent;
  b.addEventListener("click", async () => {
    const cible = document.querySelector(b.dataset.copier);
    if (!cible) return;
    const ok = await copier(cible.textContent.trim());
    b.textContent = ok ? "Copied" : "Select and copy";
    setTimeout(() => { b.textContent = libelle; }, 1800);
  });
});

// Connecteurs : /connecteurs.html#coros (ou #strava, #fichier, #ia) ouvre directement le bon choix.
function ouvrirAncre() {
  const id = decodeURIComponent(location.hash.slice(1));
  const d = id && document.getElementById(id);
  if (d && d.tagName === "DETAILS") {
    d.open = true;
    d.scrollIntoView({ block: "start" });
  }
}
window.addEventListener("hashchange", ouvrirAncre);
ouvrirAncre();

// Accounts: "My runs" link and account blocks, only when the account status route says they are on.
initCompte();
