// Gespeicherte Reisen (Tabelle «plans») vor der Abfahrt überwachen: Ausfall, Verspätung, Gleisänderung, Anschluss, Erinnerung zum Einchecken.
// Nur Abschnitte, die noch nicht eingecheckt sind; danach übernimmt watch.js. Ohne Datenbank und ohne Netz (getestet in tests/unit/planwatch.test.mjs).
import { connWatch, lineName, lineTone, boardUrl, norm } from "./watch.js";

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

/** Feste Kennung des Check-ins für Abschnitt i der Reise id: Checken App und Server gleichzeitig ein, gibt es nur eine Fahrt. Gleich in js/lib/plans.js */
export const legCid = (id, i) => `a0700000-0000-4000-8${(+i).toString(16).padStart(3, "0")}-${(+id).toString(16).padStart(12, "0")}`;
const dist = (a, b) => { const r = Math.PI / 180, h = Math.sin(((b[0] - a[0]) * r) / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(((b[1] - a[1]) * r) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
const EVU = [[/^SBB/, "SBBP"], [/BLS/, "BLSP"], [/THURBO|^THU/, "THURBO"], [/RHB/, "RhB"], [/^ZB|ZENTRAL/, "ZB"], [/TPF/, "TPF"], [/SZU/, "SZU"], [/MBC/, "MBC"], [/^TRN|^TR\b/, "TRN"], [/ÖBB|OEBB|OBB/, "OeBB"]];
/** Angaben für die Wagenreihung { evu, no, date }, damit die Live-Seite sie sofort zeigt. Betreiber-Codes wie evuOf in js/lib/types.js.
 * null = nicht eindeutig (die SOB fährt teils unter der SBB), kein Zug oder keine Daten: Dann sucht die App selber. */
export function fzOf(j, operator) {
  const o = String(operator || "").toUpperCase(), no = /^ch:1:sjyid:\d+:0*(\d{1,6})(?:-\d+)?$/.exec(j.ojp?.j || "")?.[1], evu = /SOB/.test(o) || /^(B|BUS|EXB|BN|T|TRAM|M|BAT|FUN|CC|GB)$/i.test(j.category || "") ? null : EVU.find(([re]) => re.test(o))?.[1];
  return evu && no && j.ojp.d ? { evu, no, date: j.ojp.d } : null;
}
/** Zeile für die Tabelle «trips», wie sie der Check-in der App schreibt (js/checkin.js send). j = Abfahrt aus findLeg. null, wenn der Ausstieg fehlt. */
export function legRow(l, j) {
  const P = j?.passList || [], x = P.findIndex((p, k) => k > 0 && norm(p.station?.name) === norm(l.to?.n)); if (x < 1 || !j.ojp?.j) return null;
  const stops = P.slice(0, x + 1).map((p, i) => { const c = p.station?.coordinate; return { n: i ? p.station?.name || "" : l.from.n, c: c?.x ? [c.x, c.y] : (i ? i === x && l.to.c : l.from.c) || null, t: p.arrival || p.departure || null, ...(i && i < x && p.arrival && p.departure ? { ab: p.departure } : {}) }; }).filter((p) => p.n || p.c);
  const km = stops.reduce((n, p, i) => (i && p.c && stops[i - 1].c ? n + dist(stops[i - 1].c, p.c) : n), 0), num = /\d+/.exec(j.name || "") || /\d+/.exec(j.trainNumber || ""), train = num ? String(+num[0]) : "", fz = fzOf(j, j.operator || l.operator);
  const line = j.number && !/^\d{3,}$/.test(j.number) ? String(j.number) : "";
  return { from_station: l.from.n, to_station: P[x].station.name, stops, km: km < 10 ? Math.round(km * 10) / 10 : Math.round(km), dep: j.stop.departure, arr: P[x].arrival || new Date(ms(l.arr)).toISOString(), operator: j.operator || l.operator || "", category: j.category || "",
    traveled_on: new Date(j.stop.departure).toLocaleDateString("sv-SE", { timeZone: "Europe/Zurich" }), train, vehicle_type: "", vehicle_numbers: [], details: { ...(line && line !== train ? { line } : {}), ojp: { j: j.ojp.j, d: j.ojp.d }, ...(fz ? { fz } : {}), auto: 1 } };
}
/** Mitteilung nach dem Check-in; id = Nummer der Fahrt */
export const autoMsg = (plan, i, id, ae) => { const l = plan.legs[i], L = lineName(legTrip(l)) || "Zug"; return { i, kind: "ckin", title: `Eingecheckt: ${L} nach ${l.to.n}`, body: `Ab ${l.from.n} um ${hm(ms(l.dep))}, Ankunft um ${hm(ae || ms(l.arr))}\nNicht im Zug? Dann unten antippen.`, tile: ["ab", hm(ms(l.dep)), "ok"], url: `./#/live/${id}`, acts: [["Zug verpasst", `./#/reise/verpasst/${plan.id}/${i}`], ["Rückgängig", `./#/reise/zurueck/${plan.id}/${i}`]] }; };
export const failMsg = (plan, i, why) => { const l = plan.legs[i], L = lineName(legTrip(l)) || "Zug"; return { i, kind: "ckin", title: `${L} nicht von selbst eingecheckt`, body: `${why}\nBist du drin? Dann bitte selber einchecken.`, tile: ["ab", hm(ms(l.dep)), "warn"], acts: [["Einchecken", `./#/reise/einchecken/${plan.id}/${i}`]] }; };
/** Die neue Fahrt für die Live-Mitteilung der Android-App (wie js/livenotiz.js), key = Schlüssel für ?app= */
export const rideOf = (id, row, key) => ({ id, l: lineName(row) || "Zug", c: lineTone(row), a: row.from_station, b: row.to_station, dep: ms(row.dep), arr: ms(row.arr), d: row.delay_min || 0, k: key, s: row.stops.length > 40 ? [] : row.stops.filter((s) => s.t).map((s) => ({ n: s.n, t: ms(s.t) })) });

/** Erste Verbindung (transport.opendata.ch), die ab «at» (ms) noch geht und den Zug l nicht enthält: { line, dep, arr, n: Umstiege } oder null. */
export function pickNext(conns, l, at) {
  const L = (conns || []).map((c) => (c.sections || []).filter((s) => s.journey)).filter((R) => R.length && !R.some((s) => Math.abs(ms(s.departure?.departure) - ms(l.dep)) < MIN && digits(s.journey.name) === digits(l.name)))
    .map((R) => { const a = R[0].departure, b = R.at(-1).arrival, j = R[0].journey; return { line: lineName({ category: j.category || "", train: j.number || "" }) || "Zug", dep: ms(a?.departure) + (a?.delay || 0) * MIN, arr: ms(b?.arrival) + (b?.delay || 0) * MIN, n: R.length - 1 }; })
    .filter((x) => x.dep >= at && Number.isFinite(x.arr));
  return L.sort((x, y) => x.arr - y.arr || y.dep - x.dep)[0] || null;
}
const nextText = (n) => `${n.line} um ${hm(n.dep)}, am Ziel um ${hm(n.arr)}${n.n ? ` (${n.n} Umstieg${n.n > 1 ? "e" : ""})` : ""}`;
export const REMIND = 7 * MIN; // so lange vor der Abfahrt kommt die Erinnerung zum Einchecken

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
 * Ein Durchgang für eine Reise. prev = letzter Zustand { r: Fahrt-Kennungen, l: Abschnitte, c: Anschlüsse, k: schon ans Einchecken erinnert }.
 * o: { now, done: [eingecheckt?], tripOf: (i) → Zustand der eingecheckten Fahrt (live_watch) oder null,
 *      find: (leg) → { j, d } oder null, live: (ref) → parseTripLive oder null, um: () → Umsteigezeiten, alts: (leg, ae) → Alternativen, next: (leg, at) → Verbindungen ab dem Einstieg von leg bis ans Ziel der Reise }
 *      has: (i) → steht dafür wirklich eine Fahrt im Konto, busy: (i, de) → schon in einer anderen Fahrt eingecheckt }
 * Gibt { state, msgs, asked, ckin } zurück; asked = Anzahl Anfragen beim Fahrplandienst, ckin = [{ i, row, ae }]: jetzt von selbst einchecken (plan.auto).
 */
export async function planStep(plan, prev, o) {
  const { now } = o, st = { r: { ...prev?.r }, l: { ...prev?.l }, c: { ...prev?.c }, k: { ...prev?.k }, ...(plan.auto ? { a: { ...prev?.a } } : {}) }, msgs = [], ckin = [], G = plan.legs || [];
  let asked = 0;
  const soon = (i) => G[i] && !o.done[i] && ms(G[i].dep) <= now + AHEAD && now < (st.l[i]?.de ?? ms(G[i].dep)) + MIN;
  // Ersatz für Abschnitt i ab «at»: Text und Knopf; der Link sucht in der App das Gleiche und ersetzt die Reise (js/reiseseite.js planLink)
  const other = async (i, at) => { asked++; const n = pickNext(await o.next(G[i], at), G[i], at); return { n, act: ["Andere Verbindung", `./#/reise/ersatz/${plan.id}/${i}/${Math.ceil(at / MIN)}`] }; };
  for (let i = 0; i < G.length; i++) {
    const l = G[i], old = st.l[i];
    if (o.done[i] || ms(l.dep) > now + AHEAD) continue;
    if (!soon(i) && !(soon(i + 1) && now < (old?.ae ?? ms(l.arr)) + MIN)) continue; // schon weg: nur noch für den Anschluss danach
    if (old && now - old.at < (ms(l.dep) - now > 20 * MIN ? 3 : 1) * MIN - 15e3) continue; // früh nur alle 3 Min. fragen
    const r = st.r[i];
    if (!r?.j) {
      if (r && (r.n >= 4 || now - r.at < 3 * MIN - 15e3)) continue; // nicht gefunden: höchstens viermal versuchen
      asked++; const f = await o.find(l); st.r[i] = f?.j ? { j: f.j, d: f.d, ...(plan.auto && f.row ? { row: f.row } : {}) } : { n: (r?.n || 0) + 1, at: now };
      if (!f?.j) continue;
    } else if (plan.auto && !r.row && !(r.m >= 4)) { asked++; const f = await o.find(l); st.r[i] = f?.row ? { ...r, row: f.row } : { ...r, m: (r.m || 0) + 1 }; } // erst später eingeschaltet
    asked++; const e = legEvents(l, await o.live(st.r[i]), old, now); if (!e) continue; // keine Antwort: alter Zustand bleibt
    const x = e.state.x && e.msgs.find((m) => m.kind === "cancel");
    if (x) { const a = await other(i, Math.max(now, ms(l.dep))); if (a.n) x.body += `\nNächste Verbindung: ${nextText(a.n)}`; x.acts = [a.act, ...x.acts]; }
    st.l[i] = e.state; msgs.push(...e.msgs.map((m) => ({ ...m, i })));
  }
  for (let i = 0; i + 1 < G.length; i++) { // Anschlüsse, sobald beide Züge bekannt sind
    if (!soon(i + 1)) continue;
    const a = o.done[i] ? o.tripOf(i) : st.l[i], b = st.l[i + 1];
    if (!a?.ae || !b || a.x || a.cancelled || b.x || now - b.at > 10 * MIN || a.ae - now > 60 * MIN) continue;
    if (!o.done[i] && now - a.at > 10 * MIN) continue;
    const base = { t: legTrip(G[i]), n: legTrip(G[i + 1]), ae: a.ae, de: b.de, plA: b.pl, plB: a.plB, prev: st.c[i] || null, um: await o.um(), now };
    let w = connWatch(base);
    if (w.msgs.length && w.conn.s === "weg") {
      const at = a.ae + 2 * MIN, e = await other(i + 1, at); if (!e.n) asked++;
      w = connWatch({ ...base, alts: e.n ? [nextText(e.n)] : await o.alts(G[i + 1], a.ae) }); w.msgs[0].acts = [e.act, ...w.msgs[0].acts];
    }
    st.c[i] = { s: w.conn.s }; msgs.push(...w.msgs.map((m) => ({ ...m, i: i + 1 })));
  }
  for (let i = 0; i < G.length; i++) { // Erinnerung: beim ersten Zug, danach nur, wenn der Zug davor eingecheckt ist
    const l = G[i], s = st.l[i], de = s?.de ?? ms(l.dep); if (o.done[i] || st.k[i] || (i && !o.done[i - 1]) || s?.x || st.c[i - 1]?.s === "weg" || now >= de || de - now > REMIND || (plan.auto && st.r[i]?.row)) continue;
    const gl = s?.pl || l.pl, L = lineName(legTrip(l)) || "Zug"; st.k[i] = 1;
    msgs.push({ i, kind: "ckin", title: `${L} fährt um ${hm(de)}${gl ? ` ab Gleis ${gl}` : ""}`, body: `${l.from.n} → ${l.to.n}\nJetzt einchecken?`, tile: gl ? ["Gleis", gl] : ["Abfahrt", hm(de)], acts: [["Einchecken", `./#/reise/einchecken/${plan.id}/${i}`]] });
  }
  for (let i = 0; plan.auto && i < G.length; i++) { // von selbst einchecken: in der letzten Minute vor der (echten) Abfahrt, nur mit frischem Stand
    const l = G[i], s = st.l[i], de = s?.de ?? ms(l.dep); if (o.done[i] || st.a[i] || now < de - MIN || now > de + 10 * MIN || now >= (s?.ae ?? ms(l.arr))) continue;
    if ((i && !(o.has || ((k) => o.done[k]))(i - 1)) || s?.x || st.c[i - 1]?.s === "weg") continue; // Zug davor fehlt, Ausfall oder Anschluss weg: ist schon gemeldet
    if (o.busy?.(i, de)) { st.a[i] = 2; msgs.push(failMsg(plan, i, "Du bist schon in einer anderen Fahrt eingecheckt.")); }
    else if (s && st.r[i]?.row && now - s.at < 10 * MIN) { st.a[i] = 1; ckin.push({ i, row: { ...st.r[i].row, delay_min: Math.max(0, Math.floor((s.ae - ms(l.arr)) / MIN)) }, ae: s.ae }); }
    else if (now >= de + 2 * MIN) { st.a[i] = 2; if (!st.k[i]) msgs.push(failMsg(plan, i, "Der Fahrplan-Dienst hat diesen Zug nicht bestätigt.")); }
  }
  return { state: st, msgs, asked, ckin };
}
