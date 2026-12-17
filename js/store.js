import { sb } from "./api.js";
import { OLD_STATIONS, pathKm } from "./lib/geo.js";

const listeners = new Set();
export const S = { follows: [], followsOk: false, profiles: [], profilesOk: false, me: null, name: "", trips: [], likes: [], comments: [], events: [], loaded: false, offline: !navigator.onLine, pending: [] };
export const on = (f) => (listeners.add(f), () => listeners.delete(f));
export const emit = () => listeners.forEach((f) => f());

const CACHE = "komposition-cache-v2";
const QUEUE = "komposition-queue-v1";
const jget = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* voll */ } };

export const mine = () => S.trips.filter((t) => t.user_id === S.me?.id);
export const tripById = (id) => S.trips.find((t) => t.id == id);
export const visibleTo = (uid) => S.trips.filter((t) => t.user_id === uid && (uid === S.me?.id || !t.is_private));

function prepare(rows, prices) {
  return rows.map((t) => {
    t.stops = t.stops || [];
    t.vehicle_numbers = t.vehicle_numbers || [];
    if (!t.stops.length && OLD_STATIONS[t.from_station] && OLD_STATIONS[t.to_station]) t.stops = [{ n: t.from_station, c: OLD_STATIONS[t.from_station] }, { n: t.to_station, c: OLD_STATIONS[t.to_station] }];
    t.km = +t.km || pathKm(t.stops);
    const p = prices.find((x) => x.trip_id == t.id);
    t.price = p ? +p.price : null;
    return t;
  });
}

async function fetchAllTrips() {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await sb.from("trips").select("*").order("id", { ascending: false }).range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

export async function load() {
  if (!S.me) return;
  try {
    const [trips, b, c, d, pr] = await Promise.all([
      fetchAllTrips(),
      sb.from("likes").select("*"), sb.from("comments").select("*").order("id"),
      sb.from("events").select("*").order("starts_on", { ascending: false }), sb.from("trip_prices").select("*"),
    ]);
    const e = b.error || c.error || d.error || pr.error;
    if (e) throw e;
    S.trips = prepare(trips, pr.data); S.likes = b.data; S.comments = c.data; S.events = d.data;
    S.loaded = true; S.offline = false;
    try { const { loadProfiles } = await import("./profiles.js"); await loadProfiles(); } catch { S.profilesOk = false; }
    try { const { loadFollows } = await import("./follows.js"); await loadFollows(); } catch { S.followsOk = false; }
    jset(CACHE, { uid: S.me.id, trips: S.trips, likes: S.likes, comments: S.comments, events: S.events });
  } catch (err) {
    const c = jget(CACHE, null);
    if (c && c.uid === S.me.id && !S.loaded) { Object.assign(S, { trips: c.trips, likes: c.likes, comments: c.comments, events: c.events, loaded: true }); }
    S.offline = !navigator.onLine || /fetch|network/i.test(String(err?.message));
    if (!S.offline) throw err;
  }
  emit();
}

export function cached() {
  const c = jget(CACHE, null);
  if (c && S.me && c.uid === S.me.id) { Object.assign(S, { trips: c.trips, likes: c.likes, comments: c.comments, events: c.events, loaded: true }); emit(); }
}

// ---- Check-ins ohne Netz werden vorgemerkt ----
export const pending = () => jget(QUEUE, []).filter((q) => q.uid === S.me?.id);
const isNetErr = (e) => !navigator.onLine || /failed to fetch|network|load failed/i.test(String(e?.message || e));

export async function insertTrip(row, price) {
  try {
    const { data, error } = await sb.from("trips").insert(row).select("id,points");
    if (error) throw error;
    let priceError = null;
    if (price !== "" && price != null && data?.[0]) {
      const r = await sb.from("trip_prices").insert({ trip_id: data[0].id, price: +price });
      priceError = r.error?.message || null;
    }
    return { id: data[0].id, points: data[0].points, priceError };
  } catch (e) {
    if (!isNetErr(e)) throw e;
    jset(QUEUE, [...jget(QUEUE, []), { uid: S.me.id, row, price, at: Date.now() }]);
    return { queued: true };
  }
}

let flushing = null;
export function flushQueue() {
  // Nur ein Lauf gleichzeitig, sonst werden vorgemerkte Fahrten doppelt gesendet (online-Ereignis + Start).
  return (flushing ||= doFlush().finally(() => (flushing = null)));
}
async function doFlush() {
  if (!S.me || !navigator.onLine) return 0;
  const all = jget(QUEUE, []), keep = [];
  let n = 0;
  for (const q of all) {
    if (q.uid !== S.me.id) { keep.push(q); continue; }
    try {
      const { data, error } = await sb.from("trips").insert(q.row).select("id");
      if (error) throw error;
      if (q.price !== "" && q.price != null && data?.[0]) await sb.from("trip_prices").insert({ trip_id: data[0].id, price: +q.price });
      n++;
    } catch (e) { if (isNetErr(e)) keep.push(q); /* anderer Fehler (z. B. RLS): verwerfen, sonst hängt die Queue für immer */ }
  }
  jset(QUEUE, keep);
  if (n) await load();
  return n;
}
