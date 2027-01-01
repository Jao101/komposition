// «Früher gefahren»: von Hand markierte Strecken für «Schweiz freifahren» (Tabelle «net_marks», nur eigene, supabase/migrations/20270101210000_net_marks.sql).
// Fehlt die Tabelle, ist S.marksOk false und die Seite zeigt den Knopf nicht. Der letzte Stand bleibt auf dem Gerät (auch ohne Netz).
import { sb } from "./api.js";
import { S, emit } from "./store.js";

const KEY = "komp-netz-marken";
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify({ uid: S.me?.id, marks: S.marks })); } catch { /* voll oder privat */ } };
let rev = 0;
const put = (L) => { if (L.length === S.marks.length && L.every((x, i) => x === S.marks[i])) return; S.marks = L; rev++; };
/** Zählt bei jeder Änderung hoch: danach wird neu gerechnet */
export const marksRev = () => `${S.marksUid === S.me?.id ? S.marks.length : 0}.${rev}`;
/** Schlüssel der markierten Stücke (js/lib/netz.js, key) */
export const marked = () => (S.marksOk && S.marksUid === S.me?.id ? S.marks : []);

export function restore() {
  if (!S.marksOk) try { const c = JSON.parse(localStorage.getItem(KEY) || "null"); if (c?.marks && c.uid === S.me?.id) { put(c.marks); S.marksUid = c.uid; S.marksOk = true; } } catch { /* kaputt */ }
}
let writes = 0;
export async function loadMarks() {
  const me = S.me?.id, w = writes, L = []; if (!me) return;
  for (;;) { // der Server gibt höchstens 1000 auf einmal
    const r = await sb.from("net_marks").select("seg").order("seg").range(L.length, L.length + 999); if (S.me?.id !== me || w !== writes) return; // inzwischen selbst etwas geändert: das gilt
    if (r.error) { if (/^(42P01|PGRST205)$/.test(r.error.code || "") || /schema cache|does not exist/i.test(r.error.message || "")) { S.marksOk = false; put([]); } return; } // ohne Netz: letzter Stand bleibt
    L.push(...(r.data || []).map((x) => x.seg)); if ((r.data || []).length < 1000) break;
  }
  S.marksUid = me; S.marksOk = true; put(L); keep();
}
/** Stücke markieren oder die Markierung wegnehmen. Steht sofort da; klappt das Speichern nicht, kommt der alte Stand zurück und ein Fehler. */
export async function setMarks(keys, on) {
  const was = marked(), K = new Set(keys), me = S.me.id; writes++;
  S.marksUid = me; put(on ? [...was, ...keys.filter((k) => !was.includes(k))] : was.filter((k) => !K.has(k))); emit();
  try {
    for (let i = 0; i < keys.length; i += 40) { // in Portionen: beim Löschen stehen die Namen in der Adresse
      const P = keys.slice(i, i + 40), r = on ? await sb.from("net_marks").upsert(P.map((seg) => ({ seg })), { onConflict: "user_id,seg", ignoreDuplicates: true }) : await sb.from("net_marks").delete().in("seg", P);
      if (r.error) throw new Error(r.error.message);
    }
    if (S.me?.id === me) keep();
  } catch (e) { if (S.me?.id === me) { put(was); emit(); } throw e; } finally { writes++; }
}
