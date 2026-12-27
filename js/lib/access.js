// Zugänge am Perron: Wo sind Treppe, Lift, Rolltreppe und Rampe, nach Gleis und Sektor?
// Quellen: Sektortafeln der SBB (data.sbb.ch, Datensatz «sektortafel», mit Koordinaten) und Zugänge aus OpenStreetMap (© OpenStreetMap-Mitwirkende, ODbL).
// buildAccess läuft in der GitHub Action (scripts/access.mjs), die übrigen Funktionen in der App.
//
// Datei: { at, src, st: { "<UIC>": { n: Name, c: [lat, lon], g: { "<Gleis>": { "<Sektor>": "LETR" } } } } }
// Buchstaben: L = Lift, E = Rolltreppe, T = Treppe, R = Rampe.

export const ACC_KINDS = [["L", "Lift"], ["E", "Rolltreppe"], ["T", "Treppe"], ["R", "Rampe"]];
const M = 111320;
const nameKey = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[^a-z0-9]/g, "");
/** Gleisnummer ohne Sektor-Zusatz: «7AB» → «7», «43/44» → «43». */
export const trackKey = (t) => String(t ?? "").trim().match(/^\d+/)?.[0] || "";

// --- Geometrie in Metern um einen Ursprung ---
const proj = (o) => { const k = Math.cos((o[0] * Math.PI) / 180) * M; return (p) => [(p[1] - o[1]) * k, (p[0] - o[0]) * M]; };
const segDist = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy;
  const t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L2)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
