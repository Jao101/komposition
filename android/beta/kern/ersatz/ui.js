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
export const sheet = web("sheet"), avatar = web("avatar"), lineBadge = web("lineBadge"), vehicleLinks = web("vehicleLinks"), emptyBox = web("emptyBox"), ic = web("ic"), pushLayer = web("pushLayer"), dropLayer = web("dropLayer"), tieLabels = web("tieLabels"), anAb = web("anAb"), bars = web("bars"), topList = web("topList"), delayText = web("delayText");

/** Rückfrage: opts [[Antwort, Beschriftung]], "" = abbrechen. Die App zeigt ein Fenster und antwortet mit answer({ id, k }). */
const asks = new Map();
export const ask = (title, text, opts) => new Promise((ok) => { const id = ++n; asks.set(id, ok); __host.emit("ask", JSON.stringify({ id, title, text, opts: opts.map(([k, t]) => ({ k, t })) })); });
export const answer = ({ id, k }) => { asks.get(id)?.(k); asks.delete(id); };
export const choose = ask;
export const confirmSheet = (title, body, yes = "Ja", no = "Abbrechen") => ask(title, body, [["1", yes], ["", no]]).then((k) => k === "1");
