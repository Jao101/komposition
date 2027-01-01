import { sb, hasSession } from "./api.js";
import { OLD_STATIONS, pathKm } from "./lib/geo.js";
import { byTime } from "./lib/stats.js";
import { lastStamp, since, mergeTrips, packTrips, unpackTrips } from "./lib/sync.js";
import { notify } from "./push.js";
import { kvGet, kvSet, kvDel } from "./lib/kv.js";

const listeners = new Set();
export const S = { plans: [], plansOk: false, passes: [], passesOk: false, follows: [], followsOk: false, marks: [], marksOk: false, profiles: [], profilesOk: false, me: null, name: "", trips: [], likes: [], comments: [], loaded: false, partial: false, offline: !navigator.onLine, pending: [] };
export const on = (f) => (listeners.add(f), () => listeners.delete(f));
export const emit = () => listeners.forEach((f) => f());

const CACHE = "komposition-cache-v2";
const QUEUE = "komposition-queue-v1";
const FAILED = "komposition-queue-failed-v1"; // abgelehnte Check-ins bleiben hier erhalten statt still zu verschwinden
const LOCK = "komposition-queue-lock";
const jget = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; /* voll */ } };

export const mine = () => S.trips.filter((t) => t.user_id === S.me?.id);
export const tripById = (id) => { const n = realId(id); return S.trips.find((t) => t.id == n); };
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

// Alle Seiten einer Abfrage (je 1000 Zeilen, mehr gibt der Server nicht auf einmal). order: [Spalte, absteigend?], more: zusätzlicher Filter
async function fetchAll(table, { cols = "*", order = [["id", false]], more = (q) => q } = {}) {
  const out = [];
  for (let from = 0; ; from += 1000) {
    let q = more(sb.from(table).select(cols)); for (const [c, desc] of order) q = q.order(c, { ascending: !desc });
    const { data, error } = await q.range(from, from + 999);
    if (error) throw error;
    out.push(...data);
    if (data.length < 1000) return out;
  }
}
const fetchAllTrips = (cols = "*", more) => fetchAll("trips", { cols, more, order: [["id", true]] });
const FIRST = 50; // so viele Fahrten zeigt der Feed beim allerersten Start, bevor der Rest da ist

