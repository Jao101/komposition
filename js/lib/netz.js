// «Schweiz freifahren»: welche Teile des Schweizer Bahnnetzes hat jemand schon befahren? Reine Rechnung, ohne DOM.
// Das Netz (data/netz.json, gebaut mit scripts/netz.py) besteht aus Stücken zwischen zwei Betriebspunkten.
// Jedes Stück bekommt Messpunkte. Ein Messpunkt gilt als befahren, wenn eine Fahrt höchstens NEAR daneben in gleicher Richtung liegt.
import { modeOf } from "./modes.js";
import { decodePolyline } from "./transitous.js";

const NEAR = 0.06;   // km neben dem Gleis
const PART = 0.8;    // so viele Messpunkte müssen befahren sein, damit das Stück zählt
const STEP = 0.1;    // Abstand der Messpunkte in km
const CELL = 0.25;   // Rasterweite in km
const FLAT = 0.7;    // cos des grössten Winkels zwischen Fahrt und Gleis (etwa 45°): Kreuzen zählt nicht
const KY = 111.2, KX = 111.32 * Math.cos(46.8 * Math.PI / 180);
const key = (x, y) => Math.floor(x / CELL) * 4096 + Math.floor(y / CELL);

/** Netz aus der Datei aufbereiten: Linien, Messpunkte und Raster. */
export function buildNet(j) {
  const segs = [], X = [], Y = [], DX = [], DY = [], grid = new Map(), cantons = {};
  for (const [k, name] of Object.entries(j.kantone)) cantons[k] = { k, name, km: 0 };
  for (const [k, km, a, b, poly] of j.s) {
    const line = decodePolyline(poly, 5), P = line.map(([la, lo]) => [lo * KX, la * KY]), first = X.length;
    let len = 0; for (let i = 1; i < P.length; i++) len += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
    const n = Math.max(4, Math.ceil(len / STEP)); let i = 1, done = 0;
    for (let m = 0; m < n; m++) {
      const at = (m + 0.5) * len / n;
      let l; while ((l = Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1])) + done < at && i < P.length - 1) { done += l; i++; }
      const f = l ? (at - done) / l : 0, dx = l ? (P[i][0] - P[i - 1][0]) / l : 1, dy = l ? (P[i][1] - P[i - 1][1]) / l : 0;
      const x = P[i - 1][0] + f * l * dx, y = P[i - 1][1] + f * l * dy, c = key(x, y);
      grid.has(c) ? grid.get(c).push(X.length) : grid.set(c, [X.length]);
      X.push(x); Y.push(y); DX.push(dx); DY.push(dy);
    }
    segs.push({ k, km, a, b, line, first, n }); cantons[k].km += km;
  }
  return { segs, X, Y, DX, DY, grid, cantons, km: segs.reduce((s, x) => s + x.km, 0), stand: j.stand };
}

export const newSeen = (net) => new Uint8Array(net.X.length);

/** Zählt diese Fahrt? Nur Züge mit echter Strecke, keine Luftlinie zwischen den Halten. */
export const counts = (t) => modeOf(t.category) === "rail" && Array.isArray(t.route) && t.route.length > 2;

/** Eine gefahrene Linie [[lat, lon], …] im Netz eintragen (seen wird ergänzt). */
export function cover(net, line, seen) {
  const { X, Y, DX, DY, grid } = net;
  for (let i = 1; i < line.length; i++) {
    const ax = line[i - 1][1] * KX, ay = line[i - 1][0] * KY, dx = line[i][1] * KX - ax, dy = line[i][0] * KY - ay, q = dx * dx + dy * dy;
    if (!(q > 0)) continue;
    const l = Math.sqrt(q), m = Math.ceil(l / (CELL / 2)), done = [];
    for (let s = 0; s <= m; s++) {
      const cx = ax + dx * s / m, cy = ay + dy * s / m;
      const x0 = Math.floor((cx - NEAR) / CELL), x1 = Math.floor((cx + NEAR) / CELL), y0 = Math.floor((cy - NEAR) / CELL), y1 = Math.floor((cy + NEAR) / CELL);
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        const c = x * 4096 + y; if (done.includes(c)) continue; done.push(c); // wie key
        const list = grid.get(c); if (!list) continue;
        for (const p of list) {
          if (seen[p]) continue;
          const px = X[p] - ax, py = Y[p] - ay, f = Math.max(0, Math.min(1, (px * dx + py * dy) / q));
          if (Math.hypot(px - f * dx, py - f * dy) <= NEAR && Math.abs(DX[p] * dx + DY[p] * dy) >= FLAT * l) seen[p] = 1;
        }
      }
    }
  }
  return seen;
}

function* covering(net, trips, seen) {
  const had = new Set();
  for (const t of trips) {
    yield;
    if (!counts(t)) continue;
    const r = t.route, id = r.length + "|" + r[0] + "|" + r[r.length >> 1] + "|" + r[r.length - 1];
    if (had.has(id)) continue;
    had.add(id); cover(net, r, seen);
  }
}
/** Fahrten eintragen. Gleiche Strecken werden nur einmal gerechnet. */
export function coverTrips(net, trips, seen = newSeen(net)) { for (const _ of covering(net, trips, seen)); return seen; }
/** Wie coverTrips, aber in Häppchen: Dazwischen kann die App zeichnen und auf Tippen reagieren. */
export async function coverCalm(net, trips, seen = newSeen(net), ms = 12) {
  let t = Date.now(); for (const _ of covering(net, trips, seen)) if (Date.now() - t > ms) { await new Promise((r) => setTimeout(r)); t = Date.now(); }
  return seen;
}

