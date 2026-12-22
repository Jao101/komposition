/** Wandelt eine Stationboard-Zeile in unser Fahrtenmodell. t: Ankunft (am ersten Halt Abfahrt), ab: Abfahrt an Zwischenhalten. */
export function stopsOf(j, st) {
  const P = (j.passList || []).map((p, i) => ({
    n: p.station?.name || (i ? "" : st.name),
    c: p.station?.coordinate?.x ? [p.station.coordinate.x, p.station.coordinate.y] : null,
    t: p.arrival || p.departure,
    ...(i && p.arrival && p.departure ? { ab: p.departure } : {}),
    d: p.delay,
    ...(p.station?.tz ? { z: p.station.tz } : {}), // Zeitzone (nur im Ausland bekannt)
  }));
  if (P[0] && !P[0].n) P[0].n = st.name;
  return P;
}
