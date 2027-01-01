// Fahrt ändern: Regeln und Speichern ohne Oberfläche. Die Website (views/trip.js) und die native App (android/app) nutzen beide diese Datei.
import { sb, searchStations } from "./api.js";
import { rideOn } from "./weiter.js";
import { S, mine, load, dropPending, patchPending, realId, emit, tripById } from "./store.js";
import { toast } from "./ui.js";
import { notify } from "./push.js";
import { retryRoute } from "./maps.js";
import { depTz, arrTz } from "./lib/format.js";
import { plausibleVia } from "./lib/via.js";
import { pathKm } from "./lib/geo.js";
import { editDetails } from "./lib/tags.js";
import { doubt, sliceStops, applyTimes, timeOf, dateOf } from "./lib/tripedit.js";
import { typeFor } from "./lib/types.js";
import { nrsOf } from "./views/fleetpick.js";
import { known } from "./worth.js";
import { costOf, unitKey } from "./lib/worth.js";
import { ticketOf, ticketName, ticketKind, klOf } from "./lib/tickets.js";
import { abroad, passOf, passStats, upgradeOn, suggest, money } from "./lib/passes.js";
import { myPasses, setUpgrade, saveTickets } from "./passes.js";
import { myAbos } from "./fares.js";
import { hasAbo, aboText, chf } from "./lib/fares.js";
import { statusUrl } from "./lib/trwl.js";
import { knownGone, trwlLinked, deleteStatus, syncDestination, syncText } from "./traewelling.js";

/** Zur Fahrt passende eigene Billette: [{ p, auto }] */
export const suggested = (t) => suggest(t, myPasses(), mine());

/** Eigene Fahrt: Billett, Preis ohne Abo und was sie mit den eigenen Abos kostet. { ticket, rows: [[Name, Wert]], sug: passende Billette } */
export function fareInfo(x) {
  const e = known(unitKey([x])), a = myAbos(), tk = ticketOf(x), P = myPasses(), up = upgradeOn(x.traveled_on, P), pass = passOf(x, P), c = e ? costOf(e, [x], a, !!up) : null, swiss = abroad(x) === false;
  const ps = pass && passStats(pass, mine(), P), sug = !tk && x.price == null ? suggested(x) : [], upOn = up && x.price == null && klOf(x, a) === "1" && !pass;
  const paid = pass ? (ps.perTrip != null ? ["Kosten pro Fahrt", money(ps.perTrip, pass.currency)] : null) : x.price != null ? ["Selbst bezahlt", chf(x.price)] : !c || (!tk && !hasAbo(a)) ? null : c.pay === null ? ["Bezahlt", "Preis eintragen"] : c.up ? ["Klassenwechsel in die 1. Klasse", chf(c.pay)] : [tk ? "Bezahlt" : "Mit deinem Abo", c.pay ? chf(c.pay) : ticketKind(tk) === "free" || !tk ? "im Abo" : ticketName(tk, swiss)];
  return { ticket: tk ? ticketName(tk, swiss) : hasAbo(a) ? aboText(a) : "Nicht angegeben", sug,
    rows: [c && ["Preis ohne Abo", chf(c.full)], paid, upOn && ["Tages-Upgrade 1. Klasse", `${chf(+up.price || 0)} für den Tag`], ps?.used && (pass.days || ps.used > 1) && ["Reisetage", pass.days ? `${ps.used} von ${pass.days}` : ps.used]].filter(Boolean) };
}

const savePrice = async (t, price) => (price === String(t.price ?? "") ? {} : price === "" ? await sb.from("trip_prices").delete().eq("trip_id", t.id) : await sb.from("trip_prices").upsert({ trip_id: t.id, price: +price }));

/** Fenster «Billett»: f = { ticket, class, up, upprice, price }. Gibt eine Fehlermeldung zurück oder "". */
export async function saveTicket(t, f) {
  const v = (k) => String(f[k] || "").trim();
  if (f.up && v("upprice") === "") return "Preis des Upgrades eintragen.";
  try {
    await saveTickets([t.id], v("ticket"), String(f.class || ""));
    const r = await savePrice(t, v("price")); if (r.error) throw new Error(r.error.message);
    if (S.passesOk) await setUpgrade(t.traveled_on, f.up ? +v("upprice") : null);
  } catch (er) { return "Nicht gespeichert: " + er.message; }
  return "";
}
/** Vorgeschlagenes eigenes Billett für diese Fahrt übernehmen */
export async function usePass(x, id) {
  const p = myPasses().find((q) => q.id === id); if (!p) return false;
  try { await saveTickets([x.id], p.name, x.details?.class || p.class || null); toast(p.name); await load(); return true; } catch (er) { toast("Nicht gespeichert: " + er.message); return false; }
}

/** Läuft die Fahrt gerade (30 Min. Spielraum)? Dann meldet die App einen Kommentar sofort, sonst sammelt ihn der Server (live-push/sozial.js). */
export const unterwegs = (t, now = Date.now()) => !!t?.dep && !!t.arr && now >= Date.parse(t.dep) - 18e5 && now <= Date.parse(t.arr) + 18e5 + (t.delay_min || 0) * 6e4;

