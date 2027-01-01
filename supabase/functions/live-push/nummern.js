// Fehlende Fahrzeugnummern am Tag der Fahrt nachtragen, auch wenn die App zu ist oder erst später eingecheckt wird. Der Dienst kennt nur den aktuellen Tag.
// Nur Züge, nur leere Nummern, höchstens sechs Versuche pro Fahrt. Kennt der Dienst den Zug nur pro Halt, hilft der Umlauf (umlauf.js). Gleiche Regeln wie in der App (js/nummer.js).
import { suchNr } from "../../../js/lib/nummer.js";
import { modeOf } from "../../../js/lib/modes.js";
import { evuTry, typeFor, unitsOnRide } from "../../../js/lib/types.js";
import { formationAsk } from "../formation/fragen.js";
import { umlauf } from "./umlauf.js";

const MIN = 6e4, NACH = [2, 12, 40, 120, 240]; // Minuten nach Abfahrt oder Check-in
const SCHLUSS = 23 * 60 + 58, LETZTER = 9; // Nach Mitternacht kennt der Dienst die Züge des Vortags nicht mehr (auch nicht, wenn sie noch fahren): um 23.58 Uhr ein letzter Versuch
const uhr = (ms) => { const [h, m] = new Date(ms).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Europe/Zurich" }).split(":"); return (+h % 24) * 60 + +m; };
const tag = (ms) => new Date(ms).toLocaleDateString("sv-SE", { timeZone: "Europe/Zurich" });

/** Fällige Anfrage: { k: der wievielte Versuch, evus, no, date } oder null */
export function faellig(t, now = Date.now()) {
  const q = suchNr(t); if (!q || t.vehicle_numbers?.length || t.details?.nr0 || q.date !== tag(now) || modeOf(t.category) !== "rail") return null;
  const evus = (t.details.fz?.evu ? [t.details.fz.evu] : evuTry(t.operator || "")).slice(0, 2);
  const min = (now - Math.max(Date.parse(t.dep), Date.parse(t.created_at) || 0)) / MIN, k = min >= 0 && uhr(now) >= SCHLUSS ? LETZTER : NACH.filter((x) => x <= min).length;
  return k && evus.length ? { ...q, evus, k } : null;
}

/** jede Minute aufgerufen. → [{ fahrt, nr }] */
export async function nummernPush(db, { now = Date.now(), ask, ojp } = {}) {
  const { data } = await db.from("trips").select("id,from_station,to_station,dep,arr,train,category,operator,details,created_at,vehicle_numbers,vehicle_type")
    .eq("vehicle_numbers", "{}").not("details->ojp", "is", null).gte("dep", new Date(now - 24 * 60 * MIN).toISOString()).lte("dep", new Date(now).toISOString()).limit(60);
  const out = [];
  for (const t of data || []) {
    const q = faellig(t, now); if (!q || out.length >= 10) continue;
    if ((await db.from("push_sent").insert({ key: `nr:${t.id}:${q.k}` })).error) continue; // dieser Versuch war schon
    let nr = [];
    for (const evu of q.evus) {
      const { data: raw } = await ask({ evu, date: q.date, train: q.no }); if (!raw) continue;
      nr = unitsOnRide(raw, { n: t.from_station }, { n: t.to_station }, evu)?.units || [];
      if (!nr.length && raw.ersatz === "stop_based" && ojp) {
        const u = await umlauf(raw, { evu, date: q.date, train: q.no }, `${t.category}${t.train}`, { ojp, ask, now, fest: q.k > 2 }).catch((e) => ({ warum: String(e).slice(0, 80) }));
        console.log("UMLAUF", JSON.stringify({ fahrt: t.id, zug: q.no, ...u })); nr = u.nr || [];
      }
      if (!nr.length) continue;
      // Inzwischen von Hand eingetragen oder sonst geändert: nichts überschreiben (updated_at muss noch stimmen)
      const { data: cur } = await db.from("trips").select("vehicle_numbers,vehicle_type,details,updated_at").eq("id", t.id).maybeSingle();
      if (!cur || cur.vehicle_numbers?.length || cur.details?.nr0) { nr = []; break; }
      const fz = !cur.details.fz && now < Date.parse(t.arr); // Wagenreihung für die Live-Seite, solange die Fahrt läuft
      const { data: ok } = await db.from("trips").update({ vehicle_numbers: nr, vehicle_type: typeFor(nr, t.operator) || cur.vehicle_type || "", ...(fz ? { details: { ...cur.details, fz: { evu, no: q.no, date: q.date } } } : {}) }).eq("id", t.id).eq("updated_at", cur.updated_at).select("id");
      if (!ok?.length) nr = [];
      break;
    }
    out.push({ fahrt: t.id, nr }); console.log("NUMMER", JSON.stringify({ fahrt: t.id, zug: q.no, versuch: q.k, nummern: nr.length }));
  }
  return out;
}
export const askWith = (key) => (q) => (key ? formationAsk(q, key) : Promise.resolve({ error: "kein Schlüssel" }));
