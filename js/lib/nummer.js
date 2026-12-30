// Fahrzeugnummern ergänzen: reine Rechnung (ohne Netz), siehe js/nummer.js.
import { ridesWith } from "./together.js";
import { sameStation } from "./trwl.js";
import { modeOf } from "./modes.js";

/** Zugnummer und Betriebstag für den Fahrzeugdienst { no, date } oder null. Fahrten mit Zugteilung sucht nur der Check-in. */
export function suchNr(t) {
  const d = t.details || {}; if (d.ojp2) return null;
  const no = d.fz?.no || /^ch:1:sjyid:\d+:0*(\d{1,6})(?:-\d+)?$/.exec(d.ojp?.j || "")?.[1], date = d.fz?.date || d.ojp?.d;
  return no && date ? { no: String(no), date } : null;
}

const hat = (o, n) => [o.from_station, o.to_station, ...(o.stops || []).map((s) => s?.n)].some((m) => m && (m === n || sameStation(m, n)));
/**
 * Nummern von Mitfahrenden im gleichen Zug: { nrs, who, sure } oder null.
 * sure: Die andere Person fuhr die ganze eigene Strecke mit, und niemand sonst hat etwas anderes eingetragen. Sonst nur als Vorschlag,
 * denn unterwegs kann der Zug geteilt oder verstärkt werden. Bus und Tram nur bei gleicher Fahrt im Fahrplan (gleiche Linie fährt dicht hintereinander).
 */
export function mateNrs(t, trips) {
  if (t.details?.ojp2) return null;
  const j = (o) => o.details?.ojp?.j || "", rail = modeOf(t.category) === "rail";
  const M = ridesWith(t, trips).filter((o) => o.vehicle_numbers?.length && !o.details?.ojp2 && (rail ? !(j(t) && j(o)) || suchNr(t)?.no === suchNr(o)?.no : j(t) && j(t) === j(o)));
  if (!M.length) return null;
  const key = (o) => [...o.vehicle_numbers].sort().join(), ganz = M.filter((o) => hat(o, t.from_station) && hat(o, t.to_station)), o = ganz[0] || M[0];
  return { nrs: [...o.vehicle_numbers], who: o.rider || "Mitfahrende", sure: ganz.length > 0 && new Set(ganz.map(key)).size === 1 };
}
