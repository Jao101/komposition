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
