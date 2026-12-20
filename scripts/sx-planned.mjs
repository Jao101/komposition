// Geplante Störungen (Baustellen, Bahnersatz, Fahrplanänderungen) kompakt machen.
// Läuft stündlich in der GitHub Action «Geplante Störungen» (.github/workflows/sx-planned.yml).
// Die ganze Datei von opentransportdata.swiss ist rund 145 MB gross (alle Sprachen, jede betroffene Fahrt mit allen Halten).
// Daraus wird eine kleine JSON-Datei (Deutsch, nur die nächsten 3 Tage), die App und Push-Funktion lesen:
// https://raw.githubusercontent.com/Jao101/komposition/sx-data/sx-planned.json
// Aufruf: node scripts/sx-planned.mjs <ziel.json> [<quelle.xml>]   (ohne Quelle: herunterladen)
import { readFileSync, writeFileSync } from "node:fs";
import { parseSx } from "../js/lib/sx.js";

export const SXP_SRC = "https://tools.opentransportdata.swiss/data/siri-sx/siri_sx-latest-prod.xml";
const AHEAD = 3 * 864e5;

/** XML → { at, ahead, src, list } (ohne leere Meldungen «Information»). */
export function compact(xml, now = Date.now()) {
  const list = parseSx(xml, now, { ahead: AHEAD })
    .filter((x) => !(x.title === "Information" && !x.reason && !x.consequence && !x.text && !x.advice))
    .map(({ text, ...x }) => ({ ...x, text: text.slice(0, 600) }));
  return { at: now, ahead: AHEAD, src: "opentransportdata.swiss (Ereignisdaten öV, SIRI-SX)", list };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [out, src] = process.argv.slice(2);
  let xml;
  if (src) xml = readFileSync(src, "utf8");
  else {
    const r = await fetch(SXP_SRC, { headers: { "User-Agent": "komposition (github.com/Jao101/komposition)" }, signal: AbortSignal.timeout(180e3) });
    if (!r.ok) throw new Error("Download " + r.status);
    xml = await r.text();
  }
  if (!xml.includes("PtSituationElement")) throw new Error("Keine SIRI-SX-Datei");
  const j = compact(xml);
  if (!j.list.length) throw new Error("Keine Meldungen, alte Datei bleiben lassen");
  writeFileSync(out, JSON.stringify(j));
  console.log(`${j.list.length} Meldungen, ${Math.round(JSON.stringify(j).length / 1024)} KB`);
}
