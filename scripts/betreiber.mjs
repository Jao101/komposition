// Baut supabase/functions/*/betreiber.js: Nummer der Geschäftsorganisation → Name des Betreibers, wie ihn die App zeigt.
// Quelle: amtliche Liste der Geschäftsorganisationen (DiDok, data.sbb.ch). Aufruf: node scripts/betreiber.mjs [Datei mit der Liste]
import { readFileSync, writeFileSync } from "node:fs";
import { localOp } from "../js/lib/types.js";
const URL_ = "https://data.sbb.ch/api/explore/v2.1/catalog/datasets/geschaeftsorganisation/exports/json";
const L = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], "utf8")) : await (await fetch(URL_, { headers: { "User-Agent": "komposition (github.com/Jao101/komposition)" } })).json();
const day = new Date().toISOString().slice(0, 10);
// Unternehmen mit eigenem Kürzel in der App (Kürzel in der Liste → Kürzel in der App)
const TU = { SBB: "SBB", BLS: "BLS", BLSFV: "BLS", AB: "AB", TPC: "TPC", MBC: "MBC", AVA: "AVA", BOB: "BOB", SOB: "SOB", BLT: "BLT", asm: "ASm", CJ: "CJ", TRN: "TRN", MGB: "MGB", FART: "FART", TPF: "TPF", LEB: "LEB", TMR: "TMR", MOB: "MOB",
  RBS: "RBS", RhB: "RhB", zb: "ZB", SZU: "SZU", RA: "RegionAlps", SMC: "SMC", TPG: "TPG", VBG: "VBG", BVB: "BVB", PAG: "PostAuto", VBZ: "VBZ", VBL: "VBL", VBSG: "VBSG", SVB: "Bernmobil", VZO: "VZO", TL: "TL", TRAVYS: "TRAVYS", OeBB: "OeBB", THURBO: "THURBO" };
// Einzelne Nummern: 10785 und 10492 stehen nicht in der Liste, kommen aber im Fahrplan vor
const FEST = { 10785: "SBB", 10492: "THURBO", 185: "Schifffahrtsgesellschaft des Vierwaldstättersees", 244: "LGJ", 3271: "TRN" };
const WEG = new Set([420]); // TILO: ohne Namen fragt die App bei den grossen Bahnen nach der Wagenreihung, mit Namen nicht mehr
const ART = /^(Eisenbahn|Bahn ohne|Strasse|Schiff|Luft)/;
const out = {};
for (const x of L) {
  const nr = x.organisationnumber;
  if (!nr || WEG.has(nr) || x.validto < day || x.validfrom > day || !ART.test(x.businesstypesde || "") || !x.descriptionde || /SYFA|Interimsfahrplan|Manifestations|EURAIL/.test(x.descriptionde) || (nr >= 9000 && nr < 1e5)) continue; // ab 9000: Vereine, Reisebüros und Ausland, kommen im Fahrplan nicht vor
  const name = x.descriptionde.replace(/\s*\([^()]*\)\s*$/, "").trim();
  out[nr] = TU[x.transportcompanyabbreviation] || localOp(name) || name;
}
Object.assign(out, FEST);
const by = {}; for (const [k, v] of Object.entries(out)) (by[v] ||= []).push(k);
const text = `// Erzeugt mit scripts/betreiber.mjs, nicht von Hand ändern. Quelle: Geschäftsorganisationen (DiDok) auf data.sbb.ch, Stand ${day}
// Eine Zeile pro Betreiber: Name=Nummern
const LISTE = \`
${Object.entries(by).map(([v, k]) => `${v}=${k.join(",")}`).join("\n")}
\`;
export const OPERATORS = Object.fromEntries(LISTE.trim().split("\\n").flatMap((z) => { const i = z.lastIndexOf("="); return z.slice(i + 1).split(",").map((n) => [n, z.slice(0, i)]); }));
`;
for (const f of ["timetable", "route", "live-push"]) writeFileSync(new URL(`../supabase/functions/${f}/betreiber.js`, import.meta.url), text);
console.log(Object.keys(out).length, "Betreiber");
