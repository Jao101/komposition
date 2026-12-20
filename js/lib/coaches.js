// Wagenreihung an einem Halt aus den Formationsdaten (opentransportdata.swiss, formations_full).
// coachLayout(raw, stop, { dest }) → Wagen in der Reihenfolge der Formation (position), nur die, die dort halten:
//   { pos, nr, sector ("B,C"), sectors: ["B","C"], cls, kind, closed, track, len, seats1, seats2, bikes (-1 = ja, Anzahl unbekannt),
//     wheelchair, family, business, stroller, lowFloor, restaurant, gapBefore, to, endsHere, putAway, reaches }
// stop = { n: Name, id: UIC (optional) }; dest = Ziel der Fahrt (dann sagt reaches, ob der Wagen bis dorthin fährt).
// Klasse aus dem Typ (A = 1., B = 2., AB = beide, WR = Speisewagen), sonst aus den Sitzplätzen.
import { findFormations, sameStop, unitOfVehicle } from "./types.js";

const clsOf = (t = "", s1 = 0, s2 = 0) => {
  t = String(t).replace(/-.*$/, "");
  if (/^WR|^ARm|^WRm/i.test(t)) return "WR";
  if (/^AB/.test(t)) return "1/2";
  if (/^A/.test(t)) return "1";
  if (/^B/.test(t)) return "2";
  return s1 && s2 ? "1/2" : s1 ? "1" : s2 ? "2" : "";
};
const n0 = (v) => (Number.isFinite(+v) && +v > 0 ? +v : 0);

export function coachLayout(raw, stop, { dest } = {}) {
  const forms = findFormations(typeof raw === "string" ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : raw);
  if (!Array.isArray(forms) || !stop) return [];
  const out = [];
  for (const v of forms.flatMap((f) => f?.formationVehicles || [])) {
    const all = v.formationVehicleAtScheduledStops || [], k = all.findIndex((x) => sameStop(x.stopPoint, stop));
    if (k < 0) continue;
    const at = all[k], t = v.vehicleIdentifier?.typeCodeName || "", P = v.vehicleProperties || {}, pic = P.pictoProperties || {}, acc = P.accessibilityProperties || {};
    const seats1 = n0(P.number1class), seats2 = n0(P.number2class), cls = clsOf(t, seats1, seats2);
    const sectors = String(at.sectors || "").split(/[,\s]+/).map((s) => s.trim().toUpperCase()).filter(Boolean);
    const lok = /^(Re|Ae|Ee|Am|Ge)\b|^(Re|Ae)\s?\d/i.test(t);
    const toName = P.toStop?.name || "";
    out.push({
      pos: +v.position || 0, nr: v.number ? String(v.number) : "", unit: unitOfVehicle(v).unit || "", sector: sectors.join(","), sectors, cls, kind: lok ? "lok" : "wagen",
      closed: !!P.closed, track: at.track || "", len: n0(P.length) || (lok ? 19 : 26),
      seats1, seats2, bikes: n0(P.numberBikeHooks),
      wheelchair: !!pic.wheelchairPicto || n0(acc.numberWheelchairSpaces) > 0 || !!acc.disabledCompartment,
      family: !!pic.familyZonePicto, business: !!pic.businessZonePicto, stroller: !!pic.strollerPicto || !!P.lowFloorTrolley,
      lowFloor: !!P.lowFloorTrolley, restaurant: cls === "WR" || n0(P.numberRestaurantSpace) > 0,
      gapBefore: at.accessToPreviousVehicle === false,
      to: toName, endsHere: !!toName && sameStop({ name: toName, uic: P.toStop?.uic }, stop),
      reaches: dest ? all.slice(k + 1).some((x) => sameStop(x.stopPoint, dest)) || sameStop(at.stopPoint, dest) : null,
    });
    out.at(-1).putAway = out.at(-1).endsHere && !!P.vehicleWillBePutAway;
    if (pic.bikePicto && !out.at(-1).bikes) out.at(-1).bikes = -1; // Velo möglich, Anzahl unbekannt
  }
  return out.sort((a, b) => a.pos - b.pos);
}
/** Eigener Wagen (Nummer wie im Check-in eingetragen) in der Reihung, oder null. */
export const coachOf = (layout, wagon, wpos) => { const w = String(wagon || "").replace(/\D/g, ""); return (w && layout.find((c) => c.nr === w)) || (wpos && layout.find((c) => c.pos === +wpos)) || null; };

