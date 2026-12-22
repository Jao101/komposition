// Fahrzeug aus einer Liste wählen (Flottenalbum): Baureihe wählen, Nummern antippen. Für Check-in und «Fahrt bearbeiten».
import { html } from "../lib/util.js";
import { FLEET, fleetNumbers, fleetGroupOf, normNr } from "../lib/types.js";
import { mine } from "../store.js";

/** Vorauswahl: hat die Bahn des Betreibers genau eine Baureihe, diese; sonst keine (""). */
export const fleetDefault = (op) => { const own = FLEET.map((f, i) => [f, i]).filter(([f]) => f[3] === fleetGroupOf(op)); return own.length === 1 ? String(own[0][1]) : ""; };

// Nummer eintippen: Busse und Züge, die noch ausgeliefert werden
const typed = (f) => !f[2] || f[4] === "offen";

/** ser: Index in FLEET als Text ("" = keine); picked: gewählte Nummern. */
export function fleetPick(op, ser, picked) {
  const mineG = fleetGroupOf(op), groups = [...new Set(FLEET.map((f) => f[3]))].sort((a, b) => (b === mineG) - (a === mineG));
  const f = FLEET[+ser], sel = new Set(picked);
  return html`<label class="f" for="fl-ser">Aus Liste wählen</label><select id="fl-ser"><option value="">Baureihe wählen …</option>${groups.map((g) => html`<optgroup label="${g}">${FLEET.map((x, i) => [x, i]).filter(([x]) => x[3] === g).map(([x, i]) => html`<option value="${i}" ${String(i) === ser ? "selected" : ""}>${x[0]}</option>`)}</optgroup>`)}</select>
    ${ser !== "" && f && typed(f) ? busPick(f, sel) : ""}
    ${ser !== "" && f && !typed(f) ? html`<div class="tiles fl-tiles">${fleetNumbers(f).map((n) => html`<button type="button" class="${sel.has(n) ? "on" : ""}" data-fl="${n}" aria-pressed="${String(sel.has(n))}">${n.split(" ").pop()}</button>`)}</div>` : ""}`;
}

// Bus ohne Nummernliste: Wagennummer eintippen; schon gefahrene und gewählte Nummern dieses Modells als Kacheln
function busPick(f, sel) {
  const pre = f[1] + " ", known = [...new Set([...mine().flatMap((t) => t.vehicle_numbers || []), ...sel])].filter((n) => n.startsWith(pre) && /^\d+$/.test(n.slice(pre.length))).sort((a, b) => a.slice(pre.length) - b.slice(pre.length));
  return html`<div class="row fl-bus" style="margin-top:8px"><input id="fl-nr" inputmode="numeric" enterkeyhint="done" maxlength="4" autocomplete="off" placeholder="${f[2] ? `Zugnummer, z. B. ${f[2][0][0] + 11}` : "Wagennummer, z. B. 114"}" aria-label="${f[2] ? "Zugnummer" : "Wagennummer"}"><button type="button" class="btn s sm" data-flnr>Hinzufügen</button></div>
    ${known.length ? html`<div class="tiles fl-tiles">${known.map((n) => html`<button type="button" class="${sel.has(n) ? "on" : ""}" data-fl="${n}" aria-pressed="${String(sel.has(n))}">${n.slice(pre.length)}</button>`)}</div>` : ""}`;
}

/** Nummern aus einem Textfeld (mit Komma), vereinheitlicht. */
export const nrsOf = (text, op) => String(text || "").split(",").map((x) => normNr(x, op)).filter(Boolean);
/** Nummer in der Liste an- oder abwählen. */
export const toggleNr = (list, n) => list.includes(n) ? list.filter((x) => x !== n) : [...list, n];
