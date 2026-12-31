import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
test("Datum einer Reise gilt in Schweizer Zeit, egal wie das Gerät eingestellt ist", () => {
  const f = (TZ) => execFileSync(process.execPath, ["--input-type=module", "-e", `import { dateShort as d } from ${JSON.stringify(new URL("../../js/lib/format.js", import.meta.url).href)}; console.log(d("2027-01-01T23:17:00.000Z") + "|" + d("2027-01-02"))`], { env: { ...process.env, TZ } }).toString().trim();
  for (const z of ["UTC", "Europe/Zurich", "America/New_York"]) { const [a, b] = f(z).split("|"); assert.match(a, /2\. Jan/, z); assert.equal(a, b, z); }
});
