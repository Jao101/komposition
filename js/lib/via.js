// Via-Orte: Orte, über die ein Zug fährt, ohne dort zu halten (z. B. Thalwil). Sie werden dort in die Haltefolge
// eingefügt, wo sie den kleinsten Umweg ergeben. Halte und Via-Orte: { n, c: [lat, lon] }.
const d = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * 0.68);

export function insertVia(stops, vias) {
  const out = stops.slice();
  for (const v of vias || []) {
    if (!v?.c) continue;
    if (out.some((o) => o.c && d(o.c, v.c) < 0.006)) continue; // liegt schon auf einem Halt (rund 500 m): sonst entsteht eine Schlaufe
    let best = 0, cost = Infinity;
    for (let i = 0; i < out.length - 1; i++) {
      if (!out[i].c || !out[i + 1].c) continue;
      const add = d(out[i].c, v.c) + d(v.c, out[i + 1].c) - d(out[i].c, out[i + 1].c);
      if (add < cost) { cost = add; best = i; }
    }
    out.splice(best + 1, 0, v);
  }
  return out;
}