// Fahrten nach Fahrzeit (wann gefahren, nicht wann erfasst), siehe byTime
// Immer nur ein Lauf: Wer während eines Laufs lädt, bekommt danach einen frischen (sonst überschreibt eine alte Antwort die neue)
let loading = null, queued = null;
export function load() {
  if (loading) return (queued ||= loading.catch(() => {}).then(() => { queued = null; return load(); }));
  return (loading = doLoad().finally(() => (loading = null)));
}
let sig = ""; // letzter Stand von allem ausser den Fahrten
let onDevice = ""; // Likes, Kommentare und Preise, wie sie im Offline-Speicher stehen
async function doLoad() {
  const me = S.me?.id, gone = () => S.me?.id !== me; // inzwischen abgemeldet: nichts mehr übernehmen
  if (!me) return;
  try {
    if (!(await hasSession(6e4))) throw new Error("network: Anmeldung nicht erneuert");
    if (gone()) return;
    const side = Promise.all([
      fetchAll("likes", { order: [["trip_id"], ["user_id"]] }), fetchAll("comments"), fetchAll("trip_prices", { order: [["trip_id"]] }),
      import("./profiles.js").then((m) => m.loadProfiles()).catch(() => { /* letzter Stand bleibt */ }),
      import("./follows.js").then((m) => m.loadFollows()).catch(() => { /* letzter Stand bleibt */ }),
      import("./marken.js").then((m) => m.loadMarks()).catch(() => { /* Markierungen sind optional */ }),
      import("./plans.js").then((m) => m.loadPlans(true)).catch(() => { /* Reisen sind optional */ }),
      import("./konto.js").then((m) => { m.syncKonto(); }).catch(() => { /* Gerät reicht */ }),
      import("./passes.js").then((m) => m.loadPasses()).catch(() => { /* Pässe sind optional */ }),
    ]);
    side.catch(() => {}); // wird unten abgewartet
    // Schon geladen (oder aus dem Offline-Speicher): nur Fahrten, die seit dem letzten Mal geändert wurden, und die Liste der IDs
    const base = saved(), inc = S.syncAt && base.length;
    let trips, fresh = true;
    if (inc) {
      const [ch, ids] = await Promise.all([fetchAllTrips("*", (q) => q.gt("updated_at", since(S.syncAt))), fetchAllTrips("id")]);
      const was = new Map(base.map((t) => [t.id, t.updated_at]));
      fresh = ids.length !== base.length || ids.some((r) => !was.has(r.id)) || ch.some((t) => was.get(t.id) !== t.updated_at);
      trips = mergeTrips(saved(), ch, ids.map((r) => r.id));
    } else if (!base.length) { // allererster Start: neuste Fahrten sofort zeigen, dann alles holen
      const r = await sb.from("trips").select("*").order("traveled_on", { ascending: false }).order("id", { ascending: false }).limit(FIRST);
      if (r.error) throw r.error;
      if (r.data.length < FIRST) trips = r.data;
      else {
        if (gone()) return;
        S.trips = withPending(prepare(r.data, [])); S.loaded = S.partial = true; S.offline = false; emit();
        trips = await fetchAllTrips();
      }
    } else trips = await fetchAllTrips();
    const [likes, comments, prices] = await side;
    if (gone()) return;
    // Nur neu zeichnen und speichern, wenn sich etwas geändert hat (die App gleicht jede Minute ab)
    const now = JSON.stringify([me, likes, comments, prices, S.profiles, S.follows, S.plans, S.passes, S.marks]);
    if (!fresh && now === sig && S.loaded && !S.offline) return;
    sig = now;
    S.syncAt = lastStamp(trips);
    S.trips = withPending(prepare(trips, prices)); Object.assign(S, { likes, comments });
    S.loaded = true; S.partial = false; S.offline = false;
    // Offline-Speicher (Linien kompakt); erst danach den alten Platz in localStorage räumen
    // Steht schon genau das auf dem Gerät (nach jedem Start der Normalfall), nicht alles nochmals ablegen: Bei vielen Fahrten steht die App dabei kurz still
    const side0 = JSON.stringify([likes, comments, prices]);
    if (fresh || side0 !== onDevice) kvSet(CACHE, { uid: me, likes, comments, side: side0, trips: packTrips(saved()), syncAt: S.syncAt }).then((ok) => { if (gone()) return kvDel(CACHE); onDevice = ok ? side0 : ""; if (ok) localStorage.removeItem(CACHE); });
  } catch (err) {
    if (gone()) return;
    S.offline = isNetErr(err); // auch wenn das Netz da ist, aber nichts durchkommt
    if (!S.offline) throw err;
  }
  emit();
}

/** Gespeicherten Stand zeigen (beim Start, bevor das Netz antwortet). */
export async function cached() {
  const me = S.me?.id, c = (await kvGet(CACHE)) || jget(CACHE, null);
  if (!c || c.uid !== me || S.me?.id !== me || S.loaded) return;
  onDevice = c.side || "";
  Object.assign(S, { trips: withPending(unpackTrips(c.trips)), syncAt: c.syncAt || null, likes: c.likes, comments: c.comments, loaded: true });
  await Promise.all([import("./profiles.js"), import("./follows.js"), import("./marken.js")].map((p) => p.then((m) => m.restore()).catch(() => {})));
}
/** Beim allerersten Start fehlen kurz die älteren Fahrten: warten, bis alle da sind (für Export, Import und Abgleich). */
export const allTrips = async () => { while (S.partial && navigator.onLine) await load(); };

