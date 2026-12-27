// «Neue Fahrten für Viaduct»: Ablauf und Texte für Einstellungen (js/views/settings.js) und App (kern/setzen.js).
// Was schon in einer Datei war, steht beim Konto (user_metadata), damit Website und App dasselbe wissen.
import { sb } from "./api.js";
import { S, mine, allTrips, emit } from "./store.js";
import { pick, toFile } from "./lib/viaductout.js";
export const VIA_IMPORT = "https://viaduct.world/importer/csv";
let st = null, ready = "", made = false; // st: { upto, skip, ids: Fahrten der letzten Datei }; ready: für wen geladen; made: eben eine erstellt

const rides = (n) => (n === 1 ? "1 Fahrt" : `${n} Fahrten`);
/** Stand für die Anzeige, jederzeit neu abfragbar (Fahrten laden vielleicht noch) */
export function viaNow() {
  const T = mine(); if (ready !== S.me?.id || (!st && !T.some((t) => t.details?.viaduct))) return { show: false };
  const P = pick(T, st);
  return { show: true, n: P.list.length, made, again: !!st?.ids?.length, url: VIA_IMPORT,
    text: made ? "Datei erstellt. Lade sie jetzt bei Viaduct hoch und prüfe dort die Vorschau." : P.list.length ? `${rides(P.list.length)} bereit, auch private.${P.out ? " Busse und Gondeln kennt Viaduct nicht." : ""}` : "Alles schon in einer Datei." };
}
/** Seite geöffnet: gemerkten Stand vom Konto holen */
export async function viaOpen() {
  made = false; const id = S.me?.id, r = await sb.auth.getUser().catch(() => null); if (S.me?.id !== id) return;
  st = (r?.data?.user || S.me)?.user_metadata?.viaduct || null; ready = id; emit(); await allTrips();
}
/** Datei erstellen und merken, was drin ist. again: die letzte nochmals. → { name, text } oder { msg } */
export async function viaFile(again = false) {
  await allTrips(); const T = mine();
  let list;
  if (again) { const ids = new Set((st?.ids || []).map(String)); list = T.filter((t) => ids.has(String(t.id))).sort((a, b) => Date.parse(a.dep || a.traveled_on) - Date.parse(b.dep || b.traveled_on)); }
  else {
    const P = pick(T, st); list = P.list; if (!list.length) return { msg: "Keine neuen Fahrten." };
    const neu = { ...P.next, ids: list.map((t) => t.id).slice(-400) }, r = await sb.auth.updateUser({ data: { viaduct: neu } }).catch((error) => ({ error }));
    if (r.error) return { msg: "Kein Netz: Bitte später nochmals." };
    st = neu;
  }
  if (!list.length) return { msg: "Diese Fahrten gibt es nicht mehr." };
  made = true; emit();
  return { name: `komposition-viaduct-${new Date().toLocaleDateString("sv", { timeZone: "Europe/Zurich" })}.csv`, text: toFile(list) };
}
