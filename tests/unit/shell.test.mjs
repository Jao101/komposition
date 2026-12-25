import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { shellVersion } from "../../scripts/sw-version.mjs";

test("Service-Worker-Liste enthält genau die vorhandenen js-Dateien", () => {
  const sw = fs.readFileSync("sw.js", "utf8");
  const list = [...sw.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(list.filter((f) => f !== "./" && !fs.existsSync(f)), [], "Datei fehlt (cache.addAll würde scheitern)");
  const js = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; e.isDirectory() ? walk(p) : p.endsWith(".js") && js.push(p); } })("js");
  assert.deepEqual(js.filter((f) => !list.includes(f)), [], "js-Datei nicht in der Offline-Liste");
});

test("index.html lädt genau die js-Dateien vor, die der Start braucht (modulepreload)", () => {
  const html = fs.readFileSync("index.html", "utf8");
  const pre = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  const need = new Set();
  (function walk(f) { // feste Importe ab main.js; import("…") lädt erst später
    if (need.has(f)) return; need.add(f);
    for (const m of fs.readFileSync(f, "utf8").matchAll(/^(?:import|export)[^"\n]*?"(\.[^"]+)"/gm)) walk(path.posix.join(path.posix.dirname(f), m[1]));
  })("js/main.js");
  assert.deepEqual([...need].filter((f) => !pre.includes(f)), [], "Datei fehlt als modulepreload");
  assert.deepEqual(pre.filter((f) => !need.has(f)), [], "Datei braucht der Start nicht");
});

test("sw.js kennt die aktuelle Version der App-Hülle (sonst bekommt niemand das Update)", () => {
  assert.equal(fs.readFileSync("sw.js", "utf8").match(/const V = "([^"]*)"/)[1], shellVersion(), "Bitte «npm run version» ausführen");
});

test("Android-App: app/ enthält die Version aus build.gradle (sonst wird das Update nie oder endlos angeboten)", () => {
  const g = fs.readFileSync("android/beta/build.gradle", "utf8"), v = JSON.parse(fs.readFileSync("app/version.json", "utf8")), apk = fs.readFileSync("app/komposition.apk");
  assert.deepEqual([v.code, v.name], [+g.match(/versionCode (\d+)/)[1], g.match(/versionName "(.+)"/)[1]], "Bitte android/veroeffentlichen.sh ausführen");
  assert.equal(apk.length, v.size); assert.equal(v.news, fs.readFileSync("android/neu.txt", "utf8").trim()); assert.ok(v.news && v.news.length <= 60 && !/["\\]/.test(v.news)); assert.equal(apk.subarray(0, 2).toString(), "PK");
});
