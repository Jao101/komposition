// Statt js/ui.js: Die Oberfläche ist nativ. Meldungen gehen an die App, alles andere brauchen nur die Seiten der Website.
import { deErr } from "../../../../js/lib/util.js";
import { typeFor } from "../../../../js/lib/types.js";
import { lineKind, lineLabel } from "../../../../js/lib/format.js";
import { modeOf } from "../../../../js/lib/modes.js";
const web = (n) => () => { throw new Error(`${n} gibt es nur auf der Website`); };
export const actions = new Map(); let n = 0;
export function toast(t, act) { const id = act ? ++n : 0; if (act) actions.set(id, act.fn); __host.emit("toast", JSON.stringify({ text: deErr(t), label: act?.label || "", id })); }
export const lineClass = (t) => lineKind(t.category) || (modeOf(t.category) === "bus" ? "bus" : "");
export const lineText = (t) => lineLabel(t) || "Zug";
export const vtype = (t) => t.vehicle_type || typeFor(t.vehicle_numbers || [], t.operator);
export const icon = new Proxy({}, { get: () => "" });
export const sheet = web("sheet"), confirmSheet = web("confirmSheet"), avatar = web("avatar"), lineBadge = web("lineBadge"), vehicleLinks = web("vehicleLinks"), emptyBox = web("emptyBox"), ic = web("ic"), pushLayer = web("pushLayer"), dropLayer = web("dropLayer"), tieLabels = web("tieLabels"), anAb = web("anAb"), bars = web("bars"), topList = web("topList"), delayText = web("delayText");
