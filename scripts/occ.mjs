// Auslastungs-Prognose für die App verkleinern. Läuft täglich in der GitHub Action «Auslastung» (.github/workflows/occ.yml).
// Eingabe: Ordner mit den ausgepackten Originaldaten (<Tag>/operator-<Nr>.json). Ausgabe: <ziel>/<Tag>/<0–15>.json, siehe js/lib/occ.js.
// Aufruf: node scripts/occ.mjs <ziel> <quelle>
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
import { buildOcc, OCC_OPS } from "../js/lib/occ.js";
const [out, src] = process.argv.slice(2);
const days = readdirSync(src).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
if (!days.length) throw new Error("Keine Tage, alte Dateien bleiben lassen");
for (const d of days) {
  const S = buildOcc(OCC_OPS.map((o) => `${src}/${d}/operator-${o}.json`).filter(existsSync).map((f) => JSON.parse(readFileSync(f, "utf8"))));
  const n = S.reduce((k, s) => k + Object.keys(s.t).length, 0);
  if (n < 3000) throw new Error(`${d}: nur ${n} Züge, alte Dateien bleiben lassen`);
  mkdirSync(`${out}/${d}`, { recursive: true });
  S.forEach((s, i) => writeFileSync(`${out}/${d}/${i}.json`, JSON.stringify(s)));
  console.log(`${d}: ${n} Züge, ${Math.round(S.reduce((k, s) => k + JSON.stringify(s).length, 0) / 1024)} KB`);
}
