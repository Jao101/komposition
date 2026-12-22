// GTFS-Realtime (Protocol Buffers) lesen: nur Verspätungen und Ausfälle der Züge. Reine Funktion, getestet in tests/unit/trains.test.mjs.
// Felder laut gtfs-realtime.proto; Feld 8 von TripDescriptor ist die Schweizer Ergänzung «original_trip_id» (Fahrt-Kennung sjyid).
const td = new TextDecoder();

/** Alle Felder einer Nachricht zwischen a und b: f(Feldnummer, Wert oder null, Anfang, Ende). */
function fields(b, a, end, f) {
  let p = a;
  const varint = () => { let lo = 0, hi = 0, s = 0, x; do { x = b[p++]; if (s < 28) lo += (x & 127) * 2 ** s; else hi += (x & 127) * 2 ** (s - 28); s += 7; } while (x & 128 && p < end); return [lo, hi]; };
  while (p < end) {
    const t = varint()[0], w = t & 7, n = t >>> 3;
    if (w === 0) { const [lo, hi] = varint(); f(n, lo + hi * 2 ** 28, 0, 0, lo, hi); }
    else if (w === 2) { const l = varint()[0]; f(n, null, p, Math.min(p + l, end)); p += l; }
    else if (w === 1) p += 8; else if (w === 5) p += 4; else throw new Error("Protobuf: Typ " + w);
  }
}
// int32 kann negativ sein (Zug zu früh): dann sind es zehn Bytes mit lauter Einsen oben
const int32 = (lo, hi) => (lo + ((hi & 15) * 2 ** 28)) | 0;
const delay = (b, a, e) => { let d = null; fields(b, a, e, (n, v, x, y, lo, hi) => { if (n === 1 && v !== null) d = int32(lo, hi); }); return d; };

/**
 * buf: Uint8Array; routes: Set der Linien-Kennungen, die zählen (leer: alle).
 * → { at: Zeitstempel, v: Fahrplan-Version, t: [[Tag JJJJMMTT, Kennung, trip_id oder "", ausgefallen 0|1, [Halt-Nummer, Sekunden, …]]] }
 * Je Halt zählt die Abfahrt, sonst die Ankunft. Halte mit gleicher Verspätung wie der vorige fallen weg.
 */
export function parseRt(buf, routes = new Set()) {
  const str = (a, e) => td.decode(buf.subarray(a, e)), out = { at: 0, v: "", t: [] };
  fields(buf, 0, buf.length, (n, v, a, e) => {
    if (n === 1 && v === null) fields(buf, a, e, (m, x, c, d) => { if (m === 3 && x !== null) out.at = x; else if (m === 4 && x === null) out.v = str(c, d); });
    if (n !== 2 || v !== null) return;
    fields(buf, a, e, (m, x, ua, ue) => {
      if (m !== 3 || x !== null) return;
      let id = "", day = "", route = "", orig = "", rel = 0; const S = [];
      fields(buf, ua, ue, (k, y, sa, se) => {
        if (k === 1 && y === null) fields(buf, sa, se, (i, z, c, d) => { if (i === 1) id = str(c, d); else if (i === 3) day = str(c, d); else if (i === 4) rel = z; else if (i === 5) route = str(c, d); else if (i === 8 && z === null) orig = str(c, d); });
        else if (k === 2 && y === null) S.push([sa, se]);
      });
      if (routes.size && !routes.has(route)) return;
      const L = []; let last = null;
      if (rel !== 3) for (const [sa, se] of S) {
        let q = null, ar = null, de = null, r = 0;
        fields(buf, sa, se, (i, z, c, d) => { if (i === 1 && z !== null) q = z; else if (i === 2 && z === null) ar = delay(buf, c, d); else if (i === 3 && z === null) de = delay(buf, c, d); else if (i === 5) r = z; });
        const s = de ?? ar; if (q === null || s === null || r === 1 || r === 2 || s === last) continue;
        L.push(q, s); last = s;
      }
      if (rel === 3 || L.length) out.t.push([day, orig || id, orig ? id : "", rel === 3 ? 1 : 0, L]);
    });
  });
  return out;
}
