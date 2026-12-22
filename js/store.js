import { sb, hasSession } from "./api.js";
import { OLD_STATIONS, pathKm } from "./lib/geo.js";
import { byTime } from "./lib/stats.js";
import { lastStamp, since, mergeTrips, packTrips, unpackTrips } from "./lib/sync.js";
import { notify } from "./push.js";

const listeners = new Set();
export const S = { plans: [], plansOk: false, follows: [], followsOk: false, profiles: [], profilesOk: false, me: null, name: "", trips: [], likes: [], comments: [], events: [], loaded: false, offline: !navigator.onLine, pending: [] };
export const on = (f) => (listeners.add(f), () => listeners.delete(f));
export const emit = () => listeners.forEach((f) => f());

const CACHE = "komposition-cache-v2";
const QUEUE = "komposition-queue-v1";
const FAILED = "komposition-queue-failed-v1"; // abgelehnte Check-ins bleiben hier erhalten statt still zu verschwinden
const LOCK = "komposition-queue-lock";
const jget = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; /* voll */ } };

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

// Alle Seiten einer Abfrage (je 1000 Zeilen). cols: Spalten, more: zusätzlicher Filter
async function fetchAllTrips(cols = "*", more = (q) => q) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await more(sb.from("trips").select(cols)).order("id", { ascending: false }).range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}

// Fahrten nach Fahrzeit (wann gefahren, nicht wann erfasst), siehe byTime
// Immer nur ein Lauf: Wer während eines Laufs lädt, bekommt danach einen frischen (sonst überschreibt eine alte Antwort die neue)
let loading = null, queued = null;
export function load() {
  if (loading) return (queued ||= loading.catch(() => {}).then(() => { queued = null; return load(); }));
  return (loading = doLoad().finally(() => (loading = null)));
}
async function doLoad() {
  const me = S.me?.id, gone = () => S.me?.id !== me; // inzwischen abgemeldet: nichts mehr übernehmen
  if (!me) return;
  try {
    if (!(await hasSession(6e4))) throw new Error("network: Anmeldung nicht erneuert");
    if (gone()) return;
    // Schon geladen (oder aus dem Offline-Speicher): nur Fahrten, die seit dem letzten Mal geändert wurden, und die Liste der IDs
    const inc = S.syncAt && S.trips.length;
    const [trips, b, c, d, pr] = await Promise.all([
      inc ? Promise.all([fetchAllTrips("*", (q) => q.gt("updated_at", since(S.syncAt))), fetchAllTrips("id")]).then(([ch, ids]) => mergeTrips(S.trips, ch, ids.map((r) => r.id))) : fetchAllTrips(),
      sb.from("likes").select("*"), sb.from("comments").select("*").order("id"),
      sb.from("events").select("*").order("starts_on", { ascending: false }), sb.from("trip_prices").select("*"),
    ]);
    const e = b.error || c.error || d.error || pr.error;
    if (e) throw e;
    if (gone()) return;
    S.syncAt = lastStamp(trips);
    S.trips = byTime(prepare(trips, pr.data)); S.likes = b.data; S.comments = c.data; S.events = d.data;
    S.loaded = true; S.offline = false;
    try { const { loadProfiles } = await import("./profiles.js"); await loadProfiles(); } catch { S.profilesOk = false; }
    try { const { loadFollows } = await import("./follows.js"); await loadFollows(); } catch { S.followsOk = false; }
    try { const { loadPlans } = await import("./plans.js"); await loadPlans(); } catch { /* Reisen sind optional */ }
    if (gone()) return;
    // Offline-Speicher (Linien kompakt). Zu gross: ohne Linien und ohne Stand, dann lädt der nächste Start wieder alles
    const base = { uid: S.me.id, likes: S.likes, comments: S.comments, events: S.events };
    if (!jset(CACHE, { ...base, trips: packTrips(S.trips), syncAt: S.syncAt })) jset(CACHE, { ...base, trips: S.trips.map(({ route, ...t }) => t), syncAt: null });
  } catch (err) {
    if (gone()) return;
    const c = jget(CACHE, null);
    if (c && c.uid === S.me.id && !S.loaded) { Object.assign(S, { trips: byTime(unpackTrips(c.trips)), syncAt: c.syncAt || null, likes: c.likes, comments: c.comments, events: c.events, loaded: true }); }
    S.offline = !navigator.onLine || /fetch|network/i.test(String(err?.message));
    if (!S.offline) throw err;
  }
  emit();
}

