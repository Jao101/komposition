// Wer bekommt welche Störung als Mitteilung? Reine Funktion (getestet in tests/unit/sx.test.mjs).
// 1) Laufende oder bald startende Fahrt (60 Min. vorher bis Ankunft): Störung betrifft genau diese Fahrt (sxForTrip).
// 2) Oft gefahrene Bahnhöfe (mind. 3× Ein-/Ausstieg in den Fahrten, die man mitgibt): neue Störung dort (höchstens fresh alt, ohne Lifte).
// often: Map Person -> Bahnhöfe (fertig gezählt in der Datenbank, spart Datenverkehr); ohne often aus den Fahrten.
// Gibt [{ user_id, sx, trip? }] zurück, pro Person und Störung einmal, Fahrt vor Bahnhof.
import { sxForTrip, sxAtStop, sxBetween, frequentStops } from "./sx.js";

const MIN = 6e4;
const lineOf = (t) => String(t?.details?.line || t?.train || "").trim().replace(/^[A-Za-z]+\s*/, "");

export function pushPlan(list, trips, now = Date.now(), { fresh = 45 * MIN, before = 60 * MIN, often = null } = {}) {
  const out = [], seen = new Set(), add = (user_id, sx, trip) => { const k = user_id + "|" + sx.id; if (!seen.has(k)) { seen.add(k); out.push(trip ? { user_id, sx, trip } : { user_id, sx }); } };
  const byUser = new Map();
  for (const t of trips || []) { if (!byUser.has(t.user_id)) byUser.set(t.user_id, []); byUser.get(t.user_id).push(t); }
  for (const u of often?.keys() || []) if (!byUser.has(u)) byUser.set(u, []);
  for (const [user, T] of byUser) {
    for (const t of T) {
      const dep = Date.parse(t.dep), arr = Date.parse(t.arr);
      if (!(dep - before <= now && arr >= now)) continue;
      for (const sx of sxForTrip(list, t, lineOf(t))) add(user, sx, t);
    }
    const my = (often ? often.get(user) || [] : frequentStops(T, 3)).slice(0, 10);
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
    title: sx.title,
    body: trip ? `Deine Fahrt ${trip.from_station} → ${trip.to_station}${more ? ": " + more : ""}` : `${sx.operator ? sx.operator + ": " : ""}${more || "Details in der App."}`,
    url: trip ? `./#/live/${trip.id}` : "./#/stoerungen",
    tag: `sx-${sx.id}`, tile: ["Störung", "!", trip ? "bad" : "warn"], acts: trip ? [["Nächste Abfahrten", `./#/abfahrten/${encodeURIComponent(trip.from_station)}`], ["Alle Störungen", "./#/stoerungen"]] : [],
  };
}

const TZ = "Europe/Zurich";
/** Stunde in Zürich (0–23). */
export const zurichHour = (t = Date.now()) => +new Date(t).toLocaleString("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" });
const hmZ = (t) => new Date(t).toLocaleTimeString("de-CH", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

/**
 * Vorabend (19–20 Uhr): geplante Störungen für morgen (now+5 h bis now+29 h) an oft gefahrenen Bahnhöfen (mind. 3×), ohne Lifte.
 * Nur, was morgen neu beginnt (nicht schon heute gilt). Gibt [{ user_id, sx, at }] zurück (at: Beginn morgen), höchstens 2 pro Person.
 */
export function eveningPlan(planned, trips, now = Date.now(), { often = null } = {}) {
  const a = now + 5 * 36e5, b = now + 29 * 36e5, out = [];
  const tomorrow = sxBetween(planned, a, b).filter((x) => !x.lift && !x.resolved && !sxBetween([x], now - 12 * 36e5, a).length);
  const byUser = new Map();
  for (const t of trips || []) { if (!byUser.has(t.user_id)) byUser.set(t.user_id, []); byUser.get(t.user_id).push(t); }
  for (const u of often?.keys() || []) if (!byUser.has(u)) byUser.set(u, []);
  for (const [user, T] of byUser) {
    const my = (often ? often.get(user) || [] : frequentStops(T, 3)).slice(0, 10);
    const hit = tomorrow.filter((x) => my.some((n) => sxAtStop([x], { n }).length)).slice(0, 2);
    for (const sx of hit) out.push({ user_id: user, sx, at: (sx.periods || [[sx.from]]).find(([f, e]) => (!f || f < b) && (!e || e > a))?.[0] || a });
  }
  return out;
}

/** Text der Vorabend-Mitteilung. */
export function eveningText({ sx, at }) {
  const more = sx.consequence || sx.reason || sx.text || "";
  return { title: `Morgen: ${sx.title}`, body: `Ab ${hmZ(at)}${sx.operator ? " · " + sx.operator : ""}.${more ? " " + more : ""}`, url: "./#/stoerungen", tag: `sxp-${sx.id}`, tile: ["ab", hmZ(at), "warn"] };
}
