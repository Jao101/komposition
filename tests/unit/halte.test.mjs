import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { findHalte, mergeHalte, codeFirst } from "../../js/lib/halte.js";
const D = JSON.parse(readFileSync(new URL("../../data/halte.json", import.meta.url)));
const names = (q) => findHalte(D, q).map((x) => x.name);

test("Bahnhofsuche auf dem Gerät: Kürzel, grosse Bahnhöfe zuerst, ohne Akzente", () => {
  assert.ok(D.length > 1500);
  for (const [k, n] of [["ZUE", "Zürich HB"], ["zue", "Zürich HB"], ["BN", "Bern"], ["RW", "Rapperswil SG"], ["BUB", "Bubikon"]]) assert.equal(names(k)[0], n, k);
  assert.equal(findHalte(D, "ZUE")[0].code, "ZUE");
  assert.equal(findHalte(D, "ZUE")[0].id, "8503000");
  assert.equal(names("Zürich")[0], "Zürich HB"); assert.equal(names("zurich")[0], "Zürich HB"); assert.equal(names("Basel")[0], "Basel SBB");
  assert.equal(names("Bern")[0], "Bern"); assert.ok(!findHalte(D, "Bern")[0].code);
  assert.deepEqual(names("z"), []); assert.deepEqual(names("xqxqx"), []); assert.deepEqual(findHalte(null, "Bern"), []);
});
test("Treffer vom Gerät und vom Dienst zusammen: Reihenfolge bleibt, nichts doppelt; genauer Name schlägt Kürzel", () => {
  const L = findHalte(D, "ZUE"), zug = { id: "8502204", name: "Zug" };
  assert.equal(mergeHalte(L, [zug, { id: "8503000", name: "Zürich HB" }]).filter((x) => x.id === "8503000").length, 1);
  assert.deepEqual(codeFirst(L, [zug], "ZUE").map((x) => x.name), ["Zürich HB", "Zug"]);
  const ulm = [{ id: "9", name: "Beispiel", code: "ULM" }], r = [{ id: "tr:1", name: "Ulm Hbf" }];
  assert.equal(codeFirst(ulm, r, "Ulm")[0].name, "Ulm Hbf"); assert.equal(codeFirst(ulm, r, "ULM")[0].name, "Beispiel");
  assert.equal(codeFirst(ulm, [{ id: "2", name: "ULM" }], "ULM")[0].id, "2");
});
