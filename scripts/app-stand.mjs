// Vergleicht Website und Android-App und schreibt das Ergebnis in die Übersicht des Workflows. Bricht nie wegen eines Unterschieds ab, es ist nur ein Hinweis.
// 1. Fehlt in der veröffentlichten App (app/komposition.apk) etwas, das hier schon drin ist?
// 2. Wurde seit <Basis> nur das Aussehen der Website geändert, aber nicht das der App?
// Aufruf: node scripts/app-stand.mjs [Basis, z. B. origin/main]   (braucht unzip und die ganze Git-Geschichte)
import { execFileSync as run } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const git = (...a) => run("git", a, { encoding: "utf8" }).split("\n").filter(Boolean), base = process.argv[2] || "";
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "kern-")), inBundle = new Set(run("node", ["android/beta/kern/bauen.mjs", dir, "-v"], { encoding: "utf8" }).split("\n").map((f) => f.replace(/^(\.\.\/)+/, "")));

const inApk = (f) => { try { return run("unzip", ["-p", "app/komposition.apk", "assets/" + f], { maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"] }); } catch { return null; } };
const parts = { "kern.js": "Logik", "icons.json": "Symbole", "art.json": "Zeichnungen im Sammelalbum", "data/halte.json": "Haltestellen", "data/umsteig.json": "Umsteigezeiten", "data/netz.json": "Bahnnetz" };
const open = Object.entries(parts).filter(([f]) => !inApk(f)?.equals(fs.readFileSync(path.join(dir, f)))).map(([, t]) => t);
const [release] = git("log", "-1", "--format=%H", "--", "app/version.json"), SRC = ["android/beta/src/main", "android/app/src/main"];
if (git("diff", "--name-only", release, "HEAD", "--", ...SRC).length) open.push("Oberfläche der App");

const out = [], v = JSON.parse(fs.readFileSync("app/version.json", "utf8"));
out.push(open.length ? `**App-Update offen.** Noch nicht in der veröffentlichten App ${v.name}: ${open.join(", ")}.` : `Die veröffentlichte App ${v.name} ist auf dem Stand der Website.`);
if (base) {
  const ch = git("diff", "--name-only", `${base}...HEAD`), look = ch.filter((f) => f === "index.html" || f.startsWith("css/") || /^js\/.*\.js$/.test(f) && (!inBundle.has(f) || /^js\/views\/|seite\.js$/.test(f)));
  if (look.length && !ch.some((f) => f.startsWith(SRC[0]))) { const t = `Aussehen nur auf der Website geändert, in der App prüfen: ${look.join(", ")}`; out.push(t); console.log(`::warning title=Website und App::${t}`); }
}
fs.rmSync(dir, { recursive: true }); console.log(out.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Website und Android-App\n\n${out.map((x) => "- " + x).join("\n")}\n`);