export function cached() {
  const c = jget(CACHE, null);
  if (c && S.me && c.uid === S.me.id) { Object.assign(S, { trips: byTime(unpackTrips(c.trips)), syncAt: c.syncAt || null, likes: c.likes, comments: c.comments, events: c.events, loaded: true }); emit(); }
}

// ---- Check-ins ohne Netz werden vorgemerkt ----
export const pending = () => jget(QUEUE, []).filter((q) => q.uid === S.me?.id);
const isNetErr = (e) => !navigator.onLine || /failed to fetch|network|load failed|abort|time.?out|timed out/i.test(`${e?.name || ""} ${e?.message || e}`);

// Fahrt speichern. client_id macht jeden Check-in eindeutig: Kam ein früherer Versuch schon an, liefert das diese Fahrt statt einer zweiten.
async function saveRow(row, ms) {
  const r = await sb.from("trips").insert(row).select("id,points").abortSignal(AbortSignal.timeout(ms));
  if (r.error?.code !== "23505" || !row.client_id) return r;
  return sb.from("trips").select("id,points").eq("user_id", S.me.id).eq("client_id", row.client_id).abortSignal(AbortSignal.timeout(ms));
}
// Neue Fahrt sofort anzeigen, auch wenn das Neuladen danach nicht klappt
function addLocal(row, id, points, price) {
  if (tripById(id)) return;
  const now = new Date().toISOString();
  S.trips = byTime([...prepare([{ vehicle_type: "", delay_min: 0, created_at: now, updated_at: now, ...row, id, points, user_id: S.me.id }], price !== "" && price != null ? [{ trip_id: id, price }] : []), ...S.trips]);
}

export async function insertTrip(row, price) {
  row = { client_id: newId(), ...row };
  try {
    if (!navigator.onLine || !(await hasSession())) throw new Error("network");
    const { data, error } = await saveRow(row, 1e4);
    if (error) throw error;
    if (!data?.[0]) throw new Error("network: keine Antwort");
    let priceError = null;
    if (price !== "" && price != null && data?.[0]) {
      const r = await sb.from("trip_prices").insert({ trip_id: data[0].id, price: +price });
      priceError = r.error?.message || null;
    }
    if (!row.is_private) notify("checkin", data[0].id); // Mitteilung an Follower (die Edge-Funktion prüft alles)
    addLocal(row, data[0].id, data[0].points, priceError ? "" : price);
    return { id: data[0].id, points: data[0].points, priceError };
  } catch (e) {
    if (isFinalErr(e) || e instanceof TypeError && !isNetErr(e)) throw e;
    // Der Insert kann trotz Netzfehler angekommen sein: client_id verhindert dann eine zweite Fahrt.
    const ok = jset(QUEUE, [...jget(QUEUE, []), { id: newId(), uid: S.me.id, row, price, at: Date.now() }]);
    if (!ok) throw new Error("Speicher voll: Check-in konnte nicht vorgemerkt werden.");
    return { queued: true };
  }
}

export const newId = () => crypto.randomUUID();
const qkey = (q) => q.id || `${q.uid}|${q.at}`;
// DB-Fehler mit SQL-Code (RLS, Check-Constraint …) sind endgültig. Später nochmals versucht wird bei allem, was vorübergeht:
// Gateway und Timeout (kein Code), Verbindung (08), überlastet (53), abgebrochen (57), Sperren (40, 55), abgelaufene Anmeldung (PGRST30x), PostgREST ohne Datenbank (PGRST00x)
const isFinalErr = (e) => !!e?.code && !isNetErr(e) && !/^(08|40|53|55|57|PGRST0|PGRST30)/.test(String(e.code));

let flushing = null;
export function flushQueue() {
  // Nur ein Lauf gleichzeitig, sonst werden vorgemerkte Fahrten doppelt gesendet (online-Ereignis + Start).
  return (flushing ||= doFlush().finally(() => (flushing = null)));
}
// Sperre über mehrere Tabs (localStorage ist geteilt). Läuft nach 60 s ab, falls ein Tab mitten im Lauf schliesst.
function takeLock() {
  const t = +localStorage.getItem(LOCK) || 0;
  if (Date.now() - t < 6e4) return false;
  try { localStorage.setItem(LOCK, String(Date.now())); } catch { /* */ }
  return true;
}
const freeLock = () => { try { localStorage.removeItem(LOCK); } catch { /* */ } };

