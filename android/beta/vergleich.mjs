// Stellt Bilder der nativen App neben die Website, mit denselben Daten (daten.json aus AppTest).
// node vergleich.mjs <Ordner>  ·  vorher: gradle :beta:testDebugUnitTest -Dbilder=<Ordner>
import fs from "node:fs"; import http from "node:http"; import path from "node:path"; import { createRequire } from "node:module"; import { fileURLToPath } from "node:url";
const { chromium } = createRequire(import.meta.url)("playwright"), dir = path.resolve(process.argv[2]), ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2" };
const srv = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split("?")[0]); if (p.endsWith("/")) p += "index.html"; const f = path.join(ROOT, p); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" }); r.end(fs.readFileSync(f)); });
await new Promise((r) => srv.listen(0, r)); const base = `http://localhost:${srv.address().port}/`;
const D = JSON.parse(fs.readFileSync(path.join(dir, "daten.json"))), ME = "11111111-1111-4111-8111-111111111111", b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const user = { id: ME, aud: "authenticated", role: "authenticated", email: "test@example.invalid", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" }, S = { access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: ME, role: "authenticated", exp: 4102444800 })}.sig`, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user };
const b = await chromium.launch();
async function open(hash, { login = true, dark = false } = {}) {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: dark ? "dark" : "light", reducedMotion: "reduce", timezoneId: "Europe/Zurich", serviceWorkers: "block" }), p = await c.newPage(); await p.clock.setFixedTime(D.now);
  if (login) await c.addInitScript((s) => { localStorage.setItem("sb-yxqvgmqafgfdzpvdlvhe-auth-token", s); localStorage.setItem("komp-loc", "0"); }, JSON.stringify(S));
  await p.route((u) => u.hostname !== "localhost", (r) => { const u = new URL(r.request().url()), n = u.pathname.split("/").pop(), one = (r.request().headers().accept || "").includes("pgrst.object"), body = u.pathname.startsWith("/auth/") ? (n === "user" ? user : S) : n === "members" ? (one ? { display_name: "Dilan" } : [{ display_name: "Dilan" }]) : n === "tour_seen" ? [{ user_id: ME }] : n === "trips" && u.searchParams.has("updated_at") ? [] : D[n] || [];
    return r.fulfill({ status: u.hostname.endsWith("supabase.co") && !u.pathname.startsWith("/functions") ? 200 : 404, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "content-type": "application/json" }, body: JSON.stringify(body) }); });
  await p.goto(base + hash); await p.waitForTimeout(1500); return p;
}
const pairs = [["feed-hell", "#/"], ["feed-dunkel", "#/", { dark: true }], ["rang", "#/rangliste"], ["start-hell", "", { login: false }], ["karte", "#/fahrzeuge"], ["feed-unten", "#/", {}, "text=Mehr laden"], ["login", "", { login: false }, "input[type=password]"]];
await Promise.all(pairs.map(async ([n, h, o, to]) => { const f = path.join(dir, n + ".png"); if (!fs.existsSync(f)) return; const p = await open(h, o); if (to) await p.locator(to).first().scrollIntoViewIfNeeded(); const w = (await p.screenshot()).toString("base64"), a = fs.readFileSync(f).toString("base64"), q = await b.newPage({ viewport: { width: 800, height: 864 } });
  await q.setContent(`<body style="margin:10px;display:flex;gap:10px;background:#888"><img width=385 src="data:image/png;base64,${w}"><img width=385 src="data:image/png;base64,${a}">`); await q.screenshot({ path: path.join(dir, "v-" + n + ".png") }); }));
await b.close(); srv.close();
