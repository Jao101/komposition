// Karte «Züge» ohne Oberfläche: Auswahl, Farben, Texte und Laden. Gemeinsam für die Website (js/trainlayer.js) und die native App (android/beta/kern/karte.js).
import { hm } from "./lib/format.js";
import { lateLevel, lateText, summary } from "./lib/trains.js";
import { loadTrains, loadDelays } from "./trains.js";

export const COL = { "": "#6b7280", ok: "#15803d", mid: "#d97706", bad: "#b91c1c" };
export const KINDS = [["", "Alle"], ["fern", "Fernverkehr"], ["regio", "Regional"], ["late", "Verspätet"]];
export const shows = (k, x) => !k || (k === "late" ? x.late !== null && x.late >= 180 : (k === "fern") === x.r.T.far);
export const trainName = (x) => x.r.T.line || x.r.T.cat;
/** Punkt auf der Karte bei Zoomstufe z */
export const dotStyle = (x, z) => ({ radius: (z >= 11 ? 8 : z >= 9 ? 6 : 4) + (x.r.T.far ? 1 : 0), fillColor: COL[lateLevel(x.late)] });
/** Infokarte: { name, nr, way, lv, late, op, rows: [{ k, t, late }] } */
export function trainInfo(net, x) {
  const { T, t0, late } = x.r, i = x.next, last = T.st.length - 1, name = (k) => net.stops[T.st[k]][0];
  const row = (k, label) => ({ k: label, t: `${name(k)} an ${hm(t0 + T.arr[k] * 6e4, "Europe/Zurich")}${k < last ? `, ab ${hm(t0 + T.dep[k] * 6e4, "Europe/Zurich")}` : ""}`, late: late && late[k] >= 60 ? `+${Math.floor(late[k] / 60)}′` : "" });
  return { name: trainName(x), nr: T.nr ? `Zug ${T.nr}` : "", way: `${name(0)} → ${T.dest || name(last)}`, lv: lateLevel(x.late), late: lateText(x.late), op: T.op, rows: [...(i < last ? [row(i, "Nächster Halt")] : []), row(last, "Ziel")] };
}
export const trainText = (all, shown, kind, live) => (kind ? `${shown} von ${summary(all)}` : summary(all)) + (live ? "" : " · nur Fahrplan, ohne Echtzeit");
/** Fahrplan und jede Minute die Verspätungen holen. draw: neu zeichnen, fail(Text). → { net(), live(), stop() } */
export function trainSource(draw, fail) {
  let net = null, live = false, dead = false;
  const pull = async () => { if (dead || document.hidden || !net) return; const ok = await loadDelays(); if (!dead) { live = ok; draw(); } };
  loadTrains().then((n) => { if (dead) return; net = n; draw(); pull(); }, () => { if (!dead) fail("Die Züge konnten nicht geladen werden. Bitte später nochmals versuchen."); });
  const iv = setInterval(pull, 6e4); document.addEventListener("visibilitychange", pull);
  return { net: () => net, live: () => live, stop() { dead = true; clearInterval(iv); document.removeEventListener("visibilitychange", pull); } };
}