export async function addComment(id, body) {
  const { data, error } = await sb.from("comments").insert({ trip_id: id, author: S.name, body }).select("id"); if (error) { toast(error.message); return false; }
  if (data?.[0] && unterwegs(tripById(id))) notify("comment", data[0].id);
  await load(); return true;
}

/** Eigene Fahrt, die es auch bei Träwelling gibt und die von hier aus dort gelöscht werden kann */
export const alsoTrwl = (x) => !!(trwlLinked() && statusUrl(x) && !knownGone(x.details.trwl));
/** Automatisch eingecheckte Fahrt vor dem Löschen neu laden: Vielleicht hat der Server sie inzwischen zu Träwelling geschickt. */
export const freshTrip = async (x) => { if (!x?.details?.auto || x.details.trwl || x.wait) return x; await load().catch(() => {}); return tripById(x.id) || x; };
/** how: "both" (auch bei Träwelling) oder "here" */
export async function deleteTrip(x, how) {
  if (x.wait) { const id = await dropPending(x.id); if (!id) { toast("Check-in verworfen"); return true; } x = tripById(id) || { ...x, id }; } // noch nicht gesendet
  const both = alsoTrwl(x);
  // Zuerst bei Träwelling: klappt das nicht, bleibt auch hier alles (sonst wäre die Verknüpfung weg)
  if (how === "both") try { await deleteStatus(x.details.trwl); } catch (er) { toast(er.message === "abgemeldet" ? "Nichts gelöscht: Bitte Träwelling in den Einstellungen neu verbinden." : "Nichts gelöscht: Träwelling antwortet gerade nicht richtig."); return false; }
  const { error } = await sb.from("trips").delete().eq("id", x.id); if (error) { toast(error.message); return false; }
  if (both) toast(how === "both" ? "Fahrt gelöscht, auch bei Träwelling" : "Fahrt gelöscht, bei Träwelling bleibt sie");
  await load(); return true;
}

/** Namen der Orte, über die die Fahrt ohne Halt führt */
export const viaNamesOf = (d) => (Array.isArray(d?.via) ? d.via : []).map((x) => (typeof x === "string" ? x : x?.n)).filter(Boolean);
/**
 * «Fahrt bearbeiten» speichern. f: Angaben aus dem Formular (from, to, date, dep, arr, cat, train, line, nr, typ, op, delay, note, wagon, class, ticket, via, checked, price, priv).
 * ask([Titel, Text]): Rückfrage, true = trotzdem speichern.
 * → { msg } Fehler, {} abgebrochen, { done } gespeichert; done() lädt neu und gleicht das Ziel bei Träwelling ab.
 */
