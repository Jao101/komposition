// Gespeicherte Reisen (Tabelle «plans», nur eigene). Braucht die Migration supabase/migrations/20261221090000_plans.sql.
// Fehlt die Tabelle, ist S.plansOk false und die Oberfläche blendet die Reisen aus. Der letzte Stand bleibt im Browser (auch ohne Netz).
import { sb } from "./api.js";
import { S, emit } from "./store.js";

const KEY = "komp-plans";
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ uid: S.me?.id, plans: S.plans })); } catch { /* voll oder privat */ } };
try { const c = JSON.parse(localStorage.getItem(KEY) || "null"); if (c?.plans) { S.plans = c.plans; S.plansUid = c.uid; S.plansOk = true; } } catch { /* kaputt */ }

/** Eigene Reisen laden (nur solche, die nicht länger als einen Tag vorbei sind). */
export async function loadPlans(quiet = false) { // quiet: der Aufrufer zeichnet selbst neu
  if (!S.me) return;
  if (S.plansUid && S.plansUid !== S.me.id) S.plans = [];
  const before = todo(); // wird ein Abschnitt gesendet, während diese Antwort unterwegs ist, kennt sie ihn noch nicht
  const r = await sb.from("plans").select("*").gt("arr", new Date(Date.now() - 864e5).toISOString()).order("dep");
  if (r.error) { if (/plans|relation|schema cache|does not exist/i.test(r.error.message || "")) S.plansOk = false; return; } // ohne Netz: alter Stand bleibt
  S.plansOk = true; S.plans = withTodo(r.data || [], before); S.plansUid = S.me.id; keep(); if (!quiet) emit(); sendTodo();
}

export async function savePlan(p) {
  const { data, error } = await sb.from("plans").insert(p).select("*");
  if (error) throw error;
  S.plans = [...(S.plans || []), data[0]]; keep(); emit();
  return data[0];
}

const change = async (id, upd) => { const { error } = await sb.from("plans").update(upd).eq("id", id); if (error) throw error; S.plans = (S.plans || []).map((p) => (p.id === id ? { ...p, ...upd } : p)); keep(); emit(); };
/** Reise zur Abfahrt von selbst einchecken (macht der Server: live-push) */
export const planAuto = (id, on) => change(id, { auto: !!on });
/** Check-in von Abschnitt i zurückgenommen: wieder offen, und der Server checkt den Rest nicht mehr von selbst ein */
export const legUndo = (id, i) => change(id, { auto: false, legs: S.plans.find((p) => p.id === id).legs.map(({ trip, ...l }, k) => (k === i || trip === undefined ? l : { ...l, trip })) });

export const gone = new Set(); // in dieser Sitzung gelöscht oder ersetzt
export async function deletePlan(id) {
  const { error } = await sb.from("plans").delete().eq("id", id);
  if (error) throw error;
  gone.add(id); S.plans = (S.plans || []).filter((p) => p.id !== id); keep(); emit();
}

// Eingecheckte Abschnitte, die noch nicht im Konto stehen: [{ uid, id, i, trip, cid }]. trip fehlt, solange der Check-in selbst noch vorgemerkt ist (cid = seine client_id).
const TODO = "komp-plans-legs";
const todo = () => { try { return JSON.parse(localStorage.getItem(TODO)) || []; } catch { return []; } };
const setTodo = (L) => { try { localStorage.setItem(TODO, JSON.stringify(L)); } catch { /* voll oder privat */ } };
const withTodo = (plans, before = []) => { const T = [...todo(), ...before].filter((x) => x.uid === S.me?.id); return T.length ? plans.map((p) => { const M = T.filter((x) => x.id === p.id); return M.length ? { ...p, legs: p.legs.map((l, k) => { const m = M.find((x) => x.i === k); return m && !(l.trip > 0) ? { ...l, trip: m.trip || "wartet" } : l; }) } : p; }) : plans; };
const show = () => { S.plans = withTodo(S.plans || []); keep(); emit(); };
let sending = null;
/** Offene Abschnitte ins Konto schreiben. Ohne Netz bleiben sie stehen und kommen beim nächsten Laden dran. */
function sendTodo() {
  return sending ||= (async () => {
    for (const x of todo().filter((t) => t.uid === S.me?.id && t.trip)) {
      const p = (S.plans || []).find((q) => q.id === x.id);
      if (p) { const legs = p.legs.map((l, k) => (k === x.i ? { ...l, trip: x.trip } : l.trip === "wartet" ? { ...l, trip: undefined } : l)); const { error } = await sb.from("plans").update({ legs }).eq("id", x.id); if (error) return; }
      setTodo(todo().filter((t) => !(t.id === x.id && t.i === x.i))); // Reise gelöscht oder vorbei: auch erledigt
    }
  })().catch(() => {}).finally(() => { sending = null; });
}
/** Abschnitt i als eingecheckt markieren: mit der Fahrt-ID oder, wenn der Check-in vorgemerkt ist, mit seiner client_id. */
export function legDone(id, i, trip, cid = "") {
  if (!(S.plans || []).find((x) => x.id === id)?.legs[i]) return;
  setTodo([...todo().filter((t) => !(t.id === id && t.i === i)), { uid: S.me.id, id, i, trip: trip || null, cid }]);
  show(); if (trip) sendTodo();
}
/** Vorgemerkter Check-in ist gesendet (trip = Fahrt-ID) oder endgültig abgelehnt (trip = 0) */
export function legSent(cid, trip) {
  const T = todo(); if (!cid || !T.some((t) => t.cid === cid)) return;
  if (trip) { setTodo(T.map((t) => (t.cid === cid ? { ...t, trip } : t))); S.plans = (S.plans || []).map((p) => ({ ...p, legs: p.legs.map((l, k) => (l.trip === "wartet" && T.some((t) => t.cid === cid && t.id === p.id && t.i === k) ? { ...l, trip } : l)) })); }
  else { const M = T.filter((t) => t.cid === cid); setTodo(T.filter((t) => t.cid !== cid)); S.plans = (S.plans || []).map((p) => ({ ...p, legs: p.legs.map((l, k) => (l.trip === "wartet" && M.some((t) => t.id === p.id && t.i === k) ? { ...l, trip: undefined } : l)) })); }
  show(); if (trip) sendTodo();
}

/** Reisen der angemeldeten Person (leer, solange nichts geladen ist oder die Tabelle fehlt). */
export const myPlans = () => (S.plansOk && S.plansUid === S.me?.id ? S.plans || [] : []);
