// Flügelzüge (BLS): Zugteile, die unterwegs getrennt oder vereint werden. Im Fahrplan endet der erste Zug am Trennbahnhof,
// danach ist jeder Teil ein eigener Zug. Darum stehen hier die Trennbahnhöfe und welche Linie dort als welche weiterfährt.
const SPLIT = [
  { id: "8507483", n: "Spiez", go: { RE1: ["RE1", "R11"], R11: ["RE1"] } },
  { id: "8508215", n: "Wolhusen", go: { RE7: ["RE7", "S7"], S7: ["RE7"], S6: ["S6"] } },
];
const MAX = 10 * 6e4; // so lange steht der Zug höchstens am Trennbahnhof
const lineOf = (j) => `${j?.category || ""}${j?.number || ""}`.replace(/\s/g, "").toUpperCase();
const nameOf = (p) => p?.station?.name || "";

/** Fährt der Zug über einen Trennbahnhof? { id, n, i (Stelle in der Halteliste), arr } oder null. */
export function splitOf(j) {
  for (const s of SPLIT) {
    if (!s.go[lineOf(j)]) continue;
    const i = (j.passList || []).findIndex((p, k) => k > 0 && nameOf(p) === s.n), arr = i > 0 && j.passList[i].arrival;
    if (arr) return { id: s.id, n: s.n, i, arr };
  }
  return null;
}

/**
 * Zugteile ab dem Trennbahnhof: [{ to, j, passList }], passList = ganze Fahrt ab dem Einstieg.
 * board = Abfahrten am Trennbahnhof ab der Ankunft. Züge, die dorthin fahren, wo man herkommt, zählen nicht.
 */
export function wingsOf(j, split, board) {
  const go = SPLIT.find((s) => s.id === split.id).go[lineOf(j)], own = j.passList.slice(0, split.i), here = j.passList[split.i];
  const been = new Set(own.map(nameOf).filter(Boolean)), t0 = Date.parse(split.arr), out = [];
  for (const w of [...(board || [])].sort((a, b) => Date.parse(a.stop?.departure) - Date.parse(b.stop?.departure))) {
    const wait = Date.parse(w.stop?.departure) - t0, rest = (w.passList || []).slice(1);
    if (!(wait >= 0 && wait <= MAX) || !go.includes(lineOf(w)) || !rest.length || rest.some((p) => been.has(nameOf(p)))) continue;
    const to = nameOf(rest.at(-1));
    if (out.some((o) => o.to === to)) continue;
    out.push({ to, j: w, passList: [...own, { ...here, departure: w.stop.departure }, ...rest] });
  }
  return out;
}

/** Live-Daten beider Teile zu einer Fahrt verbinden (Antworten von parseTripLive); fehlt der zweite, bleibt der erste. */
export function joinLive(a, b) {
  if (!a?.calls?.length || !b?.calls?.length) return a;
  const f = b.calls[0], k = a.calls.findIndex((c) => c.name === f.name);
  if (k < 0) return a;
  return { ...a, cancelled: !!(a.cancelled || b.cancelled), calls: [...a.calls.slice(0, k), { ...a.calls[k], dep: f.dep, depEst: f.depEst }, ...b.calls.slice(1)],
    situations: [...(a.situations || []), ...(b.situations || []).filter((s) => !(a.situations || []).some((x) => x.summary === s.summary))] };
}

/**
 * Welcher Wagen fährt mit welchem Zugteil? → Map(Position → Index in wings), nur was sicher ist. Der Reihe nach:
 * 1. Fahrzeugnummer steht in der Reihung des Zuges, der ab dem Trennbahnhof weiterfährt (wing.cars),
 * 2. gemeldetes Ziel des Wagens ist ein Halt dieses Zugteils,
 * 3. Sektoren am Trennbahnhof (Gleis «2A-D»),
 * 4. ist nur noch ein Zugteil offen und seine Reihung unbekannt, gehören ihm die übrigen Wagen.
 * cars = Wagen am Einstieg, atSplit = Wagen am Trennbahnhof (beide aus coachLayout).
 */
export function partOfCars(cars, atSplit, wings, split) {
  const out = new Map(), L = cars.filter((c) => c.kind !== "lok");
  const only = (test) => { const k = wings.map((w, i) => (test(w) ? i : -1)).filter((i) => i >= 0); return k.length === 1 ? k[0] : -1; };
  const fill = (f) => { for (const c of L) if (!out.has(c.pos)) { const i = f(c); if (i >= 0) out.set(c.pos, i); } };
  fill((c) => (c.unit ? only((w) => (w.cars || []).some((x) => x.unit === c.unit)) : -1));
  fill((c) => (c.to ? only((w) => w.passList.slice(split.i + 1).some((p) => nameOf(p) === c.to)) : -1));
  if (!out.size) {
    const span = wings.map((w) => /([A-Z])(?:\s*-\s*([A-Z]))?$/.exec(w.j.stop?.platform || "")).map((m) => m && [m[1], m[2] || m[1]]);
    const at = new Map(atSplit.map((c) => [c.pos, c.sectors]));
    if (span.every(Boolean)) fill((c) => { const S = at.get(c.pos) || []; const k = span.map(([a, b], i) => (S.length && S.every((s) => s >= a && s <= b) ? i : -1)).filter((i) => i >= 0); return k.length === 1 ? k[0] : -1; });
  }
  const open = wings.map((_, i) => i).filter((i) => ![...out.values()].includes(i));
  if (out.size && open.length === 1 && !wings[open[0]].cars?.length) fill(() => open[0]);
  return out;
}

/** Trennbahnhof einer gespeicherten Fahrt, die danach in einem Zugteil weiterfährt (details.ojp2): { n, c, ab } oder null. */
export const splitStop = (t) => (t?.details?.ojp2 && (t.stops || []).slice(1, -1).find((s) => s.ab && SPLIT.some((x) => x.n === s.n))) || null;
