// Aufenthalt am Zwischenhalt: zwei Verbindungen (bis zum Halt, danach weiter) zu einer zusammensetzen. Ohne Oberfläche; get() holt die Verbindungen.
import { ms, planFrom } from "./plans.js";
import { localInput } from "./format.js";

export const MAX_STAY = 720; // Minuten
export const cleanStay = (x) => Math.min(MAX_STAY, Math.max(0, Math.round(+x) || 0));
// Anfang und Ende mit den Fusswegen davor und danach (ohne sie wäre der Aufenthalt zu lang gerechnet)
const start = (c) => ms(c.from?.departure || planFrom(c).dep), end = (c) => ms(c.to?.arrival || planFrom(c).arr);
const join = (a, b, min) => ({ ...a, to: b.to, duration: null, sections: [...a.sections, ...b.sections], stay: { i: planFrom(a).legs.length, min } });
const CALLS = 4; // höchstens so viele Anfragen für den zweiten Teil
/**
 * Verbindungen a → v, dort mindestens min Minuten, dann v → b. get(von, nach, Zeit, istAnkunft, Seite) → Verbindungen.
 * Zu jeder Fahrt des ersten Teils die früheste Ankunft; bei arr (Zeit = Ankunft) zu jeder Fahrt des zweiten Teils die späteste Abfahrt.
 */
export async function stayConns(get, a, v, b, { when = "", arr = false, page = 0, min }) {
  const ok = (L) => L.filter((c) => planFrom(c)), gap = min * 6e4, pool = []; let calls = 0;
  const one = ok(await (arr ? get(v, b, when, true, page) : get(a, v, when, false, page))).sort((x, y) => (arr ? start(y) - start(x) : end(x) - end(y))), out = [];
  for (const c of one) {
    const t = arr ? start(c) - gap : end(c) + gap;
    const best = () => pool.filter((x) => (arr ? end(x) <= t : start(x) >= t)).sort((x, y) => (arr ? start(y) - start(x) : end(x) - end(y) || x.sections.length - y.sections.length))[0];
    let x = best();
    if (!x && calls < CALLS) { calls++; pool.push(...ok(await (arr ? get(a, v, localInput(t), true, 0) : get(v, b, localInput(Math.ceil(t / 6e4) * 6e4), false, 0)))); x = best(); }
    if (x) out.push(arr ? join(x, c, min) : join(c, x, min));
  }
  return out.sort((x, y) => start(x) - start(y));
}
