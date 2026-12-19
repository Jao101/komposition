// Wagenreihung an einem Halt aus den Formationsdaten (opentransportdata.swiss, formations_full).
// coachLayout(raw, stop) → [{ pos, nr, sector, cls, kind, closed }] in Fahrtrichtung-Reihenfolge (position), nur Wagen, die dort halten.
// stop = { n: Name, id: UIC (optional) }. Klasse aus dem Typ (A = 1., B = 2., AB = beide, WR = Speisewagen); ohne Typ leer.
import { findFormations, sameStop } from "./types.js";

const clsOf = (t = "") => {
  t = String(t).replace(/-.*$/, "");
  if (/^WR|^ARm|^WRm/i.test(t)) return "WR";
  if (/^AB/.test(t)) return "1/2";
  if (/^A/.test(t)) return "1";
  if (/^B/.test(t)) return "2";
  return "";
};

export function coachLayout(raw, stop) {
  const forms = findFormations(typeof raw === "string" ? (() => { try { return JSON.parse(raw); } catch { return null; } })() : raw);
  if (!Array.isArray(forms) || !stop) return [];
  const out = [];
  for (const v of forms.flatMap((f) => f?.formationVehicles || [])) {
    const at = (v.formationVehicleAtScheduledStops || []).find((x) => sameStop(x.stopPoint, stop));
    if (!at) continue;
    const t = v.vehicleIdentifier?.typeCodeName || "";
    out.push({ pos: +v.position || 0, nr: v.number ? String(v.number) : "", sector: String(at.sectors || "").trim(), cls: clsOf(t), kind: /^(Re|Ae|Ee|Am|Ge)\b|^(Re|Ae)\s?\d/i.test(t) ? "lok" : "wagen", closed: !!v.vehicleProperties?.closed, track: at.track || "" });
  }
  return out.sort((a, b) => a.pos - b.pos);
}
/** Eigener Wagen (Nummer wie im Check-in eingetragen) in der Reihung, oder null. */
export const coachOf = (layout, wagon) => { const w = String(wagon || "").replace(/\D/g, ""); return (w && layout.find((c) => c.nr === w)) || null; };
