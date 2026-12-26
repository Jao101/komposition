// Abos und Kosten: Rechnung aus js/kostenseite.js, js/passes.js und js/abocard.js (wie die Website), hier als Daten zum Zeichnen.
import { S, mine, load, emit } from "../../../js/store.js";
import { summarize, years } from "../../../js/lib/stats.js";
import { searchStations } from "../../../js/api.js";
import { toast, confirmSheet } from "../../../js/ui.js";
import { myAbos, saveAbos } from "../../../js/fares.js";
import { hasAbo, aboText } from "../../../js/lib/fares.js";
import { worthOf } from "../../../js/lib/worth.js";
import { known, fillPrices, retryFailed, quotaSpent } from "../../../js/worth.js";
import { TICKETS, ticketOf, ticketName, pickTrips } from "../../../js/lib/tickets.js";
import { passDays, abroad } from "../../../js/lib/passes.js";
import { myPasses, remove, saveTickets, fitting, savePicked } from "../../../js/passes.js";
import { ABOS, ABO_NOTE, findRoute } from "../../../js/abocard.js";
import { fahrten, worthInfo, passList } from "../../../js/kostenseite.js";
import { prices } from "../../../js/reiseseite.js";
import { dateDe, dateShort, hm } from "../../../js/lib/format.js";

let year = "", on = false, state = "", run = 0, open = false; // on: ohne Abo erst auf Tipp rechnen; run: Nummer der offenen Seite
const list = () => (year ? mine().filter((t) => t.traveled_on.startsWith(year)) : mine());
/** Fehlende Preise holen, solange die Seite offen ist */
async function fill() {
  if (!open || !(hasAbo(myAbos()) || on || mine().some(ticketOf))) return;
  const me = run; if (state === "run") return void setTimeout(() => me === run && fill(), 1500); // eine frühere Seite hört gerade erst auf
  const todo = () => worthOf(list(), myAbos(), known, myPasses()).todo; if (!todo().length || quotaSpent()) return;
  state = "run"; emit(); const ok = await fillPrices(todo, emit, () => open && me === run); state = ok || !open || me !== run ? "" : "err"; emit();
}
/** Karte «Meine Abos», auch auf der Seite «Reisen» */
export const aboData = () => { const a = myAbos(); return { t: `${hasAbo(a) ? aboText(a) : "Kein Abo"} · ${a.kl}. Klasse`, kl: a.kl, list: ABOS.map(([k, t, sub]) => ({ k, t, sub, on: !!a[k] })), routes: a.routes.map((r) => ({ t: `${r.from} – ${r.to}${r.via ? ` über ${r.via}` : ""}`, sub: `${r.ids.length} Halte` })), note: ABO_NOTE }; };
const keep = (a) => { saveAbos(a); prices(emit); emit(); fill(); }; // Preise der gesuchten Verbindungen mit den neuen Abos holen
export function costPage() {
  const Y = years(mine()); if (!Y.includes(year)) year = "";
  return { abo: aboData(),
    year, years: Y.length > 1 ? Y : [], worth: worthInfo(list(), year, myPasses(), on, state), passes: passList(myPasses()), none: !mine().length && S.loaded };
}
/** Fenster: passende Fahrten zuordnen (open) oder Fahrten eines Passes mit Reisetagen wählen (days) */
export function passTripsPage({ id }) {
  const p = myPasses().find((x) => x.id === id); if (!p) return null;
  if (!p.days) return { name: p.name, days: 0, list: fitting(p).map(({ t, auto }) => ({ id: t.id, t: `${t.from_station} → ${t.to_station}`, sub: dateShort(t.traveled_on), on: !!auto })) };
  const D = passDays(p, mine(), myPasses()); if (!D.length) return null;
  return { name: p.name, days: p.days, text: `Mit welchen Fahrten warst du mit «${p.name}» unterwegs? Hier sind alle vom ${dateDe(p.starts_on)} bis ${dateDe(p.ends_on)}.`, tickets: TICKETS.filter(([k]) => k !== "Interrail").map(([k, t]) => ({ k, t })),
    groups: D.map((d) => ({ t: dateShort(d.day), list: d.trips.map(({ t, on: x }) => ({ id: t.id, t: `${t.from_station} → ${t.to_station}`, sub: [t.dep ? hm(t.dep) : "", ticketName(ticketOf(t), abroad(t) === false)].filter(Boolean).join(" · "), on: !!x })) })) };
}
/** Fenster «Billette zuordnen»: Vorgaben und Zahl der passenden Fahrten */
export const manyPage = ({ from, to, only }) => ({ year, tickets: { list: TICKETS.map(([k, t]) => ({ k, t: k ? ticketName(k) : t })), other: false }, n: pickTrips(mine(), { from, to, only }).length });

export const costActions = {
  async costOpen() { open = true; run++; fill(); return {}; },
  async costClose() { open = false; return {}; },
  async costYear({ y }) { year = y; emit(); fill(); return {}; },
  async costGo() { on = true; retryFailed(); fill(); return {}; },
  async aboSet({ k, v }) { const a = myAbos(); a[k] = v; keep(a); return {}; },
  async aboDel({ i }) { const a = myAbos(); a.routes.splice(i, 1); keep(a); return {}; },
  async aboRoute({ from, to, via }) { const n = [from, to, via].map((x) => String(x || "").trim()); if (!n[0] || !n[1]) return { msg: "Von und Nach ausfüllen." }; const { r, err } = await findRoute(n); if (!r) return { msg: err }; const a = myAbos(); a.routes.push(r); keep(a); return { ok: true }; },
  async names({ q }) { return { list: q.trim().length < 2 ? [] : (await searchStations(q.trim()).catch(() => [])).slice(0, 8).map((x) => x.name) }; },
  async passDelete({ id }) { if (!(await confirmSheet("Billett löschen?", "Die Fahrten und ihre Billette bleiben.", "Löschen"))) return {}; try { await remove(id); } catch (e) { toast(e.message); return {}; } toast("Gelöscht"); return { ok: true }; },
  async passAssign({ id, ids }) { const p = myPasses().find((x) => x.id === id); if (!ids.length) return { ok: true }; try { await saveTickets(ids, p.name, p.class || null); } catch (e) { return { msg: "Nicht gespeichert: " + e.message }; } toast(`${p.name}: ${fahrten(ids.length)}`); await load(); return { ok: true }; },
  async passPick({ id, ids, other, days }) { const p = myPasses().find((x) => x.id === id); let ch; try { ch = await savePicked(p, new Set(ids), other); } catch (e) { return { msg: "Nicht gespeichert: " + e.message }; } toast(`${p.name}: ${fahrten(ids.length)} an ${days} von ${p.days} Reisetagen`); if (ch) await load(); return { ok: true }; },
  async manySave({ from, to, only, ticket, cls }) { const L = pickTrips(mine(), { from, to, only }), k = String(ticket || "").trim(); if (!L.length) return {}; try { await saveTickets(L.map((t) => t.id), k, cls === "*" ? null : cls); } catch (e) { await load(); return { msg: "Nicht alles gespeichert: " + e.message }; } toast(`${ticketName(k)}: ${fahrten(L.length)}`); await load(); return { ok: true }; },
};
