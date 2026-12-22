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
  const r = await sb.from("plans").select("*").gt("arr", new Date(Date.now() - 864e5).toISOString()).order("dep");
  if (r.error) { if (/plans|relation|schema cache|does not exist/i.test(r.error.message || "")) S.plansOk = false; return; } // ohne Netz: alter Stand bleibt
  S.plansOk = true; S.plans = r.data || []; S.plansUid = S.me.id; keep(); if (!quiet) emit();
}

export async function savePlan(p) {
  const { data, error } = await sb.from("plans").insert(p).select("*");
  if (error) throw error;
  S.plans = [...(S.plans || []), data[0]]; keep(); emit();
  return data[0];
}

export async function deletePlan(id) {
  const { error } = await sb.from("plans").delete().eq("id", id);
  if (error) throw error;
  S.plans = (S.plans || []).filter((p) => p.id !== id); keep(); emit();
}

/** Abschnitt i als eingecheckt markieren (Fahrt-ID). Fehler sind egal: dann bleibt der Knopf einfach stehen. */
export async function legDone(id, i, trip) {
  const p = (S.plans || []).find((x) => x.id === id); if (!p || !p.legs[i]) return;
  const legs = p.legs.map((l, k) => (k === i ? { ...l, trip } : l));
  p.legs = legs; keep(); emit();
  await sb.from("plans").update({ legs }).eq("id", id).then(() => {}, () => {});
}

/** Reisen der angemeldeten Person (leer, solange nichts geladen ist oder die Tabelle fehlt). */
export const myPlans = () => (S.plansOk && S.plansUid === S.me?.id ? S.plans || [] : []);
