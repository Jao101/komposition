// Züge, die im Fahrplan unterwegs aufhören, obwohl sie weiterfahren: Flügelzüge (Zugteile werden getrennt oder vereint) und
// durchgehende Züge mit neuer Zugnummer (z. B. IC 3 Chur–Zürich–Basel). Man merkt es am Ziel: Es ist nicht der letzte Halt.
// SPLIT: Trennbahnhöfe, an denen ein Zugteil unter anderer Linie weiterfährt; das lässt sich aus den Daten nicht ablesen.
const SPLIT = [
  { id: "8507483", n: "Spiez", go: { RE1: ["RE1", "R11"], R11: ["RE1"] } },
  { id: "8508215", n: "Wolhusen", go: { RE7: ["RE7", "S7"], S7: ["RE7"], S6: ["S6"] } },
  { id: "8509068", n: "Klosters Platz", go: { RE13: ["RE3", "RE1"], RE24: ["RE4", "RE2"], RE3: ["RE13"], RE1: ["RE13"], RE4: ["RE24"], RE2: ["RE24"] } }, // RhB
];
const MAX = 10 * 6e4, WAIT = 25 * 6e4; // so lange steht der Zug höchstens: am Trennbahnhof, sonst
const lineOf = (j) => `${j?.category || ""}${j?.number || ""}`.replace(/\s/g, "").toUpperCase();
const nameOf = (p) => p?.station?.name || "";
const plain = (s) => String(s || "").replace(/\(.*?\)/g, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
const alike = (a, b) => { const x = plain(a), y = plain(b); return !!x && !!y && (x.startsWith(y) || y.startsWith(x)); };
const goals = (j) => String(j?.to || "").split("|").map((s) => s.trim()).filter(Boolean); // «Brig | Zweisimmen»

/**
 * Fährt der Zug über einen Trennbahnhof, oder hört seine Halteliste vor dem angeschriebenen Ziel auf?
 * { id (null = über den Namen suchen), n, i (Stelle in der Halteliste), arr } oder null.
 */
export function splitOf(j) {
  for (const s of SPLIT) {
    if (!s.go[lineOf(j)]) continue;
    const i = (j.passList || []).findIndex((p, k) => k > 0 && nameOf(p) === s.n), arr = i > 0 && j.passList[i].arrival;
    if (arr) return { id: s.id, n: s.n, i, arr };
  }
  const i = (j.passList || []).length - 1, L = j.passList?.[i], n = nameOf(L), G = goals(j);
  return i > 0 && n && L.arrival && G.length && !G.every((g) => alike(g, n)) ? { id: L.station.id || null, n, i, arr: L.arrival, open: true } : null;
}

/**
 * Zugteile ab dem Trennbahnhof: [{ to, j, passList }], passList = ganze Fahrt ab dem Einstieg.
 * board = Abfahrten am Trennbahnhof ab der Ankunft. Züge, die dorthin fahren, wo man herkommt, zählen nicht.
 * Ohne Eintrag in SPLIT (split.open): gleiche Linie, oder ein Zug desselben Betreibers bis zum angeschriebenen Ziel (nur der erste).
 */
export function wingsOf(j, split, board) {
  const go = split.open ? null : SPLIT.find((s) => s.id === split.id).go[lineOf(j)], own = j.passList.slice(0, split.i), here = j.passList[split.i];
  const been = new Set(own.map(nameOf).filter(Boolean)), t0 = Date.parse(split.arr), out = [];
  for (const w of [...(board || [])].sort((a, b) => Date.parse(a.stop?.departure) - Date.parse(b.stop?.departure))) {
    const wait = Date.parse(w.stop?.departure) - t0, rest = (w.passList || []).slice(1); let isAim = false;
    if (!(wait >= 0 && wait <= (go ? MAX : WAIT)) || !rest.length) continue;
    if (go) { if (!go.includes(lineOf(w)) || rest.some((p) => been.has(nameOf(p)))) continue; } else {
      const same = lineOf(w) === lineOf(j), end = nameOf(rest.at(-1)), aim = goals(j).some((g) => (same ? rest.some((p) => alike(g, nameOf(p))) : w.operator === j.operator && alike(g, end)));
      // Zum Ziel darf eine Ringlinie Halte nochmals anfahren, aber nicht nur die (das wäre der Rückweg)
      if (!(aim ? rest.some((p) => !been.has(nameOf(p))) : same && wait <= MAX && !rest.some((p) => been.has(nameOf(p))))) continue;
      if (aim && out.some((o) => o.aim)) continue;
      isAim = aim;
    }
    const to = nameOf(rest.at(-1));
    if (out.some((o) => o.to === to)) continue;
    out.push({ to, j: w, aim: isAim, passList: [...own, { ...here, departure: w.stop.departure }, ...rest] });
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

/**
 * Halte { n, c, ab }, an denen der richtige Zug einer gespeicherten Fahrt sicher zu finden ist, falls er am Einstieg anders heisst:
 * der Trennbahnhof (details.ojp2) und der letzte Halt vor dem Ausstieg (dort ist nur noch der eigene Zugteil unterwegs).
 */
export function sureStops(t) {
  const M = (t?.stops || []).slice(1, -1).filter((s) => s.ab), o = t?.details?.ojp2;
  return [...new Set([o && M.find((s) => (o.n ? s.n === o.n : SPLIT.some((x) => x.n === s.n))), M.at(-1)])].filter(Boolean);
}
