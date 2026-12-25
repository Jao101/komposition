import { connStatus, needTrip } from "./connections.js";

// Was hat sich an einer laufenden Fahrt geändert? Reine Funktion (getestet in tests/unit/livewatch.test.mjs).
// trip = { from_station, to_station, stops: [{ n }], dep, arr }, live = Antwort von parseTripLive, prev = letzter Zustand (oder null).
// Gibt { state, msgs: [{ kind, title, body, tile, acts? }] } zurück. Meldet nur Änderungen, nie zweimal dasselbe.
export const norm = (n) => String(n || "").toLowerCase().replace(/ae/g, "a").replace(/oe/g, "o").replace(/ue/g, "u").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\b(hbf|hauptbahnhof|bahnhof|bf|stazione|gare|centrale)\b|[^a-z0-9]/g, "");
const late = (plan, est) => (plan && est ? Math.max(0, Math.floor(Date.parse(est) / 6e4) - Math.floor(Date.parse(plan) / 6e4)) : null); // ganze Minuten wie angezeigt: 11:10 → 11:12:40 ist +2
const MIN = 6e4;
// Linie wie in der App (js/lib/format.js lineNo): details.line, sonst train – bei Schweizer Zügen ohne reine Zugnummer.
const RUN = ["S", "SN", "R", "RE", "PE", "IR", "IRE", "IC"];
export function lineText(t) {
  const c = String(t?.category || "").trim();
  let l = String(t?.details?.line || "").trim();
  if (!l && t?.train) { const n = String(t.train).trim(); if (!(/^\d{3,}$/.test(n) && RUN.includes(c.toUpperCase()))) l = n; }
  if (c && l.toUpperCase().startsWith(c.toUpperCase())) l = l.slice(c.length).trim();
  return [c, l.replace(/\s+/g, "")].filter(Boolean).join(" ");
}
// Fürs Aussehen der Mitteilung (gezeichnet in js/noti.js): Name («S7», «Bus 880»), Kurzform für die Kachel, Farbe der Linie, Adresse der Abfahrtstafel
const BUS = { B: "Bus", T: "Tram", NFB: "Bus", BUS: "Bus", TRAM: "Tram", BAT: "Schiff", GB: "Seilbahn" };
const parts = (t) => { const [c = "", l = ""] = lineText(t).split(" "); return [c, l]; };
export const lineName = (t) => { const [c, l] = parts(t), w = BUS[c.toUpperCase()]; return w ? [w, l].filter(Boolean).join(" ") : c + l; };
const lineTile = (t) => { const [c, l] = parts(t); return (BUS[c.toUpperCase()] && l) || c + l || "Zug"; };
export const lineTone = (t) => { const c = parts(t)[0].toUpperCase(); return BUS[c] ? "bus" : ["RE", "PE"].includes(c) ? "re" : ["IR", "IRE"].includes(c) ? "ir" : c.startsWith("S") ? "s" : ""; };
export const boardUrl = (n) => `./#/abfahrten/${encodeURIComponent(n)}`;
const mins = (d) => `${d} Minute${d === 1 ? "" : "n"}`;
const hm = (ms, tz) => new Date(ms).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit", timeZone: tz || "Europe/Zurich" }); // tz: Ortszeit des Halts (stops[].z)

