import { connStatus, needTrip } from "./connections.js";

// Was hat sich an einer laufenden Fahrt geändert? Reine Funktion (getestet in tests/unit/livewatch.test.mjs).
// trip = { from_station, to_station, stops: [{ n }], dep, arr }, live = Antwort von parseTripLive, prev = letzter Zustand (oder null).
// Gibt { state, msgs: [{ kind, title, body }] } zurück. Meldet nur Änderungen, nie zweimal dasselbe.
const norm = (n) => String(n || "").toLowerCase().replace(/ae/g, "a").replace(/oe/g, "o").replace(/ue/g, "u").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\b(hbf|hauptbahnhof|bahnhof|bf|stazione|gare|centrale)\b|[^a-z0-9]/g, "");
const late = (plan, est) => (plan && est ? Math.max(0, Math.round((Date.parse(est) - Date.parse(plan)) / 6e4)) : null);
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
  if (state.cancelled && !p.cancelled) msgs.push({ kind: "cancel", title: "Zug fällt aus", body: `${trip.from_station} → ${trip.to_station}. Prüfe deine Verbindung.` });
  if (!state.cancelled) {
    if (state.goneA && !p.goneA && now < depEst) msgs.push({ kind: "gone", title: `Halt ${a} fällt aus`, body: "Der Zug hält nicht an deinem Einstieg." });
    if (state.goneB && !p.goneB) msgs.push({ kind: "gone", title: `Halt ${b} fällt aus`, body: "Der Zug hält nicht an deinem Ziel." });
    // Gleisänderung: geplantes Gleis ≠ neues Gleis, und noch nicht gemeldet
    if (A && now < depEst && A.quayPlan && A.quay && A.quay !== A.quayPlan && A.quay !== p.plA) msgs.push({ kind: "platform", title: `Gleisänderung in ${a}`, body: `Neu Gleis ${A.quay} (statt ${A.quayPlan}), Abfahrt ${hm(depEst, za)}.` });
    if (B && now < arrEst && B.quayPlan && B.quay && B.quay !== B.quayPlan && B.quay !== p.plB) msgs.push({ kind: "platform", title: `Gleisänderung in ${b}`, body: `Ankunft neu auf Gleis ${B.quay} (statt ${B.quayPlan}).` });
    // Verspätung am Ziel: ab 3 Min. Unterschied zur letzten Meldung
    const told = p.told ?? 0;
    if (B && now < arrEst && Math.abs(d - told) >= 3) msgs.push({ kind: "delay", title: d > 0 ? `+${d}' Verspätung` : "Wieder pünktlich", body: `Ankunft ${b} ${hm(arrEst, zb)}${d > 0 ? ` (statt ${hm(arrPlan, zb)})` : ""}.` });
    // Kurz vor der Ankunft
    if (B && !p.near && arrEst - now <= 3.5 * MIN && arrEst > now) { state.near = true; msgs.push({ kind: "near", title: `Gleich in ${b}`, body: `Ankunft ${hm(arrEst, zb)}${B.quay ? `, Gleis ${B.quay}` : ""}.` }); }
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
  const label = `${lineText(n)} nach ${n.to_station}`.trim(), at = n.from_station;
  const gl = plB && plA ? ` (Gleis ${plB} → ${plA})` : plA ? ` (ab Gleis ${plA})` : "";
  if (now < ae && s !== (prev?.s ?? "ok")) {
    if (s === "knapp") msgs.push({ kind: "conn", title: `Anschluss knapp: ${label}`, body: `Noch ${buf} Min. zum Umsteigen in ${at}${gl}${need > buf ? `, üblich sind ${need}` : ""}.` });
    if (s === "weg") msgs.push({ kind: "conn", title: `Anschluss weg: ${label}`, body: alts.length ? `Alternative ab ${at}: ${alts.join(" · ")}` : `Prüfe die nächsten Abfahrten in ${at}.` });
    if (s === "ok") msgs.push({ kind: "conn", title: `Anschluss wieder sicher: ${label}`, body: `${buf} Min. zum Umsteigen in ${at}${gl}.` });
  }
  return { conn: { s: now < ae ? s : prev?.s ?? s, buf, id: n.id }, msgs };
}

/**
 * Live-Mitteilung (Ticker): ein Text, der sich bei jedem Halt ersetzt. Von 10 Min. vor der Abfahrt bis zur Ankunft,
 * danach einmal «Angekommen». Gibt { key, title, body } oder null zurück; senden nur, wenn key sich ändert.
 */
export function tickerOf(trip, live, now = Date.now()) {
  const S = trip.stops || [], a = S[0]?.n || trip.from_station, b = S.at(-1)?.n || trip.to_station, za = S[0]?.z, zb = S.at(-1)?.z;
  const calls = live?.calls || [];
  const iA = calls.findIndex((c) => norm(c.name) === norm(a)), iB = calls.findIndex((c, i) => i > iA && norm(c.name) === norm(b));
  if (iA < 0 || iB < 0 || live?.cancelled) return null;
  const A = calls[iA], B = calls[iB], est = (c, k) => Date.parse(c[k + "Est"] || c[k]);
  const depEst = est(A, "dep"), arrEst = est(B, "arr") || est(B, "dep"), dB = late(B.arr, B.arrEst) ?? 0;
  if (!Number.isFinite(depEst) || !Number.isFinite(arrEst) || now < depEst - 10 * MIN || now > arrEst + 15 * MIN) return null;
  const title = `${lineText(trip) || "Fahrt"} → ${b}`;
  const lateTxt = (c, k) => { const d = late(c[k], c[k + "Est"]); return d > 0 ? ` (+${d}')` : ""; };
  let body;
  if (now >= arrEst) body = `Angekommen in ${b} ${hm(arrEst, zb)}${dB > 0 ? ` (+${dB}')` : ""}`;
  else if (now < depEst) body = `Abfahrt ${hm(depEst, za)}${lateTxt(A, "dep")} ab ${a}${A.quay ? `, Gleis ${A.quay}` : ""} · Ankunft ${hm(arrEst, zb)}`;
  else {
    const k = calls.findIndex((c, i) => i > iA && i <= iB && !c.notServiced && (est(c, "arr") || est(c, "dep")) > now);
    const n = calls[k] ?? B, t = est(n, "arr") || est(n, "dep");
    body = `Nächster Halt ${n.name} ${hm(t, S.find((x) => x.n === n.name)?.z)}${lateTxt(n, "arr")}${n.quay ? ` · Gleis ${n.quay}` : ""}${k !== iB ? ` · Ankunft ${b} ${hm(arrEst, zb)}${dB > 0 ? ` (+${dB}')` : ""}` : ""}`;
  }
  return { key: body, title, body };
}
