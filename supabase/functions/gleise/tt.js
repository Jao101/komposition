// Antworten der Deutschen Bahn (DB API Marketplace, Timetables v1) lesen: Gleis, Gleiswechsel, Verspätungsgrund.
//   plan/{Nummer}/{JJMMTT}/{HH}: Soll einer Stunde    fchg/{Nummer}: alle bekannten Änderungen
// Aufbau: <s id><tl c n/><ar pt pp l/><dp pt pp l/></s>; Änderungen: ct (Zeit), cp (Gleis), cs="c" (fällt aus), <m t="d" c="43" ts/> (Grund)

// Bedeutung der Grund-Nummern, eigene kurze Worte. Nur Gründe für Verspätung oder Ausfall, keine Angaben zu Wagen und WLAN.
export const WHY = {
  2: "Polizeieinsatz", 3: "Feuerwehreinsatz an der Strecke", 4: "Personal fehlt kurzfristig", 5: "Ärztliche Hilfe für einen Fahrgast", 6: "Notbremse gezogen", 7: "Personen auf der Strecke",
  8: "Notarzteinsatz auf der Strecke", 9: "Streik", 10: "Tiere auf der Strecke", 11: "Unwetter", 12: "Warten auf ein Schiff", 13: "Pass- und Zollkontrolle", 14: "Defekt am Bahnhof", 15: "Vandalismus",
  16: "Entschärfung einer Bombe", 17: "Beschädigte Brücke", 18: "Baum auf der Strecke", 19: "Unfall an einem Bahnübergang", 20: "Tiere auf der Strecke", 21: "Warten auf Umsteigende", 22: "Wetter",
  24: "Verspätung aus dem Ausland", 25: "Wagen werden angehängt", 26: "Wagen werden abgehängt", 28: "Gegenstände auf der Strecke", 31: "Bauarbeiten", 32: "Längerer Halt am Bahnhof",
  33: "Defekt an der Fahrleitung", 34: "Defekt an einem Signal", 35: "Strecke gesperrt", 36: "Defekt am Zug", 37: "Fahrzeug fehlt kurzfristig", 38: "Defekt an der Strecke", 39: "Viel Verkehr auf der Strecke",
  40: "Defekt am Stellwerk", 41: "Defekt an einem Bahnübergang", 42: "Zug muss langsamer fahren", 43: "Verspäteter Zug davor", 44: "Warten auf einen entgegenkommenden Zug", 45: "Anderer Zug hat Vorrang",
  46: "Anderer Zug hat Vorrang", 47: "Zug zu spät bereitgestellt", 48: "Verspätung aus vorheriger Fahrt", 49: "Personal fehlt kurzfristig", 50: "Personal kurzfristig krank", 51: "Personal kommt verspätet an",
  52: "Streik", 53: "Folgen eines Unwetters", 54: "Weniger Gleise verfügbar", 55: "Defekt an einem anderen Zug", 56: "Warten auf Umsteigende", 57: "Zusätzlicher Halt", 58: "Umleitung", 59: "Schnee und Eis",
  60: "Langsamer wegen Wetter", 61: "Defekte Türe", 62: "Defekt am Zug, behoben", 63: "Zug wird untersucht", 64: "Defekt an einer Weiche", 65: "Erdrutsch", 66: "Hochwasser", 67: "Anordnung einer Behörde",
  68: "Sehr viele Fahrgäste", 69: "Zug fährt langsamer",
};

const attrs = (t) => { const o = {}; for (const m of t.matchAll(/([\w-]+)="([^"]*)"/g)) o[m[1]] = m[2].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&"); return o; };

