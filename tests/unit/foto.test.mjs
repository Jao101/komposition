import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { CARDS } from "../../js/lib/album.js";
import { FOTOS } from "../../js/lib/fotodata.js";
import { fotoOf } from "../../js/lib/foto.js";

test("Fotos: jede Datei gehört zu einer Karte und hat Fotograf und Lizenz", () => {
  const files = fs.readdirSync("img/fz").map((f) => f.replace(/\.webp$/, "")).sort(), keys = new Set(CARDS.map((c) => c.key));
  assert.deepEqual(files, Object.keys(FOTOS).sort());
  for (const k of files) {
    const f = fotoOf(k); assert.ok(keys.has(k), `keine Karte: ${k}`);
    assert.ok(f.by.length > 7 && !/own work|unknown/i.test(f.by), `Fotograf fehlt: ${k}`); assert.ok(f.lic === "gemeinfrei" || f.licUrl, `Lizenz unklar: ${k} ${f.lic}`);
    assert.ok(fs.statSync(`img/fz/${k}.webp`).size < 120_000, `zu gross: ${k}`);
  }
});
test("Fotos: Lizenztext und Karten ohne Foto", () => {
  assert.equal(fotoOf("sbb-giruno-rabe-501").licUrl, "https://creativecommons.org/licenses/by-sa/4.0/");
  assert.match(fotoOf("sbb-giruno-rabe-501").url, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
  assert.equal(fotoOf("leb-rbe-4-8").url, "https://www.flickr.com/photos/philstephenrichards/46978165182/");
  assert.equal(fotoOf("gibt-es-nicht"), null);
});
