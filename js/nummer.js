// Fahrzeugnummer nachträglich: fehlt sie bei einer eigenen Fahrt, kommt sie von Mitfahrenden im gleichen Zug, sonst fragt die App während der Fahrt
// nochmals nach der Wagenreihung. Klappt beides nicht (Bus, Tram, Bahnen ohne Daten), kann man sie auf der Live-Seite eintippen.
import { S, mine, patchPending, realId, tripById } from "./store.js";
import { sb, formation } from "./api.js";
import { modeOf } from "./lib/modes.js";
import { zurichDate } from "./lib/format.js";
import { FLEET, fleetGroupOf, busNr, busNrKnown, normNr, typeFor, unitsOnRide, evuTry } from "./lib/types.js";
import { mateNrs, suchNr } from "./lib/nummer.js";
import { vonVorne } from "./lib/coaches.js";

const ohne = (t) => !t.vehicle_numbers?.length, KINDS = ["rail", "tram", "metro", "bus"], WORT = { rail: "am Zug", tram: "am Tram", metro: "an der Metro", bus: "am Bus" };
const GAP = 3 * 6e4, MAX = 8, NACH = 60 * 6e4; // alle 3 Min., höchstens 8-mal; vor der Abfahrt und ab 1 h nach der Ankunft nur noch zweimal (später eingecheckt). Der Dienst kennt nur den aktuellen Tag.
const tries = new Map(), saving = new Set(); // Fahrt → { n, at, busy }

// Kann der Fahrzeugdienst für diese Fahrt etwas wissen? { evus, no, date } oder null
function gefragt(t) {
  const q = suchNr(t); if (!q || t.wait || q.date !== zurichDate() || modeOf(t.category) !== "rail") return null;
  const evus = t.details?.fz?.evu ? [t.details.fz.evu] : evuTry(t.operator || "");
  return evus.length ? { ...q, evus } : null;
}

async function put(t, upd) {
  if (t.wait) { if (patchPending(t.id, () => upd)) return true; const id = realId(t.id); if (id === t.id) return false; t = tripById(id) || { ...t, id }; }
  if (saving.has(t.id)) return false;
  saving.add(t.id);
  try { const { error } = await sb.from("trips").update(upd).eq("id", t.id); if (error) return false; } catch { return false; } finally { saving.delete(t.id); }
  Object.assign(tripById(t.id) || t, upd);
  return true;
}
const nummern = (t, nrs) => ({ vehicle_numbers: nrs, vehicle_type: typeFor(nrs, t.operator) || t.vehicle_type || "" });

/** Fehlende Nummern der letzten zwei Tage suchen; true, wenn etwas dazukam. Darf oft aufgerufen werden. */
export async function nummerSuchen(now = Date.now()) {
  if (!S.me || !navigator.onLine) return false;
  let neu = false;
  for (const t of mine().filter((x) => !x.wait && ohne(x) && !x.details?.nr0 && !saving.has(x.id) && Date.parse(x.dep) <= now + 60 * 6e4 && now - Date.parse(x.dep) < 48 * 36e5)) {
    const m = mateNrs(t, S.trips); if (m?.sure) { if (await put(t, nummern(t, m.nrs))) neu = true; continue; }
    const q = gefragt(t), s = tries.get(t.id) || { n: 0, at: 0 };
    if (!q || s.busy || s.n >= (now >= Date.parse(t.dep) - 6e4 && now - Date.parse(t.arr || t.dep) < NACH ? MAX : 2) || now - s.at < GAP) continue;
    tries.set(t.id, s); s.busy = true; s.at = now;
    try {
      for (const evu of q.evus) {
        const r = await formation({ evu, date: q.date, train: q.no }).catch(() => null), u = r && unitsOnRide(r.raw, { n: t.from_station }, { n: t.to_station }, evu), nrs = u?.units || r?.units || [];
        if (!nrs.length) { // nur die Reihung ohne Nummern: wenigstens die Wagenreihung auf der Live-Seite zeigen
          const y = r?.coaches && tripById(t.id); if (y && !y.details?.fz && now < Date.parse(y.arr) && (await put(y, { details: { ...(y.details || {}), fz: { evu, no: q.no, date: q.date } } }))) neu = true;
          if (r?.coaches) break; continue;
        }
        const x = tripById(t.id); if (!x || !ohne(x)) break; // inzwischen von Hand eingetragen
        // Wagenreihung für die Live-Seite nur bis zur Ankunft dazu: danach speichert die App die echte Verspätung in den gleichen Angaben
        if (await put(x, { ...nummern(x, nrs), ...(!x.details?.fz && now < Date.parse(x.arr) ? { details: { ...(x.details || {}), fz: { evu, no: q.no, date: q.date } } } : {}) })) neu = true;
        break;
      }
    } finally { s.busy = false; s.n++; }
  }
  return neu;
}

