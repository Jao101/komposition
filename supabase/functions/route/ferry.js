// Reine Logik (ohne Netz): kürzester Weg über Fährlinien-Wege von OpenStreetMap.
// elements = Antwort von Overpass ([out:json], Wege route=ferry samt Knoten). Koordinaten sind [lat, lon].
export const hav = (a, b) => {
  const r = Math.PI / 180;
  const x = Math.sin(((b[0] - a[0]) * r) / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(((b[1] - a[1]) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
};
export const lengthKm = (line) => line.reduce((n, p, i) => (i ? n + hav(line[i - 1], p) : 0), 0);

export function buildGraph(elements) {
  const pos = new Map(), adj = new Map();
  for (const e of elements || []) if (e.type === "node") pos.set(e.id, [e.lat, e.lon]);
  const link = (a, b) => { const d = hav(pos.get(a), pos.get(b)); (adj.get(a) || adj.set(a, []).get(a)).push([b, d]); (adj.get(b) || adj.set(b, []).get(b)).push([a, d]); };
  for (const e of elements || []) {
    if (e.type !== "way" || !e.nodes) continue;
    for (let i = 1; i < e.nodes.length; i++) if (pos.has(e.nodes[i - 1]) && pos.has(e.nodes[i])) link(e.nodes[i - 1], e.nodes[i]);
  }
  return { pos, adj };
}

/** Nächster Knoten der Fährlinien innerhalb maxKm, sonst null. */
export function nearest(g, c, maxKm = 0.8) {
  let best = null, bd = maxKm;
  for (const id of g.adj.keys()) { const d = hav(c, g.pos.get(id)); if (d < bd) { bd = d; best = id; } }
  return best;
}

class Heap {
  constructor() { this.a = []; }
  push(k, v) { const a = this.a; a.push([k, v]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { let l = 2 * i + 1, r = l + 1, m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
  get size() { return this.a.length; }
}

/** Kürzester Weg als Knoten-IDs, sonst null. */
export function shortest(g, from, to) {
  if (from === to) return [from];
  const dist = new Map([[from, 0]]), prev = new Map(), h = new Heap();
  h.push(0, from);
  while (h.size) {
    const [d, u] = h.pop();
    if (d > (dist.get(u) ?? Infinity)) continue;
    if (u === to) break;
    for (const [v, w] of g.adj.get(u) || []) { const nd = d + w; if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, u); h.push(nd, v); } }
  }
  if (!prev.has(to)) return null;
  const path = [to];
  while (path[0] !== from) path.unshift(prev.get(path[0]));
  return path;
}

/**
 * Linie durch alle Anlegestellen (stops = [[lat,lon],…]). Wo keine Fährlinie passt, wird gerade verbunden.
 * Gibt null zurück, wenn gar kein Stück auf einer Fährlinie liegt.
 */
export function ferryRoute(elements, stops) {
  const g = buildGraph(elements);
  const line = [stops[0]];
  let used = false;
  for (let i = 1; i < stops.length; i++) {
    const a = stops[i - 1], b = stops[i], direct = hav(a, b);
    const na = nearest(g, a), nb = nearest(g, b);
    const path = na != null && nb != null ? shortest(g, na, nb) : null;
    const seg = path ? [a, ...path.map((id) => g.pos.get(id)), b] : null;
    if (seg && lengthKm(seg) <= direct * 3 + 2) { line.push(...seg.slice(1)); used = true; } else line.push(b);
  }
  return used ? { line, km: Math.round(lengthKm(line)) } : null;
}
