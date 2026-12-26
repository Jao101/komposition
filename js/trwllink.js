// Fahrten mit ihrem Check-in bei Träwelling verknüpfen (details.trwl), damit «Bei Träwelling ansehen» erscheint
import { sb } from "./api.js";
import { mine } from "./store.js";
import { planPush, statusDep } from "./lib/trwl.js";
import { trwlLinked, statusList } from "./traewelling.js";

/** Nummern speichern. links: [{ t, id }]. Nur die Nummer kommt dazu, neuere Angaben und eine schon vorhandene Nummer bleiben. */
export async function saveLinks(links) {
  for (const { t, id } of links) {
    const { data, error } = await sb.from("trips").select("details").eq("id", t.id).maybeSingle();
    if (error || !data || data.details?.trwl) continue;
    const details = { ...(data.details || {}), trwl: id }, r = await sb.from("trips").update({ details }).eq("id", t.id);
    const now = mine().find((x) => x.id === t.id); if (!r.error && now) now.details = { ...(now.details || {}), trwl: id };
  }
}

const tried = new Set(); // Fahrten, für die in dieser Sitzung schon gesucht wurde
/** Fahrt ohne Nummer geöffnet: bei Träwelling nachschauen und gleich alle fehlenden verknüpfen. → true, wenn etwas dazukam */
export async function linkMissing(id) {
  const now = Date.now(), L = mine().filter((t) => !t.wait && !t.details?.trwl && t.dep && t.arr && Date.parse(t.dep) <= now && !tried.has(t.id));
  const x = L.find((t) => t.id === id); if (!trwlLinked() || !x) return false;
  const from = Date.parse(x.dep) - 36e5, R = L.filter((t) => Date.parse(t.dep) >= from + 30 * 6e4);
  R.forEach((t) => tried.add(t.id));
  try {
    // neueste zuerst: nur so weit zurück wie diese Fahrt
    const S = await statusList(undefined, { maxPages: 25, until: (P) => (statusDep(P.at(-1)) || 0) < from });
    const { links } = planPush(R, S, now, mine().map((t) => t.details?.trwl));
    await saveLinks(links); return links.length > 0;
  } catch { R.forEach((t) => tried.delete(t.id)); return false; } // kein Netz: nächstes Mal nochmals
}
