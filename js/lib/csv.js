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
