/** Live-Daten beider Teile zu einer Fahrt verbinden (Antworten von parseTripLive); fehlt der zweite, bleibt der erste. */
export function joinLive(a, b) {
  if (!a?.calls?.length || !b?.calls?.length) return a;
  const f = b.calls[0], k = a.calls.findIndex((c) => c.name === f.name);
  if (k < 0) return a;
  return { ...a, cancelled: !!(a.cancelled || b.cancelled), calls: [...a.calls.slice(0, k), { ...a.calls[k], dep: f.dep, depEst: f.depEst }, ...b.calls.slice(1)],
    situations: [...(a.situations || []), ...(b.situations || []).filter((s) => !(a.situations || []).some((x) => x.summary === s.summary))] };
}
