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
  else if ((m = v.match(/^(\d{1,2})[.\/](\d{1,2})[.\/](\d{4})/))) [, da, mo, y] = m;
  else return null;
  const s = `${y}-${String(mo).padStart(2, "0")}-${String(da).padStart(2, "0")}`, t = new Date(s);
  return !isNaN(t) && t.toISOString().startsWith(s) ? s : null;
}

export const FIELDS = [
  ["date", "Datum *", /datum|date|depart|abfahrt(?!sort)|start.*(time|zeit)/i],
  ["from", "Von *", /^von|from|origin|start|abfahrtsort/i],
  ["to", "Nach *", /^nach|^to|dest|ziel|arrival|ankunft/i],
  ["train", "Zug", /^zug|line|linie|train|number/i],
  ["typ", "Fahrzeugtyp", /typ|category|rolling/i],
  ["nrs", "Fahrzeuge", /fahrzeuge|vehicle|unit/i],
  ["note", "Notiz", /notiz|note|body|text/i],
];
export const guessColumns = (header) =>
  Object.fromEntries(FIELDS.map(([k, , re]) => [k, header.findIndex((c) => re.test(c.trim()))]));

/** Zellen, die mit = + - @ beginnen, werden beim Export entschärft (CSV-Injection). */
export const csvCell = (v) => { let s = String(v ?? ""); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
export const toCSV = (rows) => "\ufeff" + rows.map((r) => r.map(csvCell).join(";")).join("\n");
export const unCell = (s) => String(s ?? "").trim().replace(/^'(?=[=+\-@\t\r])/, "");