// ---- Check-ins ohne Netz werden vorgemerkt ----
export const pending = () => jget(QUEUE, []).filter((q) => q.uid === S.me?.id);
// Sie erscheinen sofort wie normale Fahrten (wait: true), mit einer vorläufigen Nummer ab 2 Milliarden. Nach dem Senden zeigt diese Nummer auf die echte Fahrt (ALIAS), offene Seiten laufen so weiter.
const TMP = 2e9, ALIAS = "komp-alias";
const isTmp = (id) => +id >= TMP;
const tmpId = (q) => { let h = 7; for (const c of String(q.row?.client_id || qkey(q))) h = (h * 31 + c.charCodeAt(0)) % 147e6; return TMP + h; };
/** Echte Nummer zu einer vorläufigen (solange nicht gesendet: die vorläufige selbst) */
export const realId = (id) => (isTmp(id) && jget(ALIAS, {})[id]) || id;
/** Fahrten, die auf dem Server stehen */
export const saved = () => S.trips.filter((t) => !t.wait);
function withPending(trips) {
  const have = new Map(trips.filter((t) => t.client_id).map((t) => [t.client_id, t.id])), now = new Map(S.trips.filter((t) => t.wait).map((t) => [t.id, t]));
  const P = pending().filter((q) => q.row && !have.has(q.row.client_id)).map((q) => {
    const id = tmpId(q), at = new Date(q.at || Date.now()).toISOString();
    return now.get(id) || prepare([{ vehicle_type: "", delay_min: 0, ...structuredClone(q.row), id, points: 0, rider: S.name, user_id: S.me.id, created_at: at, updated_at: at, wait: true }], q.price !== "" && q.price != null ? [{ trip_id: id, price: q.price }] : [])[0];
  });
  // Schon auf dem Server, nur die Antwort fehlte: offene Seiten zeigen gleich die echte Fahrt
  for (const q of pending()) if (have.has(q.row?.client_id) && !jget(ALIAS, {})[tmpId(q)]) alias(tmpId(q), have.get(q.row.client_id));
  return byTime([...P, ...trips]);
}
const alias = (old, id) => jset(ALIAS, Object.fromEntries([...Object.entries(jget(ALIAS, {})), [old, id]].slice(-50)));
/** Wartenden Check-in ändern. f(row) → geänderte Angaben, price: neuer Preis ("" = keiner). false: wartet nicht mehr */
export function patchPending(id, f, price) {
  if (realId(id) !== id) return false; // eben gesendet
  const Q = jget(QUEUE, []), q = Q.find((x) => x.row && x.uid === S.me?.id && tmpId(x) === id), t = S.trips.find((x) => x.id === id); if (!q) return false;
  const upd = f(q.row); Object.assign(q.row, upd); q.v = (q.v || 0) + 1; if (price !== undefined) q.price = price; // v: geändert, seit der Check-in vorgemerkt wurde
  if (!jset(QUEUE, Q)) return false;
  if (t) { Object.assign(t, structuredClone(upd)); if (price !== undefined) t.price = price === "" || price == null ? null : +price; } return true;
}
/** Wartenden Check-in verwerfen. Läuft das Senden gerade, zuerst das abwarten: → Nummer der inzwischen gespeicherten Fahrt oder 0 */
export async function dropPending(id) {
  if (flushing) await flushing.catch(() => {});
  const q = pending().find((x) => x.row && tmpId(x) === id);
  jset(QUEUE, jget(QUEUE, []).filter((x) => !x.row || tmpId(x) !== id));
  if (realId(id) !== id) return realId(id);
  if (q) planLeg(q, 0);
  S.trips = withPending(saved()); emit(); return 0;
}
// Gesendet: vorläufige Nummer durch die echte ersetzen, auch als Anschluss in anderen wartenden Fahrten
function settle(q, id, points) {
  const old = tmpId(q); alias(old, id);
  S.trips = S.trips.filter((t) => t.id !== old); for (const t of S.trips) if (t.previous_id === old) t.previous_id = id;
  addLocal(q.row, id, points || 0, q.price);
}
const isNetErr = (e) => !navigator.onLine || /failed to fetch|network|load failed|abort|time.?out|timed out/i.test(`${e?.name || ""} ${e?.message || e}`);

// Fahrt speichern. client_id macht jeden Check-in eindeutig: Kam ein früherer Versuch schon an, liefert das diese Fahrt statt einer zweiten.
async function saveRow(row, ms) {
  const r = await sb.from("trips").insert(row).select("id,points").abortSignal(AbortSignal.timeout(ms));
  if (r.error?.code !== "23505" || !row.client_id) return r;
  return { ...(await sb.from("trips").select("id,points").eq("user_id", S.me.id).eq("client_id", row.client_id).abortSignal(AbortSignal.timeout(ms))), old: true };
}
// Der wartende Check-in wurde bearbeitet, die Fahrt steht aber schon mit dem alten Stand auf dem Server (früherer Versuch kam an, oder während des Sendens geändert): dort nachtragen.
const EDITED = ["traveled_on", "from_station", "to_station", "stops", "km", "dep", "arr", "route", "category", "train", "vehicle_numbers", "vehicle_type", "operator", "delay_min", "note", "is_private", "details"];
async function sendEdit(q, id) {
  const { error } = await sb.from("trips").update(Object.fromEntries(EDITED.filter((k) => k in q.row).map((k) => [k, q.row[k]]))).eq("id", id); if (error) throw error;
  const P = sb.from("trip_prices"), r = q.price !== "" && q.price != null ? await P.upsert({ trip_id: id, price: +q.price }) : await P.delete().eq("trip_id", id); if (r.error) throw r.error;
}
// Neue Fahrt sofort anzeigen, auch wenn das Neuladen danach nicht klappt
function addLocal(row, id, points, price) {
  if (tripById(id)) return;
  const now = new Date().toISOString();
  S.trips = byTime([...prepare([{ vehicle_type: "", delay_min: 0, created_at: now, updated_at: now, rider: S.name, ...row, id, points, user_id: S.me.id }], price !== "" && price != null ? [{ trip_id: id, price }] : []), ...S.trips]);
}

