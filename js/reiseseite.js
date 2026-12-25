// Reisen ohne Oberfläche: Suche Von → Nach, Preise dazu, Speichern. Gebraucht von js/views/plan.js und von der nativen App.
import { mine } from "./store.js";
import { count } from "./lib/util.js";
import { hm, dateShort, localInput, localDate, zurichDate, duration } from "./lib/format.js";
import { searchStations, connections } from "./api.js";
import { connInfo, planFrom, ms } from "./lib/plans.js";
import { chf } from "./lib/fares.js";
import { myAbos, priceFor } from "./fares.js";
import { savePlan } from "./plans.js";

export const dayText = (t, now = Date.now()) => (zurichDate(t) === zurichDate(now) ? "heute" : zurichDate(t) === zurichDate(now + 864e5) ? "morgen" : dateShort(new Date(t).toISOString()));
export const PRICE_NOTE = "Preise für eine erwachsene Person, ohne Gewähr. Ohne Sparbillette. Quelle: opentransportdata.swiss über transport.opendata.ch.";

/** Eingaben und Treffer; price[k]: undefined = wird geholt, null = unbekannt */
export const q = { from: "", to: "", date: "", time: "", arr: false, res: null, busy: false, err: "", open: -1, price: [] };
export const recent = () => count(mine().flatMap((t) => [t.from_station, t.to_station])).slice(0, 5).map(([n]) => n);

/** Verbindungen suchen. draw(): Seite neu zeichnen. Gibt zurück, was noch fehlt, sonst "" */
export async function searchPlan(draw, onPrice) {
  if (!q.from || !q.to) return "Von und Nach ausfüllen.";
  Object.assign(q, { busy: true, err: "", res: null, open: -1 }); draw();
  try {
    const [a, b] = await Promise.all([q.from, q.to].map(async (n) => (await searchStations(n))[0]));
    if (!a || !b) throw new Error(`«${!a ? q.from : q.to}» nicht gefunden.`);
    q.from = a.name; q.to = b.name;
    const when = q.date || q.time ? `${q.date || localDate(Date.now())}T${q.time || localInput(Date.now()).slice(11, 16)}` : "";
    q.res = (await connections(a.id, b.id, when, q.arr)).filter((c) => planFrom(c));
    if (!q.res.length) q.err = "Keine Verbindung gefunden. Versuch eine andere Zeit.";
    if (q.res.length === 1) q.open = 0;
  } catch (e) { q.err = /nicht gefunden/.test(e.message) ? e.message : "Der Fahrplan-Dienst antwortet gerade nicht. Versuch es nochmals."; q.res = null; }
  q.busy = false; prices(onPrice); draw(); return "";
}
// Preise der Trefferliste holen: höchstens zwei Anfragen gleichzeitig, gleiche Züge nur einmal
let run = 0;
export function prices(onPrice) {
  const R = q.res, me = ++run, abos = myAbos(); q.price = []; if (!R) return;
  let i = 0;
  const next = async () => { while (i < R.length) { const k = i++, p = await priceFor(R[k], abos).catch(() => null); if (me !== run || q.res !== R) return; q.price[k] = p; onPrice(k); } };
  next(); next();
}
export function priceText(k) { const p = q.price[k]; return p === undefined ? "" : p === null ? "Preis unbekannt" : p.all ? "im Abo" : `${p.max ? "höchstens " : p.part ? "Rest " : ""}${chf(p.chf)}`; }
/** Zeile eines Treffers: Zeiten, Dauer mit Umstiegen und Tag, Züge mit Zwischenhalten (nur hier, gespeichert werden sie nicht) */
export function connRow(c) {
  const x = connInfo(c); if (!x) return null;
  const mid = c.sections.filter((s) => s.journey).map((s) => (s.journey.passList || []).slice(1, -1).filter((p) => p.station?.name && (p.arrival || p.departure)));
  return { t: `${hm(x.depMs)} → ${hm(x.arrMs)}`, sub: `${duration(x.min)} · ${x.changes ? `${x.changes} Umstieg${x.changes > 1 ? "e" : ""}` : "direkt"}${dayText(x.depMs) !== "heute" ? ` · ${dayText(x.depMs)}` : ""}`, legs: x.legs, mid };
}
export const savedSub = (p) => `${dayText(ms(p.dep))} ${hm(ms(p.dep))}–${hm(ms(p.arr))} · ${p.legs.filter((l) => l.trip).length}/${p.legs.length} eingecheckt`;
/** Treffer k als Reise speichern */
export async function saveHit(k) { const p = planFrom(q.res?.[k]); if (!p) return; await savePlan(p); q.res = null; q.open = -1; }
