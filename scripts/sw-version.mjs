// Version der App-Hülle in sw.js nachführen: Prüfsumme über alle Dateien der Hülle. Aufruf: npm run version (vor jedem Commit).
import fs from "node:fs";
import crypto from "node:crypto";
export function shellVersion() {
  const sw = fs.readFileSync("sw.js", "utf8"), h = crypto.createHash("sha256");
  for (const [, f] of sw.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)) if (f !== "./") h.update(f).update(fs.readFileSync(f));
  return "komposition-shell-" + h.digest("hex").slice(0, 12);
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const v = shellVersion(); fs.writeFileSync("sw.js", fs.readFileSync("sw.js", "utf8").replace(/const V = "[^"]*"/, `const V = "${v}"`)); console.log(v);
}