export function liveEvents(trip, live, prev, now = Date.now()) {
  const p = prev || {}, msgs = [];
  const S = trip.stops || [], a = S[0]?.n || trip.from_station, b = S.at(-1)?.n || trip.to_station, za = S[0]?.z, zb = S.at(-1)?.z;
  const calls = live?.calls || [];
  const iA = calls.findIndex((c) => norm(c.name) === norm(a));
  const iB = calls.findIndex((c, i) => i > iA && norm(c.name) === norm(b));
  const A = calls[iA], B = calls[iB];
  const depPlan = Date.parse(A?.dep || trip.dep), arrPlan = Date.parse(B?.arr || trip.arr);
  const dDep = A ? late(A.dep, A.depEst) ?? 0 : 0, d = B ? late(B.arr, B.arrEst) ?? late(B.dep, B.depEst) ?? 0 : p.d ?? 0;
  const depEst = depPlan + dDep * MIN, arrEst = arrPlan + d * MIN;
  const state = {
    d, cancelled: !!live?.cancelled, goneA: !!A?.notServiced, goneB: !!B?.notServiced,
    plA: A?.quay || null, plB: B?.quay || null, near: !!p.near, done: now > arrEst + 5 * MIN,
    ae: arrEst, de: depEst, refA: A?.ref || null, hasB: !!B, liveB: !!(B?.arrEst || B?.depEst),
  };
  const L = lineName(trip) || "Zug", stops = trip.id ? [["Halte", `./#/live/${trip.id}/stops`]] : [], conns = trip.id ? [["Anschlüsse", `./#/live/${trip.id}/conn`]] : [];
  if (state.cancelled && !p.cancelled) msgs.push({ kind: "cancel", title: `${L} fällt aus`, body: `${trip.from_station} → ${trip.to_station}`, tile: ["fällt aus", lineTile(trip), "bad"], acts: [["Nächste Abfahrten", boardUrl(trip.from_station)]] });
  if (!state.cancelled) {
    if (state.goneA && !p.goneA && now < depEst) msgs.push({ kind: "gone", title: `Kein Halt in ${a}`, body: `${L} hält nicht an deinem Einstieg`, tile: ["kein Halt", lineTile(trip), "bad"], acts: [["Nächste Abfahrten", boardUrl(trip.from_station)]] });
    if (state.goneB && !p.goneB) msgs.push({ kind: "gone", title: `Kein Halt in ${b}`, body: `${L} hält nicht an deinem Ziel`, tile: ["kein Halt", lineTile(trip), "bad"], acts: stops });
    // Gleisänderung: geplantes Gleis ≠ neues Gleis, und noch nicht gemeldet
    if (A && now < depEst && A.quayPlan && A.quay && A.quay !== A.quayPlan && A.quay !== p.plA) msgs.push({ kind: "platform", title: `Neu Gleis ${A.quay} statt ${A.quayPlan}`, body: `${L} ab ${a} um ${hm(depEst, za)}`, tile: ["Gleis", A.quay, "warn"] });
    if (B && now < arrEst && B.quayPlan && B.quay && B.quay !== B.quayPlan && B.quay !== p.plB) msgs.push({ kind: "platform", title: `Neu Gleis ${B.quay} statt ${B.quayPlan}`, body: `Ankunft in ${b} um ${hm(arrEst, zb)}`, tile: ["Gleis", B.quay, "warn"], acts: conns });
    // Verspätung am Ziel: ab 3 Min. Unterschied zur letzten Meldung
    const told = p.told ?? 0;
    if (B && now < arrEst && Math.abs(d - told) >= 3) msgs.push({ kind: "delay", title: d > told ? `${mins(d)} später` : d > 0 ? `Nur noch ${mins(d)} später` : "Wieder pünktlich", body: `${d > 0 ? "Neue Ankunft" : "Ankunft"} in ${b}: ${hm(arrEst, zb)}`, tile: d > 0 ? ["Min.", `+${d}`, "warn"] : ["Ankunft", hm(arrEst, zb), "ok"], acts: conns });
    // Kurz vor der Ankunft
    if (B && !p.near && arrEst - now <= 3.5 * MIN && arrEst > now) { state.near = true; msgs.push({ kind: "near", title: `Gleich aussteigen: ${b}`, body: `Ankunft um ${hm(arrEst, zb)}${B.quay ? ` auf Gleis ${B.quay}` : ""}`, tile: B.quay ? ["Gleis", B.quay, "ok"] : ["Ankunft", hm(arrEst, zb), "ok"], acts: conns }); }
  }
  state.told = msgs.some((m) => m.kind === "delay") ? d : p.told ?? 0;
  if (state.plA === null) state.plA = p.plA ?? null;
  return { state, msgs };
}

