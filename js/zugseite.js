// Karte «Züge» ohne Oberfläche: Auswahl, Farben, Texte und Laden. Gemeinsam für die Website (js/trainlayer.js) und die native App (android/app/kern/karte.js).
import { hm } from "./lib/format.js";
import { lateLevel, lateText, onTheWay, summary } from "./lib/trains.js";
import { inBox } from "./lib/ausland.js";
import { abroadSource } from "./auslandzuege.js";
import { loadTrains, loadDelays } from "./trains.js";

export const COL = { "": "#6b7280", ok: "#15803d", mid: "#d97706", bad: "#b91c1c" };
export const KINDS = [["", "Alle"], ["fern", "Fernverkehr"], ["regio", "Regional"], ["late", "Verspätet"]];
export const shows = (k, x) => !k || (k === "late" ? x.late !== null && x.late >= 180 : (k === "fern") === x.r.T.far);
export const trainName = (x) => x.r.T.line || x.r.T.cat;
/** Punkt auf der Karte bei Zoomstufe z */
export const dotStyle = (x, z) => ({ radius: (z >= 11 ? 8 : z >= 9 ? 6 : 4) + (x.r.T.far ? 1 : 0), fillColor: COL[lateLevel(x.late)] });
/** Infokarte: { name, nr, way, lv, late, op, rows: [{ k, t, late }] } */
export function trainInfo(net, x) {
  if (x.leg) { // Ausland: nur der Abschnitt bis zum nächsten Halt ist bekannt
    const { T } = x.r, { sa, to, tz } = x.leg, m = Math.floor((x.late || 0) / 60);
    return { name: trainName(x), nr: T.nr ? `Zug ${T.nr}` : "", way: `Nächster Halt ${to}`, lv: lateLevel(x.late), late: x.late === null ? "nur nach Fahrplan" : lateText(x.late), op: "Quelle: Transitous", rows: [{ k: "An", t: hm(sa, tz), late: m ? `+${m}′` : "" }] };
  }
  const { T, t0, late } = x.r, i = x.next, last = T.st.length - 1, name = (k) => net.stops[T.st[k]][0];
  const row = (k, label) => ({ k: label, t: `${name(k)} an ${hm(t0 + T.arr[k] * 6e4, "Europe/Zurich")}${k < last ? `, ab ${hm(t0 + T.dep[k] * 6e4, "Europe/Zurich")}` : ""}`, late: late && late[k] >= 60 ? `+${Math.floor(late[k] / 60)}′` : "" });
  return { name: trainName(x), nr: T.nr ? `Zug ${T.nr}` : "", way: `${name(0)} → ${T.dest || name(last)}`, lv: lateLevel(x.late), late: lateText(x.late), op: T.op, rows: [...(i < last ? [row(i, "Nächster Halt")] : []), row(last, "Ziel")] };
}
export const trainText = (all, shown, kind, live) => (kind ? `${shown} von ${summary(all)}` : summary(all)) + (live ? "" : " · nur Fahrplan, ohne Echtzeit");
/** Alles für die Karte mit Ausschnitt box [Süd, West, Nord, Ost] bei Zoomstufe z: { list: Züge zum Zeichnen, text: Zeile über der Karte, hint: Hinweis auf der Karte, names: Namen anschreiben } */
export function trainsNow(src, { z, box }, kind, now = Date.now()) {
  const ab = src.abroad; ab.view({ z, box });
  const swiss = onTheWay(src.net(), now), all = swiss.concat(ab.list(now, swiss)), list = all.filter((x) => shows(kind, x)), here = (L) => L.filter((x) => inBox(x.p, box)).length, n = here(all), on = ab.on(), k = here(list);
  return { list, hint: ab.hint(n), names: z >= 11 || (on && z >= 10 && k <= 40),
    text: on ? (kind ? `${k} von ${n} ${n === 1 ? "Zug" : "Zügen"} in diesem Ausschnitt` : `${n} ${n === 1 ? "Zug" : "Züge"} in diesem Ausschnitt`) : trainText(swiss, swiss.filter((x) => shows(kind, x)).length, kind, src.live()) };
}
/** Fahrplan und jede Minute die Verspätungen holen. draw: neu zeichnen, fail(Text). → { net(), live(), abroad, stop() } */
export function trainSource(draw, fail) {
  let net = null, live = false, dead = false; const abroad = abroadSource(() => { if (net && !dead) draw(); });
  const pull = async () => { if (dead || document.hidden || !net) return; const ok = await loadDelays(); if (!dead) { live = ok; draw(); } };
  loadTrains().then((n) => { if (dead) return; net = n; draw(); pull(); }, () => { if (!dead) fail("Die Züge konnten nicht geladen werden. Bitte später nochmals versuchen."); });
  const iv = setInterval(pull, 6e4); document.addEventListener("visibilitychange", pull);
  return { net: () => net, live: () => live, abroad, stop() { dead = true; abroad.stop(); clearInterval(iv); document.removeEventListener("visibilitychange", pull); } };
}