const inPoly = (p, R) => { let c = false; for (let i = 0, j = R.length - 1; i < R.length; j = i++) { const a = R[i], b = R[j]; if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; };

/** Hauptrichtung einer Punktwolke (Einheitsvektor). */
function axis(P) {
  const mx = P.reduce((s, p) => s + p[0], 0) / P.length, my = P.reduce((s, p) => s + p[1], 0) / P.length;
  let a = 0, b = 0, c = 0;
  for (const p of P) { const x = p[0] - mx, y = p[1] - my; a += x * x; b += x * y; c += y * y; }
  const th = 0.5 * Math.atan2(2 * b, a - c);
  return [Math.cos(th), Math.sin(th)];
}

/**
 * Linie der Sektortafeln eines Gleises: Tafeln entlang der Hauptrichtung, mit Lauflänge s.
 * Ein Punkt bekommt seine Lauflänge auf dieser Linie (an den Enden bis 40 m verlängert) und den Abstand dazu.
 */
function boardLine(B) {
  const u = axis(B.map((b) => b.p));
  const S = [...B].sort((a, b) => a.p[0] * u[0] + a.p[1] * u[1] - (b.p[0] * u[0] + b.p[1] * u[1]));
  let s = 0; S.forEach((b, i) => { if (i) s += Math.hypot(b.p[0] - S[i - 1].p[0], b.p[1] - S[i - 1].p[1]); b.s = s; });
  // Buchstaben steigen in Richtung s oder fallen? (Mittel aus allen Tafeln)
  const code = (b) => b.l.reduce((n, x) => n + x.charCodeAt(0), 0) / b.l.length;
  const n = S.length, ms = S.reduce((a, b) => a + b.s, 0) / n, mc = S.reduce((a, b) => a + code(b), 0) / n;
  const inc = S.reduce((a, b) => a + (b.s - ms) * (code(b) - mc), 0) >= 0;
  const EXT = 40;
  const at = (p) => {
    let best = null;
    for (let i = 0; i < n - 1; i++) {
      const a = S[i].p, b = S[i + 1].p, dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
      let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (L * L);
      const lo = i === 0 ? -EXT / L : 0, hi = i === n - 2 ? 1 + EXT / L : 1;
      t = Math.max(lo, Math.min(hi, t));
      const d = Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
      if (!best || d < best.d) best = { d, s: S[i].s + t * L };
    }
    return best;
  };
  // Sektor an Lauflänge s: nächste Tafel; steht sie an einer Grenze (zwei Buchstaben), entscheidet die Seite
  const letter = (s) => {
    let k = 0; for (let i = 1; i < n; i++) if (Math.abs(S[i].s - s) < Math.abs(S[k].s - s)) k = i;
    const l = [...S[k].l].sort();
    if (l.length < 2) return l[0];
    const low = s < S[k].s;
    return low === inc ? l[0] : l[l.length - 1];
  };
  return { at, letter };
}

/**
 * Sektortafeln (Zeilen aus data.sbb.ch «sektortafel») und OSM-Objekte (GeoJSON-Features) → Datei.
 * Ein Zugang zählt nur, wenn er auf einem Perron (OSM) liegt und höchstens 15 m neben der Tafel-Linie eines Gleises.
 */
export function buildAccess(rows, feats, now = Date.now()) {
  const st = {};
  for (const r of rows) {
    const uic = String(r.bpuic || ""), g = trackKey(r.kundengleisnummer), pos = r.geopos;
    const l = [...new Set([r.sektor_vorderseite, r.sektor_ruckseiter].map((x) => String(x || "").trim().toUpperCase()).filter((x) => /^[A-Z]$/.test(x)))];
    if (!uic || !g || !pos || !l.length) continue;
    const s = (st[uic] ||= { n: r.bps_name || "", B: [] });
    s.B.push({ g, l, ll: [pos.lat, pos.lon] });
  }
  // OSM: Perrons (Flächen und Linien) und Zugänge, als Koordinaten [lat, lon]
  const ring = (c) => c.map(([x, y]) => [y, x]);
  const plats = [], acc = [];
  for (const f of feats) {
    const t = f.properties || {}, G = f.geometry; if (!G) continue;
    const isPlat = t.railway === "platform" || (t.public_transport === "platform" && (t.train === "yes" || t.light_rail === "yes"));
    if (isPlat) {
      if (G.type === "LineString") plats.push({ line: ring(G.coordinates), closed: false });
      else if (G.type === "Polygon") plats.push({ line: ring(G.coordinates[0]), closed: true });
      else if (G.type === "MultiPolygon") G.coordinates.forEach((pg) => plats.push({ line: ring(pg[0]), closed: true }));
      continue;
    }
    if (t.highway === "elevator" && G.type === "Point") acc.push({ k: "L", ends: [ring([G.coordinates])[0]] });
    else if (t.highway === "elevator" && G.type === "Polygon") { const R = ring(G.coordinates[0]); acc.push({ k: "L", ends: [[R.reduce((a, p) => a + p[0], 0) / R.length, R.reduce((a, p) => a + p[1], 0) / R.length]] }); }
    else if (t.highway === "steps" && G.type === "LineString") { const R = ring(G.coordinates); acc.push({ k: t.conveying && t.conveying !== "no" ? "E" : "T", ends: [R[0], R.at(-1)] }); }
    else if (/^(footway|path|corridor)$/.test(t.highway || "") && G.type === "LineString" && (t.ramp === "yes" || (t.incline && !/^(0|0%|no)$/.test(t.incline)))) { const R = ring(G.coordinates); acc.push({ k: "R", ends: [R[0], R.at(-1)] }); }
  }
  const box = (L) => L.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [90, 180, -90, -180]);
  plats.forEach((p) => { p.bb = box(p.line); });
  const out = {};
  for (const [uic, s] of Object.entries(st)) {
    const o = s.B[0].ll, P = proj(o);
    s.B.forEach((b) => { b.p = P(b.ll); });
    const bb = box(s.B.map((b) => b.ll)), pad = 0.004; // rund 400 m
    const near = (b) => b[2] >= bb[0] - pad && b[0] <= bb[2] + pad && b[3] >= bb[1] - pad && b[1] <= bb[3] + pad;
    const PL = plats.filter((p) => near(p.bb)).map((p) => ({ ...p, m: p.line.map(P) }));
    if (!PL.length) continue;
    const onPlat = (q, tol) => PL.some((p) => (p.closed && inPoly(q, p.m)) || p.m.some((a, i) => i && segDist(q, p.m[i - 1], a) <= tol));
    const lines = {};
    for (const b of s.B) (lines[b.g] ||= []).push(b);
    const T = Object.entries(lines).filter(([, B]) => B.length >= 2).map(([g, B]) => [g, boardLine(B)]);
    const g = {};
    for (const a of acc) {
      if (!a.ends.some((e) => near([e[0], e[1], e[0], e[1]]))) continue;
      const q = a.ends.map(P).find((e) => onPlat(e, a.k === "L" ? 4 : 3)); // das Ende, das auf dem Perron liegt
      if (!q) continue;
      for (const [tr, line] of T) {
        const h = line.at(q); if (!h || h.d > 15) continue;
        const sec = line.letter(h.s);
        const cell = ((g[tr] ||= {})[sec] ||= "");
        if (!cell.includes(a.k)) g[tr][sec] = ACC_KINDS.map(([k]) => k).filter((k) => cell.includes(k) || k === a.k).join("");
      }
    }
    if (Object.keys(g).length) out[uic] = { n: s.n, c: [+o[0].toFixed(5), +o[1].toFixed(5)], g };
  }
  return { at: now, src: "Sektortafeln: SBB (data.sbb.ch). Zugänge: © OpenStreetMap-Mitwirkende (ODbL).", st: out };
}