/** toTrwl: ohne Netz mit vormerken, damit die Fahrt nach dem Senden auch zu Träwelling geht (trwlsend.js holt sie dort nach). */
export async function insertTrip(row, price, toTrwl = false) {
  row = { client_id: newId(), ...row };
  try {
    if (!navigator.onLine || !(await hasSession(4e3))) throw new Error("network");
    // Anschluss an einen Check-in, der selbst noch wartet: zuerst jenen senden, sonst ohne Verknüpfung
    if (isTmp(row.previous_id) && realId(row.previous_id) === row.previous_id) await Promise.race([flushQueue().catch(() => {}), new Promise((r) => setTimeout(r, 8e3))]);
    const { data, error } = await saveRow(linked(row), 8e3);
    if (error) throw error;
    if (!data?.[0]) throw new Error("network: keine Antwort");
    let priceError = null;
    if (price !== "" && price != null && data?.[0]) {
      const r = await sb.from("trip_prices").insert({ trip_id: data[0].id, price: +price });
      priceError = r.error?.message || null;
    }
    if (!row.is_private) notify("checkin", data[0].id); // Mitteilung an Follower (die Edge-Funktion prüft alles)
    addLocal(linked(row), data[0].id, data[0].points, priceError ? "" : price);
    return { id: data[0].id, points: data[0].points, priceError };
  } catch (e) {
    if (isFinalErr(e) || e instanceof TypeError && !isNetErr(e)) throw e;
    // Der Insert kann trotz Netzfehler angekommen sein: client_id verhindert dann eine zweite Fahrt.
    const q = { id: newId(), uid: S.me.id, row, price, at: Date.now(), ...(toTrwl ? { trwl: 1 } : {}) }, ok = jset(QUEUE, [...jget(QUEUE, []), q]);
    if (!ok) throw new Error("Speicher voll: Check-in konnte nicht vorgemerkt werden.");
    S.trips = withPending(saved());
    return { queued: true, slow: navigator.onLine, tmp: tmpId(q) };
  }
}

const linked = (row) => { const p = realId(row.previous_id); return isTmp(p) ? { ...row, previous_id: null } : p !== row.previous_id ? { ...row, previous_id: p } : row; };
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
/** Knopf «Aktualisieren»: Vorgemerktes senden, alles neu laden. Gibt den Text für die Meldung zurück. */
export async function refreshAll() {
  const all = flushQueue().catch(() => 0).then(() => load()), slow = await Promise.race([all.then(() => false), new Promise((r) => setTimeout(r, 2e4, true))]);
  if (slow) { all.catch(() => {}); return "Das Netz ist gerade sehr langsam. Du siehst den letzten Stand."; }
  return S.offline ? "Kein Netz. Du siehst den letzten Stand." : "Aktualisiert";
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
  if (!r.dep) return 0;
  const { data, error } = await sb.from("trips").select("id").eq("user_id", S.me.id).eq("traveled_on", r.traveled_on).eq("from_station", r.from_station).eq("to_station", r.to_station).eq("dep", r.dep).limit(1).abortSignal(AbortSignal.timeout(2e4));
  if (error) throw error;
  return data?.[0]?.id || 0;
}

// Nachgesendete Fahrt für Träwelling vormerken (gleiche Liste wie in trwlsend.js, dort wird zuerst geprüft, ob sie schon da ist)
function trwlLater(q, id) { if (q.trwl && id) jset("komposition-trwl-wait", [...jget("komposition-trwl-wait", []).filter((x) => x.id !== id), { id, uid: q.uid, at: Date.now(), n: 0 }]); }

// Gehört der Check-in zu einer geplanten Reise? Dann dort die Fahrt eintragen (0 = abgelehnt)
const planLeg = (q, id) => { if (q.row?.client_id) import("./plans.js").then((m) => m.legSent(q.row.client_id, id)).catch(() => {}); };