/** XML → Map(Kennung → { tl, ar, dp }), ar/dp mit m: [{ t, c, ts }] */
export function parseTt(xml) {
  const M = new Map();
  let s = null, at = null;
  for (const x of String(xml || "").matchAll(/<(\/?)(s|tl|ar|dp|m)\b([^>]*?)(\/?)>/g)) {
    const [, end, tag, raw, self] = x;
    if (end) { if (tag === "s") s = at = null; else if (tag === at?.tag) at = null; continue; }
    const a = attrs(raw);
    if (tag === "s") { s = { m: [] }; at = null; if (a.id) M.set(a.id, s); if (self) s = null; continue; }
    if (!s) continue;
    if (tag === "tl") s.tl = a;
    else if (tag === "m") (at ? at.o.m : s.m).push(a);
    else { s[tag] = { ...a, m: [] }; at = self ? null : { tag, o: s[tag] }; }
  }
  return M;
}

// «2612251910» (Ortszeit in Deutschland) → ms
const offset = (ms) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(ms).map((x) => [x.type, x.value])); return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour, +p.minute) - ms; };
export function berlinMs(t) {
  const m = /^(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(t || ""); if (!m) return null;
  const u = Date.UTC(2000 + +m[1], m[2] - 1, +m[3], +m[4], +m[5]);
  return u - offset(u - offset(u));
}
/** ms → [«JJMMTT», «HH»] in Ortszeit in Deutschland */
export function berlinHour(ms) { const d = new Date(ms + offset(Math.floor(ms / 6e4) * 6e4)).toISOString(); return [d.slice(2, 10).replaceAll("-", ""), d.slice(11, 13)]; }

const lineOf = (x) => String(x || "").replace(/^[A-Za-z]+\s*/, "");
/** Ein Halt (an oder ab): { t: Soll in ms, p: Gleis Soll, cp: neues Gleis, d: Minuten später, x: fällt aus, w: Grund } */
function side(p, c) {
  const a = { ...p, ...c }, t = berlinMs(p?.pt ?? c?.pt); if (t == null) return null;
  const ct = berlinMs(c?.ct), d = ct == null ? 0 : Math.round((ct - t) / 6e4), x = a.cs === "c", pp = p?.pp ?? c?.pp ?? "", cp = c?.cp ?? "";
  const why = (c?.m || []).filter((m) => m.t === "d" && WHY[+m.c]).sort((q, r) => String(r.ts || "").localeCompare(String(q.ts || "")))[0];
  return { t, ...(pp ? { p: pp } : {}), ...(cp && cp !== pp ? { cp } : {}), ...(d > 0 ? { d } : {}), ...(x ? { x: true } : {}), ...(why && (d >= 2 || x) ? { w: WHY[+why.c] } : {}) };
}
/** Soll-Stunden und Änderungen zusammenlegen → [{ c: Gattung, n: Zugnummer, l: Linie, a: Ankunft, b: Abfahrt }] */
export function rowsOf(plans, changes) {
  const out = [], seen = new Set();
  for (const P of plans) for (const [id, s] of P) {
    if (seen.has(id) || !s.tl?.n) continue; seen.add(id);
    const c = changes?.get(id), a = side(s.ar, c?.ar), b = side(s.dp, c?.dp), l = lineOf(s.dp?.l || s.ar?.l);
    if (a || b) out.push({ c: s.tl.c || "", n: String(+s.tl.n || s.tl.n), ...(l ? { l } : {}), ...(a ? { a } : {}), ...(b ? { b } : {}) });
  }
  return out;
}

/** Bahnhofsnummern am Ort: der nächste bis 800 m und alle weiteren bis 250 m um ihn (z. B. S-Bahn im Untergrund), höchstens 3 */
export function evasAt(list, lat, lon) {
  const D = (a, b, c, d) => Math.hypot((a - c) * 111.2, (b - d) * 111.32 * Math.cos(a * Math.PI / 180));
  let best = null, bd = 0.8;
  for (const s of list) { const d = D(lat, lon, s[1], s[2]); if (d < bd) { bd = d; best = s; } }
  if (!best) return [];
  return list.map((s) => [D(best[1], best[2], s[1], s[2]), s[0]]).filter(([d]) => d <= 0.25).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 3).map((x) => x[1]);
}
