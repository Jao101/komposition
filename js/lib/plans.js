// Gespeicherte Reisen: Verbindung (transport.opendata.ch «connections») → Abschnitte; später den Zug auf der Abfahrtstafel wiederfinden.
// Reine Funktionen, ohne Netz und ohne Oberfläche.
import { connStatus } from "./connections.js";
import { duration } from "./format.js";

/** Zeit aus den Fahrplandiensten in ms («…+0100» wie «…+01:00»). NaN, wenn leer. */
export const ms = (s) => (s ? Date.parse(String(s).replace(/([+-]\d\d)(\d\d)$/, "$1:$2")) : NaN);
const st = (x) => ({ n: x?.name || "", ...(x?.id ? { id: String(x.id) } : {}), ...(x?.coordinate?.x ? { c: [x.coordinate.x, x.coordinate.y] } : {}) });
const digits = (s) => String(s || "").replace(/^0+/, "").replace(/\D/g, "");

/** Liniennummer, wie sie die App zeigt (S15, IC 1); bei Fernzügen ohne Linie leer. */
const lineOf = (j) => (j.number && !/^\d{3,}$/.test(j.number) ? j.number : "");

/**
 * Eine Verbindung → Reise: { from_station, to_station, dep, arr, legs }.
 * Fusswege fallen weg (sie stehen nur als Umsteigezeit da). Abschnitte: { from, to, dep, arr, name, category, number, line, dir, operator, pl, plArr }.
 */
export function planFrom(c) {
  const legs = (c?.sections || []).filter((s) => s.journey).map((s) => {
    const j = s.journey, d = s.departure || {}, a = s.arrival || {};
    return {
      from: st(d.station), to: st(a.station), dep: d.departure, arr: a.arrival,
      name: j.name || "", category: j.category || "", number: j.number || "", line: lineOf(j), dir: j.to || "", operator: j.operator || "",
      pl: d.prognosis?.platform || d.platform || "", plArr: a.prognosis?.platform || a.platform || "",
    };
  });
  if (!legs.length) return null;
  if (c.stay && legs[c.stay.i]) legs[c.stay.i].stay = c.stay.min; // Aufenthalt vor diesem Zug (js/lib/stay.js)
  return { from_station: legs[0].from.n, to_station: legs.at(-1).to.n, dep: legs[0].dep, arr: legs.at(-1).arr, legs };
}

/** Aufenthalt vor Zug i als Text, sonst "" */
export const stayText = (legs, i) => (i > 0 && legs[i]?.stay ? `${duration(Math.round((ms(legs[i].dep) - ms(legs[i - 1].arr)) / 6e4))} Aufenthalt in ${legs[i - 1].to.n}` : "");
/** «1 Umstieg», «direkt», «1 Umstieg · 48 Min. Aufenthalt»: ein Aufenthalt zählt nicht als Umstieg */
export function changeText(legs) {
  const s = stayText(legs, legs.findIndex((l) => l.stay)), n = legs.length - 1 - (s ? 1 : 0);
  return [n > 0 ? `${n} Umstieg${n > 1 ? "e" : ""}` : s ? "" : "direkt", s.split(" in ")[0].replace(/(\d|h) /g, "$1\u00a0")].filter(Boolean).join(" · ");
}

const delay = (x) => (Number.isFinite(x?.delay) ? x.delay : null);
/**
 * Verspätung einer Verbindung, soweit der Fahrplan-Dienst sie liefert: { dep, arr } in Minuten (0, wenn pünktlich oder unbekannt),
 * miss: erster Umstieg, der nicht mehr wie geplant klappt: { at, s: "knapp" | "weg", buf } oder null.
 */