export async function saveTrip(t, f, ask) {
  const no = (msg) => ({ msg }), d = t.details && typeof t.details === "object" ? t.details : {}, viaNames = viaNamesOf(d);
  const nrs0 = Array.isArray(t.vehicle_numbers) ? t.vehicle_numbers : [], st0 = Array.isArray(t.stops) ? t.stops : [], date0 = dateOf(t), dep0 = timeOf(t.dep, depTz(t)), arr0 = timeOf(t.arr, arrTz(t));
  const v = (k) => String(f[k] || "").trim();
  // Via-Orte: neue Namen in Orte mit Koordinate auflösen; bei Änderung wird die Linie neu berechnet
  const names = v("via").split(",").map((x) => x.trim()).filter(Boolean);
  let via = Array.isArray(d.via) ? d.via : [], viaChanged = names.join("|") !== viaNames.join("|");
  if (viaChanged) {
    try {
      via = [];
      for (const n of names) { const x = (await searchStations(n))[0]; if (!x?.coordinate) return no(`«${n}» nicht gefunden.`); const c = [x.coordinate.x, x.coordinate.y]; if (!plausibleVia(t.stops || [], { c })) return no(`«${x.name}» liegt nicht auf der Strecke dieser Fahrt.`); via.push({ n: x.name, c }); }
    } catch { return no("Orte konnten nicht gesucht werden (kein Netz?)."); }
  }
  const upd = {}, drop = new Set();
  let stops = st0, newRoute = viaChanged, more = null;
  // Bahnhöfe: innerhalb des Laufwegs → Teilstück; sonst neu suchen (dann gilt die alte Fahrplan-Fahrt nicht mehr)
  const from = v("from"), to = v("to");
  if (from !== (t.from_station ?? "") || to !== (t.to_station ?? "")) {
    let part = sliceStops(st0, from, to); const at = (n) => st0.findIndex((x) => x?.n === n), cut = part && d.ojp2 ? at(d.ojp2.n) : -1;
    if (!part) { more = await rideOn(t, to); part = more && sliceStops(more.stops, from, to); if (!part) more = null; } // weitergefahren: Halte aus dem Fahrplan
    if (more || (cut >= 0 && at(part.at(-1).n) <= cut)) drop.add("ojp2"); // Ausstieg vor oder am Trennbahnhof
    if (part) { stops = part; drop.add("rt"); if (part[0].t) upd.dep = part[0].t; if (part.at(-1).t) upd.arr = part.at(-1).t; } // Zeiten der neuen Halte
    else {
      try {
        stops = await Promise.all([[from, t.from_station, st0[0]], [to, t.to_station, st0.at(-1)]].map(async ([n, was, old]) => {
          if (n === was && old?.c) return { n: old.n || n, c: old.c, ...(old.z ? { z: old.z } : {}) };
          const x = (await searchStations(n))[0]; if (!x?.coordinate) throw new Error(`«${n}» nicht gefunden.`);
          return { n: x.name, c: [x.coordinate.x, x.coordinate.y] };
        }));
      } catch (er) { return no(/nicht gefunden/.test(er.message) ? er.message : "Orte konnten nicht gesucht werden (kein Netz?)."); }
      ["ojp", "ojp2", "tr", "rt", "fz", "wpos", "wv", "sc"].forEach((k) => drop.add(k));
    }
    Object.assign(upd, { from_station: stops[0].n, to_station: stops.at(-1).n, stops, km: pathKm(stops) }); newRoute = true;
  }
  // Datum und Zeiten (Ortszeit); Wagenreihung gilt nur für Datum und Zug von damals
  if (v("date") !== date0 || v("dep") !== dep0 || v("arr") !== arr0) {
    // Unveränderte Zeit im Formular = Zeit des (evtl. neuen) Halts
    const dz = stops[0]?.z || depTz(t), az = stops.at(-1)?.z || arrTz(t);
    const depT = v("dep") === dep0 && upd.dep ? timeOf(upd.dep, dz) : v("dep"), arrT = v("arr") === arr0 && upd.arr ? timeOf(upd.arr, az) : v("arr");
    const r = applyTimes({ ...t, dep: upd.dep ?? t.dep, stops }, { date: v("date"), dep: depT, arr: arrT });
    Object.assign(upd, { traveled_on: r.traveled_on, dep: r.dep, arr: r.arr, stops: r.stops });
    if (v("arr") !== arr0 || v("date") !== date0) drop.add("rt");
    if (v("date") !== date0) { drop.add("fz"); drop.add("wpos"); drop.add("wv"); }
  }
  if (v("train") !== (t.train ?? "")) { drop.add("fz"); drop.add("wpos"); drop.add("wv"); }
  const det = editDetails(d, { wagon: v("wagon"), class: v("class"), ticket: v("ticket"), checked: !!f.checked }, viaChanged || newRoute ? { via, viaChanged: true } : {});
  if (f.early !== undefined) { const n = Math.min(60, Math.max(0, parseInt(v("early")) || 0)); if (n) det.early = n; else delete det.early; } // Minuten vor der Fahrplanzeit abgefahren
  delete det.nr0; if (nrs0.length && !nrsOf(v("nr"), v("op")).length) det.nr0 = 1; // Nummer absichtlich gelöscht: nicht von selbst wieder eintragen
  if (v("line")) det.line = v("line"); else delete det.line;
  drop.forEach((k) => delete det[k]); if (more?.ojp2) det.ojp2 = more.ojp2;
  const nrs = nrsOf(v("nr"), v("op"));
  // Nur nachfragen, was gerade geändert wurde
  const q = doubt({ ...t, ...upd, category: v("cat"), operator: v("op"), vehicle_numbers: nrs, delay_min: parseInt(v("delay")) || 0 }, mine(), { times: "dep" in upd || "arr" in upd, nrs: nrs.join() !== nrs0.join() });
  if (q && !(await ask(q))) return {};
  const all = { ...upd, ...(newRoute ? { route: null } : {}), category: v("cat"), train: v("train"),
    vehicle_numbers: nrs, vehicle_type: v("typ") || typeFor(nrs, v("op")), operator: v("op"), delay_min: Math.max(0, parseInt(v("delay")) || 0), note: v("note"), is_private: !!f.priv, details: det };
  if (t.wait) { // noch nicht gesendet: im vorgemerkten Check-in ändern, er geht später als Ganzes weg
    if (patchPending(t.id, () => all, v("price"))) return { done: async () => emit() };
    const id = realId(t.id); if (id === t.id) return no("Nicht gespeichert: Dieser Check-in wartet nicht mehr."); t = tripById(id) || { ...t, id };
  }
  const { error } = await sb.from("trips").update(all).eq("id", t.id);
  if (error) return no(error.message);
  const r = await savePrice(t, v("price"));
  if (r.error) return no(r.error.message);
  return { done: async () => {
    if (newRoute) retryRoute(t.id); await load();
    if (upd.to_station && upd.to_station !== t.to_station) { const m = syncText(await syncDestination({ ...t, ...upd, details: det })); if (m) toast(m); }
  } };
}
