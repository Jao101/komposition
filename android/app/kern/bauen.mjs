// Bündelt die Logik der Website (js/) für die native App: gleiche Regeln, gleiche Daten, nur die Oberfläche ist in der App nativ.
// Dateien, die einen Browser brauchen, werden durch die gleichnamigen in ersatz/ ersetzt.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
const here = import.meta.dirname, js = path.resolve(here, "../../../js"), dir = path.resolve(process.argv[2] || path.resolve(here, "../build/kern")), out = path.join(dir, "kern.js");
const swap = new Map(fs.readdirSync(path.join(here, "ersatz")).map((f) => [path.join(js, f === "kv.js" ? "lib/kv.js" : f), path.join(here, "ersatz", f)]));
const r = await build({ absWorkingDir: here, // sonst hängt das Bündel vom Startordner ab
  entryPoints: [path.join(here, "main.js")], outfile: out, bundle: true, format: "iife", target: "es2022", charset: "utf8", legalComments: "none", minifySyntax: true, minifyWhitespace: true, metafile: true,
  logOverride: { "duplicate-object-key": "error" }, // zweimal der gleiche Name: Das zweite Feld würde das erste still überschreiben
  banner: { js: fs.readFileSync(path.join(here, "umgebung.js"), "utf8") + fs.readFileSync(path.resolve(js, "../vendor/supabase.js"), "utf8") + "\n;globalThis.supabase ||= typeof supabase !== 'undefined' ? supabase : undefined;" },
  plugins: [{ name: "ersatz", setup(b) { b.onResolve({ filter: /^\.\.?\// }, (a) => { const f = path.resolve(a.resolveDir, a.path); return swap.has(f) ? { path: swap.get(f) } : undefined; }); } }],
});
if (process.argv.includes("-v")) console.log(Object.keys(r.metafile.inputs).join("\n"));
console.log(`kern.js ${Math.round(fs.statSync(out).size / 1024)} KB, ${Object.keys(r.metafile.inputs).length} Dateien`);

// Daten der Website und ihre Symbole (js/ui.js) als { name: SVG-Inhalt }
fs.mkdirSync(path.join(dir, "data"), { recursive: true });
for (const f of ["halte.json", "umsteig.json", "netz.json"]) fs.copyFileSync(path.resolve(js, "../data", f), path.join(dir, "data", f));
const ui = fs.readFileSync(path.join(js, "ui.js"), "utf8"), icons = Object.fromEntries([...ui.matchAll(/^  (\w+): svg\('(.+?)'\),?$/gm)].map((m) => [m[1], m[2]]));
if (Object.keys(icons).length < 25) throw new Error("Symbole aus js/ui.js nicht gefunden");
const { FZ_ICON, ACC_ICON } = await import("../../../js/views/formation.js"); for (const [k, [, d]] of Object.entries(FZ_ICON)) icons["fz-" + k] = d; for (const [k, d] of Object.entries(ACC_ICON)) icons["fz-" + k] = d; // Wagenreihung (Fläche 16 × 16)
fs.writeFileSync(path.join(dir, "icons.json"), JSON.stringify(icons));
const { ART } = await import("../../../js/lib/album.js"); fs.writeFileSync(path.join(dir, "art.json"), JSON.stringify(ART)); // Zeichnungen im Sammelalbum: [Wagen, Fenster, Räder]
