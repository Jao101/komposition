// Der Fahrplan legt die Züge der SBB und SOB zwischen Zizers und Chur auf das Gleis der RhB daneben (bis 180 m).
// Hier der Verlauf des SBB-Gleises. Quelle: Bundesamt für Verkehr BAV, Schienennetz (Strecke 900), auf 1,5 m vereinfacht.
import { modeOf } from "./modes.js";

const SBB = [
  [46.93221, 9.55959], [46.93060, 9.55977], [46.92971, 9.55997], [46.92892, 9.56025], [46.92703, 9.56110], [46.92607, 9.56140], [46.92508, 9.56156], [46.92284, 9.56179],
  [46.92194, 9.56179], [46.92104, 9.56167], [46.91694, 9.56090], [46.91632, 9.56075], [46.91579, 9.56058], [46.91493, 9.56019], [46.91402, 9.55963], [46.91323, 9.55900],
  [46.91242, 9.55818], [46.91193, 9.55760], [46.91141, 9.55688], [46.90823, 9.55197], [46.90745, 9.55088], [46.90676, 9.55004], [46.90611, 9.54934], [46.90536, 9.54862],
  [46.90457, 9.54798], [46.90344, 9.54719], [46.89367, 9.54081], [46.89265, 9.54029], [46.88806, 9.53839], [46.88712, 9.53795], [46.88621, 9.53738], [46.88461, 9.53617],
  [46.88389, 9.53566], [46.88314, 9.53519], [46.88221, 9.53469], [46.88135, 9.53431], [46.88039, 9.53396], [46.87951, 9.53371], [46.87853, 9.53350], [46.86311, 9.53166],
  [46.86248, 9.53162], [46.86185, 9.53163], [46.85835, 9.53186], [46.85691, 9.53199],
];
const FERN = /^(IC|ICE|EC|IR|RJ|RJX|TGV|NJ|EN|ICN)$/i;
const m = (a, b) => [(b[1] - a[1]) * 76000, (b[0] - a[0]) * 111200]; // Meter, genau genug für diese Gegend
/** Stelle der Linie, die p am nächsten liegt: { i: Stück i → i+1, d: Meter } */
function near(line, p) {
  let r = { i: -1, d: Infinity };
  for (let i = 0; i + 1 < line.length; i++) {
    const [ax, ay] = m(p, line[i]), [bx, by] = m(p, line[i + 1]), dx = bx - ax, dy = by - ay, n = dx * dx + dy * dy, t = n ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / n)) : 0, d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < r.d) r = { i, d };
  }
  return r;
}
/** Fährt der Zug sicher auf dem SBB-Gleis? Ohne Betreiber nur, was es bei der RhB dort nicht gibt. */
const onSbb = (t) => modeOf(t.category) === "rail" && !/RHB|RH[ÄA]T/i.test(t.operator || "") && (!!t.operator || FERN.test(t.category || ""));
/** Linie eines Zuges Landquart–Chur auf das richtige Gleis legen; alles andere kommt unverändert zurück. */
export function fixTrack(line, t) {
  if (!onSbb(t) || !(line?.length > 1) || !line.some((p) => p[0] > 46.85 && p[0] < 46.94 && p[1] > 9.52 && p[1] < 9.57)) return line;
  const a = near(line, SBB[0]), b = near(line, SBB.at(-1)); if (a.d > 60 || b.d > 60 || a.i === b.i) return line;
  return a.i < b.i ? [...line.slice(0, a.i + 1), ...SBB, ...line.slice(b.i + 1)] : [...line.slice(0, b.i + 1), ...SBB.slice().reverse(), ...line.slice(a.i + 1)];
}
