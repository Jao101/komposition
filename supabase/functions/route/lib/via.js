// Via-Orte: Orte, über die ein Zug fährt, ohne dort zu halten (z. B. Thalwil). Sie werden dort in die Haltefolge
// eingefügt, wo sie den kleinsten Umweg ergeben. Halte und Via-Orte: { n, c: [lat, lon] }.
const d = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * 0.68);

const MAX_UMWEG = 0.35; // Grad (ca. 40 km): weiter weg liegt ein Via-Ort nicht mehr «auf dem Weg»

/** Liegt der Via-Ort ungefähr auf der Strecke der Halte? (Tippfehler, falsche Treffer wie «Kreuzlingen Hafen» statt «Thalwil» fallen so auf.) */
export function plausibleVia(stops, v) {
  const s = stops.filter((x) => x.c);
  if (!v?.c || s.length < 2) return false;
  let cost = Infinity;
  for (let i = 0; i < s.length - 1; i++) cost = Math.min(cost, d(s[i].c, v.c) + d(v.c, s[i + 1].c) - d(s[i].c, s[i + 1].c));
  return cost <= MAX_UMWEG;
}

export function insertVia(stops, vias) {
  const out = stops.slice();
  for (const v of vias || []) {
    if (!v?.c || !plausibleVia(stops, v)) continue;
    if (out.some((o) => o.c && d(o.c, v.c) < 0.006)) continue; // liegt schon auf einem Halt (rund 500 m): sonst entsteht eine Schlaufe
    let best = 0, cost = Infinity;
    for (let i = 0; i < out.length - 1; i++) {
      if (!out[i].c || !out[i + 1].c) continue;
      const add = d(out[i].c, v.c) + d(v.c, out[i + 1].c) - d(out[i].c, out[i + 1].c);
      if (add < cost) { cost = add; best = i; }
    }
    out.splice(best + 1, 0, v);
  }
  return out;
}

// ---- Automatisch ----
// Die Schnittstelle liefert bei langen Strecken ohne Halt den kürzesten Weg, nicht den gefahrenen (z. B. Zürich–Sargans über Rapperswil).
// Bekannte Fälle stehen hier; zusätzlich übernimmt die App Via-Orte von gleichen Fahrten (gleiche Kategorie, gleiches Von/Nach).
const FERN = ["IC", "ICE", "EC", "RJ", "RJX", "NJ", "IR", "IRE", "RE", "PE", "TGV"];
const OST = ["Ziegelbrücke", "Walenstadt", "Sargans", "Bad Ragaz", "Landquart", "Chur", "Buchs SG", "Feldkirch", "Bludenz", "Mels", "Flums"];
// Fernzüge Zürich HB – Thalwil fahren durch den Zimmerberg-Basistunnel, nicht über Enge/Kilchberg am See (dort fährt die S-Bahn).
// Ein Punkt im Tunnel (OpenStreetMap, Weg 81245501) zwingt das Routing durch den Tunnel; mit Thalwil allein nimmt es die Seestrecke.
const ZBT = { n: "Zimmerberg-Basistunnel", c: [47.31154, 8.54166] };
const isHB = (n) => /^Zürich HB/.test(n || "");

/** Via-Orte für diese Fahrt: eigene Angabe, sonst von gleichen Fahrten, sonst bekannte Regeln. */
export function viaFor(t, trips = []) {
  const s = (t.stops || []).filter((x) => x.c), good = (list) => (list || []).filter((v) => plausibleVia(s, v));
  if (good(t.details?.via).length) return good(t.details.via);
  const same = trips.find((o) => o.id !== t.id && good(o.details?.via).length && o.category === t.category && o.from_station === t.from_station && o.to_station === t.to_station);
  if (same) return good(same.details.via);
  if (!FERN.includes(String(t.category || "").toUpperCase())) return [];
  for (let i = 0; i < s.length - 1; i++) {
    const a = s[i].n, b = s[i + 1].n;
    if ((isHB(a) && OST.includes(b)) || (isHB(b) && OST.includes(a))) return [ZBT];
  }
  return [];
}

// ---- Schlaufe Sargans ----
// Sargans ist ein Keilbahnhof: Züge von Zürich nach Buchs fahren nach dem Halt nicht zurück, sondern über die «Schlaufe Sargans»
// (Strecke 881: aus dem Bahnhof nach Südosten, über die Brücke und in einem Bogen nach Norden ins Rheintal).
// Das Routing allein nimmt sie nicht (es kehrt kurz hinter dem Bahnhof um). Die zwei Punkte liegen auf der Schlaufe (OpenStreetMap).
const SCHLAUFE = [{ n: "Schlaufe Sargans", c: [47.0395, 9.4617] }, { n: "Schlaufe Sargans", c: [47.0511, 9.4706] }];
const NORD = /^(Buchs SG|Sevelen|Trübbach|Sennwald|Salez|Haag|Altstätten|Feldkirch|Rankweil|Bludenz)/;
const CHUR_SEITE = /^(Bad Ragaz|Maienfeld|Landquart|Chur)/;

/** Fügt die Punkte der Schlaufe ein, wenn die Fahrt von der Zürcher Seite über Sargans ins Rheintal führt (oder umgekehrt). */
export function withSchlaufe(stops) {
  const out = stops.slice();
  for (let i = 0; i < out.length; i++) {
    if (out[i].n !== "Sargans") continue;
    const prev = out[i - 1]?.n || "", next = out[i + 1]?.n || "";
    if (NORD.test(next) && !CHUR_SEITE.test(prev)) { out.splice(i + 1, 0, ...SCHLAUFE); i += 2; }
    else if (NORD.test(prev) && !CHUR_SEITE.test(next)) { out.splice(i, 0, ...SCHLAUFE.slice().reverse()); i += 2; }
  }
  return out;
}
