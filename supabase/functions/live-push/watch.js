// Was hat sich an einer laufenden Fahrt geändert? Reine Funktion (getestet in tests/unit/livewatch.test.mjs).
// trip = { from_station, to_station, stops: [{ n }], dep, arr }, live = Antwort von parseTripLive, prev = letzter Zustand (oder null).
// Gibt { state, msgs: [{ kind, title, body }] } zurück. Meldet nur Änderungen, nie zweimal dasselbe.
const norm = (n) => String(n || "").toLowerCase().replace(/ae/g, "a").replace(/oe/g, "o").replace(/ue/g, "u").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\b(hbf|hauptbahnhof|bahnhof|bf|stazione|gare|centrale)\b|[^a-z0-9]/g, "");
const late = (plan, est) => (plan && est ? Math.max(0, Math.round((Date.parse(est) - Date.parse(plan)) / 6e4)) : null);
const MIN = 6e4;
const hm = (ms) => new Date(ms).toLocaleTimeString("de-CH", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Zurich" });

export function liveEvents(trip, live, prev, now = Date.now()) {
  const p = prev || {}, msgs = [];
  const S = trip.stops || [], a = S[0]?.n || trip.from_station, b = S.at(-1)?.n || trip.to_station;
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
  };
  if (state.cancelled && !p.cancelled) msgs.push({ kind: "cancel", title: "Zug fällt aus", body: `${trip.from_station} → ${trip.to_station}. Prüfe deine Verbindung.` });
  if (!state.cancelled) {
    if (state.goneA && !p.goneA && now < depEst) msgs.push({ kind: "gone", title: `Halt ${a} fällt aus`, body: "Der Zug hält nicht an deinem Einstieg." });
    if (state.goneB && !p.goneB) msgs.push({ kind: "gone", title: `Halt ${b} fällt aus`, body: "Der Zug hält nicht an deinem Ziel." });
    // Gleisänderung: geplantes Gleis ≠ neues Gleis, und noch nicht gemeldet
    if (A && now < depEst && A.quayPlan && A.quay && A.quay !== A.quayPlan && A.quay !== p.plA) msgs.push({ kind: "platform", title: `Gleisänderung in ${a}`, body: `Neu Gleis ${A.quay} (statt ${A.quayPlan}), Abfahrt ${hm(depEst)}.` });
    if (B && now < arrEst && B.quayPlan && B.quay && B.quay !== B.quayPlan && B.quay !== p.plB) msgs.push({ kind: "platform", title: `Gleisänderung in ${b}`, body: `Ankunft neu auf Gleis ${B.quay} (statt ${B.quayPlan}).` });
    // Verspätung am Ziel: ab 3 Min. Unterschied zur letzten Meldung
    const told = p.told ?? 0;
    if (B && now < arrEst && Math.abs(d - told) >= 3) msgs.push({ kind: "delay", title: d > 0 ? `+${d}' Verspätung` : "Wieder pünktlich", body: `Ankunft ${b} ${hm(arrEst)}${d > 0 ? ` (statt ${hm(arrPlan)})` : ""}.` });
    // Kurz vor der Ankunft
    if (B && !p.near && arrEst - now <= 3.5 * MIN && arrEst > now) { state.near = true; msgs.push({ kind: "near", title: `Gleich in ${b}`, body: `Ankunft ${hm(arrEst)}${B.quay ? `, Gleis ${B.quay}` : ""}.` }); }
  }
  state.told = msgs.some((m) => m.kind === "delay") ? d : p.told ?? 0;
  if (state.plA === null) state.plA = p.plA ?? null;
  return { state, msgs };
}
