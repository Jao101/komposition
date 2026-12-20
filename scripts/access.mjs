// Zugänge am Perron (Treppe, Lift, Rolltreppe, Rampe) nach Gleis und Sektor.
// Läuft wöchentlich in der GitHub Action «Zugänge am Perron» (.github/workflows/access.yml).
// Eingabe: OSM-Auszug als GeoJSON-Zeilen (osmium export -f geojsonseq), Sektortafeln von data.sbb.ch.
// Ausgabe: kleine JSON-Datei, welche die App liest: https://raw.githubusercontent.com/Jao101/komposition/access-data/access.json
// Aufruf: node scripts/access.mjs <ziel.json> <osm.geojsonseq> [<sektortafel.json>]   (ohne Tafeln: herunterladen)
import { readFileSync, writeFileSync } from "node:fs";
import { buildAccess } from "../js/lib/access.js";

export const SEK_SRC = "https://data.sbb.ch/api/explore/v2.1/catalog/datasets/sektortafel/exports/json";

/** GeoJSON-Zeilen (mit oder ohne Trennzeichen RS) → Features. */
export const readSeq = (txt) => txt.split("\n").map((l) => l.replace(/^\x1e/, "").trim()).filter(Boolean).map((l) => JSON.parse(l));

if (import.meta.url === `file://${process.argv[1]}`) {
  const [out, osm, sek] = process.argv.slice(2);
  let rows;
  if (sek) rows = JSON.parse(readFileSync(sek, "utf8"));
  else {
    const r = await fetch(SEK_SRC, { headers: { "User-Agent": "komposition (github.com/Jao101/komposition)" }, signal: AbortSignal.timeout(120e3) });
    if (!r.ok) throw new Error("Sektortafeln " + r.status);
    rows = await r.json();
  }
  if (!Array.isArray(rows) || rows.length < 1000) throw new Error("Zu wenige Sektortafeln, alte Datei bleiben lassen");
  const feats = readSeq(readFileSync(osm, "utf8"));
  const j = buildAccess(rows, feats);
  const n = Object.keys(j.st).length;
  if (!n) throw new Error("Keine Bahnhöfe, alte Datei bleiben lassen");
  writeFileSync(out, JSON.stringify(j));
  console.log(`${rows.length} Tafeln, ${feats.length} OSM-Objekte → ${n} Bahnhöfe, ${Math.round(JSON.stringify(j).length / 1024)} KB`);
}
