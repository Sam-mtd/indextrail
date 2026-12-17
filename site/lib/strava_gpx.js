// Flux Strava (latlng, altitude, time) -> GPX lu par le navigateur comme un fichier déposé. Partagé par
// functions/strava/own (appli du coureur) et functions/strava/shared (appli partagée IndexTrail, Beta).
const xml = (t) => String(t).replace(/[<>&"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" }[c]));
export const hms = (s) => `${Math.floor(s / 3600)}:${String(Math.floor((s % 3600) / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
export const SPORTS_COURSE = /Run|Hike|Walk/i;

export function gpx(nom, debut, f) {
  const ll = (f.latlng && f.latlng.data) || [], alt = (f.altitude && f.altitude.data) || [], t = (f.time && f.time.data) || [];
  const pts = [];
  for (let i = 0; i < ll.length; i++) {
    const [la, lo] = ll[i];
    const ele = alt[i] != null ? `<ele>${alt[i]}</ele>` : "";
    const quand = t[i] != null ? `<time>${new Date((debut + t[i]) * 1000).toISOString().replace(".000", "")}</time>` : "";
    pts.push(`<trkpt lat="${la}" lon="${lo}">${ele}${quand}</trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="IndexTrail (Strava)" xmlns="http://www.topografix.com/GPX/1/1">` +
    `<trk><name>${xml(nom)}</name><trkseg>${pts.join("")}</trkseg></trk></gpx>`;
}
