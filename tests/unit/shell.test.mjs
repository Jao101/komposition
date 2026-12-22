import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { shellVersion } from "../../scripts/sw-version.mjs";

test("Service-Worker-Liste enthält genau die vorhandenen js-Dateien", () => {
  const sw = fs.readFileSync("sw.js", "utf8");
  const list = [...sw.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(list.filter((f) => f !== "./" && !fs.existsSync(f)), [], "Datei fehlt (cache.addAll würde scheitern)");
  const js = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; e.isDirectory() ? walk(p) : p.endsWith(".js") && js.push(p); } })("js");
  assert.deepEqual(js.filter((f) => !list.includes(f)), [], "js-Datei nicht in der Offline-Liste");
});

test("index.html lädt alle js-Dateien vor (modulepreload)", () => {
  const html = fs.readFileSync("index.html", "utf8");
  const pre = [...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]);
  const js = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; e.isDirectory() ? walk(p) : p.endsWith(".js") && js.push(p); } })("js");
  assert.deepEqual(js.filter((f) => !pre.includes(f)), [], "js-Datei fehlt als modulepreload");
  assert.deepEqual(pre.filter((f) => !fs.existsSync(f)), [], "modulepreload auf fehlende Datei");
});

test("sw.js kennt die aktuelle Version der App-Hülle (sonst bekommt niemand das Update)", () => {
  assert.equal(fs.readFileSync("sw.js", "utf8").match(/const V = "([^"]*)"/)[1], shellVersion(), "Bitte «npm run version» ausführen");
});