/**
 * Gewählter Anschluss: t = Zubringer, n = eingecheckte Folgefahrt, ae = echte Ankunft von t, de = echte Abfahrt von n (ms),
 * plB = Ankunftsgleis von t, plA = Abfahrtsgleis von n, prev = letzter Anschluss-Zustand, alts = Alternativen als Text (nur bei «weg» gebraucht).
 * um = Umsteigezeiten (data/umsteig.json der App), ohne sie gelten 5 Min.
 * Meldet nur, wenn sich der Zustand ändert (ok → knapp → weg, oder wieder sicher).
 */
/** @param {{ t: any, n: any, ae: number, de: number, plA?: string | null, plB?: string | null, prev?: any, um?: any, alts?: string[], now?: number }} o */
export function connWatch({ t, n, ae, de, plA, plB, prev, um = null, alts = [], now = Date.now() }) {
  const need = needTrip(um, t, n, plB, plA);
  const plan = Math.floor((Date.parse(n.dep) - Date.parse(t.arr)) / MIN), buf = Math.floor((de - ae) / MIN);
  const s = connStatus(buf, Number.isFinite(plan) ? plan : 5, need), msgs = [];
  const label = `${lineName(n) || "Zug"} nach ${n.to_station}`, at = n.from_station;
  const gl = plB && plA ? ` (Gleis ${plB} → ${plA})` : plA ? ` (ab Gleis ${plA})` : "", acts = [["Alle Abfahrten", boardUrl(at)]];
  if (now < ae && s !== (prev?.s ?? "ok")) {
    if (s === "knapp") msgs.push({ kind: "conn", title: `${label} wird knapp`, body: `Noch ${buf} Min. zum Umsteigen in ${at}${gl}${need > buf ? `, üblich sind ${need}` : ""}`, tile: ["knapp", lineTile(n), "warn"], acts });
    if (s === "weg") msgs.push({ kind: "conn", title: `${label} verpasst`, body: alts.length ? `Nächster: ${alts.join(", danach ")}` : `Schau die nächsten Abfahrten in ${at} an`, tile: ["weg", lineTile(n), "bad"], acts });
    if (s === "ok") msgs.push({ kind: "conn", title: `${label} klappt wieder`, body: `${buf} Min. zum Umsteigen in ${at}${gl}`, tile: ["klappt", lineTile(n), "ok"], acts });
  }
  return { conn: { s: now < ae ? s : prev?.s ?? s, buf, id: n.id }, msgs };
}

/**
 * Live-Mitteilung (Ticker): ein Text mit Countdown, der sich jede Minute ersetzt. Von 10 Min. vor der Abfahrt bis zur Ankunft,
 * danach einmal «Angekommen». Gibt { key, title, body, tile, pic, acts } oder null zurück; senden nur, wenn key sich ändert.
 */