async function doFlush() {
  if (!S.me || !navigator.onLine) return 0;
  if (!jget(QUEUE, []).some((q) => q.uid === S.me.id)) return 0;
  if (!(await hasSession()) || !S.me) return 0; // Anmeldung noch nicht erneuert: später
  if (!takeLock()) return 0;
  const done = new Set(), failed = [], retryPrice = [];
  let n = 0, there = 0;
  try {
    for (const q0 of jget(QUEUE, [])) {
      if (q0.uid !== S.me.id) continue;
      const read = () => jget(QUEUE, []).find((x) => qkey(x) === qkey(q0)); let q = read(); if (!q) continue; // neu lesen: vielleicht eben bearbeitet
      // Ab hier steht die Fahrt auf dem Server: Änderungen nachtragen, auch solche, die während des Sendens kamen
      const catchUp = async (id, sent) => { for (let x = read(); x && (x.v || 0) !== sent; x = read()) { await sendEdit(x, id); q = x; sent = x.v || 0; } };
      try {
        if (q.priceFor) { // nur noch der Preis einer schon gespeicherten Fahrt
          const { error } = await sb.from("trip_prices").insert({ trip_id: q.priceFor, price: +q.price });
          if (error) throw error;
        } else {
          if (isTmp(realId(q.row.previous_id)) && jget(QUEUE, []).some((x) => x.row && !done.has(qkey(x)) && tmpId(x) === q.row.previous_id)) continue; // die Fahrt davor wartet noch
          const was = await alreadySaved(q); // Prüfung gescheitert: wirft, der Eintrag bleibt vorgemerkt
          if (was) { await catchUp(was, 0); there++; settle(q, was); trwlLater(q, was); planLeg(q, was); done.add(qkey(q)); continue; }
          const { data, error, old } = await saveRow(linked(q.row), 2e4), v = q.v || 0;
          if (error) throw error;
          if (data?.[0]) await catchUp(data[0].id, old ? 0 : v);
          if (data?.[0] && !q.row.is_private) notify("checkin", data[0].id);
          n++; if (data?.[0]) settle({ ...q, row: linked(q.row) }, data[0].id, data[0].points); trwlLater(q, data?.[0]?.id); planLeg(q, data?.[0]?.id);
          if (q.price !== "" && q.price != null && data?.[0] && (q.v || 0) === (old ? 0 : v)) { // sonst schon nachgetragen
            // Schlägt der Preis fehl, wird er einzeln nochmals versucht (die Fahrt wird nicht doppelt gesendet).
            const r = await sb.from("trip_prices").insert({ trip_id: data[0].id, price: +q.price });
            if (r.error) retryPrice.push({ id: newId(), uid: q.uid, priceFor: data[0].id, price: q.price, at: Date.now() });
          }
        }
        done.add(qkey(q));
      } catch (e) {
        if (isFinalErr(e)) { done.add(qkey(q)); failed.push({ ...q, error: String(e.message || e) }); planLeg(q, 0); }
        // sonst bleibt der Eintrag in der Warteschlange
      }
    }
  } finally {
    // Neu lesen: Check-ins, die während des Laufs vorgemerkt wurden, dürfen nicht überschrieben werden.
    jset(QUEUE, [...jget(QUEUE, []).filter((q) => !done.has(qkey(q))), ...retryPrice]);
    if (failed.length) jset(FAILED, [...jget(FAILED, []), ...failed]);
    freeLock(); S.trips = withPending(saved());
  }
  if (n || there) await load().catch(() => {}); // gesendet ist gesendet, auch wenn das Neuladen scheitert
  return n;
}
export const failedCheckins = () => jget(FAILED, []).filter((q) => q.uid === S.me?.id);
// Abgelehnte Check-ins: nochmals versuchen (zurück in die Warteschlange) oder verwerfen.
export function retryFailed() {
  const mineF = failedCheckins();
  jset(QUEUE, [...jget(QUEUE, []), ...mineF.map(({ error, ...q }) => q)]);
  jset(FAILED, jget(FAILED, []).filter((q) => q.uid !== S.me?.id)); S.trips = withPending(saved()); emit();
}
/** Beim Abmelden: alles Persönliche von diesem Gerät löschen. */
export function clearDevice() {
  try { for (const k of Object.keys(localStorage)) if (/^komp/.test(k)) localStorage.removeItem(k); sessionStorage.clear(); } catch { /* privat */ }
  onDevice = ""; return kvDel(CACHE);
}
export function clearFailed() { jset(FAILED, jget(FAILED, []).filter((q) => q.uid !== S.me?.id)); emit(); }
