export function parseCSV(x) {
  x = x.replace(/^\ufeff/, "");
  const l = x.split(/\r?\n/)[0];
  const d = [";", "\t", ","].sort((a, b) => l.split(b).length - l.split(a).length)[0];
  const R = []; let r = [], f = "", q = false;
  for (let i = 0; i < x.length; i++) {
    const c = x[i];
    if (q) { if (c === '"') { if (x[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
    else if (c === '"' && !f.trim()) { q = true; f = ""; }
    else if (c === d) { r.push(f); f = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && x[i + 1] === "\n") i++; r.push(f); f = ""; if (r.some((v) => v.trim())) R.push(r); r = []; }
    else f += c;
  }
  r.push(f); if (r.some((v) => v.trim())) R.push(r);
  return R;
}

export function parseDate(v) {
  v = String(v || "").trim();
  let m = v.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/), y, mo, da;
  if (m) [, y, mo, da] = m;
  else if ((m = v.match(/^(\d{1,2})[.\/]\s?(\d{1,2})[.\/]\s?(\d{4}|\d\d(?!\d))/))) { [, da, mo, y] = m; if (y.length === 2) y = "20" + y; }
  else return null;
  const s = `${y}-${String(mo).padStart(2, "0")}-${String(da).padStart(2, "0")}`, t = new Date(s);
  return !isNaN(t) && t.toISOString().startsWith(s) ? s : null;
}

/**
 * Uhrzeit aus einer Zelle: «8:15», «08.15», «8:15 PM», auch hinter einem Datum («02.01.2026 08:15»).
 * Gibt { t: "08:15", d: Datum oder null } zurück, mit Zeitzone («2026-01-02T07:15:00Z») { iso }; sonst null.
 */
export function parseTime(v) {
  v = String(v || "").trim(); const d = parseDate(v);
  if (d && /T?\d\d:\d\d(:\d\d(\.\d+)?)?\s*(Z|[+-]\d\d:?\d\d)$/.test(v)) { const x = Date.parse(v.replace(" ", "T").replace(/([+-]\d\d)(\d\d)$/, "$1:$2")); return Number.isFinite(x) ? { iso: new Date(x).toISOString() } : null; }
  if (d) v = v.replace(/^(\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[.\/]\s?\d{1,2}[.\/]\s?\d{2,4})[T,\s]*/, "");
  const m = v.match(/^(\d{1,2})[:.h](\d\d)(?:[:.]\d\d)?(?:\.\d+)?\s*(am|pm|uhr)?$/i); if (!m) return null;
  let h = +m[1]; const ap = (m[3] || "").toLowerCase(); if (ap === "pm" && h < 12) h += 12; if (ap === "am" && h === 12) h = 0;
  return h > 23 || +m[2] > 59 ? null : { t: `${String(h).padStart(2, "0")}:${m[2]}`, d };
}

export const FIELDS = [
  ["date", "Datum *", /datum|date|depart|abfahrt(?!sort)|start.*(time|zeit)/i],
  ["from", "Von *", /^von|from|origin|start|abfahrtsort/i],
  ["to", "Nach *", /^nach|^to|dest|ziel|arrival|ankunft/i],
  ["dep", "Abfahrt (Uhrzeit)", /abfahrt(?!sort)|depart|(start|ab).?(time|zeit)|^ab$/i],
  ["arr", "Ankunft (Uhrzeit)", /ankunft(?!sort)|arriv|(end|an).?(time|zeit)|^an$/i],
  ["train", "Zug", /^zug|line|linie|train|number/i],
  ["typ", "Fahrzeugtyp", /typ|category|rolling/i],
  ["nrs", "Fahrzeuge", /fahrzeuge|vehicle|unit/i],
  ["note", "Notiz", /notiz|note|body|text/i],
];
/** rows: ein paar Zeilen darunter. Eine Spalte gilt nur als Uhrzeit, wenn dort auch welche stehen; ohne eigene Spalte zählt die Uhrzeit beim Datum. */
export function guessColumns(header, rows = []) {
  const G = guess(header), X = rows.slice(0, 20), hat = (i) => i >= 0 && X.some((r) => parseTime(r[i])), H = header.map((c, i) => [c.trim(), i]);
  for (const k of ["dep", "arr"]) { const re = FIELDS.find((f) => f[0] === k)[2]; G[k] = H.find(([c, i]) => re.test(c) && i !== G.from && i !== G.to && hat(i))?.[1] ?? -1; }
  if (G.dep < 0 && hat(G.date)) G.dep = G.date;
  return G;
}
const guess = (header) =>
  Object.fromEntries(FIELDS.map(([k, , re]) => {
    const H = header.map((c) => c.trim()), time = /zeit|time|uhr/i, veh = /fahrzeug|vehicle|wagen/i;
    const no = (c) => (k === "from" || k === "to" ? time.test(c) : k === "train" ? veh.test(c) : k === "date" ? time.test(c) && !/date|datum/i.test(c) : false);
    const best = { date: /^(datum|date|tag)$/i, from: /^(von|from|start(bahnhof)?|abfahrtsort)$/i, to: /^(nach|to|ziel(bahnhof)?)$/i, train: /^(zug|linie|line|train)$/i }[k];
    const a = best ? H.findIndex((c) => best.test(c)) : -1, b = H.findIndex((c) => re.test(c) && !no(c));
    return [k, a >= 0 ? a : b >= 0 ? b : k === "date" ? H.findIndex((c) => re.test(c)) : -1];
  }));

/** Zellen, die mit = + - @ beginnen, werden beim Export entschärft (CSV-Injection). */
export const csvCell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
export const toCSV = (rows) => "\ufeff" + rows.map((r) => r.map(csvCell).join(";")).join("\n");
export const unCell = (s) => String(s ?? "").trim().replace(/^'(?=[=+\-@\t\r])/, "");