export function connLate(c) {
  const R = (c?.sections || []).filter((s) => s.journey); let miss = null;
  for (let i = 0; i + 1 < R.length && !miss; i++) {
    const a = R[i].arrival, d = R[i + 1].departure, plan = Math.round((ms(d?.departure) - ms(a?.arrival)) / 6e4); if (!delay(a) || !Number.isFinite(plan)) continue;
    const buf = plan - a.delay + Math.max(0, delay(d) || 0), s = connStatus(buf, plan); if (s !== "ok") miss = { at: d.station?.name || "", s, buf };
  }
  return { dep: Math.max(0, delay(R[0]?.departure) || 0), arr: Math.max(0, delay(R.at(-1)?.arrival) || 0), miss };
}
const connKey = (c) => (c?.sections || []).filter((s) => s.journey).map((s) => `${ms(s.departure?.departure)}|${s.journey.name}`).join(">");
/** Neue Treffer zu den alten: ohne doppelte, nach Abfahrt (bei gleicher Abfahrt nach Ankunft). */
export function mergeConns(old, more) {
  const seen = new Set(), at = (c, k) => ms(planFrom(c)?.[k]);
  return [...old, ...more].filter((c) => { const k = connKey(c); return !seen.has(k) && seen.add(k); }).sort((a, b) => at(a, "dep") - at(b, "dep") || at(a, "arr") - at(b, "arr"));
}

/** Kurzinfo zu einer Verbindung für die Trefferliste. */
export function connInfo(c) {
  const p = planFrom(c); if (!p) return null;
  const dep = ms(p.dep), arr = ms(p.arr), min = Math.round((arr - dep) / 6e4);
  return { ...p, min, changes: p.legs.length - 1, depMs: dep, arrMs: arr };
}

/**
 * Den Zug eines Abschnitts auf einer Abfahrtstafel finden: gleiche Abfahrt (auf die Minute), dann Nummer, Zugnummer, Gattung.
 * Gibt die Abfahrt zurück oder null.
 */
export function matchLeg(board, leg) {
  const t = ms(leg.dep); if (!Number.isFinite(t)) return null;
  const C = (board || []).filter((j) => Math.abs(ms(j.stop?.departure) - t) < 60e3);
  if (!C.length) return null;
  const nr = digits(leg.name);
  const score = (j) => (nr && (digits(j.trainNumber) === nr || digits(j.name) === nr) ? 4 : 0)
    + (leg.number && String(j.number || "") === String(leg.number) ? 2 : 0)
    + (leg.category && String(j.category || "").toUpperCase() === String(leg.category).toUpperCase() ? 1 : 0);
  const best = C.map((j) => [score(j), j]).sort((a, b) => b[0] - a[0]);
  return best[0][0] > 0 || C.length === 1 ? best[0][1] : null;
}

/** Index des nächsten Abschnitts, der noch nicht eingecheckt ist und noch nicht angekommen; -1 = keiner. */
export function nextLeg(plan, now = Date.now()) {
  return (plan?.legs || []).findIndex((l) => !l.trip && ms(l.arr) > now);
}

/**
 * Reise, die gerade dran ist: Abfahrt höchstens 3 Stunden voraus, noch ein Abschnitt offen.
 * Gibt { plan, i, leg, soon } zurück (soon: Abfahrt in höchstens 60 Minuten oder schon unterwegs), sonst null.
 */
export function activePlan(plans, now = Date.now()) {
  for (const p of [...(plans || [])].sort((a, b) => ms(a.dep) - ms(b.dep))) {
    const i = nextLeg(p, now); if (i < 0) continue;
    const leg = p.legs[i], d = ms(leg.dep);
    if (d - now > 3 * 36e5) continue;
    return { plan: p, i, leg, soon: d - now <= 60 * 6e4 };
  }
  return null;
}

/** Gespeicherte Reisen, die noch kommen oder laufen (Ankunft nicht länger als 1 Stunde her), nach Abfahrt. */
export const upcoming = (plans, now = Date.now()) => [...(plans || [])].filter((p) => ms(p.arr) > now - 36e5).sort((a, b) => ms(a.dep) - ms(b.dep));

/** Feste Kennung des Check-ins für Abschnitt i der Reise id: Checken App und Server gleichzeitig ein, gibt es nur eine Fahrt. Gleich in supabase/functions/live-push/planwatch.js */
export const legCid = (id, i) => `a0700000-0000-4000-8${(+i).toString(16).padStart(3, "0")}-${(+id).toString(16).padStart(12, "0")}`;

/** Fahrt-ID des vorherigen, schon eingecheckten Abschnitts (für «Umsteigen»), sonst null. */
export const prevTrip = (plan, i) => (i > 0 && plan.legs[i - 1]?.trip > 0 ? plan.legs[i - 1].trip : null);
