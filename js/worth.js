// Preise zu den eigenen Fahrten holen und auf dem Gerät und im Konto merken (je Strecke nur einmal). transport.opendata.ch ist ein Gratis-Dienst: langsam, eine Anfrage nach der anderen.
import { connections, fare } from "./api.js";
import { modeOf } from "./lib/modes.js";
import { dist } from "./lib/geo.js";
import { localInput } from "./lib/format.js";
import { changed, onPull, FARES as KEY } from "./konto.js";
import { entryOf, unitKey, inSwiss } from "./lib/worth.js";

const DAY = 864e5;
const MAX = 300, QUOTA = "komp-fares-day"; // höchstens so viele neue Strecken pro Tag und Gerät: Das Kontingent gilt für alle Apps zusammen
const today = () => new Date().toISOString().slice(0, 10);
const used = () => { const [d, n] = (localStorage.getItem(QUOTA) || "").split("|"); return d === today() ? +n || 0 : 0; };
export const quotaSpent = () => used() >= MAX;
let mem = null; onPull(() => { mem = null; }); // Preise von einem anderen Gerät
const all = () => { if (!mem) try { mem = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch { mem = {}; } return mem; };
/** Eintrag, null (kein Preis) oder undefined (nicht bekannt oder veraltet) */
export function known(k) { const e = all()[k]; if (!e || Date.now() - e.at > (e.f ? 365 : 30) * DAY) return undefined; return e.f ? e : null; }
function keep(k, e) { all()[k] = { ...(e || {}), at: Date.now() }; try { localStorage.setItem(KEY, JSON.stringify(mem)); changed(3e4); } catch { /* voll oder privat: nur bis zum Schliessen */ } }

const legs = new Map(); // Strecke -> { c, s } für Ketten nochmals brauchen
const line = (x) => String(x || "").replace(/\s+/g, "").toLowerCase();
/** Direkte Verbindung wie bei der Fahrt, gleicher Wochentag und gleiche Zeit in den nächsten Tagen (vergangene Tage kennt der Dienst nicht). null: keine */
async function legOf(t) {
  const k = unitKey([t]); if (legs.has(k)) return legs.get(k);
  let when = ""; const d = Date.parse(t.dep); if (Number.isFinite(d)) { let x = d; if (x < Date.now()) x += Math.ceil((Date.now() - x) / (7 * DAY)) * 7 * DAY; when = localInput(x); }
  const P = (t.stops || []).filter((s) => s.c), near = (st, c) => { const p = st?.coordinate; return !c || p?.x == null || dist(c, [p.x, p.y]) < 1.5; };
  const mode = modeOf(t.category), L = (await connections(t.from_station, t.to_station, when)).map((c) => ({ c, s: c.sections.filter((s) => s.journey) }))
    .filter((x) => x.s.length === 1 && near(x.s[0].departure.station, P[0]?.c) && near(x.s[0].arrival.station, P.at(-1)?.c));
  const j = (x) => x.s[0].journey, same = (x) => modeOf(j(x).category) === mode;
  const r = L.find((x) => same(x) && t.train && line(`${j(x).category}${j(x).number}`) === line(t.train)) || L.find(same) || (mode === "ship" || mode === "cable" ? null : L.find((x) => !/ship|cable/.test(modeOf(j(x).category)))) || null;
  legs.set(k, r); return r;
}
/** Preis eines Billetts (eine oder mehrere Fahrten mit Umstieg). Wirft bei Netzproblemen. */
export async function unitPrice(u) {
  const k = unitKey(u), have = known(k); if (have !== undefined) return have;
  if (!u.every(inSwiss)) return null;
  const S = []; let c = null;
  for (const t of u) { const l = await legOf(t); if (!l) { keep(k, null); return null; } c ||= l.c; S.push(...l.s); }
  let a = null; try { a = await fare({ ...c, sections: S }); } catch (e) { if (e.retry) throw e; }
  const e = entryOf(a, S); keep(k, e); return e;
}

let running = false; const failed = new Set();
/** Fehlende Preise der Reihe nach holen. todo(): was noch fehlt; onStep(): nach jedem Preis; alive(): weitermachen? → true: fertig, false: abgebrochen */
export async function fillPrices(todo, onStep, alive, pause = 900) {
  if (running) return false;
  running = true; let bad = 0;
  try {
    while (alive()) {
      const u = todo().find((x) => !failed.has(unitKey(x))); if (!u) return true;
      if (quotaSpent()) return true;
      if (!document.hidden) {
        try { localStorage.setItem(QUOTA, `${today()}|${used() + 1}`); } catch { /* privat */ }
        try { await unitPrice(u); bad = 0; } catch { failed.add(unitKey(u)); if (++bad >= 3) return false; }
        if (alive()) onStep();
      }
      await new Promise((r) => setTimeout(r, document.hidden ? 3000 : pause));
    }
    return false;
  } finally { running = false; }
}
export const retryFailed = () => failed.clear();
