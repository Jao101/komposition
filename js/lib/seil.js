// Linie einer Fahrt zum Zeichnen und für die Position. Standseilbahnen folgen ihrem echten Verlauf (Daten vom BAV),
// Luftseilbahnen und alles ohne berechnete Strecke gehen gerade von Halt zu Halt.
import { FUNI } from "./seildata.js";
import { modeOf } from "./modes.js";
import { dist } from "./geo.js";
import { decodePolyline } from "./transitous.js";

const NEAR = 0.2; // km: so weit darf der Halt vom Gleis weg sein (Koordinaten im Fahrplan sind oft ungenau)
let lines = null;
const all = () => (lines ||= FUNI.map(([, p]) => decodePolyline(p, 5)));

/** Nächster Punkt auf der Linie: { d: km daneben, i: Stück, c } */
function foot(line, p) {
  const k = Math.cos(p[0] * Math.PI / 180); let best = { d: Infinity };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i], x = (b[1] - a[1]) * k, y = b[0] - a[0], q = x * x + y * y;
    const f = q ? Math.max(0, Math.min(1, ((p[1] - a[1]) * k * x + (p[0] - a[0]) * y) / q)) : 0, c = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], d = dist(c, p);
    if (d < best.d) best = { d, i, f, c };
  }
  return best;
}
/** Verlauf der Standseilbahn von a nach b oder null */
export function funiPart(a, b) {
  let best = null;
  for (const line of all()) {
    if (Math.abs(line[0][0] - a[0]) > 0.05 || Math.abs(line[0][1] - a[1]) > 0.08) continue; // weit weg
    const A = foot(line, a), B = foot(line, b);
    if (A.d > NEAR || B.d > NEAR || dist(A.c, B.c) < dist(a, b) * 0.6 || (best && A.d + B.d >= best.d)) continue;
    const back = A.i > B.i || (A.i === B.i && A.f > B.f), [x, y] = back ? [B, A] : [A, B], L = [x.c, ...line.slice(x.i, y.i), y.c];
    best = { d: A.d + B.d, line: back ? L.reverse() : L };
  }
  return best?.line || null;
}

const made = new WeakMap(); // Halte -> Linie, die Karte fragt oft
function funiLine(t) {
  const C = t.stops.map((s) => s?.c).filter(Boolean); if (C.length < 2) return null;
  // Meist eine Bahn für die ganze Fahrt. Sonst Stück für Stück (umsteigen, z. B. am Niesen).
  const whole = funiPart(C[0], C.at(-1)); if (whole) return whole;
  let hit = false; const out = [];
  C.slice(1).forEach((c, i) => { const p = funiPart(C[i], c); hit ||= !!p; out.push(...(p || [C[i], c])); });
  return hit ? out : null;
}
/** Linie der Fahrt: gespeicherte Strecke, Verlauf der Standseilbahn oder gerade zwischen den Halten */
export function lineOf(t) {
  const S = t?.stops || [], r = Array.isArray(t?.route) && t.route.length > 1 ? t.route : null;
  if (S.length > 1 && modeOf(t.category) === "cable" && (!r || r.length <= S.length)) {
    if (!made.has(S)) made.set(S, funiLine(t));
    const l = made.get(S); if (l) return l;
  }
  return r || S.map((s) => s?.c).filter(Boolean);
}
