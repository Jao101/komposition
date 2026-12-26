// Karte «Meine, Alle, Unterwegs» ohne Oberfläche: Auswahl, Texte, Punkte der laufenden Fahrten und geteilte Standorte.
// Gemeinsam für die Website (js/views/map.js) und die native App (android/app/kern/karte.js).
import { S, mine } from "./store.js";
import { hm, arrTz, num, lineLabel } from "./lib/format.js";
import { infoOf } from "./lib/modes.js";
import { isActive, delayOf, refreshDelay, progressOf } from "./live.js";
import { clusterNear } from "./lib/livepos.js";
import { livePositions, ownPos, onOwnPos, subscribeLive } from "./locshare.js";

/** Laufende Fahrten: eigene immer, fremde nur wenn nicht privat */
export const liveTrips = (now = Date.now()) => S.trips.filter((t) => isActive(t, now) && (t.user_id === S.me.id || !t.is_private));
export const tripsOf = (scope, year) => (scope === "zuege" ? [] : scope === "live" ? liveTrips() : (scope === "meine" ? mine() : S.trips).filter((t) => !year || t.traveled_on.startsWith(year)));
export const lineStyle = (t, scope) => ({ color: t.user_id === S.me.id ? infoOf(t).color : "#2f8a6f", opacity: scope === "alle" ? .45 : .6, dash: infoOf(t).dash });

/** Bahnhöfe der Auswahl [{ c, r: Radius, t: Text }] und die Zeile über der Karte. none: eigene Karte noch ganz leer */
export function overview(T, scope, year) {
  const seen = {}; let km = 0;
  for (const t of T) { km += t.km; (t.stops || []).filter((s) => s.c && s.n && !s.x).forEach((s) => { (seen[s.n] ||= { c: s.c, n: 0 }).n++; }); }
  const stops = Object.entries(seen).map(([name, s]) => ({ c: s.c, r: Math.min(4 + Math.sqrt(s.n), 11), t: `${name} · ${s.n}×` })), n = stops.length, rides = `${T.length} ${T.length === 1 ? "Fahrt" : "Fahrten"}`;
  return { stops, none: scope === "meine" && !year && !T.length,
    text: scope === "live" ? (T.length ? `${rides} gerade unterwegs` : "Gerade ist niemand unterwegs.") : T.length ? `${rides} · ${num(km)} km · ${n} ${n === 1 ? "Bahnhof" : "Bahnhöfe"}` : "Keine Fahrten in dieser Auswahl." };
}

/** Eine Fahrt in der Infokarte */
export const rideInfo = (t) => { const d = delayOf(t); return { id: t.id, who: t.rider, line: lineLabel(t) || "", way: `${t.from_station} → ${t.to_station}`, arr: `an ${hm(+new Date(t.arr) + d * 6e4, arrTz(t))}`, late: d ? `+${d}′` : "" }; };

/**
 * Punkte der laufenden Fahrten (train: Ort nach Fahrplan und Verspätung) und der Personen mit geteiltem Standort (person: echte Position, solange die App offen ist).
 * Wer im gleichen Zug oder am gleichen Ort ist, wird ein Punkt mit Zahl (beim Hineinzoomen wieder einzeln). xy: Ort → Bildschirm, back: zurück.
 * → [{ key, kind, pos, own, n, icon, title, acc: Kreis in m oder 0, rows: [{ t, extra }] }]
 */
