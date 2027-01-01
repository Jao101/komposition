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
  name(segs);
  return { segs, X, Y, DX, DY, grid, cantons, km: segs.reduce((s, x) => s + x.km, 0), stand: j.stand };
}
const WEIT = 4; // km: gleicher Name, aber so weit weg, ist ein anderer Ort (Rank, Schachen)
const gap = (p, q) => Math.hypot((p[0] - q[0]) * KY, (p[1] - q[1]) * KX);
/** Jedem Stück geben: A, B = Knoten an den Enden, key = fester Schlüssel (für net_marks), twin = zweites Gleis derselben Strecke. */
function name(segs) {
  const at = new Map(), keys = new Map(), ends = new Map();
  const node = (n, p) => { const L = at.get(n) || at.set(n, []).get(n); let i = L.findIndex((q) => gap(p, q) <= WEIT); if (i < 0) i = L.push(p) - 1; return i ? `${n}#${i + 1}` : n; };
  segs.forEach((s, i) => {
    s.A = node(s.a, s.line[0]); s.B = node(s.b, s.line.at(-1));
    const k = `${s.a}|${s.b}`, n = (keys.get(k) || 0) + 1; keys.set(k, n); s.key = n > 1 ? `${k}|${n}` : k;
    // Zwei Gleise zwischen denselben Punkten, fast gleich lang (Sisikon – Flüelen: eines im Tunnel, eines am See): eine Fahrt reicht für beide
    const e = [s.A, s.B].sort().join("|"), j = ends.get(e); if (j === undefined) ends.set(e, i); else if (s.A !== s.B && segs[j].twin === undefined && Math.abs(segs[j].km - s.km) <= 0.15 * Math.max(segs[j].km, s.km)) { s.twin = j; segs[j].twin = i; }
  });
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

/** Auswertung: gefahrene Stücke, km, Anteil, Kantone (weit oben = am meisten geschafft).
 *  marks: von Hand als «früher gefahren» markierte Stücke. Sie zählen in done mit; early sind davon die, zu denen keine Fahrt erfasst ist. */
export function progress(net, seen, marks = null) {
  const done = new Set(), early = new Set(), by = {}; let km = 0;
  const both = (S, i) => { S.add(i); if (net.segs[i].twin !== undefined) S.add(net.segs[i].twin); };
  net.segs.forEach((s, i) => { let n = 0; for (let p = s.first; p < s.first + s.n; p++) n += seen[p]; if (n >= PART * s.n) both(done, i); });
  if (marks) { for (const i of marks) if (!done.has(i)) both(early, i); for (const i of early) done.add(i); }
  for (const c of Object.values(net.cantons)) by[c.k] = { ...c, done: 0, left: 0 };
  net.segs.forEach((s, i) => { if (done.has(i)) { km += s.km; by[s.k].done += s.km; } else by[s.k].left++; });
  const cantons = Object.values(by).filter((c) => c.km > 0).map((c) => ({ ...c, full: !c.left, open: c.left ? c.km - c.done : 0, part: c.left ? c.done / c.km : 1 }))
    .sort((a, b) => b.part - a.part || a.name.localeCompare(b.name, "de"));
  return { done, early, km, total: net.km, part: net.km ? km / net.km : 0, cantons };
}

/** km mehrerer Stücke; zwei Gleise derselben Strecke nur einmal */
export const kmOf = (net, I) => { const S = new Set(I); let n = 0; for (const i of S) { const t = net.segs[i].twin; if (!(t < i && S.has(t))) n += net.segs[i].km; } return n; };
/** Stücke aus S zu Strecken verbinden: hintereinander, bis es sich verzweigt (auch über Kantonsgrenzen). Die längste zuerst.
 *  halts: Bahnhöfe { name, c }: Endet eine Strecke an einer Abzweigung, steht der nächste Bahnhof da.
 *  @returns [{ a, b, via, km, i: [Stücke], ks: [Kantone], ends: [Knoten, Knoten], off: [km bis zu a, zu b], stops: [{ n: Bahnhof, at: Stelle in i }] }] */
export function chains(net, S, halts = []) {
  const at = new Map(), rest = new Set(), add = (n, i) => (at.has(n) ? at.get(n).push(i) : at.set(n, [i]));
  for (const i of S) { const s = net.segs[i]; if (s.twin < i && S.has(s.twin)) continue; rest.add(i); add(s.A, i); add(s.B, i); }
  const known = new Set(halts.map((h) => h.name)), plain = (n) => n.replace(/#\d+$/, "");
  const near = (id, i) => {
    const n = plain(id); if (known.has(n) || !halts.length) return [n, 0];
    const s = net.segs[i], p = s.A === id ? s.line[0] : s.line.at(-1); let best = n, d = 2;
    for (const h of halts) { if (Math.abs(h.c[0] - p[0]) > 0.02) continue; const e = gap(h.c, p); if (e < d) { d = e; best = h.name; } }
    return [best, d];
  };
  const walk = (start, i) => { const I = [], N = [start]; while (rest.delete(i)) { I.push(i); const s = net.segs[i], n = s.A === N.at(-1) ? s.B : s.A; N.push(n); const w = at.get(n); if (w.length !== 2) break; i = w.find((x) => rest.has(x)); } return { I, N }; };
  const C = [];
  for (const [n, w] of at) if (w.length !== 2) for (const i of w) if (rest.has(i)) C.push(walk(n, i));
  for (const i of [...rest]) if (rest.has(i)) C.push(walk(net.segs[i].A, i)); // Ringe ohne Anfang
  return C.map(({ I, N }) => {
    const [a, da] = near(N[0], I[0]), [b, db] = near(N.at(-1), I.at(-1)), i = [], stops = [{ n: a, at: 0 }];
    I.forEach((x, j) => { i.push(x); const t = net.segs[x].twin, n = plain(N[j + 1]); if (t !== undefined && S.has(t)) i.push(t); if (j < I.length - 1 && (!halts.length || known.has(n)) && n !== b && !stops.some((y) => y.n === n)) stops.push({ n, at: i.length }); });
    stops.push({ n: b, at: i.length }); const M = stops.slice(1, -1);
    return { a, b, via: I.length > 3 && M.length ? M[M.length >> 1].n : "", km: kmOf(net, I), i, ks: [...new Set(I.map((x) => net.segs[x].k))], ends: [N[0], N.at(-1)], off: [da, db], stops };
  }).sort((x, y) => y.km - x.km);
}

const KURZ = 1, KLEIN = 6; // km: kürzere Stücke (Gleise in Bahnhöfen, Verbindungskurven) kommen zusammen in eine Zeile; bis KLEIN ist es eine kleine Lücke
/** Noch offene Strecken: { L: [wie chains, dazu small: kleine Lücke, an beiden Enden schon gefahren], short: [Stücke] } */
export function gaps(net, done, halts = []) {
  const ridden = new Set(); for (const i of done) { ridden.add(net.segs[i].A); ridden.add(net.segs[i].B); }
  const L = [], short = [], open = new Set(net.segs.map((_, i) => i).filter((i) => !done.has(i)));
  for (const c of chains(net, open, halts)) if (c.km < KURZ) short.push(...c.i); else L.push({ ...c, small: c.km < KLEIN && c.ends.every((n) => ridden.has(n)) });
  return { L, short };
}

// ---- Wie viel Neues bringt eine Verbindung? ----
const UMWEG = 1.35; // so viel länger darf ein anderer Weg sein und trotzdem in Frage kommen
function graph(net) {
  if (net.graph) return net.graph;
  const adj = new Map(), pos = new Map(), by = new Map();
  net.segs.forEach((s, i) => { for (const [n, m, p, x] of [[s.A, s.B, s.line[0], s.a], [s.B, s.A, s.line.at(-1), s.b]]) { (adj.get(n) || adj.set(n, []).get(n)).push({ n: m, km: s.km, i }); if (!pos.has(n)) { pos.set(n, p); (by.get(x) || by.set(x, []).get(x)).push(n); } } });
  return (net.graph = { adj, pos, by });
}
/** Knoten zu einem Halt { n: Name, c: [lat, lon] }, sonst null (Ausland, Bushalt) */
function nodeAt(net, { n, c }) {
  const { pos, by } = graph(net), same = (by.get(n) || []).find((x) => gap(pos.get(x), c) < 1.5); if (same) return same;
  let best = null, d = 0.5; for (const [x, p] of pos) { const e = gap(p, c); if (e < d) { d = e; best = x; } } return best;
}
/** Kürzester Weg; cost: Gewicht eines Stücks. max: so weit wird gesucht. Gibt die Stücke zurück oder null */
function path(net, a, b, cost, max) {
  const { adj } = graph(net), D = new Map([[a, 0]]), P = new Map(), Q = [[0, a]], end = new Set();
  while (Q.length) {
    const [u, x] = Q.pop(); if (end.has(x)) continue; end.add(x);
    if (x === b) { const I = []; for (let c = b; c !== a;) { const [p, i] = P.get(c); I.push(i); c = p; } return I; }
    for (const e of adj.get(x)) { const v = u + cost(e); if (v > max || v >= (D.get(e.n) ?? Infinity)) continue; D.set(e.n, v); P.set(e.n, [x, e.i]); let lo = 0, hi = Q.length; while (lo < hi) { const m = (lo + hi) >> 1; Q[m][0] > v ? (lo = m + 1) : (hi = m); } Q.splice(lo, 0, [v, e.n]); }
  }
  return null;
}
/** Nächster Bahnhof (Namen in known) vom Knoten aus, weg von den Stücken I: So fährt ein Zug die ganze Lücke. null: geht dort nicht weiter */
export function beyond(net, node, I, known) {
  const { adj } = graph(net), no = new Set(I), D = new Map([[node, 0]]), end = new Set();
  for (;;) {
    let x = null, d = Infinity; for (const [n, v] of D) if (!end.has(n) && v < d) { d = v; x = n; } if (x === null) return null;
    end.add(x); const n = x.replace(/#\d+$/, ""); if (known.has(n)) return n;
    for (const e of adj.get(x)) if (!no.has(e.i) && !end.has(e.n)) D.set(e.n, Math.min(D.get(e.n) ?? Infinity, d + e.km));
  }
}
/** Neue km einer Verbindung. legs: je Zug die Halte [{ n, c }]. Der Fahrplan nennt nur die Halte, nicht die Strecke dazwischen: Darum wird von Halt zu Halt
 *  einmal der Weg mit möglichst wenig und einmal der mit möglichst viel Neuem gesucht. Nur wenn beide gleich viel ergeben, ist die Zahl sicher. Sonst null. */
export function newKm(net, done, legs) {
  const few = new Set(), many = new Set();
  for (const H of legs) for (let j = 1; j < H.length; j++) {
    const a = nodeAt(net, H[j - 1]), b = nodeAt(net, H[j]); if (!a || !b) return null; if (a === b) continue;
    const max = (gap(H[j - 1].c, H[j].c) * 3 + 5) * UMWEG, x = path(net, a, b, (e) => e.km * (done.has(e.i) ? 1 : UMWEG), max), y = path(net, a, b, (e) => e.km * (done.has(e.i) ? UMWEG : 1), max); if (!x || !y) return null;
    for (const i of x) if (!done.has(i)) few.add(i); for (const i of y) if (!done.has(i)) many.add(i);
  }
  const p = kmOf(net, few), q = kmOf(net, many); return Math.abs(p - q) <= Math.max(0.5, 0.05 * q) ? p : null;
}

/** Was war auf dieser Fahrt neu? before: schon gerechneter Stand aller früheren Fahrten. trips: alle Fahrten der Person, neuste zuerst (byTime). Verglichen wird mit allen früheren Fahrten. marks: eigene Markierungen («früher gefahren») sind nicht neu.
 *  @returns { km, cantons: [frisch komplette Kantone] } oder null, wenn die Fahrt nicht zählt */
export function discovered(net, trips, id, before = null, marks = null) {
  const i = trips.findIndex((t) => t.id == id);
  if (i < 0 || !counts(trips[i])) return null;
  const seen = before || coverTrips(net, trips.slice(i + 1)), a = progress(net, seen, marks), b = progress(net, cover(net, trips[i].route, seen), marks);
  const had = new Set(a.cantons.filter((c) => c.full).map((c) => c.k));
  return { km: b.km - a.km, cantons: b.cantons.filter((c) => c.full && !had.has(c.k)).map((c) => c.name) };
}

/** Anteil als Text. Abgerundet, damit 100 % erst steht, wenn alles gefahren ist. */
export const pct = (part, d = 0) => (part >= 1 ? 100 : Math.floor(part * 100 * 10 ** d + 1e-9) / 10 ** d).toLocaleString("de-CH", { minimumFractionDigits: part >= 1 ? 0 : d, maximumFractionDigits: d }) + " %";