/** «Hier sitze ich» auf der Live-Seite: Wagen, Klasse und das Fahrzeug, in dem er steckt. c = Wagen aus der Reihung L, wv = der wievielte von vorne, null = zurücknehmen. true = gespeichert */
export async function wagenSpeichern(id, c, L = [], wv = 0) {
  let t = tripById(id); if (!t || t.user_id !== S.me?.id) return false;
  let d = t.details || {};
  if (!t.wait) try { const { data, error } = await sb.from("trips").select("details").eq("id", t.id).maybeSingle(); if (error || !data) return false; d = data.details || {}; } catch { return false; } // neuester Stand: der Server ergänzt die Angaben auch (z. B. Träwelling)
  t = tripById(id) || t;
  const { wagon, wpos, wv: _, ...rest } = d, nrs = t.vehicle_numbers || [], units = L.map((x) => x.unit).filter(Boolean);
  const details = c ? { ...rest, ...(c.nr ? { wagon: c.nr } : {}), wpos: c.pos, ...(wv ? { wv } : {}), ...(c.cls === "1" || c.cls === "2" ? { class: `${c.cls}. Klasse` } : {}) } : rest;
  return put(t, { details, ...(c?.unit && nrs.every((n) => units.includes(n)) && nrs.join() !== c.unit ? nummern(t, [c.unit]) : {}) });
}

const TEIL = "komp-teil", teilWeg = () => { try { return JSON.parse(localStorage.getItem(TEIL)) || []; } catch { return []; } };
/**
 * Zwei oder mehr Zugteile eingetragen, aber noch nicht gewählt, in welchem man sitzt: { id, L: [{ nr, t: "Vorne" | "Hinten" … }] } oder null.
 * L: Wagenreihung am Einstieg (sectorOrder). Loks zählen nicht, darin sitzt man nicht.
 */
export function teilFeld(t, L = [], now = Date.now()) {
  const d = t?.details || {}; if (!t || t.user_id !== S.me?.id || d.wagon || d.wpos || d.ojp2 || now > Date.parse(t.arr) + 60 * 6e4 || teilWeg().includes(t.id)) return null;
  const U = (t.vehicle_numbers || []).map((nr) => ({ nr, k: Math.min(...L.filter((c) => c.unit === nr && c.kind !== "lok").map((c) => vonVorne(L, c.pos))) })).filter((u) => Number.isFinite(u.k)).sort((a, b) => a.k - b.k);
  if (U.length < 2) return null;
  return { id: t.id, L: U.map((u, i) => ({ nr: u.nr, t: !L.dir ? "" : i === 0 ? "Vorne" : i === U.length - 1 ? "Hinten" : U.length === 3 ? "Mitte" : `${i + 1}. von vorne` })) };
}
/** Zugteil gewählt: Nur dieses Fahrzeug zählt. nr leer = «Weiss nicht», nicht mehr fragen. true = gespeichert */
export async function teilSpeichern(id, nr) {
  const t = tripById(id); if (!t) return false;
  if (!nr) { try { localStorage.setItem(TEIL, JSON.stringify([...teilWeg().slice(-19), t.id])); } catch { /* privat */ } return true; }
  return (t.vehicle_numbers || []).includes(nr) && put(t, nummern(t, [nr]));
}

/** Feld auf der Live-Seite oder null: { id, oben (Bus: gleich unter dem Kopf, Zifferntastatur, Modelle erst nach dem Tippen), title, hint, models: [{ k, t }], mate: { t, nr } } */
export function nummerFeld(t) {
  if (!t || t.user_id !== S.me?.id || !ohne(t) || !KINDS.includes(modeOf(t.category))) return null;
  const m = mateNrs(t, S.trips); if (navigator.onLine && !t.wait && m?.sure && !t.details?.nr0) return null; // kommt gleich von selbst
  if (navigator.onLine && !t.details?.nr0 && gefragt(t) && !tries.get(t.id)?.n) return null; // die App sucht noch
  const G = fleetGroupOf(t.operator || ""), bus = modeOf(t.category) === "bus";
  const models = bus ? FLEET.map((f, i) => [f, i]).filter(([f]) => !f[2] && f[3] === G && !busNrKnown(f)).map(([f, i]) => ({ k: String(i), t: f[0] })) : []; // Winterthur, VBZ: Modell kommt aus der Nummer
  return { id: t.id, oben: bus, title: bus ? "Busnummer" : "Fahrzeugnummer", hint: bus ? "z. B. 114" : `Steht ${WORT[modeOf(t.category)]}, z. B. ${modeOf(t.category) === "rail" ? "511 040" : "114"}`, models, mate: m ? { t: `${m.who}: ${m.nrs.join(", ")}`, nr: m.nrs.join(", ") } : null };
}

/** Eingetippte Nummer (mehrere mit Komma) speichern. model: Index in FLEET als Text oder "". Gibt die Meldung und ok zurück. */
export async function nummerSpeichern(id, text, model = "") {
  const t = tripById(id), f = model === "" ? null : FLEET[+model]; if (!t) return { ok: false, t: "Fahrt nicht gefunden." };
  const alle = S.trips.flatMap((x) => x.vehicle_numbers || []), G = fleetGroupOf(t.operator || "");
  const nrs = [...new Set(String(text || "").split(",").map((s) => s.trim()).filter(Boolean).map((s) => {
    if (!/^\d{1,5}$/.test(s)) return normNr(s, t.operator);
    return (f && busNr(f, s)) || (!f && G && alle.find((n) => n.startsWith(G + " ") && n.endsWith(" " + +s) && FLEET.some((x) => !x[2] && n === busNr(x, s)))) || normNr(s, t.operator); // Bus schon einmal mit Modell eingetragen
  }).filter((s) => /\d/.test(s) && s.length <= 40))].slice(0, 6);
  if (!nrs.length) return { ok: false, t: "Bitte eine Nummer eingeben." };
  return (await put(t, nummern(t, nrs))) ? { ok: true, t: `Gespeichert: ${nrs.join(", ")}` } : { ok: false, t: "Nicht gespeichert. Bitte nochmals versuchen." };
}
