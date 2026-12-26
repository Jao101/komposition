// Eigene Fahrten für die Live-Mitteilung der Android-Apps (bis 2.5 über js/native.js, ab 3.0 über android/app/kern).
import { sb, SB_URL } from "./api.js";
import { S, mine } from "./store.js";
import { delayOf } from "./live.js";
import { lineNo, lineKind } from "./lib/format.js";

const WORD = { B: "Bus", NFB: "Bus", BUS: "Bus", T: "Tram", TRAM: "Tram", BAT: "Schiff", GB: "Seilbahn" };
const keys = {};
let last = "", asking = false;

/** Eigene Fahrten, die laufen oder in den nächsten 24 Stunden kommen, für die Live-Mitteilung. */
export function tripsForApp(trips, now = Date.now()) {
  const ms = (d) => Date.parse(d || "") || 0;
  return trips.filter((t) => ms(t.dep) && ms(t.arr) > ms(t.dep) && ms(t.arr) + delayOf(t) * 6e4 > now - 3e5 && ms(t.dep) < now + 864e5).sort((a, b) => ms(a.dep) - ms(b.dep)).slice(0, 10).map((t) => {
    const c = String(t.category || "").trim(), w = WORD[c.toUpperCase()], n = lineNo(t);
    return { id: t.id, l: (w ? `${w} ${n}` : c + n).trim() || "Zug", c: w ? "bus" : lineKind(c), a: t.from_station, b: t.to_station, dep: ms(t.dep), arr: ms(t.arr), d: delayOf(t), s: (t.stops || []).filter((s) => ms(s.t)).map((s) => ({ n: s.n, t: ms(s.t) })) };
  });
}

async function fetchKeys(ids) {
  if (asking) return;
  asking = true;
  try {
    const { data: { session } } = await sb.auth.getSession(); if (!session) return;
    const r = await fetch(`${SB_URL}/functions/v1/live-push?` + new URLSearchParams({ open: ids.join(",") }), { headers: { Authorization: "Bearer " + session.access_token }, signal: AbortSignal.timeout(9e3) });
    if (r.ok) Object.assign(keys, (await r.json()).k);
  } catch { /* ohne Netz: Die Mitteilung läuft nach Fahrplan, beim nächsten Mal neu */ } finally { asking = false; }
}

/** Gibt eine Funktion zurück, die geänderte Fahrten an post(list) meldet. */
export const tripSync = (post) => async function sync() {
  if (!S.me) { if (last) { last = ""; post([]); } return; } // abgemeldet
  if (!S.loaded) return;
  const send = () => {
    const list = tripsForApp(mine()).map((t) => ({ ...t, k: keys[t.id] || "" })), s = JSON.stringify(list);
    if (s !== last) { last = s; post(list); }
    return list;
  };
  const miss = send().filter((t) => !t.k && t.id < 2e9 && /^\d+$/.test(t.id)).map((t) => t.id);
  if (miss.length && navigator.onLine) { await fetchKeys(miss); if (S.me) send(); }
};
