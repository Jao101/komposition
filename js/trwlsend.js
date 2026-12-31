// Neuen Check-in auch zu Träwelling schicken. Wird die App dabei neu gestartet oder fehlt das Netz, holt sie es beim nächsten Öffnen nach.
import { sb } from "./api.js";
import { S, mine } from "./store.js";
import { planPush, statusDep } from "./lib/trwl.js";
import { trwlAccount, trwlLinked, mirrorOn, mirrorTrip, statusList, deleteStatus, syncDestination, makePublic } from "./traewelling.js";

const KEY = "komposition-trwl-wait", AUTO = "komp-trwl-auto", MAX = 6, DAY = 864e5, SERVER = 8 * 6e4; // so lange nach der Abfahrt ist der Server dran (live-push/trwl.js)
const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || "[]").filter((x) => x.id && Date.now() - x.at < DAY); } catch { return []; } };
const write = (L) => { try { L.length ? localStorage.setItem(KEY, JSON.stringify(L)) : localStorage.removeItem(KEY); } catch { /* privat */ } };
const forget = (id) => write(read().filter((x) => x.id !== id));
const count = (id) => { const L = read(), x = L.find((y) => y.id === id) || { id, uid: S.me?.id, at: Date.now(), n: 0 }; write([...L.filter((y) => y.id !== id), { ...x, n: x.n + 1 }]); };

const active = new Map(); // läuft gerade: Nummer der Fahrt → Promise
/** Warten, bis nichts mehr unterwegs ist (vor einem gewollten Neuladen), höchstens ms. */
export const sent = (ms = 8000) => Promise.race([Promise.allSettled([...active.values()]), new Promise((r) => setTimeout(r, ms))]);

/** Nummer oder Grund zur Fahrt schreiben. Inzwischen kann die App oder der Server etwas ergänzt haben: nur diese Angabe ändern. */
export async function note(row, id, f) {
  const { data } = await sb.from("trips").select("details").eq("id", id).maybeSingle();
  const local = () => mine().find((t) => t.id === id), put = (d) => { const x = { ...d, ...f }; if (f.trwl && !f.trwlwhy) delete x.trwlwhy; if (f.trwl) { delete x.trwlredo; delete x.trwlfix; delete x.trwlpub; } return x; };
  const { error } = await sb.from("trips").update({ details: put(data?.details || local()?.details || row.details || {}) }).eq("id", id);
  if (!error && local()) local().details = put(local().details || {});
  return !error;
}

/** Fahrt zu Träwelling schicken und merken, bis es geklappt hat. → wie pushTrip */
export function sendTrip(row, id) {
  if (active.has(id)) return active.get(id);
  const p = (async () => {
    count(id);
    const m = await mirrorTrip(row);
    if (m.ok ? !m.id || (await note(row, id, { trwl: m.id, ...(m.note ? { trwlwhy: m.note } : {}) })) : m.why === "there" || m.why === "nostation") forget(id);
    if (!m.ok) await note(row, id, { trwlwhy: `${m.why}: ${m.msg || ""}`.slice(0, 120) }).catch(() => {});
    return m;
  })().finally(() => active.delete(id));
  active.set(id, p); return p;
}

let busy = false;
/** Nicht fertig gesendete Check-ins nachholen (erst nach dem Laden der Fahrten aufrufen). → Anzahl */
export async function resend() {
  if (mirrorOn()) { // vom Server eingecheckt (gespeicherte Reise) und von ihm nicht zu Träwelling geschickt: einmal vormerken
    let seen; try { seen = JSON.parse(localStorage.getItem(AUTO)) || []; } catch { seen = []; }
    const neu = mine().filter((t) => t.details?.auto && !t.wait && !t.details.trwl && Date.now() - Date.parse(t.dep) < DAY && (!trwlAccount()?.saved || Date.now() - Date.parse(t.dep) > SERVER) && !seen.includes(t.id));
    if (neu.length) { write([...read(), ...neu.map((t) => ({ id: t.id, uid: S.me?.id, at: Date.now(), n: 0 }))]); localStorage.setItem(AUTO, JSON.stringify([...seen, ...neu.map((t) => t.id)].slice(-50))); }
  }
  const redo = trwlLinked() ? mine().filter((t) => (t.details?.trwlredo || t.details?.trwlfix || t.details?.trwlpub) && !active.has(t.id)) : [];
  if (busy || !trwlLinked() || !(read().length || redo.length)) return 0;
  busy = true; let n = 0;
  try {
    // Falsch eingecheckt. details.trwlfix { id, weg }: beim Check-in id nur das Ziel ändern, danach den doppelten (weg) löschen.
    // details.trwlredo: Nummer des falschen Check-ins, dort löschen und richtig neu einchecken.
    for (const t of redo) {
      if (t.details.trwlpub) { if (t.details.trwl && (await makePublic(t.details.trwl)) && (await note(t, t.id, { trwl: t.details.trwl }))) n++; continue; } // dort öffentlich machen
      const fix = t.details.trwlfix;
      if (fix) {
        const r = await syncDestination({ ...t, details: { ...t.details, trwl: fix.id } }); if (r !== "ok" && r !== "same") continue; // nichts löschen, solange das Ziel nicht stimmt
        if (fix.weg && fix.weg !== fix.id) await deleteStatus(fix.weg);
        if (await note(t, t.id, { trwl: fix.id })) n++;
        continue;
      }
      if (!/^\d+$/.test(t.details.trwlredo)) continue;
      await deleteStatus(t.details.trwlredo); if ((await sendTrip(t, t.id)).ok) n++;
    }
    for (const w of read()) {
      if (active.has(w.id) || w.uid !== S.me?.id) continue;
      const t = mine().find((x) => x.id === w.id);
      if (!t && Date.now() - w.at < 36e5) continue; // Fahrten noch nicht neu geladen: später
      if (!t || t.details?.trwl || w.n >= MAX) { forget(w.id); continue; }
      // Vielleicht kam er schon an und nur die Antwort fehlt: dann verknüpfen statt doppelt einchecken
      const from = Date.parse(t.dep) - 36e5, L = await statusList(undefined, { maxPages: 25, until: (P) => (statusDep(P.at(-1)) || 0) < from });
      const now = mine().find((y) => y.id === t.id); // inzwischen gelöscht oder von der offenen Fahrt-Seite verknüpft?
      if (!now || now.details?.trwl) { forget(t.id); continue; }
      const { links, send } = planPush([now], L, Infinity, mine().map((y) => y.details?.trwl));
      if (links[0]) { if (await note(now, t.id, { trwl: links[0].id })) { forget(t.id); n++; } } else if (!send.length) forget(t.id); else if ((await sendTrip(now, t.id)).ok) n++;
    }
  } catch { /* kein Netz: nächstes Mal */ } finally { busy = false; }
  return n;
}
