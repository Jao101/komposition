// Fahrten im Ausland: Echtzeit aus Transitous (v5/trip) in die Form von parseTripLive bringen. Getestet in tests/unit/livewatch.test.mjs.
const plain = (n) => String(n || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");
const km = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos((a[0] * Math.PI) / 180)) * 111;
const swiss = (c) => !c || (c[0] > 45.8 && c[0] < 47.81 && c[1] > 5.95 && c[1] < 10.5); // wie inSwitzerland in der App

/** Transitous-Fahrt, wenn sie zählt: kein Schweizer Fahrplan bekannt oder Ausstieg im Ausland (gleiche Regel wie js/live.js). Sonst "". */
export const abroadOf = (t) => { const id = t?.details?.tr?.trip; return id && (!t.details.ojp?.j || !swiss(t.stops?.at(-1)?.c)) ? String(id) : ""; };

/** Halte der Fahrt (stops = [{ n, c }]) mit Echtzeit; null, wenn Ein- oder Ausstieg fehlt. Namen wie in der gespeicherten Fahrt. */
export function callsFromTr(data, stops) {
  const L = data?.legs?.[0], S = stops || []; if (!L || S.length < 2) return null;
  const all = [L.from, ...(L.intermediateStops || []), L.to].filter(Boolean); let from = 0;
  const calls = S.map((st) => {
    let best = -1, d = 1.5;
    if (st.c) all.forEach((x, i) => { if (i < from || x.lat == null) return; const q = km([x.lat, x.lon], st.c); if (q < d) { d = q; best = i; } });
    if (best < 0) best = all.findIndex((x, i) => i >= from && plain(x.name) === plain(st.n));
    if (best < 0) return null;
    from = best + 1; const x = all[best], rt = L.realTime || x.realTime;
    return { name: st.n, ref: null, arr: x.scheduledArrival || null, arrEst: (rt && x.arrival) || null, dep: x.scheduledDeparture || null, depEst: (rt && x.departure) || null,
      quay: x.track || x.scheduledTrack || null, quayPlan: x.scheduledTrack || null, notServiced: !!x.cancelled };
  });
  return calls[0] && calls.at(-1) ? { cancelled: !!L.cancelled, calls: calls.filter(Boolean), situations: [] } : null;
}

/** Transitous schonen: alle 3 Min. fragen, erst kurz vor der Ankunft jede Minute. prev = letzter Zustand, at = wann gespeichert (ms). */
export const trDue = (prev, at, now) => !prev || !at || now - at > 170e3 || (prev.ae > now && prev.ae - now < 8 * 6e4);
