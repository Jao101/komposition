// Gespeicherte Reisen (Tabelle «plans») vor der Abfahrt überwachen: Ausfall, Verspätung, Gleisänderung, Anschluss.
// Nur Abschnitte, die noch nicht eingecheckt sind; danach übernimmt watch.js. Ohne Datenbank und ohne Netz (getestet in tests/unit/planwatch.test.mjs).
import { connWatch, lineName, boardUrl, norm } from "./watch.js";

const MIN = 6e4;
export const AHEAD = 90 * MIN; // so früh vor der Abfahrt beginnt die Überwachung
export const ms = (s) => (s ? Date.parse(String(s).replace(/([+-]\d\d)(\d\d)$/, "$1:$2")) : NaN); // «…+0100» wie «…+01:00»
const digits = (s) => String(s || "").replace(/\D/g, "").replace(/^0+/, "");
const hm = (t) => new Date(t).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" });
const late = (plan, est) => (plan && est ? Math.max(0, Math.floor(Date.parse(est) / MIN) - Math.floor(Date.parse(plan) / MIN)) : 0);
/** Abschnitt in der Form einer Fahrt, wie watch.js sie kennt */
export const legTrip = (l) => ({ from_station: l.from?.n || "", to_station: l.to?.n || "", dep: new Date(ms(l.dep)).toISOString(), arr: new Date(ms(l.arr)).toISOString(), category: l.category || "", train: l.line || l.number || "" });

/** Zug eines Abschnitts auf der Abfahrtstafel (parseBoard): gleiche Minute, hält am Ausstieg, und Zugnummer oder Linie stimmt. Lieber keiner als ein falscher. */
export function findLeg(board, l) {
  const nr = digits(l.name), to = norm(l.to?.n);
  const C = (board || []).filter((j) => j.ojp?.j && Math.abs(Date.parse(j.stop?.departure) - ms(l.dep)) < MIN && (j.passList || []).slice(1).some((p) => norm(p.station?.name) === to));
  return C.find((j) => nr && digits(j.trainNumber) === nr) || C.find((j) => l.number && String(j.number) === String(l.number)) || null;
}

/** Was hat sich an einem Abschnitt geändert? prev = letzter Zustand oder null. null, wenn der Einstieg im Verlauf fehlt. */
export function legEvents(l, live, prev, now) {
  const calls = live?.calls || [], iA = calls.findIndex((c) => norm(c.name) === norm(l.from.n)), A = calls[iA]; if (!A) return null;
  const B = calls.find((c, i) => i > iA && norm(c.name) === norm(l.to.n));
  const p = prev || {}, t = legTrip(l), L = lineName(t) || "Zug", d = late(A.dep, A.depEst), de = Date.parse(A.dep || t.dep) + d * MIN, ae = Date.parse(B?.arr || t.arr) + late(B?.arr, B?.arrEst) * MIN;
  const x = live.cancelled || A.notServiced ? "a" : B?.notServiced ? "b" : "", msgs = [], acts = [["Nächste Abfahrten", boardUrl(l.from.n)]];
  const add = (kind, title, body, tile) => msgs.push({ kind, title, body, tile, acts });
  let told = p.told ?? 0;
  if (now < de) {
    if (x && x !== p.x) {
      if (live.cancelled) add("cancel", `${L} fällt aus`, `${hm(t.dep)} ab ${l.from.n} nach ${l.to.n}`, ["fällt aus", L, "bad"]);
      else add("cancel", `Kein Halt in ${x === "a" ? l.from.n : l.to.n}`, `${L} um ${hm(t.dep)} hält nicht an deinem ${x === "a" ? "Einstieg" : "Ausstieg"}`, ["kein Halt", L, "bad"]);
    } else if (!x && p.x) add("cancel", `${L} fährt doch`, `${hm(de)} ab ${l.from.n}${A.quay ? `, Gleis ${A.quay}` : ""}`, ["Abfahrt", hm(de), "ok"]);
    if (!x) {
      if (A.quayPlan && A.quay && A.quay !== (p.pl || A.quayPlan)) add("platform", A.quay === A.quayPlan ? `Doch Gleis ${A.quay}` : `Neu Gleis ${A.quay} statt ${A.quayPlan}`, `${L} ab ${l.from.n} um ${hm(de)}`, ["Gleis", A.quay, "warn"]);
      if (Math.abs(d - told) >= 3 || (told && !d)) {
        add("delay", d > told ? `${L} fährt ${d} Minuten später` : d ? `${L} nur noch ${d} Minute${d === 1 ? "" : "n"} später` : `${L} wieder pünktlich`, `${d ? "Neue Abfahrt" : "Abfahrt"} in ${l.from.n}: ${hm(de)}`, d ? ["Min.", `+${d}`, "warn"] : ["Abfahrt", hm(de), "ok"]);
        told = d;
      }
    }
  }
  return { state: { x, d, de, ae, pl: A.quay || p.pl || null, plB: B?.quay || null, told, at: now }, msgs };
}