export function tickerOf(trip, live, now = Date.now()) {
  const S = trip.stops || [], a = S[0]?.n || trip.from_station, b = S.at(-1)?.n || trip.to_station, za = S[0]?.z, zb = S.at(-1)?.z;
  const calls = live?.calls || [];
  const iA = calls.findIndex((c) => norm(c.name) === norm(a)), iB = calls.findIndex((c, i) => i > iA && norm(c.name) === norm(b));
  if (iA < 0 || iB < 0 || live?.cancelled) return null;
  const A = calls[iA], B = calls[iB], est = (c, k) => Date.parse(c[k + "Est"] || c[k]);
  const depEst = est(A, "dep"), arrEst = est(B, "arr") || est(B, "dep"), dB = late(B.arr, B.arrEst) ?? 0;
  if (!Number.isFinite(depEst) || !Number.isFinite(arrEst) || now < depEst - 10 * MIN || now > arrEst + 15 * MIN) return null;
  const L = lineName(trip), arr = hm(arrEst, zb), plus = (d) => (d > 0 ? ` (+${d})` : ""), gleis = (q) => (q ? `, Gleis ${q}` : "");
  const way = calls.slice(iA, iB + 1).filter((c, i, x) => !i || i === x.length - 1 || !c.notServiced); // Halte der Fahrt
  const left = (ms) => Math.max(0, Math.floor(ms / MIN) - Math.floor(now / MIN)); // ganze Minuten wie auf der Uhr
  const span = (m) => (m < 60 ? `${m} Min.` : `${Math.floor(m / 60)} Std.${m % 60 ? ` ${m % 60} Min.` : ""}`);
  let title, body, i, tile, h, ht = "", f = 0;
  if (now >= arrEst) { i = way.length; title = `Angekommen in ${b}`; body = `Um ${arr}${dB > 0 ? `, ${mins(dB)} später als geplant` : ""}`; tile = ["Ankunft", arr, "ok"]; h = title; }
  else if (now < depEst) {
    i = 0; const dA = late(A.dep, A.depEst) ?? 0, t = hm(depEst, za), m = left(depEst);
    title = `${m ? `Abfahrt in ${span(m)}` : "Abfahrt jetzt"}${gleis(A.quay)}`; body = `${L || "Zug"} ab ${a} um ${t}${plus(dA)}, Ankunft in ${b} um ${arr}`; tile = A.quay ? ["Gleis", A.quay] : ["Abfahrt", t]; h = `Abfahrt${A.quay ? ` ab Gleis ${A.quay}` : ""}`; ht = t;
  } else {
    i = way.findIndex((c, k) => k > 0 && (est(c, "arr") || est(c, "dep")) > now); if (i < 0) i = way.length - 1;
    const n = way[i], e = est(n, "arr") || est(n, "dep"), t = hm(e, S.find((x) => x.n === n.name)?.z), dN = late(n.arr, n.arrEst) ?? 0, end = i === way.length - 1, m = left(arrEst);
    const s = est(way[i - 1], "dep") || est(way[i - 1], "arr"); f = e > s ? Math.round(Math.min(1, Math.max(0, (now - s) / (e - s))) * 100) / 100 : 0; // wie weit zwischen den zwei Halten
    title = m ? `Noch ${span(m)} bis ${b}` : `Gleich in ${b}`; body = end ? `Nächster Halt, Ankunft um ${t}${plus(dN)}${gleis(n.quay)}` : `Nächster Halt ${n.name} um ${t}${plus(dN)}`; tile = end && n.quay ? ["Gleis", n.quay] : ["Ankunft", arr]; h = `Nächster Halt ${n.name}`; ht = t;
  }
  const pic = { l: L, k: lineTone(trip), h, ht, z: arr, zt: `Ankunft ${b}`, d: dB, n: way.length, i, f, a: [a, hm(depEst, za)], b: [b, arr] };
  return { key: `${title}|${body}`, title, body, tile, pic, acts: trip.id ? [["Anschlüsse", `./#/live/${trip.id}/conn`], ["Halte", `./#/live/${trip.id}/stops`]] : [] };
}

/** Fahrt für die Android-App (android/): { x: fällt aus, s: [{ n, ap, ae, dp, de, q }] } mit Zeiten in ms (geplant, echt) oder null. Sie rechnet Countdown und Balken selbst. */
export function appView(trip, live) {
  const S = trip.stops || [], a = S[0]?.n || trip.from_station, b = S.at(-1)?.n || trip.to_station, calls = live?.calls || [];
  const iA = calls.findIndex((c) => norm(c.name) === norm(a)), iB = calls.findIndex((c, i) => i > iA && norm(c.name) === norm(b));
  if (iA < 0 || iB < 0) return null;
  const t = (x) => Date.parse(x || "") || 0;
  return { x: !!live.cancelled, s: calls.slice(iA, iB + 1).filter((c, i, x) => !i || i === x.length - 1 || !c.notServiced).map((c) => ({ n: c.name, ap: t(c.arr), ae: t(c.arrEst || c.arr), dp: t(c.dep), de: t(c.depEst || c.dep), q: c.quay || "" })) };
}
