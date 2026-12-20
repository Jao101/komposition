// Wer bekommt welche Störung als Mitteilung? Reine Funktion (getestet in tests/unit/sx.test.mjs).
// 1) Laufende oder bald startende Fahrt (60 Min. vorher bis Ankunft): Störung betrifft genau diese Fahrt (sxForTrip).
// 2) Oft gefahrene Bahnhöfe (mind. 3× Ein-/Ausstieg in den Fahrten, die man mitgibt): neue Störung dort (höchstens fresh alt, ohne Lifte).
// Gibt [{ user_id, sx, trip? }] zurück, pro Person und Störung einmal, Fahrt vor Bahnhof.
import { sxForTrip, sxAtStop, frequentStops } from "./sx.js";

const MIN = 6e4;
const lineOf = (t) => String(t?.details?.line || t?.train || "").trim().replace(/^[A-Za-z]+\s*/, "");

export function pushPlan(list, trips, now = Date.now(), { fresh = 45 * MIN, before = 60 * MIN } = {}) {
  const out = [], seen = new Set(), add = (user_id, sx, trip) => { const k = user_id + "|" + sx.id; if (!seen.has(k)) { seen.add(k); out.push(trip ? { user_id, sx, trip } : { user_id, sx }); } };
  const byUser = new Map();
  for (const t of trips || []) { if (!byUser.has(t.user_id)) byUser.set(t.user_id, []); byUser.get(t.user_id).push(t); }
  for (const [user, T] of byUser) {
    for (const t of T) {
      const dep = Date.parse(t.dep), arr = Date.parse(t.arr);
      if (!(dep - before <= now && arr >= now)) continue;
      for (const sx of sxForTrip(list, t, lineOf(t))) add(user, sx, t);
    }
    const my = frequentStops(T, 3).slice(0, 10);
    for (const sx of list) {
      if (sx.lift || sx.resolved || !(sx.updated >= now - fresh)) continue;
      if (my.some((n) => sxAtStop([sx], { n }).length)) add(user, sx);
    }
  }
  return out;
}

/** Text der Mitteilung. */
export function pushText({ sx, trip }) {
  const more = sx.consequence || sx.duration || sx.reason || sx.text || "";
  return {
    title: `⚠ ${sx.title}`,
    body: trip ? `Betrifft deine Fahrt ${trip.from_station} → ${trip.to_station}.${more ? " " + more : ""}` : `${sx.operator ? sx.operator + ": " : ""}${more || "Details in der App."}`,
    url: trip ? `./#/live/${trip.id}` : "./#/stoerungen",
    tag: `sx-${sx.id}`,
  };
}
