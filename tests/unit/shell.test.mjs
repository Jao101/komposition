import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("Service-Worker-Liste enthält genau die vorhandenen js-Dateien", () => {
  const sw = fs.readFileSync("sw.js", "utf8");
  const list = [...sw.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(list.filter((f) => f !== "./" && !fs.existsSync(f)), [], "Datei fehlt (cache.addAll würde scheitern)");
  const js = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = d + "/" + e.name; e.isDirectory() ? walk(p) : p.endsWith(".js") && js.push(p); } })("js");
  assert.deepEqual(js.filter((f) => !list.includes(f)), [], "js-Datei nicht in der Offline-Liste");
});