export function livePins(locs, xy, back, now = Date.now()) {
  const L = liveTrips(now), out = [], own = (T) => T.some((t) => t.user_id === S.me.id);
  // ohne GPS: das zeigt die Person
  const trains = L.map((t) => ({ t, p: progressOf(t, now).point })).filter((i) => i.p).map((i) => ({ ...i, xy: xy(i.p) }));
  for (const g of clusterNear(trains)) {
    const T = g.items.map((i) => i.t), n = T.length;
    out.push({ key: "t" + T.map((t) => t.id).sort().join(","), kind: "train", pos: n === 1 ? g.items[0].p : back(g.xy), all: g.items.map((i) => i.p), own: own(T), n, icon: infoOf(T[0]).icon, acc: 0,
      title: n > 1 ? `${n} unterwegs: ${T.map((t) => t.rider).join(", ")}` : `${T[0].rider} unterwegs`, rows: T.map((t) => ({ t, extra: "" })) });
  }
  const byTrip = new Map(L.map((t) => [t.id, t])), me = ownPos(), rows = me ? [...locs.filter((r) => r.user_id !== me.user_id), me] : locs;
  const ago = (r) => { const s = Math.max(0, Math.round((now - new Date(r.updated_at)) / 1e3)); return s < 60 ? "gerade eben" : `vor ${Math.round(s / 60)} Min.`; };
  const P = rows.filter((r) => byTrip.has(r.trip_id)).map((r) => ({ t: byTrip.get(r.trip_id), r, p: [r.lat, r.lon], xy: xy([r.lat, r.lon]) }));
  for (const g of clusterNear(P, 22)) {
    const n = g.items.length;
    out.push({ key: "p" + g.items.map((i) => i.t.id).sort().join(","), kind: "person", pos: n === 1 ? g.items[0].p : back(g.xy), all: g.items.map((i) => i.p), own: own(g.items.map((i) => i.t)), n, icon: "user", acc: n === 1 && g.items[0].r.acc > 50 ? g.items[0].r.acc : 0,
      title: `Standort von ${g.items.map((i) => i.t.rider).join(", ")}`, rows: g.items.map(({ t, r }) => ({ t, extra: `GPS ${ago(r)}${r.acc ? ` · ±${r.acc} m` : ""}` })) });
  }
  return out;
}

/** Wo bin ich? Eigener GPS-Punkt, sonst die eigene laufende Fahrt, sonst null (dann den Standort des Handys fragen) */
export function myPlace() { const o = ownPos(), t = liveTrips().find((x) => x.user_id === S.me.id); return o ? [o.lat, o.lon] : (t && progressOf(t, Date.now()).point) || null; }

/** Geteilte Standorte und Verspätungen laufend holen. draw: neu zeichnen. → { locs(), pull(force), stop() } */
export function liveSource(draw) {
  let locs = [], at = 0, stop = false, ownAt = 0;
  const again = () => { if (!stop) draw(); };
  // höchstens alle 10 s
  async function pull(force) {
    if (!liveTrips().length) { locs = []; return; }
    if (!force && Date.now() - at < 1e4) return;
    at = Date.now(); locs = await livePositions(); again();
  }
  // alle 15 s weiterrücken und Standorte holen, Verspätung höchstens 1× pro Minute
  const tick = async (gap) => { if (stop || document.hidden) return; liveTrips().forEach((t) => refreshDelay(t, again, gap)); await pull(true); again(); };
  tick();
  const wake = () => { if (stop || document.hidden) return; again(); tick(3e3); }; // Bildschirm wieder an: sofort aktuell
  document.addEventListener("visibilitychange", wake);
  // eigener GPS-Punkt kommt etwa jede Sekunde: höchstens alle 2 s neu zeichnen (Tooltips bleiben bedienbar)
  const offOwn = onOwnPos(() => { if (stop || Date.now() - ownAt < 2e3) return; ownAt = Date.now(); again(); });
  // Zug-Symbole alle 2 s weiterrücken (nur Rechnen, keine Abfrage)
  const iv = [setInterval(() => tick(), 15e3), setInterval(() => { if (!document.hidden && liveTrips().length) again(); }, 2000)];
  // Standorte anderer sofort, sobald sie gesendet werden (Realtime)
  const offRt = subscribeLive((r) => { locs = [...locs.filter((x) => x.user_id !== r.user_id), r]; again(); }, (uid) => { if (uid) { locs = locs.filter((x) => x.user_id !== uid); again(); } });
  return { locs: () => locs, pull, stop() { stop = true; document.removeEventListener("visibilitychange", wake); iv.forEach(clearInterval); offOwn(); offRt(); } };
}