/**
 * Ein Durchgang für eine Reise. prev = letzter Zustand { r: Fahrt-Kennungen, l: Abschnitte, c: Anschlüsse }.
 * o: { now, done: [eingecheckt?], tripOf: (i) → Zustand der eingecheckten Fahrt (live_watch) oder null,
 *      find: (leg) → { j, d } oder null, live: (ref) → parseTripLive oder null, um: () → Umsteigezeiten, alts: (leg, ae) → Alternativen }
 * Gibt { state, msgs, asked } zurück; asked = Anzahl Anfragen beim Fahrplandienst.
 */
export async function planStep(plan, prev, o) {
  const { now } = o, st = { r: { ...prev?.r }, l: { ...prev?.l }, c: { ...prev?.c } }, msgs = [], G = plan.legs || [];
  let asked = 0;
  const soon = (i) => G[i] && !o.done[i] && ms(G[i].dep) <= now + AHEAD && now < (st.l[i]?.de ?? ms(G[i].dep)) + MIN;
  for (let i = 0; i < G.length; i++) {
    const l = G[i], old = st.l[i];
    if (o.done[i] || ms(l.dep) > now + AHEAD) continue;
    if (!soon(i) && !(soon(i + 1) && now < (old?.ae ?? ms(l.arr)) + MIN)) continue; // schon weg: nur noch für den Anschluss danach
    if (old && now - old.at < (ms(l.dep) - now > 20 * MIN ? 3 : 1) * MIN - 15e3) continue; // früh nur alle 3 Min. fragen
    const r = st.r[i];
    if (!r?.j) {
      if (r && (r.n >= 4 || now - r.at < 3 * MIN - 15e3)) continue; // nicht gefunden: höchstens viermal versuchen
      asked++; const f = await o.find(l); st.r[i] = f?.j ? { j: f.j, d: f.d } : { n: (r?.n || 0) + 1, at: now };
      if (!f?.j) continue;
    }
    asked++; const e = legEvents(l, await o.live(st.r[i]), old, now); if (!e) continue; // keine Antwort: alter Zustand bleibt
    st.l[i] = e.state; msgs.push(...e.msgs.map((m) => ({ ...m, i })));
  }
  for (let i = 0; i + 1 < G.length; i++) { // Anschlüsse, sobald beide Züge bekannt sind
    if (!soon(i + 1)) continue;
    const a = o.done[i] ? o.tripOf(i) : st.l[i], b = st.l[i + 1];
    if (!a?.ae || !b || a.x || a.cancelled || b.x || now - b.at > 10 * MIN || a.ae - now > 60 * MIN) continue;
    if (!o.done[i] && now - a.at > 10 * MIN) continue;
    const base = { t: legTrip(G[i]), n: legTrip(G[i + 1]), ae: a.ae, de: b.de, plA: b.pl, plB: a.plB, prev: st.c[i] || null, um: await o.um(), now };
    let w = connWatch(base);
    if (w.msgs.length && w.conn.s === "weg") { asked++; w = connWatch({ ...base, alts: await o.alts(G[i + 1], a.ae) }); }
    st.c[i] = { s: w.conn.s }; msgs.push(...w.msgs.map((m) => ({ ...m, i: i + 1 })));
  }
  return { state: st, msgs, asked };
}
