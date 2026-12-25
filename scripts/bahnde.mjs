// Erzeugt data/bahnde.json: Nummern der deutschen Bahnhöfe mit Lage, [[Nummer, Breite, Länge], …]. Die Edge Function «gleise» liest die Datei.
// Quelle: Wikidata (CC0), Eigenschaft P954 (IBNR). Aufruf: node scripts/bahnde.mjs. Einmal im Jahr neu erzeugen reicht.
import fs from "node:fs";
const query = 'SELECT ?ib ?c WHERE { ?i wdt:P954 ?ib; wdt:P625 ?c. FILTER(STRSTARTS(?ib,"80")) }';
const r = await fetch("https://query.wikidata.org/sparql?" + new URLSearchParams({ query }), { headers: { Accept: "application/json", "User-Agent": "komposition (github.com/Jao101/komposition)" } });
if (!r.ok) throw new Error("Wikidata " + r.status);
const M = new Map();
for (const b of (await r.json()).results.bindings) {
  const p = /^Point\(([-\d.]+) ([-\d.]+)\)$/.exec(b.c.value), id = b.ib.value;
  if (!p || !/^80\d{5}$/.test(id) || M.has(+id)) continue;
  const lon = +(+p[1]).toFixed(4), lat = +(+p[2]).toFixed(4);
  if (lat > 47.2 && lat < 55.1 && lon > 5.8 && lon < 15.1) M.set(+id, [lat, lon]);
}
if (M.size < 6000) throw new Error("zu wenige Bahnhöfe: " + M.size);
fs.writeFileSync(new URL("../data/bahnde.json", import.meta.url), JSON.stringify([...M].sort((a, b) => a[0] - b[0]).map(([id, c]) => [id, ...c])).replaceAll("],[", "],\n[") + "\n");
console.log(M.size, "Bahnhöfe");
