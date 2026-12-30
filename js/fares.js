// Abos (auf dem Gerät und im Konto, js/konto.js) und Billettpreise holen.
import { cleanAbos, toPay, fareKey, total } from "./lib/fares.js";
import { connections, fare } from "./api.js";
import { changed, ABOS as KEY } from "./konto.js";

export function myAbos() { try { return cleanAbos(JSON.parse(localStorage.getItem(KEY) || "null")); } catch { return cleanAbos(null); } }
export function saveAbos(a) { try { localStorage.setItem(KEY, JSON.stringify(cleanAbos(a))); changed(); } catch { /* privat */ } }

/** Strecken-Abo: Haltestellen der Verbindung mit den wenigsten Umstiegen holen (über: Zwischenort oder leer). */
export async function routeAbo(a, b, via = null) {
  const L = (await connections(a.id, b.id, "", false, via?.id)).filter((c) => c.sections?.some((s) => s.journey));
  const c = L.sort((x, y) => (x.transfers ?? 9) - (y.transfers ?? 9))[0]; if (!c) return null;
  const ids = [...new Set(c.sections.filter((s) => s.journey).flatMap((s) => [s.departure, ...(s.journey.passList || []), s.arrival]).map((p) => String(p?.station?.id || "").replace(/^0+/, "")).filter(Boolean))];
  return { from: a.name, to: b.name, ...(via ? { via: via.name } : {}), ids };
}

const cache = new Map(); // Schlüssel -> Versprechen mit der Antwort (null: kein Preis bekannt)
function ask(c, sections) {
  const k = fareKey(sections);
  if (!cache.has(k)) cache.set(k, fare({ ...c, stay: undefined, sections }).catch((e) => { if (e.retry) cache.delete(k); return null; }));
  return cache.get(k);
}
/** Preis einer Verbindung mit den eigenen Abos: { chf, all, part, max } oder null (unbekannt). */
export async function priceFor(c, abos = myAbos()) {
  const pay = toPay(c, abos); if (pay.all) return total(pay, [], abos);
  const F = []; for (const g of pay.groups) F.push(await ask(c, g));
  const whole = pay.part && !abos.ga ? await ask(c, c.sections.filter((s) => s.journey)) : null;
  return total(pay, F, abos, whole);
}
