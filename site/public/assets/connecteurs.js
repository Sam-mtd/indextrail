// Page Connectors : connexion seulement (état, Connect, Disconnect). La liste des sorties est sur /analyze.
import { initMenu } from "./menu.js";
import { initSources } from "./sources.js";
import { initStrava } from "./strava.js";
initMenu();
initStrava();
initSources(null);
const via = new URLSearchParams(location.search).get("via");
const cible = via && document.getElementById("via-" + via);
if (cible) {
  cible.classList.add("vise");
  cible.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}