// --- App ---

/** Station zum Halt (Koordinate bis 400 m, sonst gleicher Name). stop = { n, c: [lat, lon] }. */
export function accStation(data, stop) {
  const st = data?.st; if (!st || !stop) return null;
  if (stop.c?.[0]) {
    let best = null;
    for (const s of Object.values(st)) {
      const d = Math.hypot((s.c[0] - stop.c[0]) * M, (s.c[1] - stop.c[1]) * M * Math.cos((s.c[0] * Math.PI) / 180));
      if (d < 400 && (!best || d < best.d)) best = { d, s };
    }
    if (best) return best.s;
  }
  const k = nameKey(stop.n);
  return (k && Object.values(st).find((s) => nameKey(s.n) === k)) || null;
}

/** Zugänge an einem Gleis: { A: "LT", … } oder null. */
export function accessAt(data, stop, track) {
  const s = accStation(data, stop), g = trackKey(track);
  return (g && s?.g[g]) || null;
}

/** «A, C–E» aus ["A","C","D","E"]. */
export const secList = (L) => {
  const S = [...new Set(L)].sort(), out = [];
  for (let i = 0; i < S.length; i++) {
    let j = i; while (j + 1 < S.length && S[j + 1].charCodeAt(0) === S[j].charCodeAt(0) + 1) j++;
    out.push(j - i >= 2 ? `${S[i]}–${S[j]}` : j > i ? `${S[i]}, ${S[j]}` : S[i]); i = j;
  }
  return out.join(", ");
};

/** Pro Art die Sektoren: [{ k, name, sec: ["B"] }] in der Reihenfolge Lift, Rolltreppe, Treppe, Rampe. */
export const accRows = (a) => (a ? ACC_KINDS.map(([k, name]) => ({ k, name, sec: Object.keys(a).filter((s) => a[s].includes(k)).sort() })).filter((r) => r.sec.length) : []);

/**
 * Zugänge für die Anzeige: { g: { A: "LT" }, rows: accRows, near: Text zum eigenen Wagen (sectors) oder "" } oder null.
 * near: «Bei deinem Wagen: Lift, Treppe» oder «Nächster Zugang: Treppe, Sektor A».
 */
export function accInfo(data, stop, track, sectors = []) {
  const g = accessAt(data, stop, track), rows = accRows(g); if (!rows.length) return null;
  const names = (L) => rows.filter((r) => r.sec.some((s) => L.includes(s))).map((r) => r.name).join(", "), here = names(sectors);
  const dist = (s) => Math.min(...sectors.map((m) => Math.abs(m.charCodeAt(0) - s.charCodeAt(0)))), next = sectors.length ? Object.keys(g).sort((a, b) => dist(a) - dist(b) || (a < b ? -1 : 1))[0] : "";
  return { g, rows, near: here ? `Bei deinem Wagen: ${here}` : next ? `Nächster Zugang: ${names([next])}, Sektor ${next}` : "" };
}

/** Kurztext: «Lift B · Treppe A, C–E». */
export const accShort = (a) => accRows(a).map((r) => `${r.name} ${secList(r.sec)}`).join(" · ");
