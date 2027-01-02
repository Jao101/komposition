// Züge im Ausland laden (Karte «Züge»): nur für den gezeigten Ausschnitt, nur wenn er nahe genug ist, und erst neu, wenn er verlassen wird oder veraltet ist.
// Transitous wird von Freiwilligen betrieben: nie mehr als eine Abfrage zugleich, nach einem Fehler eine Minute Pause.
import { tripsIn } from "./api.js";
import { segments, abroadNow, look, grow, within } from "./lib/ausland.js";

const SPAN = 120e3, OLD = 100e3, HEAVY = 15e5, WAIT = 500, PAUSE = 6e4;

/** draw: neu zeichnen. → { view({ z, box }), list(now, swiss), hint(n), on(), stop() } */
export function abroadSource(draw) {
  let v = null, see = { any: false, mid: false, near: false }, have = null, busy = false, dead = false, timer = 0, bad = null; // have: { box, at, old: so lange gilt es, runs }, bad: { box, at, full }
  const want = () => see.any && see.near;
  const failed = () => bad && (bad.full ? within(bad.box, grow(v.box, .3)) : Date.now() - bad.at < PAUSE); // zu voll: erst wieder, wenn näher herangezoomt
  const due = () => want() && !failed() && !(have && within(v.box, have.box) && Date.now() - have.at < have.old);
  function kick() { if (!timer && !busy && !dead && due()) timer = setTimeout(load, WAIT); }
  async function load() {
    timer = 0; if (dead || busy || document.hidden || !due()) return;
    busy = true; const box = grow(v.box, .2), z = v.z, now = Date.now();
    try { const k = have?.old > OLD ? 2.5 : 1, list = await tripsIn(box, z, now, now + SPAN * k), big = (list || []).reduce((n, x) => n + (x.polyline?.length || 0), 0) > HEAVY; // grosse Antwort (Wien: 7 MB): länger behalten
      have = { box, at: now, old: big && k > 1 ? OLD * 2.5 : big ? OLD + 1 : OLD, runs: segments(list, have?.runs) }; bad = null; }
    catch (e) { bad = { box: v.box, at: Date.now(), full: /HTTP 422/.test(e?.message) }; }
    busy = false; if (!dead) { draw(); kick(); }
  }
  return {
    view(o) { v = o; see = look(o); kick(); },
    list: (now, swiss) => (want() && have ? abroadNow(have.runs, now, swiss) : []),
    /** Kartenmitte im Ausland und Daten da: Die Zeile über der Karte zählt den Ausschnitt statt die ganze Schweiz */
    on: () => want() && see.mid && !!have && within(v.box, have.box),
    /** Hinweis auf der Karte, n: Züge im Ausschnitt */
    hint(n) {
      if (!see.any || !see.mid) return "";
      if (!see.near) return "Ausland: näher heranzoomen";
      if (failed()) return bad.full ? "Ausland: noch näher heranzoomen" : "Züge im Ausland gerade nicht erreichbar";
      if (!have || !within(v.box, have.box)) return "Züge werden geladen …";
      return n ? "" : "Hier sind gerade keine Züge bekannt";
    },
    stop() { dead = true; clearTimeout(timer); },
  };
}