/** Auswertung: gefahrene Stücke, km, Anteil, Kantone (weit oben = am meisten geschafft), nächstes Ziel. */
export function progress(net, seen) {
  const done = new Set(), by = {}; let km = 0;
  for (const c of Object.values(net.cantons)) by[c.k] = { ...c, done: 0, pieces: 0, left: 0 };
  net.segs.forEach((s, i) => {
    let n = 0; for (let p = s.first; p < s.first + s.n; p++) n += seen[p];
    if (n >= PART * s.n) { done.add(i); km += s.km; by[s.k].done += s.km; } else by[s.k].left++;
  });
  const cantons = Object.values(by).filter((c) => c.km > 0).map((c) => ({ ...c, full: !c.left, open: c.left ? c.km - c.done : 0, part: c.left ? c.done / c.km : 1 }))
    .sort((a, b) => b.part - a.part || a.name.localeCompare(b.name, "de"));
  const next = cantons.filter((c) => !c.full).sort((a, b) => a.open - b.open)[0] || null;
  return { done, km, total: net.km, part: net.km ? km / net.km : 0, cantons, next };
}

const KURZ = 1; // km: kürzere Lücken (Gleise in Bahnhöfen, Verbindungskurven) kommen zusammen in eine Zeile
/** Noch offene Strecken im Kanton k, die längste zuerst: { L: [{ a, b, via, km, i: [Stücke] }], short: { n, km, i } }.
 *  Stücke hintereinander werden eine Strecke, bis sie sich verzweigt. halts: Bahnhöfe { name, c }: Endet eine Strecke an einer Abzweigung, steht der nächste Bahnhof da. */
export function gaps(net, done, k, halts = []) {
  const at = new Map(), rest = new Set(), add = (n, i) => (at.has(n) ? at.get(n).push(i) : at.set(n, [i]));
  net.segs.forEach((s, i) => { if (s.k === k && !done.has(i)) { rest.add(i); add(s.a, i); add(s.b, i); } });
  const known = new Set(halts.map((h) => h.name)), pos = (i, n) => { const s = net.segs[i]; return s.a === n ? s.line[0] : s.line.at(-1); };
  const near = (n, i) => {
    if (known.has(n) || !halts.length) return n;
    const p = pos(i, n); let best = n, d = 2;
    for (const h of halts) { const e = Math.hypot((h.c[0] - p[0]) * KY, (h.c[1] - p[1]) * KX); if (e < d) { d = e; best = h.name; } }
    return best;
  };
  const walk = (start, i) => { const I = [], N = [start]; while (rest.delete(i)) { I.push(i); const s = net.segs[i], n = s.a === N.at(-1) ? s.b : s.a; N.push(n); const w = at.get(n); if (w.length !== 2) break; i = w.find((x) => rest.has(x)); } return { I, N }; };
  const C = [];
  for (const [n, w] of at) if (w.length !== 2) for (const i of w) if (rest.has(i)) C.push(walk(n, i));
  for (const i of [...rest]) if (rest.has(i)) C.push(walk(net.segs[i].a, i)); // Ringe ohne Anfang
  const L = [], short = { n: 0, km: 0, i: [] };
  for (const { I, N } of C) {
    const km = I.reduce((n, i) => n + net.segs[i].km, 0); if (km < KURZ) { short.n++; short.km += km; short.i.push(...I); continue; }
    const a = near(N[0], I[0]), b = near(N.at(-1), I.at(-1)), M = N.slice(1, -1).filter((n) => (!halts.length || known.has(n)) && n !== a && n !== b);
    L.push({ a, b, via: I.length > 3 && M.length ? M[M.length >> 1] : "", km, i: I });
  }
  L.sort((x, y) => y.km - x.km); return { L, short };
}

/** Was war auf dieser Fahrt neu? before: schon gerechneter Stand aller früheren Fahrten. trips: alle Fahrten der Person, neuste zuerst (byTime). Verglichen wird mit allen früheren Fahrten.
 *  @returns { km, cantons: [frisch komplette Kantone] } oder null, wenn die Fahrt nicht zählt */
export function discovered(net, trips, id, before = null) {
  const i = trips.findIndex((t) => t.id == id);
  if (i < 0 || !counts(trips[i])) return null;
  const seen = before || coverTrips(net, trips.slice(i + 1)), a = progress(net, seen), b = progress(net, cover(net, trips[i].route, seen));
  const had = new Set(a.cantons.filter((c) => c.full).map((c) => c.k));
  return { km: b.km - a.km, cantons: b.cantons.filter((c) => c.full && !had.has(c.k)).map((c) => c.name) };
}

/** Anteil als Text. Abgerundet, damit 100 % erst steht, wenn alles gefahren ist. */
export const pct = (part, d = 0) => (part >= 1 ? 100 : Math.floor(part * 100 * 10 ** d + 1e-9) / 10 ** d).toLocaleString("de-CH", { minimumFractionDigits: part >= 1 ? 0 : d, maximumFractionDigits: d }) + " %";
