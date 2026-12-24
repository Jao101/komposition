// Weiterlauf eines Zuges über den Halt hinaus, an dem seine Halteliste aufhört oder er getrennt wird (js/lib/wings.js).
import { searchStations, stationboard, halteLoad } from "./api.js";
import { findHalte } from "./lib/halte.js";
import { zurichLocalInput } from "./lib/format.js";
import { infoOf } from "./lib/modes.js";
import { stopsOf } from "./lib/stops.js";
import { normName } from "./lib/transitous.js";
import { splitOf, wingsOf } from "./lib/wings.js";

const idOf = async (n) => { const named = (L) => L?.find((s) => s.name === n)?.id; return named(findHalte(await halteLoad(), n)) || named(await searchStations(n)); };

/** Züge, mit denen es ab split weitergeht (siehe wingsOf); leer, wenn nichts gefunden wurde. */
export async function wingsFor(j, split) {
  try {
    split.id ||= await idOf(split.n);
    return split.id ? wingsOf(j, split, await stationboard(split.id, zurichLocalInput(split.arr), "train", "Europe/Zurich")) : [];
  } catch { return []; }
}

/** Gespeicherte Fahrt t geht weiter bis to: { stops, ojp2? } mit allen Halten des Zuges, oder null (Zug fährt nicht dorthin oder ist nicht mehr im Fahrplan). */
export async function rideOn(t, to) {
  const o = t.details?.ojp, has = (L) => L.slice(1).some((p) => normName(p.station?.name) === normName(to));
  if (!o?.j || !t.dep) return null;
  try {
    const id = await idOf(t.from_station), j = id && (await stationboard(id, zurichLocalInput(t.dep), infoOf(t).api, "Europe/Zurich")).find((x) => x.ojp?.j === o.j);
    if (!j) return null;
    const S = (P) => stopsOf({ ...j, passList: P }, { name: t.from_station }).filter((p) => p.n || p.c).map(({ d, ...p }) => ({ ...p, t: p.t || null })); // eslint-disable-line no-unused-vars
    if (has(j.passList)) return { stops: S(j.passList) };
    const split = splitOf(j), w = split && (await wingsFor(j, split)).find((x) => has(x.passList)), o2 = w?.j.ojp;
    return w ? { stops: S(w.passList), ...(o2?.j && o2.d && o2.j !== o.j ? { ojp2: { j: o2.j, d: o2.d, n: split.n } } : {}) } : null;
  } catch { return null; }
}
