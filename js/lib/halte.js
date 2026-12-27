// Bahnhofsuche auf dem Gerät (data/halte.json: Schweizer Bahnhöfe mit DiDok-Kürzel, grosse zuerst; erzeugt mit scripts/halte.py).
const fold = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const station = (r, code) => ({ id: String(8500000 + r[0]), name: r[1], coordinate: { type: "WGS84", x: r[3], y: r[4] }, distance: null, ...(code ? { code: r[2] } : {}) });
/** Bahnhöfe zu einem Suchtext: genauer Name, Kürzel (mit code), Name beginnt so, ein Wort im Namen beginnt so. */
export function findHalte(D, q, max = 4) {
  const f = fold(q), k = String(q || "").trim().toUpperCase();
  if (f.length < 2 || !D) return [];
  const G = [[], [], [], []];
  for (const r of D) {
    const n = fold(r[1]);
    if (n === f) G[0].push(station(r)); else if (r[2] === k) G[1].push(station(r, true));
    else if (n.startsWith(f)) G[2].push(station(r)); else if ((" " + n).includes(" " + f)) G[3].push(station(r));
  }
  return G.flat().slice(0, max);
}
/** Bahnhof, der genau so heisst, oder null */
export function exactHalt(D, name) { const f = fold(name), r = f && (D || []).find((x) => fold(x[1]) === f); return r ? station(r) : null; }
/** Bahnhöfe um einen Standort, nächster zuerst (distance in Metern), höchstens 6 im Umkreis von maxKm. */
export function nearHalte(D, lat, lon, maxKm = 8) {
  const kx = Math.cos((lat * Math.PI) / 180) * 111.32;
  return (D || []).map((r) => [Math.hypot((r[3] - lat) * 111.2, (r[4] - lon) * kx), r]).filter((x) => x[0] <= maxKm).sort((a, b) => a[0] - b[0]).slice(0, 6)
    .map(([km, r]) => ({ ...station(r), distance: Math.round(km * 1000) }));
}
/** Treffer vom Gerät bleiben oben stehen, die vom Fahrplan-Dienst kommen darunter dazu (nichts rutscht unter dem Finger weg). */
export function mergeHalte(local, remote) {
  const ids = new Set(local.map((x) => String(x.id))), names = new Set(local.map((x) => fold(x.name)));
  return [...local, ...remote.filter((x) => !ids.has(String(x.id)) && !names.has(fold(x.name)))];
}
/** Kürzel nach vorne, ausser ein Treffer heisst genau so. Nicht ganz gross geschrieben zählt auch ein Name, der so beginnt («Ulm» → Ulm Hbf). */
export function codeFirst(local, remote, q) {
  const c = local.find((x) => x.code), f = fold(q), big = q.trim() === q.trim().toUpperCase();
  return !c || remote.some((x) => fold(x.name) === f || (!big && (fold(x.name) + " ").startsWith(f + " "))) ? remote : [c, ...remote.filter((x) => String(x.id) !== c.id)];
}
