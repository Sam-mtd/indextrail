// Formats à la française : virgule décimale, espace fine insécable pour les milliers.

const fmt = {};
function formateur(dec) {
  if (!fmt[dec]) fmt[dec] = new Intl.NumberFormat("en-GB", { minimumFractionDigits: dec, maximumFractionDigits: dec, useGrouping: true });
  return fmt[dec];
}

const FINE = "\u202f";

export function nb(x, dec = 0) {
  if (x == null || !isFinite(x)) return "";
  let s = formateur(dec).format(Math.abs(x) < Math.pow(10, -dec) / 2 ? 0 : x);
  s = s.replace(/[\u00a0\u202f\u2009 ]/g, FINE).replace(/\u2212/g, "-");
  return s;
}

export function signe(x, dec = 0) {
  if (x == null || !isFinite(x)) return "";
  const arrondi = Math.round(Math.abs(x) * Math.pow(10, dec)) / Math.pow(10, dec);
  if (arrondi === 0) return nb(0, dec);
  return (x > 0 ? "+" : "-") + nb(arrondi, dec);
}

export function duree(s) {
  if (s == null || !isFinite(s)) return "";
  s = Math.round(s);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, "0")} min`;
  return `${m} min ${String(sec).padStart(2, "0")} s`;
}

export function dateLongue(iso) {
  // iso "AAAA-MM-JJ" ou "AAAA-MM-JJTHH:MM"
  const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(iso || "");
  if (!m) return "";
  const mois = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const j = parseInt(m[3], 10);
  return `${j} ${mois[parseInt(m[2], 10) - 1]} ${m[1]}`;
}

export function echapper(t) {
  return String(t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// Durée compacte pour les tableaux : 1 h 05 ou 12'30
export function chrono(s) {
  if (s == null || !isFinite(s)) return "";
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, "0")}`;
  return `${m}'${String(sec).padStart(2, "0")}`;
}
