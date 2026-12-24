// SBB-Linie (OJP) und Routing kombinieren: Die SBB-Linie stimmt meist, nimmt aber bei langen Strecken ohne Halt manchmal
// den kürzesten statt den gefahrenen Weg (z. B. über Rapperswil statt Thalwil). Pro Abschnitt zwischen zwei Halten wird
// geprüft, ob die SBB-Linie an allen Via-Punkten vorbeiführt. Nur Abschnitte, bei denen das nicht so ist, werden neu geroutet.
// Koordinaten [lat, lon]. P = Halte und Via-Punkte in Reihenfolge, Halte mit stop: true.
const km = (a, b) => Math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * 75.6);
/** Abstand eines Punkts zur Strecke a–b in km (flach gerechnet, genügt für die Schweiz). */
function segKm(p, a, b) {
  const ax = a[1] * 75.6, ay = a[0] * 111.2, bx = b[1] * 75.6, by = b[0] * 111.2, px = p[1] * 75.6, py = p[0] * 111.2;
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
/** Kleinster Abstand eines Punkts zur Linie in km. */
export function lineDist(line, p) {
  if (line.length === 1) return km(line[0], p);
  let m = Infinity;
  for (let i = 1; i < line.length; i++) m = Math.min(m, segKm(p, line[i - 1], line[i]));
  return m;
}
/**
 * Linie viel zu grob? Die SBB liefert für einzelne Züge nur Start und Ziel (Luftlinie quer durchs Land).
 * Lange Tunnel haben auch wenige Punkte (Gotthard: Lücken bis 16 km), darum erst ab 25 km, oder wenn es über 15 km fast keine Punkte gibt.
 */
export function coarse(line) {
  if (!line || line.length < 2) return true;
  if (line.length <= 3 && km(line[0], line[line.length - 1]) > 15) return true;
  for (let i = 1; i < line.length; i++) if (km(line[i - 1], line[i]) > 25) return true;
  return false;
}
/**
 * Teilt die SBB-Linie an den Halten und entscheidet je Abschnitt: { ojp: [...Linie] } oder { route: [...Punkte] }.
 * strict = zu grobe Abschnitte (coarse) nicht übernehmen.
 * tol = wie nah (km) die Linie an einem Via-Punkt vorbeiführen muss.
 */
export function planHybrid(line, P, tol = 0.35, strict = false) {
  const stops = P.map((p, i) => (p.stop ? i : -1)).filter((i) => i >= 0);
  if (stops.length < 2 || line.length < 2) return null;
  const loc = [0];
  for (let k = 1; k < stops.length - 1; k++) {
    let best = loc[k - 1], bd = Infinity;
    for (let i = loc[k - 1]; i < line.length; i++) { const d = km(line[i], P[stops[k]].c); if (d < bd) { bd = d; best = i; } }
    loc.push(best);
  }
  loc.push(line.length - 1);
  const pieces = [];
  for (let k = 0; k < stops.length - 1; k++) {
    const sub = line.slice(loc[k], loc[k + 1] + 1), vias = P.slice(stops[k] + 1, stops[k + 1]);
    // beide Halte müssen an der Linie liegen (die SBB-Linie endet bei Zügen ins Ausland oft an der Grenze)
    const near = (j) => km(line[loc[j]], P[stops[j]].c) <= 1.5;
    const ok = sub.length > 1 && !(strict && coarse(sub)) && near(k) && near(k + 1) && vias.every((v) => lineDist(sub, v.c) <= tol);
    pieces.push(ok ? { ojp: sub } : { route: P.slice(stops[k], stops[k + 1] + 1) });
  }
  return pieces;
}
/** Linien-Stücke ohne doppelte Punkte verbinden. */
export function joinLines(lines) {
  const out = [];
  for (const l of lines) for (const c of l) { const z = out[out.length - 1]; if (!z || z[0] !== c[0] || z[1] !== c[1]) out.push(c); }
  return out;
}
