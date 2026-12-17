// "My runs" page: the history of this browser merged with the account (compte.js), and "Delete my account and data".
// Accounts off: the page only says so, nothing is read or written.
import { etatCompte, synchroniser, historique, supprimerCompte } from "./compte.js";
import { nb, dateLongue, echapper } from "./format.js";

const $ = (id) => document.getElementById(id);
const page = $("app");

function montrer(etat) {
  page.dataset.etat = etat;
  document.querySelectorAll("[data-pour]").forEach((x) => { x.hidden = !x.dataset.pour.split(" ").includes(etat); });
}

function jour(iso) {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return dateLongue(iso);
  const d = new Date(t);
  return dateLongue(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`);
}

const SOURCES = { strava: "Strava", file: "File" };

function rendreListe() {
  const runs = historique().filter((r) => r.index != null)
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || (b.calcule_le || 0) - (a.calcule_le || 0));
  const ol = $("mr-runs");
  ol.replaceChildren();
  $("mr-vide").hidden = runs.length > 0;
  for (const r of runs) {
    const li = document.createElement("li");
    li.className = "mr-run";
    const version = r.version ? `Model ${r.version}` : r.source === "strava" ? "Read from your Strava description" : "";
    li.innerHTML = `
      <div class="mr-run-tete">
        <span class="mr-date">${echapper(jour(r.date))}</span>
        <span class="mr-source">${echapper(SOURCES[r.source] || "")}</span>
      </div>
      <p class="mr-nom">${echapper(r.nom || "Run")}</p>
      <dl class="mr-chiffres">
        <div class="mr-index"><dt>IndexTrail</dt><dd>${nb(r.index)}</dd></div>
        <div><dt>Demand</dt><dd>${r.demand != null ? nb(r.demand) + "%" : "n/a"}</dd></div>
        <div><dt>Distance</dt><dd>${r.km != null ? nb(Number(r.km), 1) + " km" : "n/a"}</dd></div>
        <div><dt>Gain</dt><dd>${r.dplus != null ? nb(Number(r.dplus)) + " m" : "n/a"}</dd></div>
      </dl>
      <p class="mr-version">${echapper(version)}</p>`;
    ol.appendChild(li);
  }
}

const LIBELLES = {
  account: "Your account (Strava athlete number, creation date, settings).",
  cached_strava_runs: "Your Strava results kept for 7 days.",
  saved_results: "Your saved results from files.",
  strava_access: "Your Strava access key.",
  description_backups: "The copies of your Strava descriptions.",
  stats_card: "Your name and athlete number in our statistics.",
  athlete_number_in_counters: "Your athlete number in our counters. The counts stay, with no number.",
};
const STRAVA = {
  revoked: "Strava access is revoked.",
  already_revoked: "You had already revoked access on Strava.",
  failed: "Strava did not answer, but your access key is erased on our side. You can also remove access in Strava, Settings, My Apps.",
  not_connected: "",
  kept_preprod: "Test server: your Strava connection is kept.",
};

function rendreFait(r) {
  const ul = $("mr-efface");
  ul.replaceChildren();
  for (const k of r.efface) {
    if (!LIBELLES[k]) continue;
    const li = document.createElement("li");
    li.textContent = LIBELLES[k];
    ul.appendChild(li);
  }
  const li = document.createElement("li");
  li.textContent = "The history in this browser.";
  ul.appendChild(li);
  $("mr-strava").textContent = STRAVA[r.strava] || "";
  $("mr-strava").hidden = !STRAVA[r.strava];
  montrer("supprime");
  document.querySelector(".nav-compte")?.remove();
  window.scrollTo(0, 0);
  $("t-fait").parentElement.focus({ preventScroll: true });
}

function initEffacer() {
  const conf = $("mr-confirmer"), err = $("mr-erreur"), b = $("mr-supprimer");
  b.addEventListener("click", () => { conf.hidden = false; b.hidden = true; $("mr-oui").focus(); });
  $("mr-non").addEventListener("click", () => { conf.hidden = true; b.hidden = false; b.focus(); });
  $("mr-oui").addEventListener("click", async () => {
    const oui = $("mr-oui");
    oui.disabled = true;
    oui.setAttribute("aria-busy", "true");
    err.hidden = true;
    const r = await supprimerCompte();
    oui.disabled = false;
    oui.removeAttribute("aria-busy");
    if (r.ok) { rendreFait(r); return; }
    err.textContent = r.message;
    err.hidden = false;
  });
}

async function init() {
  montrer("charge");
  const e = await etatCompte();
  if (!e.actif) { montrer("inactif"); return; }
  if (!e.connecte) { rendreListe(); montrer("anonyme"); return; }
  await synchroniser();
  rendreListe();
  montrer("connecte");
  initEffacer();
}

init();
