import test from "node:test";
import assert from "node:assert/strict";
import { deErr } from "../../js/lib/util.js";
test("Fehlermeldungen auf Deutsch, eigene Texte bleiben", () => {
  assert.equal(deErr(new Error("Invalid login credentials")), "E-Mail oder Passwort stimmt nicht.");
  assert.match(deErr("TypeError: Failed to fetch"), /Keine Verbindung/);
  assert.match(deErr("canceling statement due to statement timeout"), /zu lange/);
  assert.match(deErr("Cannot read properties of null (reading 'name')"), /Etwas ging schief/);
  assert.equal(deErr("Gespeichert ✓"), "Gespeichert ✓");
  assert.equal(deErr("Kein Netz: Check-in ist vorgemerkt und wird später gesendet."), "Kein Netz: Check-in ist vorgemerkt und wird später gesendet.");
});
