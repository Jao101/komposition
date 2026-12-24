// Prüft am echten Fahrplan, ob die App bei Zügen, deren Halteliste vor dem Ziel aufhört, den Weiterlauf findet (js/lib/wings.js).
// node scripts/weiterlauf.mjs [JJJJ-MM-TT] [HH:MM]  – fragt transport.opendata.ch, höchstens drei Anfragen gleichzeitig. Nach dem Fahrplanwechsel laufen lassen.
import { execFile } from "node:child_process";
import { splitOf, wingsOf } from "../js/lib/wings.js";
const [day = new Date().toISOString().slice(0, 10), time = "12:00"] = process.argv.slice(2);
const ORTE = "Zürich HB|Bern|Basel SBB|Luzern|Lausanne|Genève|St. Gallen|Winterthur|Olten|Biel/Bienne|Chur|Thun|Fribourg/Freiburg|Neuchâtel|Sion|Brig|Bellinzona|Lugano|Schaffhausen|Aarau|Interlaken Ost|Landquart|Rapperswil SG|Arth-Goldau|Delémont|Yverdon-les-Bains|Ziegelbrücke|Solothurn|Langenthal|Burgdorf|Zug|Spiez|Romanshorn|Visp|Samedan|Herisau|Wattwil|Bulle|Zweisimmen|Martigny".split("|");
const cache = new Map();
const board = (station, datetime) => { const k = station + datetime; if (!cache.has(k)) cache.set(k, new Promise((res) => execFile("curl", ["-sS", "-m", "25", "-A", "komposition (github.com/Jao101/komposition)", "-G", "https://transport.opendata.ch/v1/stationboard", "--data-urlencode", "station=" + station, "--data-urlencode", "limit=40", "--data-urlencode", "datetime=" + datetime, "--data-urlencode", "transportations[]=train"], { maxBuffer: 5e7 }, (e, o) => { try { res(JSON.parse(o).stationboard || null); } catch { res(null); } }))); return cache.get(k); };
const pool = async (L, f) => { const Q = [...L]; await Promise.all([1, 2, 3].map(async () => { while (Q.length) await f(Q.shift()); })); };
const todo = new Map(); let n = 0;
await pool(ORTE, async (o) => { const B = await board(o, `${day} ${time}`); if (!B) return console.log("keine Antwort:", o); for (const j of B) { n++; const s = splitOf(j); if (s) { const k = [j.category + j.number, s.n, j.to].join("|"); if (!todo.has(k)) todo.set(k, { j, s, o }); } } });
const gut = [], offen = [];
await pool([...todo.values()], async ({ j, s, o }) => { const W = wingsOf(j, s, await board(s.n, s.arr.slice(0, 16).replace("T", " "))); (W.length ? gut : offen).push(`${j.category}${j.number} ${o} ${j.stop.departure.slice(11, 16)} bis ${s.n} ${s.arr.slice(11, 16)}, Ziel ${j.to}: ` + W.map((w) => `${w.j.category}${w.j.number} ${w.j.stop.departure.slice(11, 16)} → ${w.to}`).join(" + ")); });
console.log(`${n} Züge, ${todo.size} Linien hören vor dem Ziel auf\n\nWeiterlauf gefunden (${gut.length}):\n${gut.sort().join("\n")}\n\nNicht gefunden (${offen.length}), meist Ausland oder Wendezug:\n${offen.sort().join("\n")}`);