async function alreadySaved(q) {
  const r = q.row;
  // Von Hand erfasste Fahrten haben keine Abfahrtszeit: nicht prüfen, sonst würde eine zweite gleiche Strecke am Tag verschluckt.
  // Dann lieber eine seltene Doppelfahrt (lässt sich löschen) als eine verlorene.
  if (!r.dep) return false;
  const { data, error } = await sb.from("trips").select("id").eq("user_id", S.me.id).eq("traveled_on", r.traveled_on).eq("from_station", r.from_station).eq("to_station", r.to_station).eq("dep", r.dep).limit(1).abortSignal(AbortSignal.timeout(2e4));
  if (error) throw error;
  return !!data?.length;
}

async function doFlush() {
  if (!S.me || !navigator.onLine) return 0;
  if (!jget(QUEUE, []).some((q) => q.uid === S.me.id)) return 0;
  if (!(await hasSession()) || !S.me) return 0; // Anmeldung noch nicht erneuert: später
  if (!takeLock()) return 0;
  const done = new Set(), failed = [], retryPrice = [];
  let n = 0;
  try {
    for (const q of jget(QUEUE, [])) {
      if (q.uid !== S.me.id) continue;
      try {
        if (q.priceFor) { // nur noch der Preis einer schon gespeicherten Fahrt
          const { error } = await sb.from("trip_prices").insert({ trip_id: q.priceFor, price: +q.price });
          if (error) throw error;
        } else if (!(await alreadySaved(q))) { // Prüfung gescheitert: wirft, der Eintrag bleibt vorgemerkt
          const { data, error } = await saveRow(q.row, 2e4);
          if (!error && data?.[0] && !q.row.is_private) notify("checkin", data[0].id);
          if (error) throw error;
          n++;
          if (q.price !== "" && q.price != null && data?.[0]) {
            // Schlägt der Preis fehl, wird er einzeln nochmals versucht (die Fahrt wird nicht doppelt gesendet).
            const r = await sb.from("trip_prices").insert({ trip_id: data[0].id, price: +q.price });
            if (r.error) retryPrice.push({ id: newId(), uid: q.uid, priceFor: data[0].id, price: q.price, at: Date.now() });
          }
        }
        done.add(qkey(q));
      } catch (e) {
        if (isFinalErr(e)) { done.add(qkey(q)); failed.push({ ...q, error: String(e.message || e) }); }
        // sonst bleibt der Eintrag in der Warteschlange
      }
    }
  } finally {
    // Neu lesen: Check-ins, die während des Laufs vorgemerkt wurden, dürfen nicht überschrieben werden.
    jset(QUEUE, [...jget(QUEUE, []).filter((q) => !done.has(qkey(q))), ...retryPrice]);
    if (failed.length) jset(FAILED, [...jget(FAILED, []), ...failed]);
    freeLock();
  }
  if (n) await load().catch(() => {}); // gesendet ist gesendet, auch wenn das Neuladen scheitert
  return n;
}
export const failedCheckins = () => jget(FAILED, []).filter((q) => q.uid === S.me?.id);
// Abgelehnte Check-ins: nochmals versuchen (zurück in die Warteschlange) oder verwerfen.
export function retryFailed() {
  const mineF = failedCheckins();
  jset(QUEUE, [...jget(QUEUE, []), ...mineF.map(({ error, ...q }) => q)]);
  jset(FAILED, jget(FAILED, []).filter((q) => q.uid !== S.me?.id)); emit();
}
/** Beim Abmelden: alles Persönliche von diesem Gerät löschen. Einzig ein «Standort nicht teilen» bleibt stehen. */
export function clearDevice() {
  try { for (const k of Object.keys(localStorage)) if (/^komp/.test(k) && k !== "komp-loc") localStorage.removeItem(k); sessionStorage.clear(); } catch { /* privat */ }
}
export function clearFailed() { jset(FAILED, jget(FAILED, []).filter((q) => q.uid !== S.me?.id)); emit(); }
