// Distanzen. Koordinaten sind [lat, lon].
export const dist = (a, b) => {
  const r = Math.PI / 180;
  const x = Math.sin((b[0] - a[0]) * r / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(x)));
};

/** km runden: unter 10 km auf eine Stelle nach dem Komma (sonst zeigt ein kurzer Bus 0 km), sonst ganze km. */
export const roundKm = (x) => (x < 10 ? Math.round(x * 10) / 10 : Math.round(x));

/** Luftlinie entlang der Halte (km, gerundet). */
export const pathKm = (stops) =>
  roundKm(stops.reduce((n, p, i) => (i && p.c && stops[i - 1].c ? n + dist(stops[i - 1].c, p.c) : n), 0));

/** Länge einer Polyline [[lat,lon],...] in km. */
export const lineKm = (line) => line.reduce((n, p, i) => (i ? n + dist(line[i - 1], p) : 0), 0);

export const OLD_STATIONS = { "Zürich HB": [47.378, 8.540], "Bern": [46.949, 7.439], "Basel SBB": [47.547, 7.590], "Luzern": [47.050, 8.310], "Rapperswil": [47.225, 8.817], "St. Gallen": [47.423, 9.370], "Chur": [46.853, 9.529], "Olten": [47.352, 7.908], "Biel/Bienne": [47.133, 7.243], "Lausanne": [46.517, 6.629], "Genève": [46.210, 6.142], "Brig": [46.319, 7.988], "Bellinzona": [46.195, 9.029], "Lugano": [46.005, 8.947] };

/**
 * Entfernt «Zacken»: Die Linie fährt ein Stück hinaus und fast auf demselben Weg zurück (z. B. in Sargans, weil der Halt
 * auf dem Gleis Richtung Chur liegt, der Zug aber nach Buchs abbiegt). Gemeint sind Ausflüge von 0,3 bis 2,5 km,
 * die nach höchstens 150 m wieder beim Ausgangspunkt ankommen.
 */
export function despike(line, { back = 0.15, min = 0.3, max = 2.5, window = 150 } = {}) {
  const out = [];
  for (let i = 0; i < line.length; ) {
    out.push(line[i]);
    let cut = -1, len = 0;
    for (let j = i + 1; j < line.length && j <= i + window; j++) {
      len += dist(line[j - 1], line[j]);
      if (len > max) break;
      if (j - i >= 3 && len >= min && dist(line[i], line[j]) <= back) {
        let far = 0;
        for (let k = i + 1; k < j; k++) far = Math.max(far, dist(line[i], line[k]));
        if (far >= 0.2) cut = j;
      }
    }
    i = cut > 0 ? cut : i + 1;
  }
  return out;
}