/**
 * Reihung so drehen, dass Sektor A links ist (wie die Sektortafeln am Perron). Gibt eine neue Liste zurück;
 * gapLeft = kein Durchgang zum Wagen links davon (gapBefore gilt in Formations-Reihenfolge).
 * Sektoren pro Wagen kommen in den Daten von vorne nach hinten («C,B»); hier werden sie von links nach rechts sortiert.
 * Fahrtrichtung: Fahrzeug 1 (kleinste Position) ist vorne (geprüft mit echter Reihung und Perron-Anzeige, R1 Delémont).
 * Die Liste trägt dir = "right" | "left": wohin der Zug auf dem Bild fährt.
 */
export function sectorOrder(L) {
  const f = L.find((c) => c.sectors[0]), l = [...L].reverse().find((c) => c.sectors[0]);
  const mid = (c) => c.sectors.reduce((n, x) => n + x.charCodeAt(0), 0) / c.sectors.length; // Mitte der Sektoren eines Wagens
  const rev = !!(f && l && f !== l && mid(f) > mid(l)), D = rev ? [...L].reverse() : [...L];
  const out = D.map((c, i) => { const sectors = [...c.sectors].sort(); return { ...c, sectors, sector: sectors.join(","), gapLeft: i > 0 && (rev ? !!D[i - 1].gapBefore : !!c.gapBefore) }; });
  out.dir = L.length > 1 ? (rev ? "right" : "left") : null;
  return out;
}

/**
 * Sektor-Band über dem Zug: [{ s: "A", len }] in der Reihenfolge der Wagen. Ein Wagen über zwei Sektoren zählt halb-halb.
 * L ist schon in Perron-Reihenfolge (sectorOrder).
 */
export function sectorBand(L) {
  const band = [];
  for (const c of L) {
    const S = c.sectors.length ? c.sectors : [band.at(-1)?.s || ""];
    for (const s of S) {
      const part = c.len / S.length, last = band.at(-1);
      if (last && last.s === s) last.len += part; else band.push({ s, len: part });
    }
  }
  return band;
}

/** Sektorbereich als Text: ["A","B","C"] → "A–C", ["D"] → "D". */
export const sectorSpan = (cars) => {
  const s = [...new Set(cars.flatMap((c) => c.sectors))].sort();
  return !s.length ? "" : s.length === 1 ? s[0] : `${s[0]}–${s.at(-1)}`;
};

/**
 * Geteilte Züge: Gruppen nach Endziel der Wagen (ohne Lok). Nur wenn es mehr als ein Ziel gibt, sonst [].
 * → [{ to, cars, span }] in Perron-Reihenfolge.
 */
export function trainParts(L) {
  const groups = [];
  for (const c of L) {
    if (c.kind === "lok" || !c.to || c.endsHere) continue; // Wagen, die hier enden, fahren nicht weiter
    const g = groups.find((x) => x.to === c.to);
    if (g) g.cars.push(c); else groups.push({ to: c.to, cars: [c] });
  }
  return groups.length > 1 ? groups.map((g) => ({ ...g, span: sectorSpan(g.cars) })) : [];
}

/** Halte der Fahrt, an denen es eine brauchbare Reihung (mit Sektoren) gibt: [{ i, n }] */
export const fzStops = (raw, stops) => (stops || []).map((s, i) => ({ i, n: s.n })).filter((s) => { const L = coachLayout(raw, { n: s.n }); return L.length > 1 && L.some((c) => c.sector); });
