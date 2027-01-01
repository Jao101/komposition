// «Schweiz freifahren» ohne Oberfläche: Texte und Linienfarben. Gemeinsam für die Website (js/views/netz.js) und die native App (android/app/kern/karte.js).
import { S, mine } from "./store.js";
import { num } from "./lib/format.js";
import { pct, counts, gaps } from "./lib/netz.js";
import { halteLoad } from "./api.js";
import { fitLine } from "./lib/tripcard.js";

export const OPEN = "#64748b", DONE = "#2f8a6f", TODO = "#e07a1f"; // TODO: offen im gewählten Kanton
export const km = (v) => num(v, v < 10 ? 1 : 0) + " km";
// Fehlende km: aufgerundet, damit nie «noch 0 km» steht
const leftKm = (v) => num(v < 10 ? Math.ceil(v * 10 - 1e-9) / 10 : Math.ceil(v), 1) + " km";
export const netName = (uid) => S.trips.find((t) => t.user_id === uid)?.rider || "Unbekannt";
export const netTitle = (uid) => (uid === S.me.id ? "Schweiz freifahren" : `Schweiz freifahren: ${netName(uid)}`);
/** Texte zum Stand st (standOf) */
export const netInfo = (st, isMe) => ({
  pct: pct(st.part, 1), part: st.part, sum: `${km(st.km)} von ${km(st.total)} gefahren`, priv: isMe && mine().some((t) => t.is_private && counts(t)) ? "Im Bild zählen nur öffentliche Fahrten." : "",
  next: st.next ? { k: st.next.k, name: st.next.name, t: `Noch ${leftKm(st.next.open)} bis zum ganzen Kanton` } : null,
  open: isMe && st.open ? `${st.open === 1 ? "Bei 1 Zugfahrt fehlt" : `Bei ${st.open} Zugfahrten fehlt`} noch die genaue Strecke. Sie ${st.open === 1 ? "zählt" : "zählen"}, sobald sie berechnet ist.` : "",
  cantons: st.cantons.map((c) => ({ k: c.k, name: c.name + (c.full ? " ✓" : ""), pct: pct(c.part), part: c.part, t: c.full ? `Komplett · ${km(c.km)}` : `${km(c.done)} von ${km(c.km)} · noch ${leftKm(Math.min(c.open, Math.round(c.km)))}` })),
  info: [`Es zählen nur Züge, keine Trams, Busse und Museumsbahnen. Ein Streckenstück gilt als gefahren, wenn du den grössten Teil davon gefahren bist. Tunnel und alte Strecke zählen einzeln.${isMe ? " Deine privaten Fahrten zählen mit, das siehst nur du." : " Hier zählen nur öffentliche Fahrten."}`,
    `Quelle Schienennetz: Bundesamt für Verkehr BAV, Stand ${new Date(st.net.stand + "T12:00:00").toLocaleDateString("de-CH")}. Kantonsgrenzen: swisstopo.`],
});
/** Gewählter Kanton: was fehlt noch? { k, name, pct, part, t, head, L: [{ t, sub, i: [Stücke] }] } */
export async function cantonInfo(st, k) {
  const c = netInfo(st, false).cantons.find((x) => x.k === k); if (!c) return null;
  const H = ((await halteLoad().catch(() => null)) || []).map((h) => ({ name: h[1], c: [h[3], h[4]] })), { L, short: s } = gaps(st.net, st.done, k, H), n = L.length;
  return { ...c, head: n ? (n === 1 ? "Noch 1 Strecke offen" : `Noch ${n} Strecken offen`) : s.n ? "Fast geschafft" : "",
    L: [...L.map((x) => ({ t: x.a === x.b ? `Bei ${x.a}` : `${x.a} – ${x.b}`, sub: `${leftKm(x.km)}${x.via ? ` über ${x.via}` : ""}`, i: x.i })),
      ...(s.n ? [{ t: s.n === 1 ? "1 kurzes Stück" : `${s.n} kurze Stücke`, sub: `zusammen ${leftKm(s.km)}, meist Gleise bei Bahnhöfen`, i: s.i }] : [])] };
}
/** Ein Streckenstück angetippt */
export const segInfo = (st, i) => { const s = st.net.segs[i]; return { title: `${s.a} – ${s.b}`, t: `${km(s.km)} · ${st.done.has(i) ? "gefahren ✓" : "noch offen"}` }; };
/** Angaben zum Teilen-Bild (1080 × 1350). st: Stand nur aus öffentlichen Fahrten */
export function netImage(st, name, uid) {
  // Alle Linien gemeinsam einpassen, danach wieder in Stücke teilen
  const P = fitLine(st.net.segs.flatMap((s) => s.line), { x: 60, y: 400, w: 960, h: 620, pad: 10 }); let at = 0;
  return { head: name, pct: pct(st.part, 1), text: "vom Schweizer Bahnnetz gefahren", lines: st.net.segs.map((s, i) => ({ done: st.done.has(i), p: P.slice(at, (at += s.line.length)) })), foot: "Schienennetz: BAV",
    stats: [["Gefahren", `${num(st.km)} km`], ["Bahnnetz", `${num(st.total)} km`], ["Kantone komplett", `${st.full} von ${st.cantons.length}`]], name: "komposition-schweiz-freifahren.png", title: "Schweiz freifahren",
    share: `${name}: ${pct(st.part, 1)} vom Schweizer Bahnnetz gefahren\n${location.origin + location.pathname}#/netz/${uid}` };
}
