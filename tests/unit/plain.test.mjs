import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("Oberfläche ohne Emojis (Symbole kommen aus icon in js/ui.js)", () => {
  const bad = [], E = /[\u{1F000}-\u{1FAFF}\u2600-\u2712\u2714-\u27BF\u2B00-\u2BFF\u231A-\u23FF]/u;
  for (const f of ["index.html", "css/app.css", ...fs.readdirSync("js", { recursive: true }).filter((f) => f.endsWith(".js")).map((f) => "js/" + f), "supabase/functions/disruptions/plan.js", "supabase/functions/live-push/index.ts"])
    fs.readFileSync(f, "utf8").split("\n").forEach((l, i) => E.test(l) && bad.push(`${f}:${i + 1}`));
  assert.deepEqual(bad, []);
});
