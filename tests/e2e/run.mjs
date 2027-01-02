// Browser-Tests mit simulierter Datenbank und echten (aufgezeichneten) Fahrplan-Antworten.
// Start: node tests/e2e/run.mjs   (optional: SHOTS=ordner für Screenshots)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const FX = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, "tests/fixtures", f), "utf8"));
const SHOTS = process.env.SHOTS;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

// ---------- Uhr ----------
// Viele Fahrten liegen ein paar Stunden vor oder nach «jetzt» und müssen am gleichen Tag sein. Nachts (20 bis 4 Uhr Schweizer Zeit) laufen Test und Browser
// darum mit einer Uhr am Tag. Die Minuten bleiben echt. Verschoben werden nur Date und die Zeit der GPS-Position, Timer laufen normal.
const stunde = +new Date().toLocaleString("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", hourCycle: "h23" });
const VERSATZ = (stunde >= 20 ? -8 : stunde < 4 ? 10 : 0) * 36e5;
const uhrStellen = (ms) => { const D = globalThis.Date; globalThis.Date = class Date extends D { constructor(...a) { a.length ? super(...a) : super(D.now() + ms); } static now() { return D.now() + ms; } };
  const G = globalThis.Geolocation?.prototype; if (G) for (const k of ["getCurrentPosition", "watchPosition"]) { const alt = G[k]; G[k] = function (ok, ...r) { return alt.call(this, (p) => ok({ coords: p.coords, timestamp: p.timestamp + ms }), ...r); }; } };
if (VERSATZ) { uhrStellen(VERSATZ); console.log(`Uhr für die Tests: ${new Date().toISOString()} (nachts verschoben)`); }

// ---------- statischer Server ----------
const MIME = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "content-type": MIME[path.extname(f)] || "application/octet-stream" }); res.end(fs.readFileSync(f));
});
await new Promise((r) => server.listen(0, r));
const BASE = `http://localhost:${server.address().port}/`;

// ---------- Testdaten ----------
const ME = "11111111-1111-4111-8111-111111111111", FRIEND = "22222222-2222-4222-8222-222222222222";
const st = (n, x, y, t) => ({ n, c: [x, y], t });
const today = new Date().toLocaleDateString("sv", { timeZone: "Europe/Zurich" });
const mk = (o) => ({ user_id: ME, from_station: "Rapperswil", to_station: "Zürich HB", train: "18566", vehicle_type: "", vehicle_numbers: [], delay_min: 0, traveled_on: today, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), rider: "Dilan", stops: [], dep: null, arr: null, km: 0, operator: "SBB", note: "", is_private: false, event_id: null, route: null, points: 0, category: "S", details: {}, previous_id: null, ...o });
const TRIPS = [
  mk({ id: 3, user_id: FRIEND, rider: "Mia", from_station: "Bern", to_station: "Zürich HB", train: "1021", category: "IC", operator: "SBB", vehicle_numbers: ["502 015"], vehicle_type: "FV-Dosto", km: 95, points: 14, delay_min: 4, traveled_on: "2026-11-30", dep: "2026-11-30T08:02:00Z", arr: "2026-11-30T09:00:00Z", note: "Oberdeck!", stops: [st("Bern", 46.9488, 7.4391), st("Olten", 47.3519, 7.9077), st("Zürich HB", 47.3779, 8.5403)] }),
  mk({ id: 2, from_station: "Zürich HB", to_station: "Chur", train: "563", category: "IC", vehicle_numbers: ["502 015", "502 004"], vehicle_type: "FV-Dosto", km: 118, points: 18, traveled_on: "2026-11-30", dep: "2026-11-30T10:00:00Z", arr: "2026-11-30T11:30:00Z", details: { wagon: "7", class: "2. Klasse" }, stops: [st("Zürich HB", 47.3779, 8.5403, "2026-11-30T10:00:00Z"), st("Sargans", 47.0451, 9.4417, "2026-11-30T11:00:00Z"), st("Chur", 46.853, 9.5293, "2026-11-30T11:30:00Z")], price: 28.4 }),
  mk({ id: 1, from_station: "Rapperswil", to_station: "Zürich HB", km: 33, points: 9, traveled_on: "2026-10-12", dep: "2026-10-12T06:00:00Z", arr: "2026-10-12T06:40:00Z", delay_min: 61, vehicle_numbers: ["511 042"], stops: [st("Rapperswil", 47.2249, 8.8167), st("Zürich HB", 47.3779, 8.5403)] }),
];
TRIPS.unshift(mk({ id: 4, from_station: "Neuchâtel, Gare Nord Süd-Eingang", to_station: "Lausanne-Flon Metro Ouchy-Richtung", km: 400, points: 20, delay_min: 70, traveled_on: "2026-11-01", dep: "2026-11-01T06:00:00Z", arr: "2026-11-01T09:00:00Z", details: { ticket: "Streckenabonnement Zürcher Verkehrsverbund Zone 110 und 120", wagon: "ZwölfhundertVierunddreissig" }, stops: [st("Neuchâtel, Gare Nord Süd-Eingang", 47, 7), st("Lausanne-Flon Metro Ouchy-Richtung", 46.5, 6.6)] }));
const PRICES = [{ trip_id: 2, user_id: ME, price: 28.4 }];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const JWT = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: ME, role: "authenticated", exp: 4102444800, email: "test@example.invalid" })}.sig`;
const SESSION = { access_token: JWT, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: { id: ME, aud: "authenticated", role: "authenticated", email: "test@example.invalid", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" } };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

/** Hinscrollen. Zeichnet sich die Seite gerade neu, ist das gefundene Element weg: nochmals suchen */
const zeige = async (loc) => { for (let i = 0; ; i++) try { return await loc.scrollIntoViewIfNeeded(); } catch (e) { if (i > 4 || !/not attached/.test(e.message)) throw e; } };
let last = null; // zuletzt geöffnete Seite, für die Ausgabe bei einem Fehler
/** Wartet, bis das Fenster nach dem Speichern ganz zu ist: Es geht über den Verlauf zu (history.go), und ein Seitenwechsel mittendrin bricht mit ERR_ABORTED ab */
const zu = (page) => page.waitForFunction(() => !document.querySelector(".sheet") && !history.state?.komp);
async function setup(browser, { share = true, dark = false, offline = false, noMember = false, viewport = { width: 390, height: 844 }, touch = false, sw = false, geo = true, motion = false, quick = false } = {}) {
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: SHOTS ? 2 : 1, colorScheme: dark ? "dark" : "light", reducedMotion: motion || process.env.MOTION ? "no-preference" : "reduce", geolocation: { latitude: 47.2249, longitude: 8.8167 }, permissions: geo ? ["geolocation"] : [], serviceWorkers: sw ? "allow" : "block" });
  if (VERSATZ) await ctx.addInitScript(`(${uhrStellen})(${VERSATZ})`);
  await ctx.addInitScript((s) => { if (!localStorage.getItem("sb-yxqvgmqafgfdzpvdlvhe-auth-token") && !location.search.includes("nologin")) localStorage.setItem("sb-yxqvgmqafgfdzpvdlvhe-auth-token", JSON.stringify(s)); }, SESSION);
  // Letzte Ereignisse (Tippen, Zurück, Fenster auf/zu): stehen bei einem Fehler in der Ausgabe
  await ctx.addInitScript(() => { const Z = (window.__spur = []), add = (x) => { Z.push(Math.round(performance.now()) + " " + x); if (Z.length > 60) Z.shift(); }, name = (e) => e?.tagName ? e.tagName + (e.id ? "#" + e.id : "") + "." + Object.keys(e.dataset || {}).join(".") : "";
    for (const t of ["pointerdown", "pointerup", "click", "popstate", "hashchange"]) addEventListener(t, (e) => add(t + " " + name(e.target)), true);
    new MutationObserver((M) => M.forEach((m) => { for (const n of m.addedNodes) if (n.className === "sheet-bg") add("Fenster auf"); for (const n of m.removedNodes) if (n.className === "sheet-bg") add("Fenster zu"); })).observe(document, { childList: true, subtree: true }); });
  if (!quick) await ctx.addInitScript(() => { if (localStorage.getItem("komp-quick") == null) localStorage.setItem("komp-quick", "0"); }); // «Schnell einchecken» ist ohne Wahl an; die Tests der Seite «Bestätigen» schalten es aus
  if (share) await ctx.addInitScript(() => { if (localStorage.getItem("komp-loc") == null && !sessionStorage.getItem("t-out")) localStorage.setItem("komp-loc", "1"); }); // Frage nach dem Standort ist beantwortet
  const log = { posts: [], errors: [], trips: [...TRIPS], comments: [], likes: [] };
  const page = await ctx.newPage();
  page.on("pageerror", (e) => log.errors.push("pageerror: " + e.message + " " + (e.stack || "").split("\n").slice(1, 14).join(" | ")));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|tile\.openstreetmap|net::ERR/.test(m.text())) log.errors.push("console: " + m.text()); });
  const json = (route, body, status = 200) => route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  await page.route("https://tile.openstreetmap.org/**", (r) => r.fulfill({ status: 200, contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64") }));
  // Realtime (Phoenix-Protokoll, vsn 1.0.0) nachgebildet: Beitritt bestätigen, Herzschlag beantworten.
  // log.rtPush(record, type) schickt eine Änderung an live_positions an alle beigetretenen Kanäle.
  log.rt = [];
  await page.routeWebSocket(/supabase\.co\/realtime/, (ws) => {
    ws.onMessage((raw) => {
      const m = JSON.parse(String(raw));
      if (m.event === "phx_join") {
        const pc = (m.payload?.config?.postgres_changes || []).map((c, i) => ({ ...c, id: 900 + i }));
        log.rt.push({ ws, topic: m.topic, join_ref: m.join_ref, ids: pc.map((c) => c.id) });
        ws.send(JSON.stringify({ topic: m.topic, event: "phx_reply", ref: m.ref, join_ref: m.join_ref, payload: { status: "ok", response: { postgres_changes: pc } } }));
      } else if (m.ref) ws.send(JSON.stringify({ topic: m.topic, event: "phx_reply", ref: m.ref, join_ref: m.join_ref, payload: { status: "ok", response: {} } }));
    });
  });
  log.rtPush = (record, type = "UPDATE") => log.rt.forEach((c) => c.ws.send(JSON.stringify({ topic: c.topic, event: "postgres_changes", ref: null, join_ref: c.join_ref,
    payload: { ids: c.ids, data: { type, schema: "public", table: "live_positions", commit_timestamp: new Date().toISOString(), columns: [], errors: null, record: type === "DELETE" ? {} : record, old_record: type === "DELETE" ? record : {} } } })));
  await page.route("https://yxqvgmqafgfdzpvdlvhe.supabase.co/**", async (route) => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, m = req.method();
    if (m === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const one = (req.headers().accept || "").includes("vnd.pgrst.object");
    if (p.startsWith("/functions/v1/formation") && log.fz) { (log.fzHits ||= []).push(u.search); return json(route, log.fz); }
    if (p.startsWith("/functions/v1/formation")) return json(route, { formationsAtScheduledStops: [{ formation: { vehicles: [{ evn: "948505020152" }, { evn: "948505020040" }, { evn: "508520733014" }, { evn: "508520733022" }] } }] });
    if (p.startsWith("/functions/v1/push")) { (log.push ||= []).push(u.searchParams.get("key") ? "key" : u.searchParams.get("event") + ":" + u.searchParams.get("id")); return json(route, u.searchParams.get("key") ? { key: log.pushKey ?? null } : { sent: 1 }); }
    if (p === "/rest/v1/push_subscriptions" && log.pushRow) { // Gerät ist angemeldet
      if (m === "PATCH") { if (log.pushFail) return route.abort(); log.pushRow = JSON.parse(req.postData()); return json(route, [log.pushRow]); }
      return json(route, log.pushRow);
    }
    if (p === "/rest/v1/push_subscriptions") return json(route, m === "GET" ? null : {}, m === "GET" ? 200 : 201);
    if (p.startsWith("/functions/v1/gleise")) { (log.gleisHits ||= []).push(u.search); return json(route, log.gleise ? { rows: log.gleise } : { rows: [], off: true }); }
    if (p.startsWith("/functions/v1/trains")) { (log.trainHits ||= []).push(1); return log.trainRt ? json(route, log.trainRt) : json(route, { error: "OTD_GTFSRT_KEY_missing" }, 503); }
    if (p.startsWith("/functions/v1/timetable") && u.searchParams.get("live") === "1") { (log.ojpLiveHits ||= []).push(u.searchParams.get("journey")); const L = typeof log.ojpLive === "function" ? log.ojpLive(u.searchParams.get("journey")) : log.ojpLive; return L ? json(route, L) : json(route, { error: "no_calls" }, 502); }
    if (p.startsWith("/functions/v1/timetable")) { // log.ojp: Tafel oder Funktion (stop, transport) → Tafel
      (log.ojpHits ||= []).push(u.searchParams.get("stop")); (log.ojpT ||= []).push(u.searchParams.get("transport"));
      const b = typeof log.ojp === "function" ? log.ojp(u.searchParams.get("stop"), u.searchParams.get("transport")) : log.ojp;
      return b ? json(route, b) : json(route, { error: "x" }, 502);
    }
    if (p.startsWith("/functions/v1/route") && u.searchParams.get("harvest") === "1") { (log.harvest ||= []).push(u.searchParams.get("id")); return json(route, { fahrten: 0, neu: 0, besser: 0 }); }
    if (p.startsWith("/functions/v1/route")) { (log.routes ||= []).push(u.searchParams.get("mode")); return log.routeResp ? json(route, log.routeResp) : json(route, { error: "x" }, 500); }
    if (p === "/rest/v1/trwl_link") { // Träwelling-Verbindung im Konto
      if (log.linkDown) return json(route, { message: "gestört" }, 500);
      if (m === "GET") return json(route, log.link ? [log.link] : []);
      if (m === "DELETE") { log.link = null; return json(route, []); }
      if (m === "PATCH") { // «lock_at»: nur wer die Sperre bekommt, erhält eine Zeile zurück
        const b = JSON.parse(req.postData()), t = /lt\."([^"]+)"/.exec(u.searchParams.get("or") || "")?.[1]; if (!log.link || (t && log.link.lock_at && Date.parse(log.link.lock_at) >= Date.parse(t))) return json(route, []);
        Object.assign(log.link, b); return json(route, [{ user_id: ME }]);
      }
      log.link = { ...(log.link || {}), ...JSON.parse(req.postData()) }; return json(route, [], 201);
    }
    if (p === "/rest/v1/tour_seen") { // die Einführung gilt in den Tests als gesehen, ausser log.tour === "neu"
      if (m === "GET") return json(route, log.tour === "neu" ? [] : [{ user_id: ME }]);
      (log.tourPosts ||= []).push(JSON.parse(req.postData())); log.tour = ""; return route.fulfill({ status: 201, headers: CORS });
    }
    if (p === "/rest/v1/members") return noMember ? json(route, null, 200) : json(route, one ? { display_name: "Dilan" } : [{ display_name: "Dilan" }]);
    if (p === "/rest/v1/rpc/set_trip_tickets") { // wie in der Datenbank: nur Billett und Klasse ändern
      const b = JSON.parse(req.postData()); log.posts.push(["tickets", b]);
      log.trips.filter((t) => b.p_ids.includes(t.id)).forEach((t) => { const d = { ...(t.details || {}) }; delete d.ticket; if (b.p_ticket) d.ticket = b.p_ticket; if (b.p_class !== null) { delete d.class; if (b.p_class) d.class = b.p_class; } t.details = d; t.updated_at = new Date().toISOString(); });
      return json(route, b.p_ids.length);
    }
    if (p === "/rest/v1/trips") {
      if (m === "GET") { // eq.-Filter der Abfrage beachten (z. B. Doppelt-Prüfung der Warteschlange)
        let rows = log.trips;
        for (const [k, v] of u.searchParams) if (v.startsWith("eq.")) rows = rows.filter((t) => String(t[k] ?? "") === v.slice(3));
        const gt = u.searchParams.get("updated_at"); if (gt?.startsWith("gt.")) rows = rows.filter((t) => Date.parse(t.updated_at) > Date.parse(gt.slice(3))); // nur Geändertes
        (log.tripGets ||= []).push(u.searchParams.get("select") === "id" ? "ids" : gt ? "changed" : "all");
        return json(route, u.searchParams.get("select") === "id" ? rows.map((t) => ({ id: t.id })) : rows);
      }
      if (m === "POST" && log.failNet) return route.abort("failed");
      if (m === "POST" && Array.isArray(JSON.parse(req.postData()))) { const B = JSON.parse(req.postData()); log.posts.push(["trips-many", B]); B.forEach((x, i) => { log.trips = [mk({ ...x, id: 500 + log.trips.length + i, created_at: new Date().toISOString() }), ...log.trips]; }); return json(route, [], 201); }
      if (m === "POST") { const b = JSON.parse(req.postData()); if (b.client_id && log.trips.some((t) => t.client_id === b.client_id)) return json(route, { code: "23505", message: "duplicate key" }, 409); log.posts.push(["trips", b]); if (log.postWait) await new Promise((ok) => setTimeout(ok, log.postWait)); const row = { ...b, id: 100 + log.posts.length, points: 12 }; log.trips = [mk({ ...row, created_at: new Date().toISOString() }), ...log.trips]; return json(route, [{ id: row.id, points: 12 }], 201); }
      if (m === "PATCH") { log.posts.push(["trips-patch", JSON.parse(req.postData())]); if (log.patchWait) await new Promise((ok) => setTimeout(ok, log.patchWait)); return json(route, [], 204); }
      if (m === "DELETE") { log.posts.push(["trips-delete", u.search]); return route.fulfill({ status: 204, headers: CORS }); }
    }
    if (p === "/rest/v1/trip_prices") { if (m === "GET") return json(route, PRICES); log.posts.push(["price", JSON.parse(req.postData() || "{}")]); return route.fulfill({ status: 201, headers: CORS }); }
    if (p === "/rest/v1/likes") { if (m === "GET") return json(route, log.likes); log.posts.push(["like-" + m, req.postData() || u.search]); return route.fulfill({ status: 201, headers: CORS }); }
    if (p === "/rest/v1/comments") { if (m === "GET") return json(route, log.comments); const b = JSON.parse(req.postData()); log.posts.push(["comment", b]); log.comments.push({ id: 1, user_id: ME, created_at: new Date().toISOString(), ...b }); return json(route, [{ id: 1 }], 201); }
    if (p === "/rest/v1/profiles") {
      if (!log.profiles) return json(route, { code: "42P01", message: "relation does not exist" }, 404);
      if (m === "GET") return json(route, log.profiles);
      const b = JSON.parse(req.postData()); log.posts.push(["profile", b]); log.profiles = [b]; return route.fulfill({ status: 201, headers: CORS });
    }
    if (p === "/rest/v1/photo_reviewers") return json(route, log.reviewer ? [{ user_id: ME }] : []);
    if (p === "/rest/v1/vehicle_photos") { // Name, Person und Status setzt wie in der Datenbank der Server
      if (m === "GET") return json(route, log.fotos || []);
      log.posts.push(["foto-" + m, req.postData() || u.search]); const id = +(u.searchParams.get("id") || "").slice(3);
      if (m === "POST") (log.fotos ||= []).push({ id: 70 + log.fotos.length, user_id: ME, rider: "Dilan", status: "neu", ...JSON.parse(req.postData()) });
      if (m === "PATCH") log.fotos.find((f) => f.id === id).status = JSON.parse(req.postData()).status;
      if (m === "DELETE") log.fotos = log.fotos.filter((f) => f.id !== id);
      return route.fulfill({ status: m === "POST" ? 201 : 204, headers: CORS });
    }
    if (p === "/rest/v1/net_marks") { // «früher gefahren»; ohne log.marks fehlt die Tabelle
      if (!log.marks) return json(route, { code: "42P01", message: "relation does not exist" }, 404);
      if (log.marksDown && m !== "GET") return json(route, { message: "gestört" }, 500);
      if (m === "GET") return json(route, log.marks.map((seg) => ({ seg })));
      if (m === "POST") { const b = JSON.parse(req.postData()); log.posts.push(["marks", b]); for (const x of b) if (!log.marks.includes(x.seg)) log.marks.push(x.seg); return route.fulfill({ status: 201, headers: CORS }); }
      const q = u.searchParams.get("seg"); log.posts.push(["marks-weg", q]); log.marks = log.marks.filter((k) => !q.includes(`"${k}"`) && !q.includes(k)); return route.fulfill({ status: 204, headers: CORS });
    }
    if (p === "/rest/v1/follows") {
      if (!log.follows) return json(route, { code: "42P01", message: "relation does not exist" }, 404);
      if (m === "GET") return json(route, log.follows);
      if (m === "POST") { const b = JSON.parse(req.postData()); log.posts.push(["follow", b]); log.follows.push({ follower_id: ME, ...b }); return route.fulfill({ status: 201, headers: CORS }); }
      log.posts.push(["unfollow", u.search]); log.follows = []; return route.fulfill({ status: 204, headers: CORS });
    }
    if (p === "/rest/v1/user_data") { // Abos, Preise und Merker im Konto
      if (m === "GET") return json(route, log.konto ? [log.konto] : []);
      (log.kontoPosts ||= []).push(Object.keys(req.postDataJSON()).filter((k) => k !== "user_id").join()); log.konto = { abos: null, fares: null, prefs: null, ...log.konto, ...req.postDataJSON() }; return json(route, null, 201);
    }
    if (p === "/rest/v1/passes") { // Pässe und Tages-Upgrades; ohne log.passes fehlt die Tabelle
      if (!log.passes) return json(route, { code: "42P01", message: "relation \"public.passes\" does not exist" }, 404);
      const id = u.searchParams.get("id");
      if (m === "GET") return json(route, log.passes);
      if (m === "DELETE") { log.posts.push(["pass-delete", id]); log.passes = log.passes.filter((x) => `eq.${x.id}` !== id); return route.fulfill({ status: 204, headers: CORS }); }
      const b = JSON.parse(req.postData()); log.posts.push(["pass", b]);
      if (m === "POST") { const row = { ...b, id: 400 + log.posts.length, user_id: ME }; log.passes.push(row); return json(route, [row], 201); }
      const row = log.passes.find((x) => `eq.${x.id}` === id); Object.assign(row, b); return json(route, [row]);
    }
    if (p === "/rest/v1/plans") { // gespeicherte Reisen; ohne log.plans fehlt die Tabelle
      if (!log.plans) return json(route, { code: "42P01", message: "relation \"public.plans\" does not exist" }, 404);
      if (m === "GET") return json(route, log.plans);
      if (m === "POST") { const b = JSON.parse(req.postData()); log.posts.push(["plan", b]); const row = { ...b, id: 300 + log.plans.length, user_id: ME, created_at: new Date().toISOString() }; log.plans.push(row); return json(route, [row], 201); }
      if (m === "PATCH") { const b = JSON.parse(req.postData()); log.posts.push(["plan-patch", b, u.search]); log.plans.forEach((x) => { if (`eq.${x.id}` === u.searchParams.get("id")) Object.assign(x, b); }); return route.fulfill({ status: 204, headers: CORS }); }
      if (m === "DELETE") { log.posts.push(["plan-delete", u.search]); log.plans = log.plans.filter((x) => `eq.${x.id}` !== u.searchParams.get("id")); return route.fulfill({ status: 204, headers: CORS }); }
    }
    if (p === "/rest/v1/live_positions") {
      if (m === "GET") return json(route, log.live || []);
      log.posts.push(["live-" + m, req.postData() || u.search]); return route.fulfill({ status: m === "POST" ? 201 : 204, headers: CORS });
    }
    if (p === "/rest/v1/events") return json(route, [{ id: 5, user_id: ME, name: "Lehrlingsausflug", starts_on: "2026-01-01", ends_on: "2030-01-01", created_at: "2026-01-01T00:00:00Z" }]);
    if (p.startsWith("/auth/v1")) return json(route, p.includes("user") ? SESSION.user : SESSION);
    return json(route, {});
  });
  await page.route("https://transport.opendata.ch/**", (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.endsWith("/stationboard")) (log.board ||= []).push(u.searchParams.getAll("transportations[]").join(","));
    if (u.pathname.endsWith("/fare")) { // Preis: 10 Franken pro Zug, dazu 1 Franken pro Halt (1. Klasse das 1,7-fache)
      const c = JSON.parse(route.request().postData()); (log.fare ||= []).push(c); if (log.noFare) return route.fulfill({ status: 404, headers: CORS, body: "{}" });
      const x = c.sections.reduce((n, s) => n + 10 + s.journey.passList.length, 0), f = (y) => ({ full: y, halfFare: y / 2 });
      return json(route, { currency: "CHF", product: "Streckenbillett", fares: { "2nd": f(x), "1st": f(x * 1.7) } });
    }
    if (u.pathname.endsWith("/connections")) { // Verbindungen: aufgezeichnet (Rapperswil → Bern), erste Abfahrt in 20 Minuten
      (log.connHits ||= []).push(u.search);
      const C = FX("conn-rapperswil-bern.json"); if (log.connMid) C.connections[0].sections[0].journey.passList.splice(1, 0, { station: { name: "Uster" }, arrival: "2026-12-22T08:05:00+0100", departure: "2026-12-22T08:06:00+0100" }); // echte Antworten haben Zwischenhalte
      if (log.connFx) log.connFx(C);
      const raw = JSON.stringify(C), step = log.connStay && log.connHits.length % 2 === 0 ? 2 : u.searchParams.get("page") === "-1" ? -1 : log.connLater && u.searchParams.has("time") ? 1 : 0, d = (log.connNow ||= Date.now()) + (20 + step * 120) * 6e4 - Date.parse("2026-12-22T07:44:00+01:00"); // frühere und spätere: zwei Stunden daneben
      const body = raw.replace(/"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)([+-]\d\d)(\d\d)"/g, (x, t, h, mi) => JSON.stringify(new Date(Date.parse(`${t}${h}:${mi}`) + d).toISOString()));
      return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body });
    }
    const body = u.pathname.endsWith("/stationboard") ? FX("board-rapperswil.json") : u.searchParams.get("x") ? FX("loc-near.json") : FX("loc-rapperswil.json");
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  });
  // Transitous (Ausland): aufgezeichnete Antworten (Wien Meidling, RJX 569). Andere Suchen liefern nichts, damit Schweizer Tests gleich bleiben.
  await page.route("https://api.transitous.org/**", (route) => {
    const u = new URL(route.request().url()), p = u.pathname;
    (log.tr ||= []).push(p + u.search);
    const body = p.endsWith("/geocode") ? (/wien/i.test(u.searchParams.get("text") || "") ? FX("tr-geocode.json") : []) : p.endsWith("/stoptimes") ? FX("tr-stoptimes.json") : p.endsWith("/trip") ? FX("tr-trip.json") : [];
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  });
  // Störungen (SIRI-SX, opentransportdata.swiss): aufgezeichnete Datei, alle Zeiten auf «jetzt» verschoben. log.sxEdit(xml) kann sie ändern.
  await page.route("https://tools.opentransportdata.swiss/**", (route) => {
    const shift = Date.now() - Date.parse("2026-12-20T14:20:00Z");
    let xml = fs.readFileSync(path.join(ROOT, "tests/fixtures/sx-unplanned.xml"), "utf8").replace(/\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(Z|[+-]\d\d:\d\d)/g, (t) => new Date(Date.parse(t) + shift).toISOString());
    if (log.sxEdit) xml = log.sxEdit(xml);
    (log.sxHits ||= []).push(1);
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/xml" }, body: xml });
  });
  // Geplante Störungen (Datei der GitHub Action, Branch sx-data): aufgezeichnet, Zeiten auf «jetzt» verschoben. log.sxpEdit(json) kann sie ändern.
  await page.route("https://raw.githubusercontent.com/**", (route) => {
    // Zugänge am Perron (Datei der GitHub Action, Branch access-data): kleine Testdatei, log.acc ersetzt sie
    if (route.request().url().includes("/access-data/")) {
      (log.accHits ||= []).push(1);
      const acc = log.acc ?? { at: 1, src: "Test", st: { "8503000": { n: "Zurich HB", c: [47.3779, 8.5403], g: { 7: { B: "LT", D: "E" } } }, "8503110": { n: "Rapperswil SG", c: [47.2266, 8.8184], g: { 2: { A: "TR" } } } } };
      return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(acc) });
    }
    // Auslastung (GitHub Action, Branch occ-data): log.occ = { n, r, t }, sonst gibt es keine
    if (route.request().url().includes("/occ-data/")) { (log.occHits ||= []).push(route.request().url().split("/occ-data/")[1]); return route.fulfill(log.occ ? { status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(log.occ) } : { status: 404, headers: CORS, body: "" }); }
    if (route.request().url().includes("/trains-data/")) return route.fulfill(log.trains ? { status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(log.trains) } : { status: 404, headers: CORS, body: "" });
    const j = FX("sx-planned.json"), d = Date.now() - j.at, sh = (t) => (t && t < Date.parse("2400-01-01") ? t + d : t);
    j.at += d; for (const x of j.list) { x.from = sh(x.from); x.to = sh(x.to); x.updated = sh(x.updated); x.periods = x.periods.map((p) => p.map(sh)); }
    (log.sxpHits ||= []).push(1);
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(log.sxpEdit ? log.sxpEdit(j) : j) });
  });
  if (offline) await ctx.setOffline(true);
  last = { page, log };
  return { ctx, page, log };
}

// Offline-Speicher der App (IndexedDB) lesen oder leeren
const cacheOf = (page) => page.evaluate(async () => { const { kvGet } = await import(location.origin + "/js/lib/kv.js"); return kvGet("komposition-cache-v2"); });
const waitCache = async (page, f) => { for (let i = 0; i < 60; i++) { const c = await cacheOf(page); if (c && f(c)) return c; await page.waitForTimeout(100); } throw new Error("Offline-Speicher nicht geschrieben"); };

// ---------- Mini-Testrahmen ----------
let failed = 0, passed = 0;
const shot = (page, n) => SHOTS && page.screenshot({ path: path.join(SHOTS, n + ".png") });
let shardNo = 0;
async function test(name, fn) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return; // ONLY=Teil des Namens: nur diese Tests
  if (process.env.SHARD) { const [k, n] = process.env.SHARD.split("/").map(Number); if (shardNo++ % n !== k - 1) return; } // SHARD=1/3: jeder dritte Test, für gleichzeitige Läufe
  try { await fn(); passed++; console.log("ok   " + name); }
  catch (e) { failed++; console.log("FAIL " + name + "\n     " + String(e.message || e).split("\n").slice(0, 4).join("\n     "));
    // Was stand zuletzt auf dem Bildschirm? Hilft bei Fehlern, die nur auf GitHub auftreten
    const seen = await Promise.race([last?.page.evaluate(async () => { const { S } = await import(location.origin + "/js/store.js"); return { hash: location.hash, titel: document.querySelector("header.top h1")?.textContent, text: document.querySelector("main")?.innerText.replace(/\s+/g, " ").slice(0, 200), toast: document.querySelector("#toast")?.textContent, fenster: [...document.querySelectorAll(".sheet")].map((x) => x.innerText.replace(/\s+/g, " ").slice(0, 80)), spur: window.__spur?.slice(-24), geladen: S.loaded, offline: S.offline, stand: S.syncAt, fahrten: S.trips.map((t) => t.id).slice(0, 12) }; }).catch((x) => String(x).slice(0, 200)), new Promise((r) => setTimeout(r, 3000))]);
    console.log("     Zustand: " + JSON.stringify(seen) + " Datenbank: " + last?.log.trips?.slice(0, 12).map((t) => t.id) + " Abfragen: " + last?.log.tripGets?.slice(-8));
  }
}
const eq = (a, b, m = "") => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${m} erwartet ${JSON.stringify(b)}, war ${JSON.stringify(a)}`); };
const ok = (c, m) => { if (!c) throw new Error(m); };

const browser = await chromium.launch();

await test("Feed zeigt Fahrten, Fahrzeuge und eigene Preise nicht bei anderen", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE); await page.waitForSelector(".trip");
  eq(await page.locator(".trip").count(), 4);
  ok((await page.textContent("main")).includes("Oberdeck!"), "Notiz von Mia fehlt");
  ok(await page.locator("a.tag", { hasText: "502 015" }).count() >= 1, "Fahrzeug-Link fehlt");
  await shot(page, "01-feed");
  eq(log.errors, []); await ctx.close();
});

await test("Einführung: einmal für alle, durchklicken, in der Datenbank gemerkt, neu starten in den Einstellungen", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); log.tour = "neu";
  await page.goto(BASE); await page.waitForSelector(".to"); const h = () => page.textContent("#to-h");
  ok((await h()).includes("Willkommen")); await page.waitForTimeout(1300); await shot(page, "e0");
  for (let i = 1; i < 8; i++) { await page.tap("[data-tonext]"); await page.waitForTimeout(350); await shot(page, "e" + i); eq(await page.locator(".to-dots i.on").count(), 1); ok(await page.evaluate(() => { const b = document.querySelector("[data-tonext]").getBoundingClientRect(); return b.bottom <= innerHeight && document.querySelector(".to-body").scrollHeight <= document.querySelector(".to-body").clientHeight + 1; }), "Schritt " + i + ": Text oder Knopf nicht ganz sichtbar"); }
  ok((await page.textContent(".to-txt")).includes("Fahrten übernehmen")); ok(!(await page.isVisible("[data-toskip]")));
  await page.goBack(); await page.waitForTimeout(200); ok((await h()).includes("noch mehr"), "Zurück-Taste geht einen Schritt zurück"); eq(log.tourPosts, undefined, "erst am Ende gemerkt");
  await page.tap("[data-tonext]"); await page.tap("[data-tonext]"); await page.waitForFunction(() => !document.querySelector(".to"));
  await page.waitForTimeout(300); eq(log.tourPosts, [{ user_id: ME }]); eq(await page.evaluate(() => localStorage.getItem("komp-tour")), ME);
  await page.reload(); await page.waitForSelector(".trip"); await page.waitForTimeout(800); eq(await page.locator(".to").count(), 0, "nicht nochmals");
  // neu starten, überspringen; dann vom letzten Schritt direkt zum Umzug
  await page.evaluate(() => { location.hash = "#/einstellungen/ueber"; }); await page.click("[data-tour]"); await page.waitForSelector(".to"); await page.click("[data-toskip]"); await page.waitForFunction(() => !document.querySelector(".to")); ok(page.url().endsWith("#/einstellungen/ueber"));
  await page.click("[data-tour]"); for (let i = 0; i < 7; i++) await page.click("[data-tonext]");
  await page.click("[data-todo='0']"); await page.waitForSelector("#mv-form"); eq(log.errors, []); await ctx.close();
});

await test("Strecke kommt von selbst: Fahrt ohne Linie wird im Hintergrund gerechnet und gespeichert, ohne Fahrt oder Karte zu öffnen", async () => {
  const { ctx, page, log } = await setup(browser), fertig = { rv: 99 };
  log.trips = log.trips.map((t) => ({ ...t, route: [[47.2, 8.8], [47.3, 8.6], [47.37, 8.54]], details: { ...t.details, ...fertig } }));
  log.trips.unshift(mk({ id: 31, km: 25, stops: [st("Rapperswil", 47.2249, 8.8167), st("Zürich HB", 47.3779, 8.5403)] }));
  log.routeResp = { km: 36, line: [[47.2249, 8.8167], [47.26, 8.72], [47.3, 8.6], [47.3779, 8.5403]], straight: 0, failed: 0 };
  await page.goto(BASE); await page.waitForSelector(".trip");
  const p = () => log.posts.filter((x) => x[0] === "trips-patch" && x[1].route);
  for (let i = 0; i < 120 && !(p().length && log.harvest); i++) await page.waitForTimeout(100); // die Ablage kommt kurz nach dem Speichern
  eq(p().length, 1, "Strecke gespeichert"); eq(p()[0][1].km, 36, "Kilometer der echten Strecke"); ok(p()[0][1].details.rv, "als fertig markiert"); eq(log.harvest, ["31"], "nur dieses Stück abgelegt, kein Sammellauf");
  await page.waitForTimeout(1500); eq(log.routes.length, 1, "nur einmal gerechnet"); eq(log.errors, []); await ctx.close();
});

await test("Einführung: anderes Gerät sieht sie nicht nochmals; kein Netz-Fehler; nicht beim Einchecken; kleine Bildschirme", async () => {
  const a = await setup(browser); await a.page.goto(BASE); await a.page.waitForSelector(".trip"); await a.page.waitForTimeout(800);
  eq(await a.page.locator(".to").count(), 0); eq(a.log.errors, []); await a.ctx.close();
  const b = await setup(browser, { viewport: { width: 320, height: 568 }, dark: true }); b.log.tour = "neu";
  await b.page.goto(BASE + "#/einstellungen/ueber"); await b.page.waitForSelector("[data-tour]"); await b.page.waitForTimeout(800); eq(await b.page.locator(".to").count(), 0, "nur im Feed");
  await b.page.evaluate(() => { location.hash = "#/"; }); await b.page.waitForSelector(".to");
  for (let i = 0; i < 8; i++) { await b.page.waitForTimeout(300); await shot(b.page, "k" + i); ok(await b.page.evaluate(() => { const e = document.querySelector(".to"); return e.scrollWidth <= innerWidth && document.querySelector("[data-tonext]").getBoundingClientRect().bottom <= innerHeight; }), "Überlauf in Schritt " + i); if (i < 7) await b.page.keyboard.press("ArrowRight"); }
  await b.page.keyboard.press("Escape"); await b.page.waitForFunction(() => !document.querySelector(".to")); await b.page.waitForTimeout(200); eq(b.log.tourPosts.length, 1); eq(b.log.errors, []); await b.ctx.close();
  const c = await setup(browser, { viewport: { width: 1280, height: 800 } }); c.log.tour = "neu"; await c.page.goto(BASE); await c.page.waitForSelector(".to"); await c.page.waitForTimeout(1300); await shot(c.page, "pc0"); await c.ctx.close();
});

await test("Dunkelmodus rendert", async () => {
  const { ctx, page } = await setup(browser, { dark: true });
  await page.goto(BASE); await page.waitForSelector(".trip"); await shot(page, "02-feed-dark"); await ctx.close();
});

await test("Fahrt-Detail: Karte, Halte, Kommentar senden", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("#tmap .leaflet-tile-pane", { state: "attached" });
  ok((await page.textContent("main")).includes("Sargans"), "Halt fehlt");
  ok((await page.textContent("main")).includes("CHF 28.4"), "eigener Preis fehlt");
  await page.fill("[data-com] input", "Schöne Fahrt"); await page.click("[data-com] button");
  await page.waitForFunction(() => document.body.textContent.includes("Schöne Fahrt"));
  eq(log.posts.find((p) => p[0] === "comment")[1], { trip_id: 2, author: "Dilan", body: "Schöne Fahrt" });
  await shot(page, "03-trip"); eq(log.errors, []); await ctx.close();
});

await test("Fahrt-Detail: Link zu Träwelling, nur bei verknüpften eigenen Fahrten und nicht, wenn dort gelöscht", async () => {
  const { ctx, page, log } = await setup(browser); let st = 200;
  await page.route("https://traewelling.de/**", (r) => r.fulfill({ status: st, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: "{}" }));
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-com]"); eq(await page.locator("[data-trwllink]").count(), 0, "nicht verknüpft");
  const i = log.trips.findIndex((t) => t.id === 2), put = (o) => { log.trips[i] = { ...log.trips[i], ...o }; };
  put({ details: { ...log.trips[i].details, trwl: 777 } });
  await page.reload(); await page.waitForSelector("[data-trwllink]");
  eq(await page.getAttribute("[data-trwllink]", "href"), "https://traewelling.de/status/777"); eq(await page.getAttribute("[data-trwllink]", "target"), "_blank");
  await zeige(page.locator("[data-trwllink]")); await shot(page, "03-trip-traewelling");
  st = 404; await page.reload(); await page.waitForSelector("[data-com]"); await page.waitForSelector("[data-trwllink]", { state: "detached" });
  st = 200; put({ user_id: log.trips.find((t) => t.user_id !== ME).user_id }); await page.reload(); await page.waitForSelector("[data-com]"); await page.waitForSelector("[data-trwllink]", { state: "detached" }); ok(!(await page.textContent("main")).includes("Fahrt löschen"), "fremde Fahrt");
  eq(log.errors, []); await ctx.close();
});

await test("Fahrt-Detail: fehlende Verknüpfung mit Träwelling wird beim Öffnen gefunden und gespeichert", async () => {
  const { ctx, page, log } = await setup(browser); let lists = 0; const t2 = log.trips.find((t) => t.id === 2);
  await page.addInitScript(() => localStorage.setItem("komposition-trwl", JSON.stringify({ access: "tok-1", refresh: null, exp: Date.now() + 3e6, user: "testperson" })));
  await page.route("https://traewelling.de/**", (r) => {
    const q = r.request(), h = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type", "content-type": "application/json" };
    if (q.method() === "OPTIONS") return r.fulfill({ status: 204, headers: h });
    const list = q.url().includes("/statuses"); if (list) lists++;
    return r.fulfill({ status: 200, headers: h, body: JSON.stringify(list ? { data: [{ id: 4321, checkin: { origin: { station: { name: t2.from_station }, departurePlanned: t2.dep }, destination: { station: { name: t2.to_station } } } }], links: { next: null } } : {}) });
  });
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-trwllink]");
  eq(await page.getAttribute("[data-trwllink]", "href"), "https://traewelling.de/status/4321");
  const P = log.posts.filter((p) => p[0] === "trips-patch"); eq([P.length, lists], [1, 1]); eq(P[0][1], { details: { ...t2.details, trwl: 4321 } }, "nur die Nummer kommt dazu");
  eq(log.errors, []); await ctx.close();
});

await test("Ziel ändern: auch bei Träwelling, sonst sagt es die App", async () => {
  const { ctx, page, log } = await setup(browser); const put = [];
  await page.addInitScript(() => localStorage.setItem("komposition-trwl", JSON.stringify({ access: "tok-1", refresh: null, exp: Date.now() + 3e6, user: "testperson" })));
  const i = log.trips.findIndex((t) => t.id === 2), t2 = log.trips[i] = { ...log.trips[i], details: { ...log.trips[i].details, trwl: 777 } };
  const S = t2.stops.map((s, k) => ({ id: 70 + k, station: { id: 7 + k, name: s.n }, latitude: s.c?.[0], longitude: s.c?.[1], arrivalPlanned: k ? `2026-11-30T1${k}:00:00Z` : null, departurePlanned: "2026-11-30T10:00:00Z" }));
  let stops = S;
  await page.route("https://traewelling.de/**", (r) => {
    const q = r.request(), p = new URL(q.url()).pathname, h = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type", "access-control-allow-methods": "GET,PUT", "content-type": "application/json" };
    if (q.method() === "OPTIONS") return r.fulfill({ status: 204, headers: h });
    if (q.method() === "PUT") put.push([p, JSON.parse(q.postData())]);
    return r.fulfill({ status: 200, headers: h, body: JSON.stringify({ data: p.endsWith("/trains/trip") ? { stopovers: stops } : { checkin: { hafasId: "trip-1", lineName: "IC 3", origin: S[0], destination: S.at(-1) } } }) });
  });
  const change = async () => { await page.click("[data-edit]"); await page.fill(".sheet [name=to]", "Sargans"); await page.click(".sheet form > .btn"); };
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-trwllink]"); await change();
  await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("auch bei Träwelling geändert"));
  eq(put, [["/api/v1/status/777", { destinationId: 8, destinationArrivalPlanned: "2026-11-30T11:00:00Z" }]]);
  stops = [S[0], S.at(-1)]; await change(); // Mock ändert die Fahrt nicht: nochmals dasselbe, aber ohne Halt dort
  await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("bleibt das alte Ziel")); eq(put.length, 1);
  await page.click("[data-edit]"); await page.fill(".sheet [name=note]", "x"); await page.click(".sheet form > .btn"); await page.waitForTimeout(500); eq(put.length, 1, "nur bei neuem Ziel");
  eq(log.errors, []); await ctx.close();
});

await test("Fahrt löschen: auch bei Träwelling, nur hier oder gar nicht; Fehler dort löscht nichts", async () => {
  const { ctx, page, log } = await setup(browser); const tw = { del: [], code: 200 };
  await page.addInitScript(() => localStorage.setItem("komposition-trwl", JSON.stringify({ access: "tok-1", refresh: null, exp: Date.now() + 3e6, user: "testperson" })));
  await page.route("https://traewelling.de/**", (r) => {
    const q = r.request(), h = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type", "access-control-allow-methods": "GET,POST,DELETE", "content-type": "application/json" };
    if (q.method() === "DELETE") { tw.del.push(new URL(q.url()).pathname); return r.fulfill({ status: tw.code, headers: h, body: "{}" }); }
    return r.fulfill({ status: q.method() === "OPTIONS" ? 204 : 200, headers: h, body: q.method() === "OPTIONS" ? "" : "{}" });
  });
  const i = log.trips.findIndex((t) => t.id === 2); log.trips[i] = { ...log.trips[i], details: { ...log.trips[i].details, trwl: 777 } };
  const gone = () => log.posts.filter((p) => p[0] === "trips-delete").length, open = async () => { await page.click("[data-del]"); await page.waitForSelector(".sheet [data-how=both]"); };
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-trwllink]");
  await open(); await shot(page, "03-trip-loeschen"); await page.click(".sheet [data-n]"); await page.waitForSelector(".sheet", { state: "detached" });
  eq([gone(), tw.del.length], [0, 0], "Abbrechen");
  tw.code = 500; await open(); await page.click(".sheet [data-how=both]"); await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("Nichts gelöscht"));
  eq([gone(), tw.del.length], [0, 1], "Fehler bei Träwelling: hier bleibt die Fahrt");
  tw.code = 200; await open(); await page.click(".sheet [data-how=both]"); await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("auch bei Träwelling"));
  eq([gone(), tw.del.length, tw.del[1]], [1, 2, "/api/v1/status/777"]);
  await page.goto(BASE + "#/feed"); await page.reload(); await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-trwllink]");
  await open(); await page.click(".sheet [data-how=here]"); await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("bleibt sie"));
  eq([gone(), tw.del.length], [2, 2], "nur hier"); eq(log.errors, []); await ctx.close();
});

await test("Check-in im Ausland (Transitous): Wien Meidling → RJX → Flughafen Wien, mit echtem Laufweg", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  await page.fill("#q", "Wien Meidling"); await page.waitForSelector("[data-hit]");
  ok((await page.textContent("#hits")).includes("AT"), "Land fehlt beim Treffer");
  await page.click("[data-hit='0']"); await page.waitForSelector("[data-j]");
  ok((await page.textContent("main")).includes("Transitous"), "Quellenhinweis fehlt"); await shot(page, "30-ausland-board");
  const i = await page.evaluate(() => [...document.querySelectorAll("[data-j]")].findIndex((b) => b.textContent.includes("Flughafen Wien")));
  ok(i >= 0, "RJX nach Flughafen Wien fehlt");
  await page.click(`[data-j='${i}']`);
  await page.waitForFunction(() => document.querySelectorAll("[data-x]").length >= 2, null, { timeout: 8000 }).catch(async () => { throw new Error("Halte fehlen: " + JSON.stringify(log.tr) + " | " + (await page.textContent("main")).replace(/\s+/g, " ").slice(0, 900) + " | toast: " + (await page.textContent("#toast")) + " | " + log.errors.join(";")); });
  ok(log.tr.some((u) => u.includes("/trip")), "Fahrt nicht nachgeladen");
  ok(!(await page.textContent("main")).includes("Feldkirch"), "Halte vor dem Einstieg dürfen nicht erscheinen"); await shot(page, "31-ausland-ausstieg");
  await page.fill("#xq", "Flughafen"); await page.waitForSelector("[data-x]"); await page.click("[data-x]");
  await page.waitForSelector("[data-send]");
  ok((await page.textContent("#veh")).includes("nur für Züge in der Schweiz"), "Hinweis zur Fahrzeugsuche fehlt"); await shot(page, "32-ausland-bestaetigen");
  await page.click("[data-send]"); await page.waitForFunction(() => location.hash.startsWith("#/fahrt/"));
  const [, row] = log.posts.find((q) => q[0] === "trips");
  eq(row.from_station, "Wien Meidling"); eq(row.to_station, "Flughafen Wien"); eq(row.category, "RJX"); eq(row.train, "569");
  ok(row.details.tr?.trip && row.details.rs === "tr" && row.details.rv >= 5, "Quelle fehlt: " + JSON.stringify(row.details));
  ok(row.route.length > 50 && row.km > 15 && row.km < 40, `Laufweg/km unplausibel: ${row.route?.length} Punkte, ${row.km} km`);
  eq(log.errors, []); await ctx.close();
});

await test("Bahnhofsuche: Kürzel findet den Bahnhof, auch wenn der Fahrplan-Dienst nicht antwortet", async () => {
  const { ctx, page, log } = await setup(browser);
  for (const u of ["https://transport.opendata.ch/**", "https://search.ch/**", "https://api.transitous.org/**"]) await page.route(u, (r) => r.abort());
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  await page.evaluate(async () => { await (await import("./js/api.js")).halteLoad(); });
  await page.fill("#q", "ZUE"); await page.waitForSelector("[data-hit]");
  ok(/Zürich HB\s*ZUE/.test(await page.textContent("[data-hit='0']")), "Kürzel ZUE nicht oben: " + await page.textContent("#hits")); await shot(page, "33-kuerzel");
  await page.fill("#q", "Zürich"); await page.waitForFunction(() => document.querySelectorAll("[data-hit]").length > 2);
  eq((await page.textContent("[data-hit='0'] b")).trim(), "Zürich HB");
  await page.waitForTimeout(700); eq((await page.textContent("[data-hit='0'] b")).trim(), "Zürich HB"); // bleibt stehen, auch ohne Dienst
  eq(log.errors, []); await ctx.close();
});

await test("In der Nähe ohne Netz: Bahnhof kommt vom Gerät, von Hand erfassen mit ausgefülltem Von", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false });
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  await page.evaluate(async () => { await (await import("./js/api.js")).halteLoad(); });
  await ctx.grantPermissions(["geolocation"]);
  for (const u of ["https://transport.opendata.ch/**", "https://search.ch/**", "https://api.transitous.org/**"]) await page.route(u, (r) => r.abort());
  await ctx.setOffline(true);
  await page.click("[data-gps]"); await page.waitForSelector(".ck-err[data-err='offline']");
  const T = await page.textContent("main");
  ok(T.includes("Rapperswil SG") && T.includes("Für Abfahrten braucht es Internet"), "Bahnhof ohne Netz fehlt: " + T.slice(0, 400)); await shot(page, "34-naehe-offline");
  await page.click(".ck-err [data-manual]"); await page.waitForSelector("#mfrom");
  eq(await page.inputValue("#mfrom"), "Rapperswil SG");
  eq(log.errors, []); await ctx.close();
});

await test("Laufruhe messen (Versuch): nur freigeschaltet sichtbar, Wert kommt zur Fahrt, Vergleich nach Typ", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false });
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const stops = [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Zürich HB", 47.3779, 8.5403, iso(20))];
  log.trips.unshift(mk({ id: 31, category: "IC", vehicle_type: "FV-Dosto", traveled_on: today, dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c), details: { line: "7" } }),
    mk({ id: 32, category: "IC", vehicle_type: "IC 2000", dep: "2026-11-30T10:00:00Z", arr: "2026-11-30T11:30:00Z", details: { ruhe: [{ v: 0.1, at: "a" }] } }));
  await page.goto(BASE + "#/live/31"); await page.waitForSelector(".lv-acts [data-cont]");
  eq(await page.locator("[data-ruhe]").count(), 0, "Versuch ist für andere sichtbar");
  await page.evaluate(() => localStorage.setItem("komp-ruhe", "1")); await page.reload();
  await page.waitForSelector("[data-ruhe]");
  await page.click("[data-ruhe]"); await page.waitForSelector("[data-ruhecard][role=alert]"); ok((await page.textContent("[data-ruhecard]")).includes("nicht erlaubt"), "Hinweis ohne Erlaubnis fehlt");
  await ctx.grantPermissions(["accelerometer", "gyroscope"]); await page.click("[data-ruhe]"); await page.waitForSelector("[data-ruhestop]");
  ok(/Noch \d+ Sekunden/.test(await page.textContent("[data-ruhecard]")), "Restzeit fehlt"); await shot(page, "35-laufruhe-misst");
  const fire = (tilt) => page.evaluate((tilt) => { // 63 s Bewegungsdaten mit 2 Hz Schaukeln auf einmal
    const d = Date.now; let i = 0;
    for (let t = 0; t <= 63000; t += 1000 / 60, i++) {
      const w = t > 20000 ? tilt : 0, e = new DeviceMotionEvent("devicemotion", { accelerationIncludingGravity: { x: 9.81 * Math.sin(w) + 0.6 * Math.sin((4 * Math.PI * t) / 1000), y: 0, z: 9.81 * Math.cos(w) } });
      Object.defineProperty(e, "timeStamp", { value: 1e6 + t }); window.dispatchEvent(e);
    }
    if (!tilt) { Date.now = () => d() + 64000; setTimeout(() => { Date.now = d; }, 1500); }
  }, tilt);
  await fire(0.8); await page.waitForSelector("[data-ruhecard][role=alert]"); ok((await page.textContent("[data-ruhecard]")).includes("bewegt"), "Hinweis bewegt fehlt");
  await page.click("[data-ruhe]"); await page.waitForSelector("[data-ruhestop]"); await fire(0);
  await page.waitForFunction(() => document.querySelector("[data-ruhecard]")?.textContent.includes("IC 2000"));
  const T = (await page.textContent("[data-ruhecard]")).replace(/\s+/g, " "); ok(/unruhig \(0,4\d m\/s²\)/.test(T) && T.includes("FV-Dosto"), "Ergebnis: " + T); await shot(page, "36-laufruhe-ergebnis");
  const P = log.posts.filter((q) => q[0] === "trips-patch" && q[1].details?.ruhe).at(-1)?.[1];
  ok(P?.details.ruhe.length === 1 && P.details.ruhe[0].v > 0.4 && P.details.ruhe[0].v < 0.45 && P.details.line === "7", "gespeichert: " + JSON.stringify(P));
  eq(await page.evaluate(() => localStorage.getItem("komp-ruhe-wart")), null);
  await page.goto(BASE + "#/fahrt/31"); await page.waitForFunction(() => document.querySelector(".t-info")?.textContent.includes("Laufruhe"));
  eq(log.errors, []); await ctx.close();
});

await test("Zug ins Ausland ab der Tafel: Halte bis Wien, Linie aus dem Laufweg, ohne grobes Routing", async () => {
  const { ctx, page, log } = await setup(browser);
  // Schweizer Quelle: RJX 569 ab Feldkirch, endet (wie in echt) kurz nach der Grenze in Bludenz
  const T = FX("tr-trip.json"), L0 = T.legs[0], fk = L0.from, bl = L0.intermediateStops[0];
  const st = (p) => ({ id: "81" + p.stopId.slice(-6).replace(/\D/g, "0"), name: p.name.replace(" Bahnhof", ""), coordinate: { type: "WGS84", x: p.lat, y: p.lon } });
  const row = { stop: { station: st(fk), departure: "2026-12-18T16:17:00+0100", delay: 0, platform: "3", prognosis: {} }, name: "RJX 569", category: "RJX", number: "569", operator: "ÖBB", to: "Bludenz",
    passList: [{ station: st(fk), arrival: null, departure: "2026-12-18T16:17:00+0100" }, { station: st(bl), arrival: "2026-12-18T16:30:00+0100", departure: null }] };
  await page.route("https://transport.opendata.ch/**", (r) => {
    const u = new URL(r.request().url());
    const body = u.pathname.endsWith("/stationboard") ? { station: st(fk), stationboard: [row] } : { stations: [{ ...st(fk), icon: "train" }] };
    return r.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  });
  await page.route("https://api.transitous.org/**", (r) => {
    const u = new URL(r.request().url()), p = u.pathname; (log.tr ||= []).push(p + u.search);
    const S = FX("tr-stoptimes.json"), base = S.stopTimes.find((x) => /569/.test(x.displayName || x.tripShortName || "")) || S.stopTimes[0];
    const body = p.endsWith("/reverse-geocode") ? [{ type: "STOP", id: fk.stopId, name: fk.name, lat: fk.lat, lon: fk.lon, country: "AT", tz: "Europe/Vienna" }]
      : p.endsWith("/stoptimes") ? { ...S, stopTimes: [{ ...base, tripId: L0.tripId, displayName: "RJX 569", tripShortName: "RJX 569", headsign: "Flughafen Wien Bahnhof", place: { ...base.place, name: fk.name, stopId: fk.stopId, parentId: undefined, lat: fk.lat, lon: fk.lon, scheduledDeparture: fk.scheduledDeparture, departure: fk.scheduledDeparture } }] }
      : p.endsWith("/trip") ? T : [];
    return r.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  });
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  await page.fill("#q", "Feldkirch"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-j]");
  await page.waitForFunction(() => document.querySelector("[data-j]")?.textContent.includes("Flughafen Wien"), null, { timeout: 8000 }).catch(async () => { throw new Error("echtes Ziel fehlt: " + (await page.textContent("main")).replace(/\s+/g, " ").slice(0, 300) + " | " + JSON.stringify(log.tr)); });
  ok((await page.textContent("[data-j]")).includes("über Bludenz"), "Hinweis «über Bludenz» fehlt");
  await page.click("[data-j='0']");
  await page.waitForFunction(() => document.querySelectorAll("[data-x]").length > 5, null, { timeout: 8000 }).catch(async () => { throw new Error("Halte im Ausland fehlen: " + (await page.textContent("main")).replace(/\s+/g, " ").slice(0, 400)); });
  ok((await page.textContent("main")).includes("St. Anton a. A."), "Anhängsel «Bahnhof» nicht entfernt");
  await page.fill("#xq", "Innsbruck"); await page.waitForSelector("[data-x]"); await page.click("[data-x]");
  await page.waitForSelector("[data-send]"); await page.click("[data-send]"); await page.waitForFunction(() => location.hash.startsWith("#/fahrt/"));
  const [, r0] = log.posts.find((q) => q[0] === "trips");
  eq(r0.to_station, "Innsbruck Hauptbahnhof"); eq(r0.category, "RJX");
  ok(r0.details.rs === "trx" && !r0.details.rv, "vorläufige Linie aus dem Laufweg erwartet: " + JSON.stringify(r0.details));
  ok(r0.route.length > 50 && r0.km > 120 && r0.km < 200, `Laufweg/km unplausibel: ${r0.route?.length} Punkte, ${r0.km} km`);
  // Die App rechnet die Linie danach neu: ohne SBB-Verlauf ganz aus dem Laufweg, ohne grobes Routing durch die Halte
  await page.waitForFunction(() => true); await page.waitForTimeout(1500);
  eq(log.routes || [], [], "kein Routing erwartet");
  const pt = log.posts.find((q) => q[0] === "trips-patch" && q[1].route);
  ok(pt && pt[1].details.rs === "mix" && pt[1].details.rv >= 5 && pt[1].route.length > 50, "Linie nicht neu gespeichert: " + JSON.stringify(log.posts.map((q) => q[0])));
  eq(log.errors, []); await ctx.close();
});

await test("Zusammen unterwegs: Hinweis im Feed und auf der Fahrt, nur bei gleicher Zeit", async () => {
  const { ctx, page, log } = await setup(browser);
  const S2 = TRIPS.find((t) => t.id === 2);
  log.trips.push(mk({ id: 5, user_id: FRIEND, rider: "Mia", from_station: "Zürich HB", to_station: "Sargans", train: "563", category: "IC", traveled_on: "2026-11-30", dep: "2026-11-30T10:00:00Z", arr: "2026-11-30T11:00:00Z", stops: S2.stops.slice(0, 2), created_at: "2026-11-30T09:00:00Z" }));
  log.trips.push(mk({ id: 6, user_id: "33333333-3333-3333-3333-333333333333", rider: "Tom", from_station: "Zürich HB", to_station: "Chur", train: "563", category: "IC", traveled_on: "2026-11-30", dep: "2026-11-30T15:00:00Z", arr: "2026-11-30T16:30:00Z", created_at: "2026-11-30T08:00:00Z" }));
  await page.goto(BASE); await page.waitForSelector(".trip");
  const card = page.locator(".trip", { has: page.locator("a[href='#/fahrt/2']") }).first();
  const txt = (await card.textContent()).replace(/\s+/g, " ");
  ok(txt.includes("Dilan · Mia") && txt.includes("Mia (Zürich HB → Sargans) im selben Zug"), "eine Karte für beide: " + txt.slice(0, 300));
  ok(!txt.includes("Tom"), "Tom fuhr später, darf nicht erscheinen");
  eq(await page.locator(".trip a[href='#/fahrt/5']").count(), 1, "Mias Fahrt nur als Link in der gemeinsamen Karte, keine eigene Karte");
  eq(await page.locator(".trip", { hasText: "Tom" }).count(), 1, "Tom hat seine eigene Karte");
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("#tmap");
  const main = (await page.textContent("main")).replace(/\s+/g, " ");
  ok(main.includes("Zusammen unterwegs") && main.includes("gemeinsam Zürich HB → Sargans"), "Teilstück fehlt: " + main.slice(0, 500));
  ok(!main.includes("Tom"), "Tom auf der Fahrt sichtbar");
  ok(await page.locator("a[href='#/fahrt/5']").count() >= 1, "Link zur Fahrt von Mia fehlt");
  await shot(page, "40-zusammen"); ok(await page.evaluate(() => [...document.querySelectorAll("main .card")].every((c) => c.getBoundingClientRect().right <= innerWidth)), "Karte ragt über den Rand");
  eq(log.errors, []); await ctx.close();
});

await test("Live im Ausland: Verspätung am Ziel kommt aus Transitous", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  log.trips.unshift(mk({ id: 7, from_station: "Feldkirch", to_station: "Innsbruck Hauptbahnhof", train: "569", category: "RJX", operator: "ÖBB", traveled_on: today, dep: iso(-30), arr: iso(60),
    details: { tr: { trip: "20261219_ÖBB_RJX569" }, rs: "tr" }, stops: [st("Feldkirch", 47.2405, 9.6026, iso(-30)), st("St. Anton a. A.", 47.1286, 10.2683, iso(10)), st("Innsbruck Hauptbahnhof", 47.2633, 11.4011, iso(60))] }));
  const s = (name, lat, lon, m, late) => ({ name, lat, lon, scheduledArrival: iso(m), arrival: iso(m + late) });
  await page.route("https://api.transitous.org/api/v5/trip**", (r) => { (log.trLive ||= []).push(r.request().url());
    return r.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ legs: [{ realTime: true, from: s("Feldkirch", 47.2405, 9.6026, -30, 0), intermediateStops: [s("St. Anton a. A.", 47.1286, 10.2683, 10, 6)], to: s("Innsbruck Hbf", 47.2633, 11.4011, 60, 9) }] }) }); });
  await page.goto(BASE); await page.waitForSelector(".card.live");
  await page.waitForFunction(() => document.querySelector(".card.live")?.textContent.includes("+9'"), null, { timeout: 5000 }).catch(() => {});
  const txt = (await page.textContent(".card.live")).replace(/\s+/g, " ");
  ok(txt.includes("+9'"), "Verspätung fehlt: " + txt);
  ok((log.trLive || []).some((u) => u.includes("tripId=")), "Transitous nicht gefragt");
  ok(!(log.board || []).length && !(log.ojpHits || []).length, "Schweizer Fahrplan gefragt");
  await shot(page, "41-live-ausland");
  eq(log.errors, []); await ctx.close();
});

await test("Deutschland: Gleis und Gleiswechsel der Bahn auf der Tafel, Grund der Verspätung bei der laufenden Fahrt", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true, geo: false });
  const now = Math.floor(Date.now() / 6e4) * 6e4, iso = (m) => new Date(now + m * 6e4).toISOString(), K = [50.943, 6.9586], B = [50.7323, 7.0967];
  const TR = (r, body) => r.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  const row = (no, m, name, track) => ({ mode: "REGIONAL_RAIL", displayName: `${name} (${no})`, routeShortName: name, tripShortName: "0" + no, headsign: "Koblenz Hbf", agencyName: "DB Regio AG NRW", tripId: "t" + no, realTime: true,
    place: { name: "Köln Hbf", stopId: "de-DELFI_x", lat: K[0], lon: K[1], tz: "Europe/Berlin", scheduledDeparture: iso(m), departure: iso(m), ...(track ? { track } : {}) } });
  const s = (name, c, m, late) => ({ name, lat: c[0], lon: c[1], scheduledArrival: iso(m), arrival: iso(m + late), scheduledDeparture: iso(m), departure: iso(m + late) });
  await page.route("https://api.transitous.org/**", (r) => { const p = new URL(r.request().url()).pathname;
    return TR(r, p.endsWith("/geocode") || p.endsWith("/reverse-geocode") ? [{ type: "STOP", id: "de-DELFI_x", name: "Köln Hbf", lat: K[0], lon: K[1], country: "DE", tz: "Europe/Berlin" }]
      : p.endsWith("/stoptimes") ? { stopTimes: [row("10631", 6, "RE8"), row("25439", 9, "RB26"), row("4711", 12, "RE5", "3")] }
      : p.endsWith("/trip") ? { legs: [{ realTime: true, from: s("Köln Hbf", K, -20, 0), intermediateStops: [], to: s("Bonn Hbf", B, 15, 7) }] } : []); });
  log.gleise = [{ c: "RE", n: "10631", l: "8", b: { t: now + 6 * 6e4, p: "8" } }, { c: "RB", n: "25439", l: "26", b: { t: now + 9 * 6e4, p: "5", cp: "2" } }, { c: "RE", n: "26833", l: "1", a: { t: now + 15 * 6e4, p: "1", cp: "4", d: 7, w: "Defekt an einem Signal" } }];
  log.trips.unshift(mk({ id: 7, from_station: "Köln Hbf", to_station: "Bonn Hbf", train: "26833", category: "RE", operator: "National Express", traveled_on: today, dep: iso(-20), arr: iso(15), details: { tr: { trip: "t26833" }, rs: "tr" }, stops: [st("Köln Hbf", ...K, iso(-20)), st("Bonn Hbf", ...B, iso(15))] }));
  const text = async (q) => (await page.textContent(q)).replace(/\s+/g, " ");
  await page.goto(BASE); await page.waitForFunction(() => /Defekt an einem Signal/.test(document.querySelector(".card.live")?.textContent || ""), null, { timeout: 8000 }).catch(async () => { throw new Error("Grund fehlt: " + await text(".liveblock") + JSON.stringify(log.gleisHits)); });
  const live = await text(".card.live"); ok(live.includes("Gleisänderung: neu Gleis 4"), "Gleiswechsel fehlt: " + live); await shot(page, "gleise-feed");
  await page.goto(BASE + "#/live/7"); await page.waitForFunction(() => /Defekt an einem Signal/.test(document.querySelector("main")?.textContent || "") , null, { timeout: 8000 }); await shot(page, "gleise-live");
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q"); await page.fill("#q", "Köln Hbf"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForFunction(() => /8/.test(document.querySelector("[data-j='0'] .bd-pl")?.textContent || ""), null, { timeout: 8000 }).catch(async () => { throw new Error("Gleis fehlt: " + await page.locator("[data-j='0']").innerHTML() + JSON.stringify(log.gleisHits)); });
  await shot(page, "gleise-tafel"); const J = await page.locator("[data-j] .bd-pl").allTextContents(); eq(J.map((x) => x.replace(/\s+/g, " ").trim()), ["Gleis8", "Gleis2 5", "Gleis3"]); ok(J.length === 3, "Wechsel fehlt: " + J[1]);
  ok(log.gleisHits.every((h) => /p=\d+\.\d+%2C\d+\.\d+&at=/.test(h)), log.gleisHits.join()); ok(log.gleisHits.length <= 4, "zu viele Anfragen: " + log.gleisHits.length);
  eq(log.errors, []); await ctx.close();
});

await test("Live: verschwindet bei der Ankunft, Anschluss wird erst nach der Ankunft der vorherigen Fahrt live", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false });
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const A = [st("Rapperswil", 47.2266, 8.8184, iso(-20)), st("Zürich HB", 47.3779, 8.5403, iso(4))], B = [st("Zürich HB", 47.3779, 8.5403, iso(9)), st("Bern", 46.949, 7.4391, iso(65))];
  const old = [st("Uster", 47.3471, 8.7180, iso(-30)), st("Rapperswil", 47.2266, 8.8184, iso(-2))];
  log.trips.unshift(mk({ id: 31, traveled_on: today, dep: iso(-30), arr: iso(-2), stops: old, route: old.map((s) => s.c), details: { rt: { d: 0 } } }), // vor 2 Min. angekommen
    mk({ id: 32, traveled_on: today, dep: iso(-20), arr: iso(4), stops: A, route: A.map((s) => s.c) }), // läuft noch
    mk({ id: 33, traveled_on: today, dep: iso(9), arr: iso(65), stops: B, route: B.map((s) => s.c) })); // Anschluss, in 9 Min.
  await page.goto(BASE); await page.waitForSelector(".card.live");
  const all = (await page.locator(".card.live").allTextContents()).map((x) => x.replace(/\s+/g, " "));
  ok(all.length && all.every((x) => x.includes("Rapperswil → Zürich HB")), "nur eine laufende Fahrt: " + all.join(" || "));
  const txt = (await page.textContent(".card.live")).replace(/\s+/g, " ");
  ok(txt.includes("Rapperswil → Zürich HB") && !txt.includes("Uster") && !txt.includes("Bern"), "nur die laufende Fahrt: " + txt);
  ok(!(await page.textContent(".liveblock")).includes("Zürich HB → Bern"), "Anschluss noch nicht live");
  eq(log.errors, []); await ctx.close();
});

await test("Angekommen: Feed führt zum Abschluss mit Zahlen, neuem Fahrzeug und «Gefällt mir» für Mitfahrende", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false });
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString(), L = [st("Uster", 47.3471, 8.7180, iso(-45)), st("Rapperswil", 47.2266, 8.8184, iso(-8))];
  const t = { traveled_on: today, dep: iso(-45), arr: iso(-8), stops: L, route: L.map((s) => s.c), from_station: "Uster", to_station: "Rapperswil", km: 27, points: 7, details: { rt: { d: 0 } }, vehicle_numbers: ["511 020"] };
  log.trips.unshift(mk({ id: 71, ...t }), mk({ id: 72, ...t, user_id: FRIEND, rider: "Mia" }), mk({ id: 73, traveled_on: today, user_id: "33333333-3333-3333-3333-333333333333", rider: "Tom", train: "S 9", dep: iso(-7), arr: iso(23) }));
  await page.goto(BASE); await page.waitForSelector(".f-da"); ok((await page.textContent(".f-da")).includes("Angekommen in Rapperswil"), "Zeile im Feed"); await shot(page, "46-angekommen-feed");
  await page.click(".li.uw [data-like='73']"); await page.waitForSelector(".li.uw [data-like='73'].on"); eq(await page.evaluate(() => location.hash.replace("#/", "")), "", "Herz öffnet die Fahrt nicht");
  await page.click(".f-da"); await page.waitForSelector(".lv-fertig"); const x = (await page.textContent(".lv-fertig")).replace(/\s+/g, " ");
  ok(x.includes("27km") && x.includes("37 Min.unterwegs") && x.includes("7Punkte"), "Zahlen: " + x); ok(/Neues Fahrzeug|Neu im Album/.test(x), "neues Fahrzeug: " + x); ok(x.includes("Mit Mia gefahren"), "Mitfahrende: " + x);
  await page.click(".lv-fertig [data-like='72']"); await page.waitForSelector(".lv-fertig [data-like='72'].on"); await shot(page, "46-angekommen");
  eq(log.errors, []); await ctx.close();
});

await test("Auto-Checkout: in Uster geblieben, Fahrt mit einem Tipp angepasst; «Nein» fragt nicht mehr", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const stops = [st("Rapperswil", 47.2266, 8.8184, iso(-25)), st("Uster", 47.3471, 8.7180, iso(-7)), st("Zürich HB", 47.3779, 8.5403, iso(15))];
  log.trips.unshift(mk({ id: 41, traveled_on: today, dep: iso(-25), arr: iso(15), stops, route: stops.map((s) => s.c) }));
  await ctx.setGeolocation({ latitude: 47.3472, longitude: 8.7181 }); // in Uster, der Zug ist seit 7 Min. weg
  await page.goto(BASE); await page.waitForSelector(".card.live");
  await page.waitForTimeout(800); await ctx.setGeolocation({ latitude: 47.3470, longitude: 8.7179 });
  await page.waitForSelector(".ex-card", { timeout: 8000 });
  ok((await page.textContent(".ex-card")).includes("Ausgestiegen in Uster?"), "Frage fehlt");
  await page.waitForTimeout(200); await shot(page, "66-auto-checkout");
  await page.click(".ex-card [data-exitok]");
  await page.waitForFunction(() => !document.querySelector(".ex-card"), null, { timeout: 5000 });
  const [, row] = log.posts.find((q) => q[0] === "trips-patch") || [, null];
  ok(row, "nicht gespeichert"); eq(row.to_station, "Uster"); eq(row.stops.length, 2); eq(row.arr, iso(-7)); eq(row.route, null); eq(row.details.exit.from, "Zürich HB");
  eq(log.errors, []); await ctx.close();
  // «Nein, stimmt so»: Karte weg, auch nach dem Neuladen
  const s2 = await setup(browser);
  s2.log.trips.unshift(mk({ id: 41, traveled_on: today, dep: iso(-25), arr: iso(15), stops, route: stops.map((s) => s.c) }));
  await s2.ctx.setGeolocation({ latitude: 47.3472, longitude: 8.7181 });
  await s2.page.goto(BASE); await s2.page.waitForSelector(".card.live");
  await s2.page.waitForTimeout(800); await s2.ctx.setGeolocation({ latitude: 47.3470, longitude: 8.7179 });
  await s2.page.waitForSelector(".ex-card [data-exitno]", { timeout: 8000 }); await s2.page.click(".ex-card [data-exitno]");
  await s2.page.waitForFunction(() => !document.querySelector(".ex-card"), null, { timeout: 5000 });
  await s2.page.reload(); await s2.page.waitForSelector(".card.live"); await s2.page.waitForTimeout(2500);
  eq(await s2.page.locator(".ex-card").count(), 0, "nach «Nein» nicht mehr fragen");
  ok(!s2.log.posts.some((q) => q[0] === "trips-patch"), "nichts geändert");
  eq(s2.log.errors, []); await s2.ctx.close();
});

await test("Neuladen holt nur Geändertes: neue Fahrt kommt dazu, gelöschte fällt weg, Offline-Speicher kompakt", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false });
  const old = new Date(Date.now() - 36e5).toISOString();
  log.trips.forEach((t) => (t.updated_at = old));
  await page.goto(BASE); await page.waitForSelector(".trip");
  await waitCache(page, (c) => c.syncAt);
  ok(log.tripGets.includes("all"), "erst alles: " + log.tripGets);
  const gone = log.trips.find((t) => t.from_station === "Bern"); log.trips = log.trips.filter((t) => t !== gone);
  log.trips.unshift(mk({ id: 77, from_station: "Glarus", to_station: "Ziegelbrücke", route: [[47.0402, 9.0679], [47.08, 9.07], [47.1366, 9.0623]], details: { rv: 99, rs: "tr" }, traveled_on: today, dep: new Date().toISOString(), arr: new Date(Date.now() + 9e5).toISOString() }));
  log.tripGets = [];
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForFunction(() => document.body.textContent.includes("Glarus"), null, { timeout: 8000 });
  eq(log.tripGets.sort(), ["changed", "ids"], "nur Geändertes und die IDs");
  ok(!(await page.locator(`.trip a[href='#/fahrt/${gone.id}']`).count()), "gelöschte Fahrt ist weg");
  const cache = JSON.stringify(await waitCache(page, (c) => c.trips.some((t) => t.id === 77)));
  ok(cache.includes('"routeP"') && !/"route":\[\[/.test(cache), "Linien kompakt gespeichert");
  // Neustart mit Offline-Speicher: gleich nur Geändertes
  log.tripGets = []; await page.reload(); await page.waitForFunction(() => document.body.textContent.includes("Glarus"));
  await page.waitForTimeout(800);
  ok(!log.tripGets.includes("all"), "nach dem Neustart nicht alles: " + log.tripGets);
  eq(log.errors, []); await ctx.close();
});

await test("Feed: Reihenfolge nach Fahrzeit, nachgetragene Fahrt am richtigen Tag", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false });
  const d = (n) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10), at = (n, h) => `${d(n)}T${h}:00:00Z`;
  log.trips.unshift(mk({ id: 93, from_station: "Chur", to_station: "Landquart", traveled_on: d(9), dep: at(9, "08"), arr: at(9, "09") }), // eben nachgetragen, aber vor 9 Tagen
    mk({ id: 92, from_station: "Uster", to_station: "Wetzikon", traveled_on: d(1), dep: at(1, "07"), arr: at(1, "08") }),
    mk({ id: 91, from_station: "Bern", to_station: "Thun", traveled_on: d(1), dep: at(1, "16"), arr: at(1, "17") }));
  await page.goto(BASE); await page.waitForSelector(".trip");
  const order = await page.locator(".trip").evaluateAll((L) => L.map((e) => e.textContent.replace(/\s+/g, " ")).map((x) => ["Bern", "Uster", "Chur"].find((n) => new RegExp(`${n}\\s*[\\d:]*\\s*${{ Bern: "Thun", Uster: "Wetzikon", Chur: "Landquart" }[n]}`).test(x))).filter(Boolean));
  eq([...new Set(order)], ["Bern", "Uster", "Chur"]); // erste Fundstelle je Ort (andere Fahrten im Beispiel können auch ab Bern sein)
  eq(log.errors, []); await ctx.close();
});

await test("Umzug von Träwelling: öffentliche Fahrten holen, Vorschau, übernehmen", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false });
  const F = FX("trwl-statuses.json"), json = (r, b, status = 200) => r.fulfill({ status, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify(b) });
  await page.route("https://traewelling.de/**", (r) => {
    const u = new URL(r.request().url());
    if (u.pathname.startsWith("/api/v1/polyline/")) return json(r, { data: u.pathname.includes("9001") ? F.polyline : { type: "FeatureCollection", features: [] } });
    if (u.pathname === "/api/v1/user/testperson/statuses") return json(r, F.pages[+u.searchParams.get("page") - 1]);
    return json(r, { message: "not found" }, 404);
  });
  log.trips.push(mk({ id: 60, from_station: "Sargans", to_station: "Landquart", train: "5", category: "IC", traveled_on: "2026-11-14", dep: "2026-11-14T08:10:00+00:00", arr: "2026-11-14T09:05:00+00:00" }), // gleiche Zeit wie die importierte RE 36
    mk({ id: 61, from_station: "Bern", to_station: "Thun", train: "8", category: "IC", traveled_on: "2025-01-02", dep: "2025-01-02T10:00:00Z", arr: "2025-01-02T11:00:00Z" }), mk({ id: 62, from_station: "Olten", to_station: "Bern", train: "6", category: "IC", traveled_on: "2025-01-02", dep: "2025-01-02T10:10:00Z", arr: "2025-01-02T11:00:00Z" })); // schon vorher falsch: gehört nicht zum Import
  await page.goto(BASE + "#/einstellungen/daten"); await page.click(".mv-cta"); await page.waitForSelector("#mv-form");
  await page.fill("#mv-user", "@niemand"); await page.click("#mv-form button");
  await page.waitForSelector("[role=alert]"); ok((await page.textContent("[role=alert]")).includes("gibt es bei Träwelling nicht"), "unbekannter Name");
  await page.fill("#mv-user", "https://traewelling.de/@testperson"); await page.click("#mv-form button");
  await page.waitForSelector("[data-mvgo]");
  const pv = (await page.textContent(".set")).replace(/\s+/g, " ");
  ok(pv.includes("3 Fahrten gefunden") && pv.includes("Ziegelbrücke → Chur") && pv.includes("1 Flüge oder unvollständige übersprungen"), "Vorschau: " + pv.slice(0, 300));
  await page.click("[data-mvgo]"); await page.waitForSelector("text=Willkommen in Komposition");
  const sent = log.posts.filter((p) => p[0] === "trips-many").flatMap((p) => p[1]);
  eq(sent.length, 3);
  const re = sent.find((t) => t.details.trwl === 9001);
  eq([re.category, re.details.line, re.delay_min, re.vehicle_numbers[0], re.is_private, re.rider], ["RE", "36", 7, "511 107", false, "Dilan"]);
  eq(sent.find((t) => t.details.trwl === 9002).is_private, true, "nur Follower bleibt privat");
  // Überschneidung: Hinweis mit Links; nach der Korrektur ist er beim Zurückkommen weg
  const cl = (await page.textContent(".mv-clash")).replace(/\s+/g, " "); ok(cl.includes("2 Fahrten überschneiden sich") && cl.includes("RE 36") && cl.includes("Sargans → Landquart") && !cl.includes("Olten"), cl); await shot(page, "52-import-ueberschneidung");
  await page.click(".mv-clash a[href='#/fahrt/60']"); await page.waitForSelector("[data-edit]"); await page.goBack(); await page.waitForSelector(".mv-clash");
  await page.click(".mv-clash a[href='#/fahrt/60']"); await page.waitForSelector("[data-edit]"); await page.click("[data-edit]"); await page.waitForSelector(".sheet [name=date]");
  await page.fill(".sheet [name=date]", "2025-03-03");
  log.trips = log.trips.map((x) => (x.id === 60 ? { ...x, traveled_on: "2025-03-03", dep: "2025-03-03T08:10:00Z", arr: "2025-03-03T09:05:00Z", updated_at: new Date(Date.now() + 5000).toISOString() } : x)); // die Testdatenbank übernimmt Änderungen nicht selbst
  await page.click(".sheet form .btn:not([type=button])"); await page.waitForFunction(() => !document.querySelector(".sheet"));
  // erst weiter, wenn die Umzugsseite wirklich da ist und die berichtigte Fahrt kennt (vorher ist noch die Fahrt-Seite zu sehen, auch ohne Hinweis)
  await page.goBack(); await page.waitForFunction(() => location.hash === "#/umzug" && !document.querySelector(".mv-clash") && (document.querySelector("#mv-form") || /Willkommen in Komposition/.test(document.querySelector("main")?.textContent || "")));
  await page.evaluate(() => { location.hash = "#/ich"; }); await page.waitForSelector(".p-head");
  // nochmals: alles schon da
  await page.evaluate(() => { location.hash = "#/umzug"; });
  await page.fill("#mv-user", "testperson"); await page.click("#mv-form button");
  await page.waitForSelector("text=Nichts Neues");
  eq(log.errors, []); await ctx.close();
});

await test("Umzug von Viaduct: CSV wählen, Bahnhöfe suchen, Vorschau, übernehmen, zweites Mal nichts Neues", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false });
  const file = path.join(ROOT, "tests/fixtures/viaduct-trips.csv");
  await page.goto(BASE + "#/einstellungen/daten"); await page.click(".mv-cta"); await page.click("[data-mvsrc='via']");
  await page.waitForSelector("#mv-file", { state: "attached" });
  ok((await page.textContent(".seg [aria-selected=true]")).includes("Viaduct"), "Viaduct-Reiter aktiv");
  await page.setInputFiles("#mv-file", file);
  await page.waitForSelector("[data-mvgo]", { timeout: 20000 });
  const pv = (await page.textContent(".set")).replace(/\s+/g, " ");
  ok(pv.includes("4 Fahrten gefunden") && pv.includes("1 Tram") && pv.includes("1 Schiff") && pv.includes("2 Zug") && pv.includes("1 abgesagte"), "Vorschau: " + pv.slice(0, 400));
  await page.check("#mv-pub");
  await page.click("[data-mvgo]"); await page.waitForSelector("text=Willkommen in Komposition");
  ok((await page.textContent(".set")).includes("von Viaduct übernommen")); ok((await page.textContent(".set")).includes("Strecken rechnet die App"), "Hinweis zu den Strecken fehlt");
  const sent = log.posts.filter((p) => p[0] === "trips-many").flatMap((p) => p[1]);
  eq(sent.length, 4); ok(sent.every((t) => t.is_private === false && t.details.viaduct), "öffentlich, mit Viaduct-ID");
  eq(sent.find((t) => t.details.viaduct === "900002").category, "T");
  await page.click("a[href='#/ich']"); await page.waitForSelector(".p-head");
  await page.evaluate(() => { location.hash = "#/umzug/viaduct"; }); await page.waitForSelector("#mv-file", { state: "attached" });
  await page.setInputFiles("#mv-file", file); await page.waitForSelector("text=Nichts Neues", { timeout: 20000 });
  // falsche Datei
  await page.click("[data-mvagain]"); await page.setInputFiles("#mv-file", { name: "x.csv", mimeType: "text/csv", buffer: Buffer.from("Datum;Von;Nach\n2026-01-01;A;B") });
  await page.waitForSelector("[role=alert]"); ok((await page.textContent("[role=alert]")).includes("keine Viaduct-Datei"));
  eq(log.errors, []); await ctx.close();
});

await test("Umzug von Viaduct: Fahrzeugnummern kommen mit, auch bei schon vorhandenen Fahrten", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }), Z = fs.readFileSync(path.join(ROOT, "tests/fixtures/viaduct-trips.csv"), "utf8").split(/\r?\n/), at = Z[0].replace(/^\ufeff/, "").split(",").indexOf("vehicle_numbers") - Z[0].split(",").length;
  const row = (z, nr) => { const c = z.split(","); c[c.length + at] = nr; return c.join(","); }, file = (...L) => ({ name: "v.csv", mimeType: "text/csv", buffer: Buffer.from([Z[0], ...L].join("\n")) });
  const own = (id, x = {}) => mk({ id, category: "S", train: "18766", operator: "SBB", from_station: "Rapperswil SG", to_station: "Zürich HB", traveled_on: "2026-07-04", dep: "2026-07-04T05:10:00Z", arr: "2026-07-04T05:41:00Z", vehicle_type: "DTZ", vehicle_numbers: [], details: {}, ...x });
  log.trips = [own(601)];
  const go = async (f, s) => { await page.goto(BASE + "#/umzug/viaduct"); await page.waitForSelector("#mv-file", { state: "attached" }); await page.setInputFiles("#mv-file", f); await page.waitForSelector(s, { timeout: 20000 }); return (await page.textContent(".set")).replace(/\s+/g, " "); };
  const t = await go(file(row(Z[1], "RABe 514 012")), "[data-mvgo]"); ok(t.includes("Fahrzeugnummern für 1 Fahrt") && t.includes("514 012") && !t.includes("sichtbar"), t); await shot(page, "viaduct-nummern");
  await page.click("[data-mvgo]"); await page.waitForSelector("text=Ergänzt"); ok((await page.textContent(".set")).includes("Bei 1 Fahrt Angaben von Viaduct ergänzt."));
  const P = log.posts.filter((p) => p[0] === "trips-patch").map((p) => p[1]).filter((p) => p.vehicle_numbers); eq(P, [{ vehicle_numbers: ["514 012"], details: { viaduct: "900001", class: "2. Klasse" } }]); ok(!log.posts.some((p) => p[0] === "trips-many"), "keine doppelte Fahrt");
  eq(log.errors, []); await ctx.close();
  // Eingetragene Nummer bleibt, neue Fahrt bringt ihre mit
  const b = await setup(browser, { geo: false }); b.log.trips = [own(602, { vehicle_numbers: ["514 099"], details: { viaduct: "900001" } })];
  await b.page.goto(BASE + "#/umzug/viaduct"); await b.page.waitForSelector("#mv-file", { state: "attached" }); await b.page.setInputFiles("#mv-file", file(row(Z[1], "514 012"), row(Z[4], "801 101"))); await b.page.waitForSelector("[data-mvgo]", { timeout: 20000 });
  await b.page.click("[data-mvgo]"); await b.page.waitForSelector("text=Willkommen in Komposition"); const M = b.log.posts.filter((p) => p[0] === "trips-many").flatMap((p) => p[1]); eq(M.length, 1); eq(M[0].vehicle_numbers, ["801 101"]);
  ok(!b.log.posts.some((p) => p[0] === "trips-patch" && p[1].vehicle_numbers), "eingetragene Nummer bleibt"); eq(b.log.errors, []); await b.ctx.close();
});
await test("Neue Fahrten für Viaduct: nur nach einem Umzug sichtbar, Datei, danach nichts mehr offen", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/einstellungen/daten"); await page.waitForSelector("[data-export]"); await page.waitForTimeout(500); ok(!(await page.isVisible("#viacard")), "ohne Viaduct keine Karte");
  let meta = {}; const puts = [];
  await page.route("**/auth/v1/user*", async (r) => { if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS }); if (r.request().method() === "PUT") { const d = JSON.parse(r.request().postData()); puts.push(d); meta = { ...meta, ...d.data }; } return r.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ ...SESSION.user, user_metadata: meta }) }); });
  const at = (h) => new Date(Date.now() - h * 36e5).toISOString(), day = (h) => at(h).slice(0, 10);
  log.trips.length = 0; log.trips.push(
    mk({ id: 503, category: "B", train: "880", from_station: "Rapperswil SG", to_station: "Jona", traveled_on: day(5), dep: at(5), arr: at(4.8), stops: [] }),
    mk({ id: 502, category: "S", train: "5", from_station: "Rapperswil SG", to_station: "Zürich HB", traveled_on: day(8), dep: at(8), arr: at(7), note: "Mit Mia, spät" }),
    mk({ id: 501, category: "IC", train: "5", from_station: "Zürich HB", to_station: "Olten", traveled_on: day(80), dep: at(80), arr: at(79), details: { viaduct: "1" } }),
    mk({ id: 500, category: "IC", train: "5", from_station: "Olten", to_station: "Biel", traveled_on: day(100), dep: at(100), arr: at(99) }));
  await page.reload(); await page.waitForSelector("[data-via='new']", { timeout: 8000 });
  ok((await page.textContent("#viacard")).includes("1 Fahrt bereit, auch private. Busse und Gondeln"), "Text: " + await page.textContent("#viacard")); await shot(page, "viaduct-datei-1");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-via='new']")]); ok(/^komposition-viaduct-\d{4}-\d\d-\d\d\.csv$/.test(dl.suggestedFilename()));
  const csv = fs.readFileSync(await dl.path(), "utf8").trim().split("\r\n"); eq(csv.length, 2); ok(csv[0].startsWith("departure_date,departure_time,") && csv[1].includes(",Rapperswil SG,Zürich HB,") && csv[1].includes('"Mit Mia, spät'), csv[1]);
  eq([puts[0].data.viaduct.upto, puts[0].data.viaduct.ids], [503, [502]]);
  eq(await page.getAttribute("#viacard a", "href"), "https://viaduct.world/importer/csv"); await zeige(page.locator("#viacard")); await shot(page, "viaduct-datei-2");
  await page.reload(); await page.waitForSelector("[data-via='again']"); ok((await page.textContent("#viacard")).includes("Alles schon in einer Datei.") && !(await page.$("[data-via='new']")));
  const [d2] = await Promise.all([page.waitForEvent("download"), page.click("[data-via='again']")]); eq(fs.readFileSync(await d2.path(), "utf8").trim().split("\r\n"), csv);
  eq(log.errors, []); await ctx.close();
});

await test("Jahresrückblick: Karte bei «Ich», durchblättern, als Bild speichern; nichts davon im Feed", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false });
  await page.clock.setFixedTime(new Date("2026-12-21T10:00:00Z"));
  log.trips.unshift(mk({ id: 81, from_station: "Zürich HB", to_station: "Genève", km: 277, traveled_on: "2026-07-04", dep: "2026-07-04T06:02:00Z", arr: "2026-07-04T08:50:00Z", vehicle_numbers: ["502 015"] }),
    mk({ id: 82, from_station: "Zürich HB", to_station: "Genève", km: 277, traveled_on: "2026-07-05", dep: "2026-07-05T16:02:00Z", arr: "2026-07-05T18:50:00Z", vehicle_numbers: ["502 015"] }));
  await page.goto(BASE); await page.waitForSelector(".trip"); eq(await page.locator("a[href^='#/rueckblick']").count(), 0, "kein Hinweis im Feed");
  await page.goto(BASE + "#/ich"); await page.click(".rv-cta"); await page.waitForSelector(".rv-s");
  eq(await page.evaluate(() => location.hash), "#/rueckblick/2026");
  const all = (await page.textContent(".rv-track")).replace(/\s+/g, " ");
  ok(all.includes("Zürich HB → Genève") && all.includes("Lieblingsstrecke") && all.includes("502 015"), "Lieblingsstrecke und Fahrzeug: " + all.slice(0, 300));
  ok(all.includes("Früheste Abfahrt"), "früheste Abfahrt: " + all.slice(all.indexOf("Rhythmus"), all.indexOf("Rhythmus") + 200));
  await shot(page, "rueckblick-1");
  const n = await page.locator(".rv-s").count(); ok(n >= 6, "mindestens 6 Karten: " + n);
  await page.click("[data-rvgo='1']"); await page.waitForFunction(() => document.querySelectorAll(".rv-dots i")[1]?.classList.contains("on"));
  await page.evaluate(() => { const t = document.querySelector(".rv-track"); t.scrollLeft = t.scrollWidth; });
  await page.evaluate(() => { navigator.canShare = undefined; });
  eq(await page.evaluate(() => { const [a, b] = [...document.querySelectorAll(".rv-acts .btn")].map((x) => x.getBoundingClientRect()); return [a.top - b.top, a.height - b.height]; }), [0, 0], "Knöpfe gleich hoch");
  eq(await page.evaluate(() => getComputedStyle(document.querySelector("[data-rvshare]")).backgroundColor), "rgb(255, 255, 255)", "«Als Bild teilen» hebt sich von der dunklen Karte ab");
  await page.waitForTimeout(400); await shot(page, "rueckblick-ende");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-rvshare]")]);
  eq(dl.suggestedFilename(), "komposition-2026.png");
  if (SHOTS) await dl.saveAs(path.join(SHOTS, "rueckblick-bild.png"));
  await page.click("[data-rvback]"); await page.waitForSelector(".rv-cta");
  ok((await page.textContent(".rv-cta")).includes("Dein Jahr 2026"), "Karte im Profil");
  eq(log.errors, []); await ctx.close();
});

await test("Karte mit vielen Fahrten: alle Strecken da, ohne Änderung nicht neu gezeichnet, neue Fahrt erscheint", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); log.trips.length = 0;
  for (let i = 0; i < 500; i++) log.trips.push(mk({ id: 5000 + i, route: [[47 + i / 1000, 8], [47.2 + i / 1000, 8.4], [47.4, 8.6]], details: { rs: "tr", rv: 9 } }));
  const n = () => page.locator("#map .leaflet-overlay-pane path").count(), emit = () => page.evaluate(async () => (await import(new URL("js/store.js", document.baseURI).href)).emit());
  await page.goto(BASE + "#/karte"); await page.waitForFunction(() => document.querySelectorAll("#map .leaflet-overlay-pane path").length > 500, null, { timeout: 8000 });
  await page.waitForTimeout(400); const all = await n(); eq(all, 502, "500 Strecken, 2 Bahnhöfe"); await page.evaluate(() => { document.querySelector("#map .leaflet-overlay-pane path").dataset.alt = "1"; });
  await page.evaluate(async () => { const u = (f) => import(new URL(f, document.baseURI).href), { S } = await u("js/store.js"), { packTrips } = await u("js/lib/sync.js"); S.trips = S.trips.map((t) => ({ ...t, route: t.route?.map((c) => [...c]) })); await emit0(); packTrips(S.trips); async function emit0() { (await u("js/store.js")).emit(); await new Promise((r) => setTimeout(r, 300)); } }); // Verpacken für den Offline-Speicher ändert keine Linie
  await emit(); await page.waitForTimeout(300);
  eq([await page.locator("#map path[data-alt]").count(), await n()], [1, all], "nichts geändert: Linien bleiben stehen");
  await page.evaluate(async () => { const { S } = await import(new URL("js/store.js", document.baseURI).href); S.trips = [{ ...S.trips[0], id: 9999 }, ...S.trips]; }); await emit(); await page.waitForFunction((k) => document.querySelectorAll("#map .leaflet-overlay-pane path").length === k, all + 1, { timeout: 5000 });
  await page.click("[data-s='zuege']"); await page.waitForTimeout(200); await page.click("[data-s='meine']"); await page.waitForFunction((k) => document.querySelectorAll("#map .leaflet-overlay-pane path").length === k, all + 1, { timeout: 5000 });
  eq(log.errors, []); await ctx.close();
});

await test("Live: Feed zeigt nächsten Halt und Mitfahrende, Live-Seite wie im Zug", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const stops = [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Stäfa", 47.2396, 8.7232, iso(-2)), st("Meilen", 47.2696, 8.6436, iso(6)), st("Zürich HB", 47.3779, 8.5403, iso(20))];
  log.trips.unshift(mk({ id: 21, traveled_on: today, dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c), details: { line: "7" } }),
    mk({ id: 22, user_id: FRIEND, rider: "Mia", traveled_on: today, dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c), delay_min: 3 }),
    mk({ id: 23, user_id: "33333333-3333-3333-3333-333333333333", rider: "Tom", train: "S 7", traveled_on: today, dep: iso(-7), arr: iso(23), stops, route: stops.map((s) => s.c), delay_min: 3 }),
    mk({ id: 24, user_id: "44444444-4444-4444-4444-444444444444", rider: "Lea", train: "S 7", traveled_on: today, dep: iso(-7), arr: iso(23), stops, route: stops.map((s) => s.c), delay_min: 3 }));
  await ctx.setGeolocation({ latitude: 47.2548, longitude: 8.6840 }); // GPS zwischen Stäfa und Meilen
  await page.goto(BASE); await page.waitForSelector(".card.live");
  await page.waitForFunction(() => document.querySelector(".card.live")?.textContent.includes("GPS"), null, { timeout: 8000 }).catch(() => {});
  const card = (await page.textContent(".card.live")).replace(/\s+/g, " ");
  ok(card.includes("Nächster Halt Meilen") && card.includes("GPS"), "nächster Halt: " + card);
  ok(card.includes("du und Mia im selben Zug"), "Mia steht in der eigenen Live-Karte: " + card);
  eq(await page.locator(".m-only .li.uw").count(), 1, "Tom und Lea im selben Zug: eine Zeile");
  const uw = (await page.textContent(".li.uw")).replace(/\s+/g, " ");
  ok((uw.includes("Tom · Lea") || uw.includes("Lea · Tom")) && uw.includes("Stäfa") && uw.includes("+3'"), "Gerade unterwegs (3 Min. später, also noch vor Stäfa): " + uw);
  ok(!uw.includes("Mia"), "Mia nicht doppelt");
  eq(await page.locator(".trip").filter({ hasText: "Rapperswil" }).filter({ has: page.locator("a[href='#/fahrt/22']") }).count(), 1, "Mia steht mit in meiner Fahrtkarte");
  ok(await page.$(".li.uw .prog.sm i"), "Fortschritt fehlt bei anderen");
  eq((await page.textContent(".card.live .ln")).trim(), "S7", "Linie der eigenen Fahrt (Zugnummer 18566, Linie in details.line)");
  eq((await page.textContent(".li.uw .ln")).trim(), "S7", "Linie nicht doppelt («SS 7»)");
  await page.waitForTimeout(300); await shot(page, "44-feed-live");
  await page.click(".card.live"); await page.waitForFunction(() => location.hash === "#/live/21");
  await page.waitForSelector(".lv-name");
  eq((await page.textContent(".lv-name")).trim(), "Meilen");
  eq((await page.textContent("#lvtop .ln")).trim(), "S7", "Linie im Live-Kopf");
  eq(await page.locator(".lv-s").count(), 4); eq(await page.locator(".lv-s.done").count(), 2);
  ok(/^\d\d:\d\d$/.test((await page.textContent("#lvclock")).trim()), "Uhr nur HH:MM");
  const c1 = await page.textContent("[data-dyn=in]"); await page.waitForFunction((a) => document.querySelector("[data-dyn=in]")?.textContent !== a, c1, { timeout: 4000 }).catch(() => { throw new Error("Countdown läuft nicht"); }); // ein GPS-Punkt kann die Ankunft um 1–2 s verschieben
  const top = (await page.textContent("#lvtop")).replace(/\s+/g, " ");
  ok(/Ziel Zürich HB \d\d:\d\d pünktlich · noch \d+ Min\./.test(top), "Ziel-Zeile im Display: " + top);
  ok(!top.includes("vor ") && !top.includes("veraltet"), "Datenalter nur bei alten Daten: " + top);
  eq(await page.locator("#lvmid .card", { hasText: "Ankunft Zürich HB" }).count(), 0, "Karte «Ankunft / Noch» fällt weg");
  ok(await page.isVisible("#lvtop a[href='#/fahrt/21']"), "Fahrt-Details im Display");
  ok((await page.textContent("#lvtop")).includes("mit Mia"), "Mitfahrende im Display");
  await page.click("[data-tab='map']"); await page.waitForSelector("#lvmap .livepin");
  await page.waitForTimeout(400); await shot(page, "45-live-seite");
  eq(log.errors, []); await ctx.close();
});

await test("Live flüssig: Sekunden-Countdown, GPS sofort mit Tempo, gleitender Zug, kein Neuaufbau, Echtzeit der anderen", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const stops = [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Stäfa", 47.2396, 8.7232, iso(-2)), st("Meilen", 47.2696, 8.6436, iso(6)), st("Zürich HB", 47.3779, 8.5403, iso(20))];
  log.trips.unshift(mk({ id: 21, traveled_on: today, dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c) }),
    mk({ id: 22, user_id: FRIEND, rider: "Mia", train: "S 7", traveled_on: today, dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c) }));
  log.live = [{ user_id: FRIEND, trip_id: 22, lat: 47.245, lon: 8.70, acc: 10, updated_at: new Date(now - 2e3).toISOString() }];
  await ctx.setGeolocation({ latitude: 47.2548, longitude: 8.6840 });
  await page.goto(BASE + "#/live/21"); await page.waitForSelector(".lv-name");
  await page.waitForFunction(() => document.querySelector("#lvtop")?.textContent.includes("Position aus GPS"), null, { timeout: 8000 });
  const cd1 = await page.textContent("[data-dyn=in]");
  ok(/^in \d:\d\d$/.test(cd1), "Countdown sekundengenau: " + cd1);
  await page.waitForFunction((a) => document.querySelector("[data-dyn=in]")?.textContent !== a, cd1, { timeout: 4000 }).catch(() => { throw new Error("Countdown läuft nicht"); }); // ein GPS-Punkt kann die Ankunft um 1–2 s verschieben
  await page.click("[data-tab='map']"); await page.waitForSelector("#lvmap .personpin");
  const name = await page.$(".lv-name"), pin0 = await page.locator("#lvmap .personpin").boundingBox(), km0 = await page.textContent("[data-dyn=km]");
  // neuer GPS-Punkt ~45 m weiter Richtung Meilen: sofort sichtbar (nicht erst nach 5 s), Tempo aus zwei Punkten
  await page.waitForTimeout(1100); // wie ein echtes GPS: ein Punkt pro Sekunde; näher beieinander rechnet speedOf kein Tempo
  await ctx.setGeolocation({ latitude: 47.2550, longitude: 8.6835 });
  await page.waitForFunction((b) => { const r = document.querySelector("#lvmap .personpin")?.getBoundingClientRect(); return r && (Math.abs(r.x - b.x) > 1 || Math.abs(r.y - b.y) > 1); }, pin0, { timeout: 4000 });
  await page.waitForFunction(() => /km\/h/.test(document.querySelector("[data-dyn=fresh]")?.textContent || ""), null, { timeout: 4000 });
  await page.waitForFunction((k) => document.querySelector("[data-dyn=km]")?.textContent !== k, km0, { timeout: 3000 });
  ok(/\d+\.\d von \d+ km/.test(await page.textContent("[data-dyn=km]")), "km mit Kommastelle");
  await page.waitForTimeout(5200); // eine volle Runde (5 s): oberer Teil bleibt stehen, nur Zahlen ändern sich
  ok(await name.evaluate((e) => e.isConnected), "Live-Seite wurde ganz neu aufgebaut (flackert)");
  await shot(page, "46-live-fluessig");
  // Fahrt von Mia: neuer Standort per Echtzeit erscheint sofort
  await page.goto(BASE + "#/live/22"); await page.waitForSelector("[data-tab='map']"); await page.click("[data-tab='map']"); await page.waitForSelector("#lvmap .personpin", { timeout: 8000 });
  for (let i = 0; i < 40 && !log.rt.length; i++) await page.waitForTimeout(100);
  const b0 = await page.locator("#lvmap .personpin").boundingBox();
  log.rtPush({ user_id: FRIEND, trip_id: 22, lat: 47.2465, lon: 8.697, acc: 10, updated_at: new Date().toISOString() });
  await page.waitForFunction((b) => { const r = document.querySelector("#lvmap .personpin")?.getBoundingClientRect(); return r && (Math.abs(r.x - b.x) > 1 || Math.abs(r.y - b.y) > 1); }, b0, { timeout: 2500 });
  eq(log.errors, []); await ctx.close();
});

await test("Live Schweiz (OJP): Gleisänderung, Halt fällt aus, Meldung, Verspätung pro Halt", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const stops = [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Stäfa", 47.2396, 8.7232, iso(-2)), st("Meilen", 47.2696, 8.6436, iso(6)), st("Zürich HB", 47.3779, 8.5403, iso(20))];
  log.trips.unshift(mk({ id: 21, traveled_on: today, dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c), details: { ojp: { j: "ch:1:sjyid:100001:18566-001", d: today } } }));
  const c = (name, plan, late, quay, quayPlan, extra = {}) => ({ name, ref: "x", order: 0, arr: iso(plan), arrEst: iso(plan + late), dep: iso(plan), depEst: iso(plan + late), quay, quayPlan, notServiced: false, ...extra });
  log.ojpLive = { cancelled: false, deviation: false, calls: [c("Rapperswil", -10, 2, "2", "2"), c("Stäfa", -2, 4, "1", "1"), c("Meilen", 6, 4, "3", "2", { notServiced: true }), c("Zürich HB", 20, 5, "41/42", "33")],
    situations: [{ summary: "Bauarbeiten Zürich HB", detail: "Gleisänderungen möglich." }] };
  await ctx.setGeolocation({ latitude: 47.2548, longitude: 8.6840 });
  await page.goto(BASE); await page.waitForSelector(".card.live");
  await page.waitForFunction(() => document.querySelector(".card.live")?.textContent.includes("+5'") && document.querySelector(".card.live")?.textContent.includes("GPS"), null, { timeout: 8000 }).catch(() => {});
  const card = (await page.textContent(".card.live")).replace(/\s+/g, " ");
  ok(card.includes("+5'"), "Verspätung am Ziel fehlt: " + card);
  ok(card.includes("Nächster Halt fällt aus"), "Hinweis fehlt: " + card);
  ok((log.ojpLiveHits || []).includes("ch:1:sjyid:100001:18566-001"), "OJP live nicht gefragt");
  ok(!(log.board || []).length, "Abfahrtstafel trotz OJP gefragt");
  await page.click(".card.live"); await page.waitForSelector(".lv-name");
  await page.waitForSelector(".lv-alert");
  ok((await page.textContent("#lvmid .lv-hint")).includes("Bauarbeiten Zürich HB"), "Meldung fehlt");
  await page.click("#lvmid .lv-hint"); await page.waitForSelector(".lv-msg");
  ok((await page.textContent(".lv-msg")).includes("Gleisänderungen möglich."), "Meldung im Reiter");
  await page.click("[data-tab='stops']");
  const list = (await page.textContent("#lvrest")).replace(/\s+/g, " ");
  ok(list.includes("Meilen fällt aus") && list.includes("Gl. 41/42 33"), "Halte-Liste: " + list);
  await page.waitForTimeout(400); await shot(page, "46-live-ojp");
  // Bildschirm aus und wieder an: sofort neue Live-Daten auf Live-Seite und im Feed, nicht erst beim nächsten Takt
  const screen = (off) => page.evaluate((h) => { Object.defineProperty(document, "hidden", { value: h, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); }, off);
  const relight = async (late, sel) => {
    await screen(true); await page.waitForTimeout(6000); log.ojpLive.calls[3] = c("Zürich HB", 20, late, "44", "33"); const n = log.ojpLiveHits.length;
    await page.waitForTimeout(500); eq(log.ojpLiveHits.length, n, "fragt bei dunklem Bildschirm"); await screen(false);
    const t = Date.now(); await page.waitForFunction(([s, x]) => document.querySelector(s)?.textContent.includes(x), [sel, `+${late}'`], { timeout: 1500 }).catch(() => { throw new Error("nicht sofort aktuell: " + sel); }); ok(Date.now() - t < 1500);
  };
  await relight(9, "#lvtop"); await page.goto(BASE + "#/"); await page.waitForSelector(".card.live"); await relight(12, ".card.live");
  eq(log.errors, []); await ctx.close();
});

await test("Live: im Bus die Züge am Bahnhof nebenan (Fussweg), Tippen checkt ein", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString(), isoS = (m) => iso(m).slice(0, 17) + "00+00:00";
  const stops = [st("Rüti ZH, Jonamarkt", 47.262, 8.856, iso(-4)), st("Rüti ZH, Bahnhof", 47.2602, 8.851, iso(6))];
  log.trips.unshift(mk({ id: 21, traveled_on: today, category: "B", train: "885", from_station: "Rüti ZH, Jonamarkt", to_station: "Rüti ZH, Bahnhof", dep: iso(-4), arr: iso(6), stops, route: stops.map((s) => s.c) }));
  const row = (name, num, to, m) => ({ name, category: "S", number: num, operator: "11", to, stop: { departure: isoS(m), platform: "1", delay: 0, prognosis: {} },
    passList: [{ station: { name: "Rüti ZH" }, arrival: null, departure: isoS(m), delay: 0, platform: "1" }, { station: { name: to }, arrival: isoS(m + 30), departure: null, delay: 0, platform: null }] });
  log.ojp = { stationboard: [row("S 15", "15", "Verpasst", 7), row("S 5", "5", "Zug", 12), row("S 26", "26", "Winterthur", 20)] };
  await page.goto(BASE + "#/live/21/conn"); await page.waitForSelector("[data-tab='conn'].on", { timeout: 8000 }); await page.goto(BASE + "#/live/21/stops"); await page.waitForSelector("[data-tab='stops'].on"); await page.evaluate(() => sessionStorage.clear()); await page.goto(BASE + "#/"); // Knöpfe der Mitteilung
  await page.goto(BASE + "#/live/21"); await page.waitForSelector("[data-tab='conn']", { timeout: 8000 }); await page.click("[data-tab='conn']");
  await page.waitForSelector(".lv-conn [data-cn]", { timeout: 8000 });
  const txt = (await page.textContent(".lv-conn")).replace(/\s+/g, " ");
  ok(txt.includes("Züge ab Rüti ZH, etwa 2 Min. zu Fuss") && !txt.includes("Verpasst") && txt.includes("Winterthur"), "Fussweg: " + txt);
  eq(await page.locator(".lv-conn .cn-ok").count(), 2); await page.waitForTimeout(300); await shot(page, "47b-live-bus-zu-zug");
  ok((await page.textContent("[data-cont='zug']")).includes("Weiter mit dem Zug ab Rüti ZH"));
  await page.click(".lv-conn .cn-ok:has-text('Zug')"); await page.waitForSelector("[data-x]", { timeout: 8000 });
  ok(decodeURIComponent(await page.evaluate(() => location.hash)).endsWith("/Rüti ZH"), "Check-in ab dem Bahnhof");
  await page.click("[data-x]:last-of-type"); await page.waitForSelector("[data-send]"); await page.click("[data-send]"); await page.waitForFunction(() => location.hash.startsWith("#/live/"));
  const [, r] = log.posts.find((q) => q[0] === "trips"); eq(r.previous_id, 21); eq(r.category, "S"); eq(r.to_station, "Zug");
  eq(log.errors, []); await ctx.close();
});

await test("Live: Anschlüsse am Ziel mit echter Ankunft, Tippen checkt ein (Umsteigen)", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString(), isoS = (m) => new Date(now + m * 6e4).toISOString().slice(0, 17) + "00+00:00";
  const stops = [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Meilen", 47.2696, 8.6436, iso(6)), st("Zürich HB", 47.3779, 8.5403, iso(20))];
  log.trips.unshift(mk({ id: 21, traveled_on: today, dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c), details: { ojp: { j: "ch:1:sjyid:1", d: today } } }));
  const c = (name, plan, late) => ({ name, ref: "x", order: 0, arr: iso(plan), arrEst: iso(plan + late), dep: iso(plan), depEst: iso(plan + late), quay: "1", quayPlan: "1", notServiced: false });
  log.ojpLive = { cancelled: false, calls: [c("Rapperswil", -10, 5), c("Meilen", 6, 5), c("Zürich HB", 20, 5)], situations: [] };
  const row = (name, cat, num, to, m, delay = 0) => ({ name, category: cat, number: num, operator: "11", to, stop: { departure: isoS(m), platform: "7", delay, prognosis: {} },
    passList: [{ station: { name: "Zürich HB" }, arrival: null, departure: isoS(m), delay, platform: "7" }, { station: { name: to }, arrival: isoS(m + 50), departure: null, delay: 0, platform: null }] });
  log.trips.push(mk({ id: 22, traveled_on: "2026-12-01", from_station: "Zürich HB", to_station: "Chur" }));
  log.ojp = { stationboard: [...[24, 24, 25, 25, 25, 26, 26].map((m, i) => row("IC " + (60 + i), "IC", String(60 + i), "Verpasst " + i, m)), row("S 7", "S", "7", "Winterthur", 25), row("IR 36", "IR", "36", "Basel SBB", 30, 1), row("IC 5", "IC", "5", "Lausanne", 35), ...Array.from({ length: 9 }, (_, i) => row("S " + (20 + i), "S", String(20 + i), "Ort " + i, 30)), row("IC 3", "IC", "3", "Chur", 31), Object.assign(row("S 99", "S", "99", "Nebenan", 28), { stop: { departure: isoS(28), platform: "1", delay: 0, prognosis: {} } }), row("S 98", "S", "98", "Zuweit", 28), ...[40, 42, 44, 46].map((m, i) => row("RE " + (80 + i), "RE", String(80 + i), "Später " + i, m))] };
  await page.goto(BASE + "#/live/21"); await page.waitForSelector("[data-tab='conn']", { timeout: 8000 });
  ok(!(await page.$(".lv-conn")) && await page.$(".lv-tabs .on[data-tab='stops']"), "unterwegs (Ankunft in über 15 Min.): Reiter Halte");
  await page.click("[data-tab='conn']");
  await page.waitForFunction(() => !document.querySelector(".lv-conn")?.textContent.includes("Wird geladen"), null, { timeout: 8000 });
  await page.waitForSelector(".lv-conn [data-cn]");
  const txt = (await page.textContent(".lv-conn")).replace(/\s+/g, " ");
  ok(txt.includes("dauert hier etwa 7 Min., am gleichen Perron 2") && /Nebenan\s*Gleis 1 · \d Min\. Zeit · gleicher Perron/.test(txt) && !txt.includes("Zuweit"), "nach Gleis: " + txt);
  ok(!txt.includes("Winterthur") && !txt.includes("Verpasst") && !/\bweg\b/.test(txt) && /Deine Strecken.*Chur.*Weitere/.test(txt) && txt.includes("knapp") && txt.includes("erreichbar"), "Anschlüsse: " + txt);
  eq(await page.locator(".lv-conn .cn-ok").count(), 3, "drei sichere sichtbar"); ok(txt.includes("Lausanne") && !txt.includes("Später 3")); await shot(page, "47-live-anschluesse"); await page.click("[data-cnall]"); eq(await page.locator(".lv-conn .cn-ok").count(), 6); ok(!(await page.$("[data-cnall]")));
  await page.waitForTimeout(300);
  await page.click(".lv-conn .cn-ok:has-text('Lausanne')");
  await page.waitForSelector("[data-x]", { timeout: 8000 });
  await page.click("[data-x]:last-of-type"); await page.waitForSelector("[data-send]"); await page.click("[data-send]");
  await page.waitForFunction(() => location.hash.startsWith("#/live/")); // Anschluss fährt in 35 Min.: gleich auf die Live-Seite
  const [, r] = log.posts.find((q) => q[0] === "trips"); eq(r.previous_id, 21); eq(r.category, "IC"); eq(r.to_station, "Lausanne");
  eq(log.errors, []); await ctx.close();
});

await test("Live: echte Reihung R1 Delémont wie Perron-Anzeige (A links, Rollstuhl 2. von links, Fahrtrichtung rechts)", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const stops = [st("Delémont", 47.3617, 7.3500, iso(5)), st("Porrentruy", 47.4153, 7.0764, iso(34))];
  log.trips.unshift(mk({ id: 21, category: "R", train: "1", from_station: "Delémont", to_station: "Porrentruy", traveled_on: today, dep: iso(5), arr: iso(34), stops, route: stops.map((s) => s.c), details: { fz: { evu: "SBBP", no: "5966", date: today } } }));
  log.fz = JSON.parse(fs.readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "../fixtures/fz-r1-delemont.json"), "utf8"));
  await page.goto(BASE + "#/live/21"); await page.waitForSelector(".lv-fz .pf-car", { timeout: 8000 }); // vor der Abfahrt: Reiter Wagen await page.click(".lv-fz [data-fzs='0']"); await page.waitForTimeout(300);
  eq((await page.locator(".pf-band span").allTextContents()).join(""), "ABC", "Sektoren");
  eq(await page.locator(".pf-car").evaluateAll((l) => l.map((e) => e.getAttribute("aria-label").includes("Rollstuhl"))), [false, true, false, false]);
  ok((await page.textContent(".fz-dir")).includes("Fahrtrichtung ››"), "Richtung rechts");
  ok(await page.locator(".pf-car").nth(3).evaluate((e) => e.classList.contains("front")), "Steuerwagen vorne rechts");
  await zeige(page.locator(".lv-fz")); await shot(page, "48c-live-wagen-delemont");
  // Ab der Abfahrt liefert der Dienst manchmal nichts mehr: die Reihung vom Gerät bleibt, mit Zeitangabe
  ok(!(await page.textContent(".fz-sum")).includes("Stand"), "frisch: ohne Stand");
  await page.route("**/functions/v1/formation**", (r) => (r.request().method() === "OPTIONS" ? r.fallback() : r.fulfill({ status: 502, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: '{"error":"upstream","status":400}' })));
  await page.reload(); await page.waitForSelector(".lv-fz .pf-car", { timeout: 8000 }); eq(await page.locator(".pf-car").count(), 4); ok(/Stand \d\d?:\d\d/.test(await page.textContent(".fz-sum")), "Stand fehlt"); await shot(page, "48d-wagen-stand");
  eq(log.errors, []); await ctx.close();
});

await test("Fahrzeugnummer fehlt: Feld auf der Live-Seite, von Mitfahrenden, und nochmals suchen", async () => {
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString(), pats = (log) => log.posts.filter((q) => q[0] === "trips-patch" && q[1].vehicle_numbers).map((q) => q[1]);
  const stops = [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Meilen", 47.2696, 8.6436, iso(6)), st("Zürich HB", 47.3779, 8.5403, iso(20))], base = { traveled_on: today, dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c) };
  const warte = async (page, f, m) => { for (let i = 0; i < 40 && !f(); i++) await page.waitForTimeout(200); ok(f(), m); };
  { // Bus: Modell wählen, Nummer eintippen; der Text bleibt beim Neuzeichnen stehen
    const { ctx, page, log } = await setup(browser);
    log.trips.unshift(mk({ id: 21, ...base, category: "B", train: "850", operator: "VZO" }));
    await page.goto(BASE + "#/live/21"); await page.waitForSelector("#lvnr-in");
    ok(!(await page.isVisible("#lvnr-m")), "Modell erst nach dem Tippen"); ok(await page.evaluate(() => document.querySelector("#lvnr").getBoundingClientRect().top < document.querySelector(".lv-tabs").getBoundingClientRect().top), "Busnummer über den Reitern"); await shot(page, "48e-busnummer-leer");
    await page.fill("#lvnr-in", "114"); await page.selectOption("#lvnr-m", { label: "Citaro G (Gelenkbus)" }); await page.waitForTimeout(5500);
    eq(await page.inputValue("#lvnr-in"), "114", "Eingabe verloren"); await page.locator("#lvnr").scrollIntoViewIfNeeded(); await shot(page, "48e-nummer-feld");
    await page.click("#lvnr .row .btn"); await page.waitForSelector("#lvnr", { state: "detached" });
    eq(pats(log), [{ vehicle_numbers: ["VZO Citaro G 114"], vehicle_type: "Mercedes Citaro G" }]); eq(log.errors, []); await ctx.close();
  }
  { // Stadtbus Winterthur: nur die Nummer, kein Modell zu wählen
    const { ctx, page, log } = await setup(browser);
    log.trips.unshift(mk({ id: 21, ...base, category: "B", train: "1", operator: "Stadtbus Winterthur" }));
    await page.goto(BASE + "#/live/21"); await page.waitForSelector("#lvnr-in"); await page.fill("#lvnr-in", "351"); eq(await page.locator("#lvnr-m").count(), 0, "kein Modell nötig");
    await page.click("#lvnr .row .btn"); await page.waitForSelector("#lvnr", { state: "detached" });
    eq(pats(log), [{ vehicle_numbers: ["Winterthur Lion's City GL 351"], vehicle_type: "MAN Lion's City GL" }]);
    await page.evaluate(() => (location.hash = "#/fahrzeuge")); await page.click("[data-tab='album']"); await page.waitForSelector(".fleet-op"); await shot(page, "48f-album-busse");
    const T = await page.locator(".al-c.on", { hasText: "Lion's City GL" }).textContent(); ok(T.includes("1 gesammelt") && !T.includes("27"), "Album: " + T); eq(log.errors, []); await ctx.close();
  }
  { // Zwei Zugteile: fragen, in welchem man sitzt; ein Tipp, und nur dieses Fahrzeug zählt
    const { ctx, page, log } = await setup(browser);
    log.trips.unshift(mk({ id: 21, ...base, vehicle_numbers: ["502 015", "502 004"], details: { fz: { evu: "SBBP", no: "18566", date: today } } }));
    log.fz = { formations: [{ formationVehicles: [[1, "948505020152"], [2, "948505020152"], [3, "948505020040"], [4, "948505020040"]].map(([position, evn], i) => ({ position, vehicleIdentifier: { evn, parentEvn: evn, typeCodeName: "B" }, vehicleProperties: { number2class: 60 }, formationVehicleAtScheduledStops: stops.map((x) => ({ sectors: "ABCD"[i], stopPoint: { name: x.n }, track: "3", accessToPreviousVehicle: i !== 2 })) })) }] };
    await page.goto(BASE + "#/live/21"); await page.waitForSelector(".lv-teil"); eq(await page.locator(".lv-teil [data-teil] b").allTextContents(), ["Vorne", "Hinten"]); await shot(page, "48g-zugteil");
    const nr = await page.locator(".lv-teil [data-teil]").first().getAttribute("data-teil"); await page.click(".lv-teil [data-teil]"); await page.waitForSelector(".lv-teil", { state: "detached" });
    eq(pats(log).at(-1).vehicle_numbers, [nr]); eq(log.errors, []); await ctx.close();
  }
  { // Zug: Mia fuhr die ganze Strecke mit, die Nummer kommt von selbst, ohne Anfrage beim Fahrzeugdienst
    const { ctx, page, log } = await setup(browser);
    log.trips.unshift(mk({ id: 21, ...base }), mk({ id: 22, ...base, user_id: FRIEND, rider: "Mia", vehicle_numbers: ["514 041"] }));
    await page.goto(BASE + "#/live/21"); await page.waitForSelector(".lv-name"); await warte(page, () => pats(log).length, "nicht übernommen");
    eq(pats(log).map((x) => x.vehicle_numbers), [["514 041"]]); eq(await page.locator("#lvnr").count(), 0); eq(log.errors, []); await ctx.close();
  }
  { // Mia stieg früher aus: nur Vorschlag zum Antippen
    const { ctx, page, log } = await setup(browser);
    log.trips.unshift(mk({ id: 21, ...base }), mk({ id: 22, ...base, user_id: FRIEND, rider: "Mia", to_station: "Meilen", arr: iso(6), stops: stops.slice(0, 2), vehicle_numbers: ["514 041"] }));
    await page.goto(BASE + "#/live/21"); await page.waitForSelector("[data-nrmate]"); eq(pats(log), []); eq((await page.textContent("[data-nrmate]")).trim(), "Übernehmen von Mia: 514 041");
    await page.click("[data-nrmate]"); await warte(page, () => pats(log).length, "nicht gespeichert"); eq(pats(log)[0].vehicle_numbers, ["514 041"]); eq(log.errors, []); await ctx.close();
  }
  { // Erst Stunden später eingecheckt, gleicher Tag: die Nummer wird trotzdem gesucht
    const { ctx, page, log } = await setup(browser);
    log.trips.unshift(mk({ id: 21, ...base, dep: iso(-200), arr: iso(-170), details: { ojp: { j: "ch:1:sjyid:100001:18566-001", d: today } } }));
    await page.goto(BASE); await page.waitForSelector(".trip"); await warte(page, () => pats(log).length, "nicht gesucht"); eq(pats(log)[0].vehicle_numbers, ["502 015", "502 004"]); eq(pats(log)[0].details, undefined, "Angaben bleiben"); eq(log.errors, []); await ctx.close();
  }
  { // Beim Einchecken kam nichts: der Dienst liefert später, Nummer und Wagenreihung kommen dazu
    const { ctx, page, log } = await setup(browser);
    log.trips.unshift(mk({ id: 21, ...base, details: { ojp: { j: "ch:1:sjyid:100001:18566-001", d: today } } }));
    await page.goto(BASE); await page.waitForSelector(".card.live"); await warte(page, () => pats(log).length, "nicht gesucht");
    eq(pats(log)[0].vehicle_numbers, ["502 015", "502 004"]); eq(pats(log)[0].details.fz, { evu: "SBBP", no: "18566", date: today }); eq(pats(log)[0].details.ojp.j, "ch:1:sjyid:100001:18566-001"); eq(log.errors, []); await ctx.close();
  }
});

await test("Live: Perron-Ansicht mit Sektoren, Symbolen, Halt wählen, Wagen antippen, geteilter Zug", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const stops = [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Meilen", 47.2696, 8.6436, iso(6)), st("Zürich HB", 47.3779, 8.5403, iso(20))];
  log.trips.unshift(mk({ id: 21, traveled_on: today, dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c), details: { wagon: "7", fz: { evu: "SBBP", no: "18566", date: today } } }));
  const sp = (name, sectors, acc = true) => ({ sectors, stopPoint: { name }, track: "7", accessToPreviousVehicle: acc });
  const car = (position, number, typeCodeName, a, b, props = {}) => ({ position, number, formationVehicleAtScheduledStops: [sp("Rapperswil", a), ...(b ? [sp("Zürich HB", b, !props.gap)] : [])], vehicleIdentifier: { evn: "94 85 0 000 000-0", typeCodeName }, vehicleProperties: { toStop: { name: b ? "Zürich HB" : "Meilen" }, ...props } });
  log.fz = { formations: [{ formationVehicles: [car(1, 0, "Re460", "A", "D"), car(2, 1, "A", "A", "D", { pictoProperties: { businessZonePicto: true }, number1class: 48 }), car(3, 5, "WR", "B", "C"),
    car(4, 7, "B", "C", "B", { numberBikeHooks: 6, number2class: 72, pictoProperties: { familyZonePicto: true } }), car(5, 9, "B", "D", "A", { pictoProperties: { wheelchairPicto: true }, gap: true }), car(6, 11, "B", "E", null)] }] };
  log.fz.formations[0].formationVehicles[5].formationVehicleAtScheduledStops.push(sp("Meilen", "E"));
  await page.goto(BASE + "#/live/21"); await page.waitForSelector("[data-tab='fz']", { timeout: 8000 });
  await page.click("[data-tab='fz']"); await page.waitForSelector(".lv-fz .pf-car");
  ok((await page.textContent(".lv-fz .lv-psum")).replace(/\s+/g, " ").includes("Wagen 7 · Sektor B am Ziel"), "Kurzinfo: " + await page.textContent(".lv-fz .lv-psum"));
  let txt = (await page.textContent(".lv-fz")).replace(/\s+/g, " ");
  ok(txt.includes("Wagen 7 · Sektor B") && txt.includes("Gleis 7") && txt.includes("1. Klasse: Sektor D") && txt.includes("Speisewagen: Sektor C"), "Ziel: " + txt);
  eq(await page.locator(".lv-fz .chip.on").textContent(), "Ziel Zürich HB");
  eq(await page.locator(".pf-car").count(), 5); eq(await page.locator(".pf-car.me").count(), 1);
  eq((await page.locator(".pf-band span").allTextContents()).join(""), "ABCD", "Sektor-Band");
  ok(await page.locator(".pf-car.gap").count() === 1, "kein Durchgang fehlt");
  eq(await page.locator(".pf-car").nth(1).evaluate((e) => e.classList.contains("gap")), true, "Lücke zwischen Wagen 9 und 7");
  ok((await page.locator(".pf-car.me").getAttribute("aria-label")).includes("Velo") && await page.locator(".pf-car.me .ic svg").count() >= 1, "Velo-Symbol fehlt");
  eq(await page.locator(".pf-car.front").count(), 1, "Front mit Spitze"); ok(await page.isVisible(".fz-dir"), "Fahrtrichtung fehlt");
  eq(await page.locator(".lv-fz .pf-car").evaluateAll((l) => l.filter((e) => /[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(e.textContent)).length), 0, "keine Emojis mehr");
  ok((log.fzHits || [])[0]?.includes("train=18566"), "Formation nicht gefragt");
  // Wagen antippen: Details
  await page.click(".pf-car.me"); await page.waitForSelector(".pf-detail");
  txt = (await page.textContent(".pf-detail")).replace(/\s+/g, " ");
  ok(txt.includes("Wagen 7") && txt.includes("72 Plätze 2. Klasse") && txt.includes("6 Velohaken") && txt.includes("Familienzone"), "Details: " + txt);
  await zeige(page.locator(".lv-fz")); await page.waitForTimeout(300); await shot(page, "48-live-wagen");
  // Einstieg wählen: Wagen 11 fährt nicht bis Zürich → Hinweis, gestrichelt, zwei Zugteile
  await page.click(".lv-fz [data-fzs='0']");
  await page.waitForFunction(() => document.querySelector(".lv-fz .chip.on")?.textContent.startsWith("Einstieg"));
  txt = (await page.textContent(".lv-fz")).replace(/\s+/g, " ");
  ok(txt.includes("Wagen 7 · Sektor C"), "Einstieg: " + txt);
  ok(txt.includes("Sektor A–D → Zürich HB") && txt.includes("Sektor E → Meilen"), "Zugteile: " + txt);
  eq(await page.locator(".pf-car.short").count(), 1);
  eq(await page.locator(".pf-detail").count(), 0, "Auswahl beim Haltwechsel zurücksetzen");
  await page.waitForTimeout(5500); // eine Aktualisierungsrunde: gewählter Halt bleibt
  ok((await page.locator(".lv-fz .chip.on").textContent()).startsWith("Einstieg"), "Halt-Wahl ging verloren");
  await zeige(page.locator(".lv-fz")); await shot(page, "48b-live-wagen-einstieg");
  eq(log.errors, []); await ctx.close();
});

await test("Live: «Hier sitze ich» speichert Wagen, Klasse und Fahrzeug, auch ohne Wagennummer, und nimmt es zurück", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString(), stops = [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Zürich HB", 47.3779, 8.5403, iso(20))];
  const T = (id, o = {}) => mk({ id, traveled_on: today, dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c), vehicle_numbers: ["511 010", "511 022"], details: { fz: { evu: "SBBP", no: "18566", date: today }, class: "2. Klasse" }, ...o });
  const other = log.trips.find((t) => t.user_id !== ME).user_id; log.trips.unshift(T(21), T(22, { user_id: other }));
  const car = (position, unit, typeCodeName, sec, p) => ({ position, number: 0, formationVehicleAtScheduledStops: ["Rapperswil", "Zürich HB"].map((name) => ({ sectors: sec, stopPoint: { name }, track: "7", accessToPreviousVehicle: true })), vehicleIdentifier: { evn: `94 85 0 511 0${unit}-0`, typeCodeName }, vehicleProperties: p });
  log.fz = { formations: [{ formationVehicles: [car(1, 10, "B", "A", { number2class: 60 }), car(2, 10, "A", "B", { number1class: 40 }), car(3, 22, "B", "C", { number2class: 60 })] }] };
  const db = log.trips.find((t) => t.id === 21); db.details = { ...db.details, trwl: 555 }; // auf dem Server steht schon mehr als auf dem Gerät: bleibt erhalten
  const patches = () => log.posts.filter((p) => p[0] === "trips-patch" && p[1].details).map((p) => p[1]);
  await page.goto(BASE + "#/live/21/fz"); await page.waitForSelector(".lv-fz .pf-car", { timeout: 8000 });
  ok((await page.textContent(".lv-fz")).includes("Tippe auf deinen Wagen"), "Hinweis fehlt");
  await page.click(".pf-car[data-car='2']"); await page.waitForSelector(".pf-detail [data-sit]"); await zeige(page.locator(".pf-detail")); await shot(page, "48c-hier-sitze-ich"); await page.click("[data-sit]");
  await page.waitForSelector(".pf-car.me[data-car='2']"); eq(await page.locator(".pf-detail").count(), 0);
  let u = patches().at(-1); eq([u.details.wpos, u.details.wv, u.details.class, u.details.wagon, u.details.trwl, u.vehicle_numbers], [2, 2, "1. Klasse", undefined, 555, ["511 010"]]);
  ok((await page.textContent(".lv-fz")).replace(/\s+/g, " ").includes("2. Fahrzeug · Sektor B"), "Sektor des gewählten Wagens"); await shot(page, "48d-mein-wagen");
  db.details = u.details; const n = patches().length; await page.click(".pf-car.me"); eq(await page.textContent("[data-sit]"), "Doch nicht mein Wagen"); await page.click("[data-sit]");
  await page.waitForFunction(() => !document.querySelector(".pf-car.me")); u = patches().at(-1); eq([patches().length, "wpos" in u.details, "wv" in u.details, u.details.trwl], [n + 1, false, false, 555]);
  // schon angekommen: auf der Fahrt-Seite steht der Wagen, und er lässt sich am gleichen Tag noch wählen
  Object.assign(db, { dep: iso(-60), arr: iso(-30), details: u.details, stops: [st("Rapperswil", 47.2266, 8.8184, iso(-60)), st("Zürich HB", 47.3779, 8.5403, iso(-30))] }); db.updated_at = new Date().toISOString();
  await page.goto(BASE + "#/fahrt/21"); await page.reload(); const zeile = page.locator(".t-info a.li"); await zeile.waitFor(); ok((await zeile.textContent()).includes("Wählen"), await zeile.textContent()); await zeile.click();
  await page.click(".pf-car[data-car='3']"); await page.click("[data-sit]"); await page.waitForSelector(".pf-car.me[data-car='3']"); eq([patches().at(-1).details.wpos, patches().at(-1).details.wv, patches().at(-1).details.class], [3, 3, "2. Klasse"]);
  await page.goto(BASE + "#/fahrt/21"); await zeile.waitFor(); eq((await zeile.textContent()).replace(/\s+/g, " ").trim(), "Wagen3. von vorneÄndern"); await zeige(zeile); await shot(page, "48e-fahrt-wagen");
  // fremde Fahrt: nur Details, kein Knopf
  await page.goto(BASE + "#/live/22/fz"); await page.waitForSelector(".lv-fz .pf-car"); await page.click(".pf-car[data-car='2']"); await page.waitForSelector(".pf-detail"); eq(await page.locator("[data-sit]").count(), 0);
  eq(log.errors, []); await ctx.close();
});

await test("Live: Dein Anschluss mit echter Umsteigezeit (knapp) und Alternativen", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString(), isoS = (m) => new Date(now + m * 6e4).toISOString().slice(0, 17) + "00+00:00";
  const stops = [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Meilen", 47.2696, 8.6436, iso(6)), st("Zürich HB", 47.3779, 8.5403, iso(20))];
  const s2 = [st("Zürich HB", 47.3779, 8.5403, iso(27)), st("Basel SBB", 47.5476, 7.5897, iso(80))];
  log.trips.unshift(mk({ id: 22, from_station: "Zürich HB", to_station: "Basel SBB", category: "IR", train: "36", traveled_on: today, dep: iso(27), arr: iso(80), stops: s2, route: s2.map((s) => s.c), previous_id: 21, details: { ojp: { j: "J2", d: today } } }),
    mk({ id: 21, traveled_on: today, dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c), details: { ojp: { j: "J1", d: today } } }));
  const c = (name, plan, late, quay = "1", quayPlan = quay) => ({ name, ref: "x", order: 0, arr: iso(plan), arrEst: iso(plan + late), dep: iso(plan), depEst: iso(plan + late), quay, quayPlan, notServiced: false });
  log.ojpLive = (j) => j === "J2" ? { cancelled: false, calls: [c("Zürich HB", 27, 0, "7", "5"), c("Basel SBB", 80, 0)], situations: [] }
    : { cancelled: false, calls: [c("Rapperswil", -10, 5), c("Meilen", 6, 5), c("Zürich HB", 20, 5, "3")], situations: [] };
  log.ojp = { stationboard: [{ name: "IC 3", category: "IC", number: "3", operator: "11", to: "Basel SBB", stop: { departure: isoS(37), platform: "8", delay: 0, prognosis: {} }, passList: [{ station: { name: "Zürich HB" }, arrival: null, departure: isoS(37), delay: 0, platform: "8" }, { station: { name: "Basel SBB" }, arrival: isoS(90), departure: null, delay: 0, platform: null }] }] };
  await page.goto(BASE + "#/live/21");
  await page.waitForFunction(() => document.querySelector(".lv-hint[data-tab='conn']")?.textContent.includes("knapp"), null, { timeout: 8000 });
  ok((await page.textContent(".lv-hint[data-tab='conn']")).replace(/\s+/g, " ").includes("Anschluss nach Basel SBB: knapp (2 Min.)"), "Hinweis unter dem Display");
  await page.click(".lv-hint[data-tab='conn']"); await page.waitForSelector(".lv-my");
  const my = (await page.textContent(".lv-my")).replace(/\s+/g, " ");
  ok(my.includes("Dein Anschluss") && my.includes("Basel SBB") && my.includes("Gleis 7") && my.includes("2 Min. zum Umsteigen") && my.includes("knapp"), "Anschluss: " + my);
  await page.waitForSelector(".lv-alt h3 >> text=Alternativen");
  await zeige(page.locator(".lv-my")); await page.waitForTimeout(300); await shot(page, "49-live-mein-anschluss");
  eq(log.errors, []); await ctx.close();
});

const still = (page) => page.waitForFunction(() => !document.getElementById("lband").getAnimations().length); // Kapsel ist hereingeflogen
await test("Live-Knopf und Live-Band: mittlerer Knopf wird «Live», Band auf den anderen Seiten, nach der Ankunft wieder «Einchecken»", async () => {
  const { ctx, page, log } = await setup(browser);
  await ctx.clock.install({ time: Date.now() });
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const stops = [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Stäfa", 47.2396, 8.7232, iso(-2)), st("Meilen", 47.2696, 8.6436, iso(6)), st("Zürich HB", 47.3779, 8.5403, iso(20))];
  log.trips.unshift(mk({ id: 21, train: "7", traveled_on: today, dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c) }));
  await ctx.setGeolocation({ latitude: 47.2548, longitude: 8.6840 }); // zwischen Stäfa und Meilen
  await page.goto(BASE + "#/karte"); await page.waitForSelector("nav.tabs a.fab.golive");
  eq(await page.getAttribute("nav.tabs a.fab", "href"), "#/live/21");
  ok((await page.textContent("nav.tabs a.fab")).includes("Live") && await page.$("nav.tabs a.fab .lvdot"), "Live mit Punkt");
  await page.waitForSelector("#lband:not([hidden])");
  const bt = (await page.textContent("#lband")).replace(/\s+/g, " ");
  ok(bt.includes("S7") && bt.includes("→ Zürich HB") && /Meilen in \d+ Min\./.test(bt), "Band: " + bt);
  // Band verdeckt nichts: liegt über der Leiste, unten ist genug Platz
  await still(page);
  const g = await page.evaluate(() => { const b = document.getElementById("lband").getBoundingClientRect(), n = document.getElementById("tabs").getBoundingClientRect(); return { bb: b.bottom, bt: b.top, nt: n.top, pad: parseFloat(getComputedStyle(document.getElementById("root")).paddingBottom) }; });
  ok(g.nt - g.bb >= 0 && g.nt - g.bb <= 14 && g.pad >= (844 - g.bt) + 10, "Lage/Platz: " + JSON.stringify(g));
  await page.waitForFunction(() => document.querySelector("#map").getBoundingClientRect().bottom <= document.getElementById("lband").getBoundingClientRect().top + 1, null, { timeout: 3000 }).catch(() => {});
  const mb = await page.evaluate(() => [document.querySelector("#map").getBoundingClientRect().bottom, document.getElementById("lband").getBoundingClientRect().top]);
  ok(mb[0] <= mb[1] + 1, "Karte reicht unter das Live-Band: " + JSON.stringify(mb));
  await shot(page, "51-live-band");
  for (const h of ["#/fahrzeuge", "#/ich", "#/rangliste", "#/fahrt/2"]) { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(150); ok(await page.isVisible("#lband"), "Band fehlt auf " + h); }
  for (const h of ["#/", "#/checkin"]) { await page.evaluate((h) => { location.hash = h; }, h); await page.waitForTimeout(150); ok(!(await page.isVisible("#lband")), "Band auf " + h); }
  await page.evaluate(() => { location.hash = "#/karte"; }); await page.waitForSelector("#lband:not([hidden])");
  await page.click("#lband"); await page.waitForFunction(() => location.hash === "#/live/21"); await page.waitForSelector(".lv-name");
  ok(!(await page.isVisible("#lband")), "Band auf der Live-Seite");
  eq(await page.getAttribute("nav.tabs a.fab", "href"), "#/checkin", "auf der Live-Seite: Einchecken");
  ok(!(await page.$("[data-newck]")) && (await page.textContent("[data-cont]")).includes("Weiter ab Zürich HB"), "nur ein Knopf: Weiter ab");
  eq(await page.$eval("nav.tabs a.on", (a) => a.getAttribute("href")), "#/karte", "Tab, von dem man kam");
  // Nach der Ankunft (+5 Min.) wird der Knopf wieder «Einchecken», das Band verschwindet
  await page.evaluate(() => { location.hash = "#/fahrzeuge"; }); await page.waitForSelector("#lband:not([hidden])");
  await page.clock.fastForward(26 * 6e4); await page.clock.runFor(6000);
  await page.waitForFunction(() => !document.querySelector("nav.tabs a.fab.golive"), null, { timeout: 5000 });
  eq(await page.getAttribute("nav.tabs a.fab", "href"), "#/checkin"); ok(!(await page.isVisible("#lband")), "Band nach der Ankunft");
  eq(log.errors, []); await ctx.close();
});

await test("Live-Knopf und Live-Band am PC: in der Seitenleiste", async () => {
  const { ctx, page, log } = await setup(browser, { viewport: { width: 1440, height: 900 } });
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const stops = [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Meilen", 47.2696, 8.6436, iso(6)), st("Zürich HB", 47.3779, 8.5403, iso(20))];
  log.trips.unshift(mk({ id: 21, traveled_on: today, dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c) }));
  await page.goto(BASE + "#/fahrzeuge"); await page.waitForSelector("nav.tabs a.fab.golive"); await page.waitForSelector("#lband:not([hidden])");
  eq(await page.$eval("nav.tabs a.fab.golive", (a) => a.innerText.trim()), "Live", "PC: Live-Knopf");
  await still(page);
  const r = await page.evaluate(() => { const b = document.getElementById("lband").getBoundingClientRect(), n = document.getElementById("tabs").getBoundingClientRect(); return { l: b.left, r: b.right, nr: n.right, b: b.bottom }; });
  ok(r.l >= 0 && r.r <= r.nr && r.b <= 900, "Band in der Seitenleiste: " + JSON.stringify(r));
  await shot(page, "52-live-band-pc");
  eq(log.errors, []); await ctx.close();
});

await test("Zurück geht zur vorigen Seite der App und markiert deren Tab", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/fahrzeuge"); await page.waitForSelector("main");
  await page.evaluate(() => { location.hash = "#/fahrt/2"; }); await page.waitForSelector("#tmap");
  eq(await page.$eval("nav.tabs a.on", (a) => a.getAttribute("href")), "#/fahrzeuge", "Fahrt markiert den Tab, von dem man kam");
  await page.click("header.top a[data-back]"); await page.waitForFunction(() => location.hash === "#/fahrzeuge");
  // Vorwärts und wieder zurück: Tab bleibt richtig
  await page.goForward(); await page.waitForSelector("#tmap");
  eq(await page.$eval("nav.tabs a.on", (a) => a.getAttribute("href")), "#/fahrzeuge");
  await page.goBack(); await page.waitForFunction(() => location.hash === "#/fahrzeuge");
  // Direkt geöffnet (keine vorige Seite der App): festes Ziel
  await page.goto(BASE + "?x=1#/fahrt/2"); await page.waitForSelector("#tmap");
  eq(await page.$eval("nav.tabs a.on", (a) => a.getAttribute("href")), "#/", "ohne vorige Seite: Feed");
  await page.click("header.top a[data-back]"); await page.waitForFunction(() => location.hash === "#/");
  await page.waitForTimeout(200); eq(page.url().startsWith(BASE), true, "App nicht verlassen");
  eq(log.errors, []); await ctx.close();
});

await test("Live: frühere Halte eingeklappt, Reiter Halte und Karte (gemerkt), Weiter ab Ziel", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const stops = [st("Rapperswil", 47.2266, 8.8184, iso(-20)), st("Uerikon", 47.2349, 8.7600, iso(-14)), st("Stäfa", 47.2396, 8.7232, iso(-8)), st("Männedorf", 47.2547, 8.6950, iso(-2)), st("Meilen", 47.2696, 8.6436, iso(6)), st("Zürich HB", 47.3779, 8.5403, iso(30))];
  log.trips.unshift(mk({ id: 21, traveled_on: today, dep: iso(-20), arr: iso(30), stops, route: stops.map((s) => s.c) }));
  await ctx.setGeolocation({ latitude: 47.2620, longitude: 8.6700 }); // zwischen Männedorf und Meilen
  await page.goto(BASE + "#/live/21"); await page.waitForSelector(".lv-name");
  eq((await page.textContent(".lv-name")).trim(), "Meilen");
  eq(await page.locator(".lv-s[hidden]").count(), 3, "drei frühere Halte versteckt");
  ok(await page.isVisible(".lv-s.done >> text=Männedorf"), "letzter vorbeigefahrener Halt bleibt");
  ok(await page.isVisible("text=Zug ungefähr hier") || await page.isVisible("text=Du bist hier"), "«hier» sichtbar");
  eq((await page.textContent("[data-past]")).trim(), "3 frühere Halte anzeigen");
  await shot(page, "53-live-halte");
  await page.click("[data-past]"); await page.waitForFunction(() => !document.querySelector(".lv-s[hidden]"));
  await page.waitForTimeout(5300); ok(!(await page.$(".lv-s[hidden]")), "Aufklappen bleibt nach der Aktualisierung");
  ok((await page.textContent(".lv-halte .lv-psum")).includes("noch 1 bis zum Ziel"), "Kurzinfo Halte");
  // Reiter Karte: Halte weg, Karte da; zurück und wieder hin: gleiche Karte, richtige Grösse
  ok(!(await page.evaluate(() => document.querySelector("#lvmap").offsetHeight)), "Karte erst im Reiter");
  await page.click("[data-tab='map']"); await page.waitForSelector("#lvmap .livepin");
  ok(!(await page.$(".lv-s")), "Halte ausgeblendet");
  await page.evaluate(() => { window.__map = document.querySelector("#lvmap .leaflet-map-pane"); });
  await page.click("[data-tab='stops']"); await page.waitForFunction(() => !document.querySelector("#lvmap").offsetHeight && document.querySelector(".lv-s"));
  await page.click("[data-tab='map']"); await page.waitForFunction(() => document.querySelector("#lvmap").offsetHeight > 100);
  ok(await page.evaluate(() => window.__map === document.querySelector("#lvmap .leaflet-map-pane") && window.__map.isConnected), "Karte neu aufgebaut");
  await page.reload(); await page.waitForSelector(".lv-name");
  await page.waitForSelector("#lvmap .livepin");
  ok(!(await page.$(".lv-s")), "Reiter Karte bleibt nach dem Neuladen");
  const sz = await page.evaluate(() => { const r = document.querySelector("#lvmap").getBoundingClientRect(); return { w: r.width }; });
  ok(sz.w > 300, "Karte: " + JSON.stringify(sz));
  await shot(page, "53b-live-karte");
  // Weiter ab Ziel: Check-in ab Zürich HB
  await page.click("[data-cont]"); await page.waitForFunction(() => location.hash === "#/checkin/Z%C3%BCrich%20HB");
  await page.waitForSelector("[data-j], .empty, .card", { timeout: 8000 });
  eq(log.errors, []); await ctx.close();
});

await test("Live passt sich an: vor der Abfahrt Wagen oben, kurz vor dem Ziel Anschlüsse oben und Wagen eingeklappt", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString(), isoS = (m) => new Date(now + m * 6e4).toISOString().slice(0, 17) + "00+00:00";
  const car = (position, number, typeCodeName, sec) => ({ position, number, formationVehicleAtScheduledStops: [{ sectors: sec, stopPoint: { name: "Rapperswil" }, track: "2" }, { sectors: sec, stopPoint: { name: "Zürich HB" }, track: "7" }], vehicleIdentifier: { evn: "94 85 0 000 000-0", typeCodeName }, vehicleProperties: { toStop: { name: "Zürich HB" } } });
  log.fz = { formations: [{ formationVehicles: [car(1, 1, "A", "A"), car(2, 7, "B", "B"), car(3, 9, "B", "C")] }] };
  log.occ = { n: ["Rapperswil", "Meilen", "Zürich HB"], r: ["0 1 2"], t: { 18566: [0, "1213"] } };
  // vor der Abfahrt
  let stops = [st("Rapperswil", 47.2266, 8.8184, iso(5)), st("Meilen", 47.2696, 8.6436, iso(20)), st("Zürich HB", 47.3779, 8.5403, iso(35))];
  log.trips.unshift(mk({ id: 21, traveled_on: today, dep: iso(5), arr: iso(35), stops, route: stops.map((s) => s.c), details: { wagon: "7", fz: { evu: "SBBP", no: "18566", date: today } } }));
  await page.goto(BASE + "#/live/21"); await page.waitForSelector(".lv-fz .pf-car", { timeout: 8000 });
  ok(await page.$(".lv-tabs .on[data-tab='fz']"), "vor der Abfahrt: Reiter Wagen");
  ok((await page.textContent(".lv-fz")).includes("Wagen 7 · Sektor B"), "Sektor beim Einstieg");
  await page.waitForSelector(".lv-fz .lv-acc");
  let acc = (await page.textContent(".lv-fz .lv-acc")).replace(/\s+/g, " ");
  ok(acc.includes("Nächster Zugang: Treppe, Rampe, Sektor A") && acc.includes("Treppe A") && acc.includes("Rampe A") && !acc.includes("Bei deinem Wagen") && acc.includes("OpenStreetMap"), "Zugänge Einstieg: " + acc);
  // Zugänge als Symbole im Perron unter dem Zug, eigener Sektor hervorgehoben
  eq(await page.locator(".pf-band span").evaluateAll((L) => L.map((s) => s.textContent + s.querySelectorAll("svg").length + (s.classList.contains("me") ? "*" : ""))), ["A2", "B0*", "C0"]);
  // Auslastung laut Prognose: pro Klasse, und wo es voller wird
  await page.waitForSelector(".lv-fz .occ"); let occ = (await page.textContent(".lv-fz .occ")).replace(/\s+/g, " ");
  ok(/Auslastung ab Rapperswil .*1\. Klasse ?wenig besetzt.*2\. Klasse ?mittel besetzt.*Ab Meilen ist die 2\. Klasse stark besetzt\./.test(occ), "Auslastung Einstieg: " + occ);
  eq(log.occHits, [`${today}/6.json`]);
  await page.waitForTimeout(300); await shot(page, "54-live-vor-abfahrt");
  // Selbst gewählt: bleibt
  await page.click("[data-tab='stops']"); await page.waitForFunction(() => !document.querySelector(".lv-fz"));
  await page.waitForTimeout(5300); ok(!(await page.$(".lv-fz")) && await page.$(".lv-s"), "eigene Wahl bleibt");
  await ctx.close();
  // kurz vor dem Ziel (Ankunft in 10 Min.)
  const s2 = await setup(browser, { dark: true }), p2 = s2.page;
  stops = [st("Rapperswil", 47.2266, 8.8184, iso(-25)), st("Meilen", 47.2696, 8.6436, iso(-10)), st("Zürich HB", 47.3779, 8.5403, iso(10))];
  s2.log.fz = log.fz; s2.log.occ = log.occ;
  s2.log.trips.unshift(mk({ id: 21, traveled_on: today, dep: iso(-25), arr: iso(10), stops, route: stops.map((s) => s.c), details: { wagon: "7", fz: { evu: "SBBP", no: "18566", date: today } } }));
  const row = (name, cat, num, to, m) => ({ name, category: cat, number: num, operator: "11", to, stop: { departure: isoS(m), platform: "7", delay: 0, prognosis: {} }, passList: [{ station: { name: "Zürich HB" }, arrival: null, departure: isoS(m), delay: 0, platform: "7" }, { station: { name: to }, arrival: isoS(m + 50), departure: null, delay: 0, platform: null }] });
  s2.log.ojp = { stationboard: [row("IR 36", "IR", "36", "Basel SBB", 17), row("IC 5", "IC", "5", "Lausanne", 25)] };
  await p2.goto(BASE + "#/live/21"); await p2.waitForSelector(".lv-conn [data-cn]", { timeout: 8000 });
  ok(await p2.$(".lv-tabs .on[data-tab='conn']") && await p2.$("[data-tab='fz']") && !(await p2.$(".lv-fz")), "kurz vor dem Ziel: Reiter Anschlüsse, Wagen daneben");
  await p2.waitForTimeout(300); await shot(p2, "55-live-kurz-vor-ziel-dunkel");
  // Zugänge am Ziel: Hinweis oben, antippen → Reiter Wagen mit Lift und Treppe beim eigenen Wagen
  await p2.waitForSelector(".lv-hint.acc");
  eq((await p2.textContent(".lv-hint.acc")).replace(/\s+/g, " ").trim(), "Am Ziel, Gleis 7: Lift B · Rolltreppe D · Treppe B›");
  await p2.click(".lv-hint.acc"); await p2.waitForSelector(".lv-fz .lv-acc");
  acc = (await p2.textContent(".lv-fz .lv-acc")).replace(/\s+/g, " ");
  ok(acc.includes("Bei deinem Wagen: Lift, Treppe") && acc.includes("Lift B") && acc.includes("Rolltreppe D"), "Zugänge Ziel: " + acc);
  eq(await p2.locator(".pf-band span").evaluateAll((L) => L.map((s) => s.textContent + s.querySelectorAll("svg").length + (s.classList.contains("out") ? " neben dem Zug" : ""))), ["A0", "B2", "C0", "D1 neben dem Zug"]);
  occ = (await p2.textContent(".lv-fz .occ")).replace(/\s+/g, " "); ok(/Auslastung bis Zürich HB .*1\. Klasse ?wenig besetzt.*2\. Klasse ?stark besetzt/.test(occ) && !occ.includes("Ab "), "Auslastung Ziel: " + occ);
  await zeige(p2.locator(".lv-acc")); await shot(p2, "55b-live-zugaenge");
  ok((s2.log.accHits || []).length === 1, "Zugänge einmal geladen");
  eq(log.errors, []); eq(s2.log.errors, []); await s2.ctx.close();
});

await test("Reise planen ist gut sichtbar: Zeile im Feed, Umschalter beim Einchecken; am PC links im Menü", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  await page.goto(BASE); await page.waitForSelector(".f-top .f-row[href='#/reise']"); await shot(page, "56-reise-feed"); await page.click(".f-top .f-row[href='#/reise']");
  await page.waitForSelector("#pfrom"); eq(await page.textContent(".m-seg .on"), "Reise planen"); await shot(page, "56-reise-umschalter");
  await page.click("[data-pltab='checkin']"); await page.waitForSelector(".ck-such,.ck-find"); ok(page.url().endsWith("#/checkin")); eq(await page.textContent(".m-seg .on"), "Einchecken"); await shot(page, "56-einchecken-umschalter");
  await page.click("[data-pltab='reise']"); await page.waitForSelector("#pfrom");
  eq(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); eq(log.errors, []); await ctx.close();
  const pc = await setup(browser); await pc.page.setViewportSize({ width: 1280, height: 800 }); await pc.page.goto(BASE); await pc.page.waitForSelector("nav.tabs a[href='#/reise']");
  eq(await pc.page.locator(".f-top a[href='#/reise']").isVisible(), false); ok(await pc.page.locator("nav.tabs a[href='#/reise']").isVisible());
  await pc.page.goto(BASE + "#/checkin"); await pc.page.waitForSelector(".ck-such,.ck-find"); eq(await pc.page.locator("[data-pltab='reise']").isVisible(), false); eq(pc.log.errors, []); await pc.ctx.close();
});

await test("Reise ins Ausland: Bahnhof aus Transitous bekommt die Nummer des Schweizer Fahrplans", async () => {
  const { ctx, page, log } = await setup(browser); log.plans = []; const J = (r, b) => r.fulfill({ headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify(b) });
  const o = (id, name, x, y, icon) => ({ id, name, coordinate: { type: "WGS84", x, y }, icon });
  await page.route("https://api.transitous.org/api/v1/geocode**", (r) => { const t = new URL(r.request().url()).searchParams.get("text"); return J(r, /konstanz/i.test(t) ? [{ type: "STOP", id: "de_1", name: "Konstanz", lat: 47.6587, lon: 9.1773, country: "DE" }] : /fern/i.test(t) ? [{ type: "STOP", id: "de_2", name: "Fernstadt", lat: 53.1, lon: 11.2, country: "DE" }] : []); });
  await page.route("https://transport.opendata.ch/v1/locations**", (r) => { const t = new URL(r.request().url()).searchParams.get("query") || ""; return /konstanz/i.test(t) ? J(r, { stations: [o("1101535", "Konstanz, Bahnhof", 47.6593, 9.177, "bus"), o("8014586", "Konstanz", 47.65875, 9.17731, "train"), o("8014584", "Konstanz-Petershausen", 47.67395, 9.17388, "train")] }) : /fern/i.test(t) || !t ? J(r, { stations: [] }) : r.fallback(); });
  await page.goto(BASE + "#/reise"); await page.waitForSelector("#pfrom");
  await page.fill("#pfrom", "Rapperswil"); await page.fill("#pto", "Konstanz"); await page.click("[data-plsearch]"); await page.waitForSelector(".pl-c");
  ok(log.connHits[0].includes("from=8503110") && log.connHits[0].includes("to=8014586"), "falsche Nummer: " + log.connHits);
  await page.fill("#pto", "Fernstadt"); await page.click("[data-plsearch]"); await page.waitForFunction(() => document.querySelector("main").textContent.includes("«Fernstadt» im Schweizer Fahrplan nicht gefunden."));
  eq(log.connHits.length, 1, "ohne Nummer keine Abfrage"); eq(log.errors, []); await ctx.close();
});

await test("Reise: Verbindung suchen, speichern, im Feed mit einem Tipp einchecken, nächster Zug auf der Live-Seite", async () => {
  const { ctx, page, log } = await setup(browser);
  log.plans = [];
  await page.goto(BASE + "#/reise"); await page.waitForSelector("#pfrom");
  await page.waitForFunction(() => !document.querySelector(".pl-nodb"), null, { timeout: 5000 }); // Tabelle da: kein Hinweis
  await page.fill("#pfrom", "Rapperswil"); await page.fill("#pto", "Bern"); await page.click("[data-plsearch]");
  await page.waitForSelector(".pl-c"); eq(await page.locator(".pl-c").count(), 2);
  ok((log.connHits || [])[0]?.includes("from=8503110"), "Verbindungen gefragt: " + log.connHits);
  let txt = (await page.textContent(".pl-c")).replace(/\s+/g, " ");
  ok(txt.includes("1 h 44 Min.") && txt.includes("1 Umstieg") && txt.includes("S15") && txt.includes("IC1"), "Treffer: " + txt);
  await page.click("[data-plc='0']"); await page.waitForSelector("[data-plsave='0']");
  txt = (await page.textContent(".pl-legs")).replace(/\s+/g, " ");
  ok(txt.includes("Rapperswil SG") && txt.includes("Zürich HB") && txt.includes("Gl. 32") && txt.includes("Richtung Genève-Aéroport"), "Abschnitte: " + txt);
  await zeige(page.locator(".pl-res")); await shot(page, "70-reise-suche");
  await page.click("[data-plsave='0']"); await page.waitForSelector(".pl-saved");
  const saved = log.posts.find((x) => x[0] === "plan")?.[1];
  ok(saved && saved.to_station === "Bern" && saved.legs.length === 2 && saved.legs[0].from.id === "8503110" && saved.legs[1].name === "000710", "gespeichert: " + JSON.stringify(saved)?.slice(0, 200));
  txt = await page.textContent(".pl-saved"); ok(txt.includes("Rapperswil SG → Bern") && txt.includes("1 Umstieg"), "gespeicherte Reise: " + txt);
  // Feed: nächster Zug mit «Einchecken»
  const leg = saved.legs[0], dep = new Date(Date.parse(leg.dep)).toISOString();
  log.ojp = { stationboard: [
    { name: "S 7", category: "S", number: "7", trainNumber: "18766", operator: "11", to: "Winterthur", stop: { departure: dep, platform: "2", delay: 0, prognosis: {} }, passList: [{ station: { name: "Rapperswil SG" }, departure: dep }, { station: { name: "Meilen" }, arrival: dep }] },
    { name: "S 15", category: "S", number: "15", trainNumber: "19528", operator: "11", to: "Niederweningen", stop: { departure: dep, platform: "4", delay: 0, prognosis: {} },
      passList: [{ station: { name: "Rapperswil SG", coordinate: { x: 47.2249, y: 8.8167 } }, departure: dep }, { station: { name: "Uster", coordinate: { x: 47.3486, y: 8.7179 } }, arrival: new Date(Date.parse(dep) + 18 * 6e4).toISOString() },
        { station: { name: "Zürich HB", coordinate: { x: 47.3779, y: 8.5403 } }, arrival: leg.arr }, { station: { name: "Niederweningen" }, arrival: new Date(Date.parse(dep) + 70 * 6e4).toISOString() }] }] };
  await page.goto(BASE + "#/"); await page.waitForSelector(".m-only .pl-next [data-plck]");
  txt = (await page.textContent(".m-only .pl-next")).replace(/\s+/g, " ");
  ok(txt.includes("Deine Reise nach Bern") && txt.includes("Zug 1 von 2") && txt.includes("ab Rapperswil SG") && txt.includes("Gleis 4") && txt.includes("nach Zürich HB"), "Feed: " + txt);
  await page.evaluate(() => window.scrollTo(0, 0)); await shot(page, "71-reise-feed");
  await page.click(".m-only .pl-next [data-plck]");
  await page.waitForSelector("[data-send]", { timeout: 8000 }); // Zug und Ausstieg schon gewählt
  ok((await page.textContent("main")).includes("Zürich HB"), "Ausstieg Zürich HB");
  await shot(page, "72-reise-checkin");
  await page.click("[data-send]");
  await page.waitForFunction(() => /#\/(live|fahrt)\//.test(location.hash), null, { timeout: 8000 });
  const trip = log.posts.find((x) => x[0] === "trips")?.[1];
  ok(trip && trip.from_station === "Rapperswil SG" && trip.to_station === "Zürich HB" && trip.train === "15" && trip.category === "S", "Fahrt: " + JSON.stringify(trip)?.slice(0, 200));
  for (let i = 0; i < 20 && !log.posts.some((x) => x[0] === "plan-patch"); i++) await page.waitForTimeout(100);
  const pp = log.posts.find((x) => x[0] === "plan-patch");
  ok(pp && pp[1].legs[0].trip > 100 && !pp[1].legs[1].trip && pp[2].includes("id=eq.300"), "Abschnitt eingecheckt: " + JSON.stringify(pp)?.slice(0, 160));
  // Live-Seite: nächster Zug ab Zürich HB (noch über eine Stunde)
  await page.waitForSelector(".pl-next", { timeout: 8000 });
  txt = (await page.textContent(".pl-next")).replace(/\s+/g, " ");
  ok(txt.includes("Zug 2 von 2") && txt.includes("ab Zürich HB") && txt.includes("Einchecken geht ab 60 Minuten vorher") && !(await page.$(".pl-next [data-plck]")), "Live: " + txt);
  await zeige(page.locator(".pl-next")); await shot(page, "73-reise-live");
  // Löschen
  page.on("dialog", (d) => d.accept());
  await page.goto(BASE + "#/reise"); await page.waitForSelector(".pl-saved"); ok((await page.textContent(".pl-saved")).includes("1/2 eingecheckt")); await page.click(".pl-saved a");
  await page.click("[data-rj='del']"); await page.waitForFunction(() => location.hash === "#/reise" && document.querySelector("#pfrom") && !document.querySelector(".pl-saved"));
  ok(log.posts.some((x) => x[0] === "plan-delete"), "gelöscht");
  eq(log.errors, []); await ctx.close();
});

await test("Reise-Seite: Ablauf mit Verspätung, neuem Gleis, Umsteigen und Wagenreihung; Liste mit Live-Stand; Ausfall führt zum Ersatz", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString(), at = (n, x, y) => ({ name: n, coordinate: { x, y } });
  const L = (a, ai, b, bi, d, e, o) => ({ from: { n: a, id: ai }, to: { n: b, id: bi }, dep: iso(d), arr: iso(e), operator: "SBB", ...o });
  log.plans = [{ id: 300, user_id: ME, from_station: "Brig", to_station: "Uster", dep: iso(30), arr: iso(200), created_at: iso(-90), legs: [
    L("Brig", "8501609", "Zürich HB", "8503000", 30, 165, { name: "000829", category: "IC", number: "8", line: "8", dir: "Romanshorn", pl: "3", plArr: "34" }),
    L("Zürich HB", "8503000", "Uster", "8503125", 180, 200, { name: "019573", category: "S", number: "15", line: "15", dir: "Rapperswil SG", pl: "43" })] },
    { id: 301, user_id: ME, from_station: "Uster", to_station: "Bern", dep: iso(3 * 1440), arr: iso(3 * 1440 + 90), created_at: iso(-80), legs: [L("Uster", "8503125", "Bern", "8507000", 3 * 1440, 3 * 1440 + 90, { name: "000999", category: "IR", number: "15", line: "15", dir: "Genève" })] }];
  log.ojp = { stationboard: [{ name: "IC 8", category: "IC", number: "8", trainNumber: "829", operator: "11", to: "Romanshorn", stop: { departure: iso(30), platform: "4", platformPlan: "3", delay: 6, prognosis: {} },
    passList: [{ station: at("Brig", 46.3194, 7.9881), departure: iso(30) }, { station: at("Zürich HB", 47.3779, 8.5403), arrival: iso(165), delay: 11, platform: "34" }] }] };
  log.fz = FX("fz-ic8-829.json");
  await page.goto(BASE + "#/reise"); await page.waitForFunction(() => /neu ab Gleis 4|knapp|klappt/.test(document.querySelector(".pl-saved .rj-s")?.textContent || ""));
  const sum = await page.textContent(".pl-saved .rj-s"); ok(/^Anschluss in Zürich HB (wird knapp|klappt wohl nicht)$/.test(sum), sum);
  eq(await page.locator(".pl-day").last().textContent(), "Später"); eq(await page.locator(".pl-saved").count(), 2); ok(await page.locator(".pl-saved a.btn").count() === 1, "Einchecken nur beim nächsten Zug");
  await shot(page, "78-reise-liste"); await page.click(".pl-saved a.tap"); await page.waitForSelector(".rj .pf-car"); eq(await page.evaluate(() => location.hash), "#/reise/300");
  const t = (await page.textContent(".rj")).replace(/\s+/g, " "); ok(t.includes("+6") && t.includes("+11") && t.includes("neu Gleis 4") && t.includes("4 Min. umsteigen") && t.includes("Richtung Romanshorn"), t);
  ok(await page.locator(".rj [data-plck='300:0']").isVisible()); eq(await page.locator(".rj-l[aria-current]").count(), 1); ok(t.includes("Modul: Wagen") && t.includes("Deklassiert: Wagen"), t);
  await shot(page, "78-reise-seite"); eq(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, "läuft über");
  // zugeklappt bleibt zugeklappt, auch nach dem Neuzeichnen
  await page.click(".rj-fz summary"); await page.evaluate(async () => (await import(new URL("js/store.js", document.baseURI).href)).emit()); await page.waitForTimeout(200); eq(await page.locator(".rj-fz[open]").count(), 0);
  // Ausfall
  log.ojp.stationboard[0].cancelled = true; await page.goto(BASE + "?1#/reise/300"); await page.waitForSelector(".rj-l.gone"); eq(await page.textContent(".rj-top .rj-s"), "IC8 fällt aus".replace("IC8", (await page.textContent(".rj-l .ln")).trim())); eq(await page.locator(".rj [data-plck]").count(), 0);
  await shot(page, "78-reise-ausfall"); await page.click(".rj-top .btn"); await page.waitForSelector(".pl-swap"); ok((await page.textContent(".pl-swap")).includes("Ersatz für")); eq(log.errors, []); await ctx.close();
});

await test("Reise ändern: gleicher Zug an einem anderen Tag und spätere Verbindung ersetzen die Reise, «Reise behalten» lässt sie", async () => {
  const { ctx, page, log } = await setup(browser); log.plans = []; const now = Date.now(); log.connNow = now; await page.goto(BASE + "#/reise"); await page.waitForSelector("#pfrom");
  await page.fill("#pfrom", "Rapperswil"); await page.fill("#pto", "Bern"); await page.click("[data-plsearch]"); await page.waitForSelector(".pl-c"); await page.click("[data-plc='0']"); await page.click("[data-plsave='0']"); await page.waitForSelector(".pl-saved"); const old = log.plans[0];
  await page.click(".pl-saved a.tap"); await page.click("[data-rj='edit']"); await page.waitForSelector(".pl-swap #pdate"); await page.waitForSelector(".pl-c"); eq(await page.locator(".pl-c").count(), 2, "die eigene Verbindung bleibt in der Liste"); eq(await page.locator("[data-plsave]").count(), 0);
  await shot(page, "79-reise-aendern"); await page.click("[data-plkeep]"); await page.waitForSelector(".rj"); eq(log.plans.length, 1); eq(log.plans[0].id, old.id);
  // Morgen: gleiche Züge sind schon aufgeklappt, ein Tipp ändert die Reise
  await page.click("[data-rj='edit']"); await page.waitForSelector(".pl-c"); const m = new Date(now + 864e5).toLocaleDateString("sv", { timeZone: "Europe/Zurich" }); log.connNow = now + 864e5;
  await page.fill("#pdate", m); await page.click("[data-plsearch]"); await page.waitForSelector("[data-plsave='0']"); ok(log.connHits.at(-1).includes("date=" + m), log.connHits.at(-1));
  await page.click("[data-plsave='0']"); await page.waitForFunction(() => /#\/reise\/\d+$/.test(location.hash) && document.querySelector(".rj")); eq(log.plans.length, 1); ok(log.plans[0].id !== old.id); eq(log.plans[0].legs.map((l) => l.name), old.legs.map((l) => l.name)); ok((await page.textContent(".rj-top")).includes("morgen"));
  // Zurück führt nicht auf die alte Reise, sondern zur Liste
  await page.evaluate((id) => { location.hash = "#/reise/" + id; }, old.id); await page.waitForFunction(() => location.hash === "#/reise" && document.querySelector(".pl-saved")); eq((await page.textContent("body")).includes("gibt es nicht mehr"), false);
  await page.goto(BASE + "?2#/reise/999"); await page.waitForFunction(() => location.hash === "#/reise" && document.body.innerText.includes("gibt es nicht mehr")); eq(log.errors, []); await ctx.close();
});

await test("Reise: gelöschte und neu eingecheckte Fahrt davor; der nächste Zug hängt an der neuen", async () => {
  const { ctx, page, log } = await setup(browser); const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  log.trips.unshift(mk({ id: 41, traveled_on: iso(0).slice(0, 10), from_station: "Bern", to_station: "Zürich HB", train: "1", category: "IC", dep: iso(-70), arr: iso(-5) }));
  const at = (n, x, y) => ({ name: n, coordinate: { x, y } });
  log.plans = [{ id: 300, user_id: ME, from_station: "Bern", to_station: "Uster", dep: iso(-70), arr: iso(25), created_at: iso(-90), legs: [
    { from: { n: "Bern", id: "8507000" }, to: { n: "Zürich HB", id: "8503000" }, dep: iso(-70), arr: iso(-5), name: "1", cat: "IC", dir: "Zürich HB", trip: 40 }, // 40 gelöscht, 41 neu
    { from: { n: "Zürich HB", id: "8503000" }, to: { n: "Uster", id: "8503125" }, dep: iso(10), arr: iso(25), name: "15", cat: "S", num: "15", dir: "Rapperswil SG" }] }];
  log.ojp = { stationboard: [{ name: "S 15", category: "S", number: "15", trainNumber: "19530", operator: "11", to: "Rapperswil SG", stop: { departure: iso(10), platform: "43", delay: 0, prognosis: {} },
    passList: [{ station: at("Zürich HB", 47.3779, 8.5403), departure: iso(10) }, { station: at("Uster", 47.3486, 8.7179), arrival: iso(25) }, { station: at("Rapperswil SG", 47.2249, 8.8167), arrival: iso(45) }] }] };
  await page.goto(BASE + "#/"); await page.click(".m-only .pl-next [data-plck]"); await page.waitForSelector("[data-send]", { timeout: 8000 });
  await page.click("[data-send]"); await page.waitForFunction(() => /#\/(live|fahrt)\//.test(location.hash), null, { timeout: 8000 });
  eq(log.posts.find((x) => x[0] === "trips")?.[1].previous_id, 41); eq(log.errors, []); await ctx.close();
});

await test("Reise: Start in der Nähe, Verspätung und Anschluss in den Treffern, Ausfall beim Aufklappen, frühere und spätere", async () => {
  const { ctx, page, log } = await setup(browser); log.plans = []; const min = 6e4;
  log.connFx = (C) => { const s = C.connections[0].sections.filter((x) => x.journey); s[0].departure.delay = 4; s[0].arrival.delay = 11; s[1].departure.delay = 0; s[1].arrival.delay = 0; };
  await page.goto(BASE + "#/reise"); await page.waitForFunction(() => document.querySelector("#pfrom")?.value, null, { timeout: 8000 });
  ok(/^Rapperswil/.test(await page.inputValue("#pfrom")), "Start: " + await page.inputValue("#pfrom")); eq(await page.locator("[data-plgps]").count(), 0);
  await page.fill("#pto", "Bern"); await page.click("[data-plsearch]"); await page.waitForSelector(".pl-c");
  const row = async (k) => (await page.textContent(`[data-plc='${k}']`)).replace(/\s+/g, " ");
  ok(/\d\d:\d\d \+4 → \d\d:\d\d /.test(await row(0)) && (await row(0)).includes("Anschluss in Zürich HB klappt wohl nicht"), "Verspätung: " + await row(0));
  ok(!/\+|Anschluss/.test(await row(1)), "pünktlich: " + await row(1)); await shot(page, "74-reise-verspaetung");
  // Aufklappen: Tafel sagt, der zweite Treffer fällt aus und der Anschluss hat ein neues Gleis
  const dep = Math.floor((Date.now() + 50 * min) / min) * min, board = (t) => [{ name: "S 15", category: "S", number: "15", trainNumber: "19530", to: "Zürich HB", cancelled: true, stop: { departure: new Date(t).toISOString(), platform: "4", platformPlan: "4", delay: 0, prognosis: {} }, passList: [] }];
  log.ojp = { stationboard: [-1, 0, 1].flatMap((m) => board(dep + m * min)) };
  await page.click("[data-plc='1']"); await page.waitForSelector(".pl-legs .late"); ok((await page.textContent(".pl-legs")).includes("Fällt aus")); ok((await row(1)).includes("S15 fällt aus"), await row(1)); await shot(page, "75-reise-ausfall");
  // Frühere und spätere: die offene bleibt offen, nichts doppelt
  log.connFx = null; const n0 = log.connHits.length; await page.click("[data-plmore='-1']"); await page.waitForFunction(() => document.querySelectorAll(".pl-c").length === 4);
  ok(log.connHits[n0].includes("page=-1"), log.connHits[n0]); ok(await page.locator("[data-plsave='3']").isVisible(), "offene bleibt offen");
  log.connLater = true; await page.click("[data-plmore='1']"); await page.waitForFunction(() => document.querySelectorAll(".pl-c").length === 6);
  await page.click("[data-plmore='1']"); await page.waitForFunction(() => document.querySelector("[data-plmore='1']").disabled && /Spätere/.test(document.querySelector("[data-plmore='1']").textContent)); eq(await page.locator(".pl-c").count(), 6);
  eq(log.errors, []); await ctx.close();
  // Standort nicht erlaubt: nichts von selbst, aber ein Knopf
  const b = await setup(browser, { geo: false }); b.log.plans = []; await b.page.goto(BASE + "#/reise"); await b.page.waitForSelector("[data-plgps]"); await b.page.waitForTimeout(400); eq(await b.page.inputValue("#pfrom"), "");
  await b.ctx.grantPermissions(["geolocation"]); await b.page.click("[data-plgps]"); await b.page.waitForFunction(() => /^Rapperswil/.test(document.querySelector("#pfrom").value)); eq(b.log.errors, []); await b.ctx.close();
});

await test("Reise aus der Mitteilung: «Einchecken» wählt den Zug, «Andere Verbindung» ersetzt die Reise", async () => {
  const { ctx, page, log } = await setup(browser); log.plans = []; await page.goto(BASE + "#/reise"); await page.waitForSelector("#pfrom");
  await page.fill("#pfrom", "Rapperswil"); await page.fill("#pto", "Bern"); await page.click("[data-plsearch]"); await page.waitForSelector(".pl-c"); eq(await page.locator(".pl-c").count(), 2);
  await page.click("[data-plc='0']"); eq((await page.textContent("[data-plsave='0']")).trim(), "Reise speichern"); await page.click("[data-plsave='0']"); await page.waitForSelector(".pl-saved"); const old = log.plans[0];
  // Ersatz für den ersten Zug: ohne diesen Zug, erster Treffer offen, alte Reise geht weg
  await page.goto(BASE + "?1#/reise/ersatz/300/0"); await page.waitForSelector("[data-plsave='0']"); eq(await page.evaluate(() => location.hash), "#/reise"); eq(await page.locator("#pfrom").count(), 0, "ohne Formular");
  const swap = await page.textContent(".pl-swap"); ok(swap.includes("Ersatz für S 15 um") || swap.includes("Ersatz für S15 um"), swap); eq((await page.textContent("[data-plsave='0']")).trim(), "Reise ersetzen"); const n = await page.locator(".pl-c").count(); eq(n, 1, "ohne den ausgefallenen Zug");
  await shot(page, "76-reise-ersatz"); await page.click("[data-plsave='0']"); await page.waitForFunction(() => document.body.innerText.includes("Reise ersetzt")); eq(await page.locator(".pl-saved").count(), 1); eq(await page.locator(".pl-swap").count(), 0);
  eq(log.plans.length, 1); ok(log.plans[0].id !== old.id && log.plans[0].dep !== old.dep, JSON.stringify(log.plans[0]).slice(0, 200)); ok(log.posts.some((x) => x[0] === "plan-delete" && x[1].includes("eq.300")));
  // Schon eingecheckter Zug bleibt in der Reise, ersetzt wird nur der Rest
  log.plans = [{ ...old, legs: old.legs.map((l, i) => (i ? l : { ...l, trip: 2 })) }]; await page.goto(BASE + "?2#/reise/ersatz/300/1"); await page.waitForSelector("[data-plsave='0']"); await page.click("[data-plsave='0']"); await page.waitForFunction(() => document.body.innerText.includes("Reise ersetzt"));
  const neu = log.plans[0]; eq([neu.from_station, neu.legs[0].trip, neu.dep], [old.from_station, 2, old.dep]); ok(neu.legs.length > 1);
  // Einchecken
  log.plans = [old]; await page.goto(BASE + "?3#/reise/einchecken/300/0"); await page.waitForFunction(() => location.hash.startsWith("#/checkin/Rapperswil"));
  log.plans = [{ ...old, legs: old.legs.map((l) => ({ ...l, trip: 2 })) }]; await page.goto(BASE + "?4#/reise/einchecken/300/0"); await page.waitForFunction(() => document.body.innerText.includes("schon eingecheckt"));
  await page.goto(BASE + "?5#/reise/ersatz/999/0"); await page.waitForFunction(() => document.body.innerText.includes("gibt es nicht mehr")); eq(await page.evaluate(() => location.hash), "#/reise"); eq(log.errors, []); await ctx.close();
});

await test("Reise: automatisch einchecken ein- und ausschalten, Check-in vom Server zurücknehmen", async () => {
  const { ctx, page, log } = await setup(browser); const iso = (m) => new Date(Date.now() + m * 6e4).toISOString(), L = (a, b, d, e, o) => ({ from: { n: a }, to: { n: b }, dep: iso(d), arr: iso(e), operator: "SBB", category: "S", number: "15", line: "15", name: "15", ...o });
  log.plans = [{ id: 300, user_id: ME, from_station: "Uster", to_station: "Bern", dep: iso(-5), arr: iso(120), created_at: iso(-90), legs: [L("Uster", "Zürich HB", -5, 15), L("Zürich HB", "Bern", 30, 120)] }];
  await page.goto(BASE + "#/reise/300"); await page.waitForSelector("[data-rjauto]"); eq(await page.isChecked("[data-rjauto]"), false); await shot(page, "79-reise-auto");
  await page.click("[data-rjauto]"); await page.waitForFunction(() => document.body.innerText.includes("checkt sich selbst ein")); eq(log.plans[0].auto, true); ok(await page.isChecked("[data-rjauto]"));
  await page.goto(BASE + "#/reise"); await page.waitForSelector(".pl-saved"); ok((await page.textContent(".pl-saved")).includes("checkt selbst ein"));
  log.plans[0].legs[0].trip = 2; // der Server hat eingecheckt
  await page.goto(BASE + "?1#/reise/zurueck/300/0"); await page.waitForSelector("dialog[open], .sheet"); ok((await page.textContent("body")).includes("Check-in zurücknehmen?")); await shot(page, "79-reise-zurueck");
  await page.getByRole("button", { name: "Zurücknehmen", exact: true }).click(); await page.waitForFunction(() => document.body.innerText.includes("Check-in zurückgenommen"));
  eq([log.plans[0].auto, log.plans[0].legs[0].trip], [false, undefined]); ok(JSON.stringify(log.posts).includes("eq.2"), "Fahrt gelöscht");
  await page.goto(BASE + "?2#/reise/zurueck/300/0"); await page.waitForFunction(() => document.body.innerText.includes("ist nicht eingecheckt")); eq(log.errors, []); await ctx.close();
});

await test("Reise: «Zug verpasst» löscht die Fahrt ohne Rückfrage und sucht ab jetzt weiter, die neue Reise checkt wieder selbst ein", async () => {
  const { ctx, page, log } = await setup(browser); const iso = (m) => new Date(Date.now() + m * 6e4).toISOString(), L = (a, b, d, e, o) => ({ from: { n: a }, to: { n: b }, dep: iso(d), arr: iso(e), operator: "SBB", category: "S", number: "15", line: "15", name: "15", ...o });
  const plan = (o) => ({ id: 300, user_id: ME, from_station: "Rapperswil", to_station: "Bern", dep: iso(-5), arr: iso(120), created_at: iso(-90), auto: true, legs: [L("Rapperswil", "Zürich HB", -5, 15, { trip: 2 }), L("Zürich HB", "Bern", 30, 120)], ...o }), weg = () => JSON.stringify(log.posts).includes("eq.2"), da = (t) => page.waitForFunction((x) => document.body.innerText.includes(x), t);
  // Selber eingecheckt oder schon angekommen: nichts löschen
  const trip = log.trips.find((t) => t.id === 2), det = trip.details; log.plans = [plan()]; await page.goto(BASE + "#/reise/verpasst/300/0"); await da("selber eingecheckt"); ok(!weg());
  trip.details = { ...det, auto: 1 }; log.plans = [plan({ legs: [L("Rapperswil", "Zürich HB", -60, -30, { trip: 2 }), L("Zürich HB", "Bern", 30, 120)] })]; await page.goto(BASE + "?1#/reise/verpasst/300/0"); await da("schon angekommen"); ok(!weg());
  log.plans = [plan()]; await page.goto(BASE + "?2#/reise/verpasst/300/0"); await page.waitForSelector("[data-plsave='0']"); ok(weg(), "Fahrt gelöscht"); eq(await page.locator("dialog[open]").count(), 0);
  eq([log.plans[0].auto, log.plans[0].legs[0].trip], [false, undefined]); ok((await page.textContent(".pl-swap")).includes("Verpasst: S"), await page.textContent(".pl-swap")); await shot(page, "79-reise-verpasst");
  await page.click("[data-plsave='0']"); await da("Reise ersetzt"); eq(log.plans.length, 1); ok(log.plans[0].id !== 300 && log.plans[0].auto, "checkt wieder selbst ein");
  eq(log.errors, []); await ctx.close();
});

await test("Reise: Rückreise, Teilen als Text mit Link, geteilte Reise öffnen und speichern", async () => {
  const { ctx, page, log } = await setup(browser); log.plans = []; await page.addInitScript(() => { navigator.share = async (d) => { window.__shared = d; }; }); await page.goto(BASE + "#/reise"); await page.waitForSelector("#pfrom");
  await page.fill("#pfrom", "Rapperswil"); await page.fill("#pto", "Bern"); await page.click("[data-plsearch]"); await page.waitForSelector(".pl-c"); await page.click("[data-plc='0']"); await page.click("[data-plsave='0']"); await page.waitForSelector(".pl-saved");
  await page.click(".pl-saved a"); await page.waitForSelector("[data-rj='share']"); await zeige(page.locator(".rj-acts")); await shot(page, "77-reise-knoepfe"); await page.click("[data-rj='share']"); const text = await page.waitForFunction(() => window.__shared?.text).then((x) => x.jsonValue()), link = text.split("\n").at(-1);
  ok(/^Rapperswil SG → Bern, /.test(text) && text.includes("(Gleis 4)") && text.split("\n").length === 4, text); ok(/#\/reise\/geteilt\/8503110\/8507000\/\d+\/\w+-710\/8503000$/.test(link) && link.length < 150, link);
  const back = async () => { await page.click("[data-rj='back']"); }, kal = () => page.click("[data-rj='cal']");
  const [cal] = await Promise.all([page.waitForEvent("download"), kal()]);
  await back(); await page.waitForFunction(() => document.querySelector("#pfrom")?.value === "Bern"); eq(await page.inputValue("#pto"), "Rapperswil SG"); ok(await page.inputValue("#ptime")); eq(await page.locator(".pl-c").count(), 0, "sucht nicht von selbst");
  // Kalender-Datei
  eq(cal.suggestedFilename(), "reise.ics"); const ics = fs.readFileSync(await cal.path(), "utf8");
  ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && /\r\nDTSTART:\d{8}T\d{6}Z\r\nDTEND:\d{8}T\d{6}Z\r\nSUMMARY:Rapperswil SG → Bern\r\n/.test(ics) && ics.endsWith("END:VCALENDAR\r\n"), ics); ok(ics.split("\r\n").every((l) => Buffer.byteLength(l) <= 75), "Zeilen zu lang"); ok(ics.replace(/\r\n /g, "").includes("#/reise/geteilt/8503110/8507000/"));
  // Schon gespeichert: nicht doppelt
  const h = link.slice(link.indexOf("#")); await page.goto(BASE + "?1" + h); await page.waitForSelector("[data-plsave='0']"); eq(await page.evaluate(() => location.hash), "#/reise"); eq(await page.locator(".pl-c").count(), 1); eq(await page.locator("#pfrom").count(), 0);
  await page.click("[data-plsave='0']"); await page.waitForFunction(() => document.body.innerText.includes("schon gespeichert")); eq(log.plans.length, 1);
  // Bei jemand anderem: speichern
  log.plans = []; await page.goto(BASE + "?2" + h); await page.waitForSelector("[data-plsave='0']"); ok((await page.textContent(".pl-shared")).includes("Geteilte Reise nach Bern")); await page.waitForFunction(() => /CHF|unbekannt/.test(document.querySelector("[data-price='0']")?.textContent || "")); await shot(page, "78-reise-geteilt");
  await page.click("[data-plsave='0']"); await page.waitForSelector(".pl-saved"); eq(log.plans.length, 1); eq(await page.locator(".pl-shared").count(), 0);
  // Verbindung gibt es so nicht mehr, Reise vorbei, Link kaputt
  await page.goto(BASE + "?3" + h.replace(/[^/]+\/[^/]+$/, "1-2")); await page.waitForSelector(".pl-shared"); ok((await page.textContent(".pl-shared")).includes("fährt so nicht mehr")); await page.click("[data-plother]"); await page.waitForSelector("#pfrom"); eq(await page.inputValue("#pfrom"), "Rapperswil SG");
  await page.goto(BASE + "?4#/reise/geteilt/8503110/8507000/1000/710"); await page.waitForFunction(() => document.body.innerText.includes("schon vorbei"));
  await page.goto(BASE + "?5#/reise/geteilt/%E0%A4%A/8507000"); await page.waitForFunction(() => document.body.innerText.includes("nicht vollständig")); eq(log.errors, []); await ctx.close();
});

await test("Reise mit Aufenthalt: Dauer wählen, eine Reise daraus, Seite und Ändern behalten den Aufenthalt", async () => {
  const { ctx, page, log } = await setup(browser); log.plans = []; await page.goto(BASE + "#/reise"); await page.waitForSelector("#pfrom"); eq(await page.locator("[data-plstay]").count(), 0, "ohne Zwischenhalt nichts zu sehen");
  await page.fill("#pfrom", "Rapperswil"); await page.fill("#pto", "Bern"); await page.click("[data-plvia]"); await page.click("[data-plstay='30']"); await page.click("[data-plsearch]"); await page.waitForFunction(() => document.querySelector("#toast")?.textContent.includes("Zwischenhalt für den Aufenthalt"));
  await page.fill("#pvia", "Uster"); eq(await page.getAttribute("[data-plstay='30']", "aria-pressed"), "true"); await page.click("[data-plstay='own']"); eq(await page.evaluate(() => document.activeElement.id), "pstay"); await page.fill("#pstay", "40"); await shot(page, "79-reise-aufenthalt");
  // Der Testserver gibt immer Rapperswil → Bern; der zweite Teil beginnt vier Stunden später
  log.connStay = true; log.connHits = []; await page.click("[data-plsearch]"); await page.waitForSelector(".pl-c"); ok((await page.textContent(".pl-c")).includes("Aufenthalt"), await page.textContent(".pl-c")); eq(log.connHits.map((h) => new URLSearchParams(h).get("via")), log.connHits.map(() => null), "zwei Suchen ohne «über»");
  if (!(await page.locator(".pl-stay").count())) await page.click(".pl-c [data-plc]"); await page.waitForSelector(".pl-stay"); ok(/Aufenthalt in Bern/.test(await page.textContent(".pl-stay"))); await shot(page, "79-reise-aufenthalt-treffer");
  await page.click("[data-plsave]"); await page.waitForSelector(".pl-saved"); const L = log.plans.at(-1).legs; eq(L.map((l) => l.stay || 0), [0, 0, 40, 0]); ok((await page.textContent(".pl-saved")).includes("Aufenthalt"));
  await page.click(".pl-saved a.tap"); await page.waitForSelector(".rj-u"); eq((await page.locator(".rj-u").allTextContents()).filter((t) => /Aufenthalt in Bern/.test(t)).length, 1); await shot(page, "79-reise-aufenthalt-seite");
  await page.click("[data-rj='edit']"); await page.waitForSelector("[data-plkeep]"); await page.waitForFunction(() => document.querySelector(".pl-swap")?.textContent.includes("Mit 40 Min. Aufenthalt in Bern")); await page.waitForSelector(".pl-c"); eq(log.errors, []); await ctx.close();
});
await test("Reise: Zwischenhalt einblenden, über diesen suchen, wieder ohne", async () => {
  const { ctx, page, log } = await setup(browser); log.plans = []; await page.goto(BASE + "#/reise"); await page.waitForSelector("#pfrom"); eq(await page.locator("#pvia").count(), 0);
  await page.fill("#pfrom", "Rapperswil"); await page.fill("#pto", "Bern"); await page.click("[data-plvia]"); await page.waitForSelector("#pvia"); eq(await page.evaluate(() => document.activeElement.id), "pvia"); eq(await page.inputValue("#pto"), "Bern"); eq(await page.locator("[data-plvia]").count(), 0);
  await page.fill("#pvia", "Zürich HB"); await shot(page, "79-reise-ueber"); await page.click("[data-plsearch]"); await page.waitForSelector(".pl-c"); eq(new URLSearchParams(log.connHits.at(-1)).get("via"), "8503110"); // der Testserver findet immer Rapperswil SG; die richtige Nummer prüft AppTest.reiseUeber
  await page.click("[data-plmore='1']"); await page.waitForFunction(() => !document.querySelector("[data-plmore='1']")?.textContent.includes("Sucht")); eq(new URLSearchParams(log.connHits.at(-1)).get("via"), "8503110", "Spätere auch über den Zwischenhalt");
  await page.fill("#pvia", ""); await page.click("[data-plsearch]"); await page.waitForSelector(".pl-c"); eq(new URLSearchParams(log.connHits.at(-1)).get("via"), null); eq(log.errors, []); await ctx.close();
});

await test("Reise: ohne Tabelle Hinweis, Speichern aus, Feed unverändert", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/reise"); await page.waitForSelector("#pfrom");
  await page.waitForSelector(".pl-nodb");
  await page.fill("#pfrom", "Rapperswil"); await page.fill("#pto", "Bern"); await page.press("#pto", "Enter");
  await page.waitForSelector(".pl-c"); await page.click("[data-plc='0']");
  ok(await page.locator("[data-plsave='0']").isDisabled(), "Speichern aus");
  await page.goto(BASE + "#/"); await page.waitForSelector(".trip, .empty");
  eq(await page.locator(".pl-next").count(), 0);
  eq(log.errors.filter((e) => !/plans/.test(e)), []); await ctx.close();
});

await test("Pünktlichkeit: echte Ankunft wird nach der Fahrt gespeichert", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const stops = [st("Rapperswil", 47.2266, 8.8184, iso(-40)), st("Zürich HB", 47.3779, 8.5403, iso(-3))];
  log.trips.unshift(mk({ id: 21, category: "S", train: "7", traveled_on: today, dep: iso(-40), arr: iso(-3), stops, route: stops.map((s) => s.c), details: { ojp: { j: "J1", d: today } } }),
    mk({ id: 23, category: "S", train: "7", traveled_on: "2026-12-01", dep: "2026-12-01T07:00:00Z", arr: "2026-12-01T07:30:00Z", delay_min: 6, stops, details: { rt: { d: 6 } } }));
  const c = (name, plan, late) => ({ name, ref: "x", order: 0, arr: iso(plan), arrEst: iso(plan + late), dep: iso(plan), depEst: iso(plan + late), quay: "1", quayPlan: "1", notServiced: false });
  log.ojpLive = { cancelled: false, calls: [c("Rapperswil", -40, 0), c("Zürich HB", -3, 2)], situations: [] };
  await page.goto(BASE);
  for (let i = 0; i < 40 && !log.posts.some((q) => q[0] === "trips-patch"); i++) await page.waitForTimeout(250);
  const [, row] = log.posts.find((q) => q[0] === "trips-patch") || [, null];
  ok(row, "nicht gespeichert"); eq(row.delay_min, 2); eq(row.details.rt.d, 2); eq(row.details.ojp.j, "J1");
  await page.goto(BASE + "#/ich"); await page.waitForSelector("[data-ptab='stat']"); await page.click("[data-ptab='stat']"); await page.waitForSelector(".ring");
  const card = (await page.locator(".card", { hasText: "Pünktlichkeit" }).first().textContent()).replace(/\s+/g, " ");
  ok(card.includes("weniger als 5 Min."), "Statistik: " + card); eq(await page.locator("text=Nach Linie").count(), 0);
  eq(log.errors, []); await ctx.close();
});

await test("Live-Abfahrtstafel: Bahnhof per GPS, Gleisänderung, Ausfall, Tippen checkt ein", async () => {
  const { ctx, page, log } = await setup(browser);
  const isoS = (m) => new Date(Date.now() + m * 6e4).toISOString().slice(0, 17) + "00+00:00";
  const row = (name, cat, num, to, m, o = {}) => ({ name, category: cat, number: num, operator: "11", to, stop: { departure: isoS(m), platform: o.pl || "2", platformPlan: o.plan || o.pl || "2", delay: o.delay || 0, prognosis: {} }, cancelled: !!o.gone,
    passList: [{ station: { name: "Rapperswil SG" }, arrival: null, departure: isoS(m), delay: 0, platform: "2" }, { station: { name: to }, arrival: isoS(m + 35), departure: null, delay: 0, platform: null }] });
  log.ojp = { stationboard: [row("S 7", "S", "7", "Winterthur", 4, { pl: "3", plan: "1", delay: 2 }), row("S 5", "S", "5", "Zug", 8, { gone: true }), row("IR 35", "IR", "35", "Chur", 12)] };
  await page.goto(BASE + "#/abfahrten"); await page.waitForSelector(".bd-row", { timeout: 10000 });
  eq(await page.locator(".bd-row").count(), 3);
  const t1 = (await page.textContent(".bd-row >> nth=0")).replace(/\s+/g, " ");
  ok(t1.includes("Winterthur") && t1.includes("+2 Min.") && t1.includes("Gleis3 1"), "Zeile 1: " + t1);
  ok(await page.$(".bd-row >> nth=0 >> .bd-pl.chg"), "Gleisänderung nicht markiert");
  ok((await page.textContent(".bd-row >> nth=1")).includes("fällt aus"), "Ausfall fehlt");
  ok(/(^|\s)[5-7]Min\./.test(t1), "«in X Min.» (4 Min. + 2 Min. Verspätung) fehlt: " + t1);
  ok(await page.locator("[data-near]").count() >= 2, "Bahnhöfe in der Nähe fehlen");
  eq(await page.locator("[data-mode]").count(), 0, "nur Züge: keine Filter-Knöpfe");
  eq(await page.textContent(".ck-st h2"), "Rapperswil SG");
  eq([...new Set(log.ojpHits)].sort(), ["8503110", "8503667", "8576090", "8591746"], "vier Halte bis 300 m");
  ok(log.ojpT.every((t) => t === "all"), "alle Verkehrsmittel: " + log.ojpT);
  eq(await page.textContent("header h1"), "Abfahrten");
  await page.waitForTimeout(300); await shot(page, "50-abfahrtstafel");
  await page.click(".bd-row >> nth=2"); await page.waitForSelector("[data-x]", { timeout: 8000 });
  await page.click("[data-x]:last-of-type"); await page.waitForSelector("[data-send]"); await page.click("[data-send]");
  await page.waitForFunction(() => location.hash.startsWith("#/live/")); // fährt in 12 Min.
  const [, r] = log.posts.find((q) => q[0] === "trips"); eq(r.category, "IR"); eq(r.to_station, "Chur");
  eq(log.errors, []); await ctx.close();
});

await test("Karte: laufende Fahrten als Punkt, gleicher Zug zusammen, private fremde Fahrt nicht", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const run = { traveled_on: today, dep: iso(-10), arr: iso(20), route: [[47.2266, 8.8184], [47.3, 8.7], [47.3779, 8.5403]], stops: [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Zürich HB", 47.3779, 8.5403, iso(20))] };
  const bern = { traveled_on: today, dep: iso(-5), arr: iso(25), route: [[46.949, 7.439], [46.75, 7.63]], stops: [st("Bern", 46.949, 7.439, iso(-5)), st("Thun", 46.755, 7.629, iso(25))] };
  log.trips.unshift(mk({ id: 21, ...run }), mk({ id: 22, user_id: FRIEND, rider: "Mia", ...run }), mk({ id: 23, user_id: FRIEND, rider: "Mia", is_private: true, ...run }), mk({ id: 24, user_id: FRIEND, rider: "Mia", ...bern }));
  await page.goto(BASE + "#/karte"); await page.waitForSelector('[data-s="live"]');
  await page.click('[data-s="live"]');
  await page.waitForSelector(".livepin");
  eq(await page.locator(".livepin").count(), 2);
  eq(await page.locator(".livepin.own").count(), 1);
  eq(await page.textContent(".livepin.own .livecount"), "2");
  const sum = await page.textContent("#msum");
  ok(sum.includes("3 Fahrten gerade unterwegs"), "Zusammenfassung: " + sum);
  await page.waitForFunction(() => document.querySelector('[data-s="live"]').textContent.includes("(3)"), null, { timeout: 4000 }).catch(() => { throw new Error("Anzahl im Knopf fehlt"); });
  await page.waitForTimeout(400); await shot(page, "42-karte-unterwegs");
  await page.click(".livepin.own"); await page.waitForSelector(".livelist a");
  eq(await page.locator(".livelist a").count(), 2);
  await page.click('.livelist a[href="#/fahrt/22"]');
  await page.waitForFunction(() => location.hash === "#/fahrt/22");
  await page.goto(BASE + "#/karte"); await page.waitForSelector(".livepin:not(.own)");
  await page.click(".livepin:not(.own)"); await page.waitForSelector(".mapinfo a[href='#/fahrt/24']");
  await page.click(".mapinfo a[href='#/fahrt/24']");
  await page.waitForFunction(() => location.hash === "#/fahrt/24");
  eq(log.errors, []); await ctx.close();
});

await test("Preis fremder Fahrt wird nicht angezeigt", async () => {
  const { ctx, page } = await setup(browser);
  await page.goto(BASE + "#/fahrt/3"); await page.waitForSelector("#tmap");
  ok(!(await page.textContent("main")).includes("CHF"), "Preis sichtbar"); await ctx.close();
});

await test("Check-in: Suche → Abfahrt → Ausstieg → Fahrzeug wählen → speichern", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  await shot(page, "04-checkin-start");
  await page.fill("#q", "Rapperswil"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-j]"); await shot(page, "05-checkin-board");
  eq(await page.locator("[data-j]").count(), 8);
  await page.locator("[data-filter='fern']").count() === 0 || ok(false, "Filter dürfte bei reinem S/IR-Board nicht Fernverkehr zeigen");
  await page.click("[data-j='4']"); // IR 32 St. Gallen
  await page.waitForSelector("[data-x]"); await shot(page, "06-checkin-exit");
  await page.fill("#xq", "Wattw"); await page.waitForSelector("[data-x]");
  await page.click("[data-x]");
  await page.waitForSelector("[data-send]"); await page.waitForSelector("[data-u='502 015']");
  await page.click("[data-u='502 015']");
  ok((await page.textContent("#veh")).includes("FV-Dosto"), "Typ nicht erkannt");
  ok(!(await page.textContent("#veh")).includes("508"), "Wagen darf nicht als Fahrzeug erscheinen");
  await shot(page, "07-checkin-confirm");
  await page.click("#more summary"); eq(await page.locator("#d-tags, #d-seat, #d-delay, #d-event, #d-evon").count(), 0, "nur das Nötige"); await page.check("#d-checked");
  await page.click("[data-send]");
  await page.waitForFunction(() => location.hash.startsWith("#/fahrt/"));
  const [, row] = log.posts.find((p) => p[0] === "trips");
  eq(row.vehicle_numbers, ["502 015"]); eq(row.from_station, "Rapperswil SG"); eq(row.category, "IR"); eq(row.train, "2031"); eq(row.details.line, "32", "Linie (IR32) gespeichert, nicht nur die Zugnummer");
  ok(row.stops.length >= 2 && row.stops.every((s) => s.n), "Halte unvollständig"); ok(row.km > 0, "km fehlt");
  ok(!("event_id" in row) && Number.isInteger(row.delay_min) && row.delay_min >= 0, "Verspätung"); eq(row.details.checked, true);
  eq(log.errors, []); await ctx.close();
});

await test("Träwelling verbinden (Login mit PKCE) und gleichzeitig dort einchecken", async () => {
  const { ctx, page, log } = await setup(browser);
  const J = (r, b, status = 200) => r.fulfill({ status, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type", "content-type": "application/json" }, body: JSON.stringify(b) });
  const tw = { auth: null, token: null, checkin: null, bearer: [] };
  await page.route("https://traewelling.de/**", async (r) => {
    const req = r.request(), u = new URL(req.url());
    if (req.method() === "OPTIONS") return J(r, {}, 204);
    if (u.pathname === "/oauth/authorize") { tw.auth = Object.fromEntries(u.searchParams); return r.fulfill({ status: 302, headers: { location: `${BASE}?code=abc123&state=${u.searchParams.get("state")}` } }); }
    if (u.pathname === "/oauth/token") { tw.token = Object.fromEntries(new URLSearchParams(req.postData())); return J(r, { access_token: "tok-1", refresh_token: "ref-1", expires_in: 3600 }); }
    tw.bearer.push(req.headers().authorization);
    if (u.pathname === "/api/v1/auth/user") return J(r, { data: { username: "testperson" } });
    if (u.pathname === "/api/v1/trains/station/nearby") return J(r, { data: { id: +u.searchParams.get("latitude") > 47.3 ? 22 : 11, name: "X" } });
    if (u.pathname === "/api/v1/station/11/departures") {
      const row = log.posts.filter((p) => p[0] === "trips").at(-1)[1];
      return J(r, { data: [{ tripId: "trip-ir32", line: { name: "IR 32", fahrtNr: row.train }, plannedWhen: row.dep, when: row.dep, cancelled: false }, { tripId: "other", line: { name: "S 5", fahrtNr: "1" }, plannedWhen: row.dep, when: row.dep }] });
    }
    if (u.pathname === "/api/v1/trains/trip") {
      const row = log.posts.filter((p) => p[0] === "trips").at(-1)[1], A = row.stops[0], B = row.stops.at(-1);
      tw.trip = u.searchParams.get("hafasTripId"); tw.arr = new Date(Date.parse(row.arr) + 6e4).toISOString();
      const h = (id, s, a, d) => ({ station: { id, name: s.n, latitude: s.c[0], longitude: s.c[1] }, arrivalPlanned: a, departurePlanned: d });
      return J(r, { data: { stopovers: [h(111, A, null, row.dep), h(222, B, tw.arr, null)] } });
    }
    if (u.pathname === "/api/v1/trains/checkin") { tw.checkin = JSON.parse(req.postData()); return J(r, { data: { status: { id: 777 } } }, 201); }
    return J(r, { message: "?" }, 404);
  });
  await page.goto(BASE + "#/einstellungen/traewelling"); await page.waitForSelector("[data-trwlcon]");
  await page.click("[data-trwlcon]");
  await page.waitForSelector("#trwlmirror");
  eq([tw.auth.client_id, tw.auth.code_challenge_method, tw.auth.scope, tw.auth.response_type], ["498", "S256", "read-statuses write-statuses", "code"]);
  eq([tw.token.grant_type, tw.token.code, tw.token.client_id], ["authorization_code", "abc123", "498"]);
  ok(tw.token.code_verifier?.length >= 43 && !("client_secret" in tw.token), "PKCE ohne Geheimnis");
  eq(tw.token.redirect_uri, tw.auth.redirect_uri);
  eq(await page.evaluate(() => location.search + location.hash), "#/einstellungen/traewelling", "Adresse aufgeräumt");
  ok((await page.textContent("#trwlcard")).includes("@testperson"), "verbunden als");
  for (let k = 0; k < 20 && !log.link; k++) await page.waitForTimeout(100); eq([log.link?.access, log.link?.username], ["tok-1", "testperson"], "im Konto gespeichert");
  // Check-in mit «Auch bei Träwelling»
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  await page.fill("#q", "Rapperswil"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-j]"); await page.click("[data-j='4']");
  await page.waitForSelector("[data-x]"); await page.fill("#xq", "Wattw"); await page.waitForSelector("[data-x]"); await page.click("[data-x]");
  await page.waitForSelector("[data-send]");
  ok(await page.isChecked("#d-trwl"), "Schalter an");
  await page.click("[data-send]");
  await page.waitForFunction(() => location.hash.startsWith("#/fahrt/"));
  await page.waitForFunction(() => document.body.textContent.includes("Auch bei Träwelling eingecheckt"));
  eq([tw.checkin.tripId, tw.checkin.lineName, tw.checkin.start, tw.checkin.destination, tw.checkin.arrival, tw.checkin.visibility], ["trip-ir32", "IR 32", 111, 222, tw.arr, 0], "Halte und Zeiten vom Träwelling-Zug");
  ok(tw.bearer.every((b) => b === "Bearer tok-1"), "Token mitgeschickt");
  await page.waitForFunction(() => true); await page.waitForTimeout(300);
  const patch = log.posts.find((p) => p[0] === "trips-patch"); ok(patch && patch[1].details.trwl === 777, "Träwelling-ID gespeichert");
  // Trennen
  await page.goto(BASE + "#/einstellungen/traewelling"); await page.click("[data-trwloff]"); await page.waitForSelector("[data-trwlcon]");
  eq(log.errors, []); await ctx.close();
});

await test("Träwelling: App startet während des Sendens neu, Check-in wird nachgeholt und nicht doppelt gemacht", async () => {
  for (const arrived of [false, true]) {
    const { ctx, page, log } = await setup(browser); let hang = true; const got = [];
    await page.addInitScript(() => localStorage.setItem("komposition-trwl", JSON.stringify({ access: "tok-1", refresh: null, exp: Date.now() + 3e6, user: "testperson" })));
    await page.route("https://traewelling.de/**", (r) => {
      const q = r.request(), u = new URL(q.url()), p = u.pathname, h = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type", "content-type": "application/json" };
      const J = (b, status = 200) => r.fulfill({ status, headers: h, body: JSON.stringify(b) }), row = log.posts.filter((x) => x[0] === "trips").at(-1)?.[1];
      if (q.method() === "OPTIONS") return J({}, 204);
      if (p.endsWith("/statuses")) return J({ data: arrived ? [{ id: 901, checkin: { origin: { station: { name: "Rapperswil" }, departurePlanned: row.dep }, destination: { station: { name: "Wattwil" }, arrivalPlanned: row.arr } } }] : [], links: { next: null } });
      if (p.endsWith("/nearby")) return J({ data: { id: +u.searchParams.get("latitude") > 47.3 ? 22 : 11, name: "X" } });
      if (p.endsWith("/departures")) return J({ data: [{ tripId: "t1", line: { name: "IR 32", fahrtNr: row.train }, plannedWhen: row.dep, when: row.dep }] });
      if (p.endsWith("/trains/trip")) return J({ message: "x" }, 502);
      if (p.endsWith("/checkin")) { got.push(JSON.parse(q.postData())); return hang ? undefined : J({ data: { status: { id: 902 } } }, 201); }
      return J({}, 404);
    });
    await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q"); await page.fill("#q", "Rapperswil"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
    await page.waitForSelector("[data-j]"); await page.click("[data-j='4']"); await page.waitForSelector("[data-x]"); await page.fill("#xq", "Wattw"); await page.waitForSelector("[data-x]"); await page.click("[data-x]");
    await page.waitForSelector("[data-send]"); await page.click("[data-send]"); for (let i = 0; i < 50 && !got.length; i++) await page.waitForTimeout(100);
    eq(got.length, 1, "Senden hat begonnen"); hang = false; await page.reload();
    await page.waitForFunction(() => localStorage.getItem("komposition-trwl-wait") === null);
    eq(got.length, arrived ? 1 : 2, arrived ? "schon angekommen: nur verknüpft" : "nochmals gesendet");
    eq([...new Set(log.posts.filter((p) => p[0] === "trips-patch" && p[1].details?.trwl).map((p) => p[1].details.trwl))], [arrived ? 901 : 902]);
    await page.reload(); await page.waitForTimeout(800); eq(got.length, arrived ? 1 : 2, "danach nichts mehr"); eq(log.errors, []); await ctx.close();
  }
});

await test("Alle Fahrten zu Träwelling senden: abgleichen, Vorschau, echter Zug oder eigene Fahrt", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false });
  const J = (r, b, status = 200) => r.fulfill({ status, headers: { "access-control-allow-origin": "*", "content-type": "application/json" }, body: JSON.stringify(b) });
  const tw = { created: [], checkins: [] };
  await page.addInitScript(() => localStorage.setItem("komposition-trwl", JSON.stringify({ access: "tok-1", refresh: "ref-1", exp: Date.now() + 3e6, user: "testperson" })));
  await page.route("https://traewelling.de/**", async (r) => {
    const req = r.request(), u = new URL(req.url());
    if (req.method() === "OPTIONS") return J(r, {}, 204);
    if (u.pathname === "/api/v1/user/testperson/statuses") return J(r, { data: [{ id: 1, checkin: { origin: { departurePlanned: "2026-10-12T08:00:30+02:00" } } }], links: { next: null } }); // = Fahrt 1 (06:00Z)
    if (u.pathname.startsWith("/api/v1/polyline/")) return J(r, { data: { features: [] } });
    if (u.pathname === "/api/v1/trains/station/nearby") return J(r, { data: { id: Math.round(+u.searchParams.get("latitude") * 100), name: "X" } });
    if (/^\/api\/v1\/station\/\d+\/departures$/.test(u.pathname)) {
      const when = Date.parse(u.searchParams.get("when")) + 5 * 6e4;
      return J(r, { data: when === Date.parse("2026-11-30T10:00:00Z") ? [{ tripId: "real-563", line: { name: "IC 3", fahrtNr: "563" }, plannedWhen: "2026-11-30T11:00:00+01:00" }] : [] });
    }
    if (u.pathname === "/api/v1/trips" && req.method() === "POST") { const b = JSON.parse(req.postData()); tw.created.push(b); return J(r, { data: { tripId: "man-" + tw.created.length, lineName: b.lineName } }, 201); }
    if (u.pathname === "/api/v1/trains/checkin") { const b = JSON.parse(req.postData()); tw.checkins.push(b); return J(r, { data: { status: { id: 900 + tw.checkins.length } } }, 201); }
    return J(r, { message: "?" }, 404);
  });
  await page.goto(BASE + "#/einstellungen/traewelling"); await page.click("[data-topush]");
  await page.click("[data-pscheck]"); await page.waitForSelector("[data-psgo]");
  const own = log.trips.filter((t) => t.user_id === ME && t.dep && t.arr && Date.parse(t.dep) < Date.now());
  const pv = (await page.textContent(".set")).replace(/\s+/g, " ");
  ok(pv.includes(`${own.length - 1} Fahrten fehlen bei @testperson`) && pv.includes("1 schon dort"), "Vorschau: " + pv.slice(0, 200));
  log.trips = log.trips.map((t) => (t.user_id === ME ? { ...t, details: { ...t.details, neben: "bleibt" } } : t)); // nach der Vorschau von anderswo ergänzt
  await page.click("[data-psgo]"); await page.waitForSelector("text=Fertig ✓", { timeout: 30000 });
  eq(tw.checkins.length, own.length - 1, "alle fehlenden eingecheckt");
  const real = tw.checkins.find((c) => c.tripId === "real-563"); ok(real, "echter Zug gefunden"); eq(real.lineName, "IC 3");
  eq(tw.created.length, own.length - 2, "Rest als eigene Fahrt");
  ok(tw.created.every((b) => b.originId && b.destinationId && b.category && b.lineName), "eigene Fahrt vollständig");
  const P = log.posts.filter((p) => p[0] === "trips-patch").map((p) => p[1].details); // {…, sc: 1} = Zwischenhalte im Hintergrund geprüft
  eq(new Set(P.map((d) => d.trwl).filter(Boolean)).size, own.length, "Träwelling-IDs gespeichert, auch für die schon vorhandene");
  ok(P.some((d) => d.trwl > 900 && d.neben === "bleibt"), "inzwischen Ergänztes geht beim Speichern der Nummer verloren: " + JSON.stringify(P));
  ok((await page.textContent(".set")).includes("Zug gefunden"));
  eq(log.errors, []); await ctx.close();
});

await test("Eigene Fahrt bei Träwelling: mit Zwischenhalten, abgelehnt ohne, Grund wird gemeldet", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); const made = []; let refuse = false;
  await page.addInitScript(() => localStorage.setItem("komposition-trwl", JSON.stringify({ access: "tok-1", refresh: null, exp: Date.now() + 3e6, user: "testperson" })));
  await page.route("https://traewelling.de/**", (r) => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, h = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type", "content-type": "application/json" };
    const J = (b, status = 200) => r.fulfill({ status, headers: h, body: JSON.stringify(b) });
    if (q.method() === "OPTIONS") return J({}, 204);
    const la = +u.searchParams.get("latitude");
    if (p.endsWith("/nearby")) return J({ data: { id: Math.round(la * 100), name: { 4700: "Adorf", 4710: "Bedorf", 4720: "Cedorf", 4740: "Dedorf" }[Math.round(la * 100)], latitude: la === 47.2 ? 47.3 : la, longitude: 8.5 } }); // Cedorf liegt dort 11 km daneben
    if (p.endsWith("/departures")) return J({ message: "weg" }, 502);
    if (p.endsWith("/trips")) { const b = JSON.parse(q.postData()); made.push(b); return refuse && b.stopovers ? J({ message: "nein" }, 400) : J({ data: { tripId: "man-1", lineName: "S 4" } }, 201); }
    return J({ data: { status: { id: 5 } } }, 201);
  });
  await page.goto(BASE + "#/einstellungen");
  const push = () => page.evaluate(async () => (await import(location.origin + "/js/traewelling.js")).pushTrip({ category: "S", train: "4", dep: "2026-12-22T10:00:00Z", arr: "2026-12-22T10:40:00Z", from_station: "Adorf", to_station: "Dedorf",
    stops: [["Adorf", 47], ["Bedorf", 47.1], ["Cedorf", 47.2], ["Dedorf", 47.4]].map(([n, la]) => ({ n, c: [la, 8.5] })) }, new Map()));
  eq(await push(), { ok: true, id: 5, how: "eigen", note: "Abfahrten: weg" });
  eq(made[0].stopovers, [{ stationId: 4710, arrival: "2026-12-22T10:10:00.000Z", departure: "2026-12-22T10:10:00.000Z" }], "falscher Halt fällt weg");
  refuse = true; eq((await push()).ok, true); eq(made.slice(1).map((b) => !!b.stopovers), [true, false], "abgelehnt: ohne Zwischenhalte");
  await page.waitForTimeout(100); await ctx.close();
});

await test("Pünktlichkeit: Karte im Profil; Soll/Ist-Ankunft in der Fahrt", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/ich"); await page.waitForSelector("[data-ptab='stat']"); await page.click("[data-ptab='stat']"); await page.waitForSelector(".ring");
  ok(/weniger als 5 Min\. Verspätung/.test(await page.textContent("main")), "Karte fehlt");
  await zeige(page.locator(".ring")); await shot(page, "16-puenktlichkeit");
  await page.waitForSelector(".cal i"); ok((await page.locator(".cal i").count()) > 300, "Kalender-Raster fehlt");
  await page.selectOption("[data-calm]", "km"); await page.waitForSelector(".cal i[title*=' km']");
  ok((await page.evaluate(() => localStorage.getItem("komposition-cal-metric"))) === "km", "Anzeige nicht gespeichert");
  await zeige(page.locator(".cal")); await shot(page, "18-kalender");
  await page.goto(BASE + "#/fahrt/1"); await page.waitForSelector(".was"); await page.evaluate(() => window.scrollTo(0, 0)); await shot(page, "17-fahrt-soll-ist");
  ok((await page.textContent(".times")).includes("08:40"), "Plan-Ankunft fehlt");
  eq(log.errors, []); await ctx.close();
});

await test("Importierte Fahrt ohne Strecke: echter Zugverlauf und Zwischenhalte im Hintergrund", async () => {
  const { ctx, page, log } = await setup(browser);
  const i1 = log.trips.findIndex((t) => t.id === 1), S0 = log.trips[i1].stops;
  log.trips[i1] = { ...log.trips[i1], category: "S", route: null, km: 33, stops: [{ n: S0[0].n, c: S0[0].c, t: "2026-12-01T09:00:00Z" }, { n: S0[1].n, c: S0[1].c, t: "2026-12-01T09:26:00Z" }], dep: "2026-12-01T09:00:00Z", arr: "2026-12-01T09:26:00Z", train: "18520", details: { viaduct: "77", line: "5" } };
  log.trips = log.trips.map((t) => (t.id === 1 ? t : { ...t, route: [[47.2, 8.8], [47.3, 8.6], [47.37, 8.54]], details: { ...t.details, rv: 99 } })); // die anderen sind fertig: Hier geht es nur um die importierte
  const L0 = log.trips[i1];
  log.routeResp = { km: 26, line: [S0[0].c, S0[1].c], straight: 1, failed: 0 };
  const enc = (L) => { let s = "", p = [0, 0]; for (const c of L) for (const k of [0, 1]) { const v = Math.round(c[k] * 1e6); let d = v - p[k]; p[k] = v; d = d < 0 ? ~(d << 1) : d << 1; while (d >= 32) { s += String.fromCharCode((32 | (d & 31)) + 63); d >>= 5; } s += String.fromCharCode(d + 63); } return s; };
  const [a, b] = [S0[0].c, S0[1].c], L = Array.from({ length: 21 }, (_, i) => [a[0] + (b[0] - a[0]) * i / 20 + Math.sin(i / 20 * Math.PI) * 0.06, a[1] + (b[1] - a[1]) * i / 20]), plans = [];
  await page.route("https://api.transitous.org/api/v5/plan**", (r) => { plans.push(r.request().url()); return r.fulfill({ headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify({ itineraries: [{ legs: [{ mode: "SUBURBAN", routeShortName: "S5", tripShortName: "18520", duration: 1560, intermediateStops: [{ name: "Testhalt", lat: a[0], lon: a[1] + 0.05 }], legGeometry: { points: enc(L), precision: 6 } }] }] }) }); });
  await page.goto(BASE + "#/"); // Feed, nicht Karte
  for (let i = 0; i < 60 && !log.posts.some((q) => q[0] === "trips-patch"); i++) await page.waitForTimeout(250);
  const pt = log.posts.find((q) => q[0] === "trips-patch"); ok(pt, "nichts gespeichert");
  ok(pt[1].route.length > 8, "noch Luftlinie: " + pt[1].route.length); eq(pt[1].details.rv, 5); eq(pt[1].details.viaduct, "77"); eq(plans.length, 1);
  ok(!log.posts.some((q) => q[0] === "route"), "Routing nicht nötig");
  log.patchWait = 1200; // die Fahrt wird unten geöffnet, bevor die Antwort da ist
  // danach die Zwischenhalte (gleiche Abfrage, keine zweite Anfrage), markiert und ohne Uhrzeit
  for (let i = 0; i < 40 && log.posts.filter((q) => q[0] === "trips-patch").length < 2; i++) await page.waitForTimeout(250);
  const p2 = log.posts.filter((q) => q[0] === "trips-patch")[1]; ok(p2, "Halte nicht gespeichert");
  eq(p2[1].stops.map((s) => [s.n, s.x || 0, s.t || ""]), [[L0.stops[0].n, 0, L0.stops[0].t], ["Testhalt", 1, ""], [L0.stops[1].n, 0, L0.stops[1].t]]);
  eq(p2[1].details, { viaduct: "77", line: "5", rv: 5, sc: 1 }); ok(!("km" in p2[1]) && !("route" in p2[1]), "Strecke und km bleiben"); eq(plans.length, 1);
  await page.evaluate(() => { location.hash = "#/fahrt/1"; }); await page.waitForSelector("text=ergänzt aus dem heutigen Fahrplan"); ok((await page.textContent(".tl")).includes("Testhalt")); await shot(page, "ergaenzte-halte");
  eq(log.errors, []); await ctx.close();
});

await test("Fahrt als Bild teilen: Teilen-Menü mit Bild, Text und Link", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.addInitScript(() => {
    window.__shared = null;
    navigator.canShare = (d) => !!d?.files?.length;
    navigator.share = async (d) => { const f = d.files?.[0]; window.__shared = { text: d.text, name: f?.name, type: f?.type, size: f?.size, img: f ? await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(f); }) : null }; };
  });
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-share]");
  await page.click("[data-share]"); await page.waitForFunction(() => window.__shared);
  const sh = await page.evaluate(() => window.__shared);
  eq(sh.type, "image/png"); ok(sh.size > 20000, "Bild zu klein: " + sh.size); eq(sh.name, "komposition-fahrt-2.png");
  ok(sh.text.includes("Zürich HB → Chur") && sh.text.includes("IC 563") && /#\/fahrt\/2$/.test(sh.text), "Text: " + sh.text);
  if (SHOTS) fs.writeFileSync(path.join(SHOTS, "22-fahrt-bild.png"), Buffer.from(sh.img.split(",")[1], "base64"));
  eq(log.errors, []); await ctx.close();
});

await test("Fahrt nachtragen: Datum und Ziel vorab, Züge mit Halt im Ziel zuerst", async () => {
  const { ctx, page, log } = await setup(browser);
  const boards = []; page.on("request", (r) => r.url().includes("/stationboard") && boards.push(decodeURIComponent(r.url())));
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  await page.click("#late summary"); await page.fill("#qdate", "2026-12-01"); await page.fill("#qtime", "08:15"); await page.fill("#qto", "zürich hb"); await shot(page, "19-nachtragen-start");
  await page.fill("#q", "Rapperswil"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-j]"); await shot(page, "20-nachtragen-board");
  ok(boards.some((u) => u.includes("2026-12-01") && u.includes("08:15")), "Datum/Zeit nicht an die Abfahrtstafel gegeben: " + boards.join(" | "));
  eq(await page.locator("[data-j]").count(), 4, "nur Züge mit Halt in Zürich HB");
  ok((await page.textContent("main")).includes("Hält in Zürich HB"), "Filter-Chip fehlt");
  await page.click("[data-filter='alle']"); eq(await page.locator("[data-j]").count(), 8, "alle Züge");
  ok((await page.textContent("main")).includes("letzten 7 Tage"), "Hinweis zu alten Fahrten fehlt"); // 2026-12-01 ist mehr als 7 Tage her ab heute (17.12.)
  const t1 = new Date(Date.now() - 36e5).toLocaleString("sv", { timeZone: "Europe/Zurich" });
  await page.fill("#wdate", t1.slice(0, 10)); await page.fill("#wtime", t1.slice(11, 16)); await page.waitForFunction(() => !document.body.textContent.includes("letzten 7 Tage"));
  eq(log.errors, []); await ctx.close();
});

await test("Fahrplan-Dienst down: Check-in läuft über den Ersatzdienst", async () => {
  const { ctx, page, log } = await setup(browser);
  const hits = [];
  await page.route("https://transport.opendata.ch/**", (r) => r.abort("connectionreset"));
  await page.route("https://search.ch/**", (route) => {
    const u = new URL(route.request().url()); hits.push(u.pathname);
    const body = u.pathname.endsWith("stationboard.json") ? FX("sc-board.json") : u.searchParams.get("latlon") ? FX("sc-near.json") : FX("sc-loc.json");
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  });
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  const asked = page.waitForResponse((r) => r.url().includes("completion.json")); // erste Treffer kommen vom Gerät, der Dienst ergänzt sie
  await page.fill("#q", "Rapperswil"); await asked; await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-j]");
  ok((await page.textContent("main")).includes("Ersatz-Fahrplan"), "Hinweis auf den Ersatzdienst fehlt");
  ok(hits.some((h) => h.endsWith("completion.json")) && hits.some((h) => h.endsWith("stationboard.json")), "Ersatzdienst nicht benutzt: " + hits.join(","));
  await page.click("[data-j='0']"); await page.waitForSelector("[data-x]"); await page.click("[data-x]:last-of-type");
  await page.waitForSelector("[data-send]"); await page.click("[data-send]");
  await page.waitForFunction(() => location.hash.startsWith("#/fahrt/"));
  const [, row] = log.posts.find((p) => p[0] === "trips");
  eq(row.from_station, "Rapperswil SG"); ok(row.stops.length >= 2 && row.stops.every((x) => x.n), "Halte unvollständig"); ok(/\+0[12]:00$/.test(row.dep), "Abfahrtszeit: " + row.dep);
  eq(row.category, "S"); eq(log.errors, []); await ctx.close();
});

await test("Live-Standort: eigener wird geteilt, fremder als Person auf der Karte, ausschaltbar", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const run = { traveled_on: today, dep: iso(-10), arr: iso(20), route: [[47.2266, 8.8184], [47.3, 8.7], [47.3779, 8.5403]], stops: [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Zürich HB", 47.3779, 8.5403, iso(20))] };
  log.trips.unshift(mk({ id: 21, ...run }), mk({ id: 22, user_id: FRIEND, rider: "Mia", ...run, train: "S 7" }), mk({ id: 23, user_id: FRIEND, rider: "Mia", is_private: true, ...run }));
  log.live = [{ user_id: FRIEND, trip_id: 22, lat: 47.33, lon: 8.62, acc: 12, updated_at: new Date(now - 3e4).toISOString() },
    { user_id: FRIEND, trip_id: 23, lat: 47.1, lon: 8.1, acc: 5, updated_at: new Date().toISOString() }, // private Fahrt: nicht zeigen
    { user_id: "old", trip_id: 22, lat: 47.0, lon: 8.0, acc: 5, updated_at: new Date(now - 36e5).toISOString() }]; // veraltet: nicht zeigen
  await page.goto(BASE + "#/karte"); await page.waitForSelector('[data-s="live"]');
  await page.click('[data-s="live"]');
  await page.waitForFunction(() => document.querySelectorAll(".personpin").length >= 2, null, { timeout: 8000 });
  const ups = () => log.posts.filter((p) => p[0] === "live-POST").map((p) => JSON.parse(p[1])); for (let i = 0; i < 50 && !ups().length; i++) await page.waitForTimeout(100); // der Punkt erscheint, bevor gesendet ist
  const up = ups(); ok(up.length && up[0].trip_id === 21 && Math.abs(up[0].lat - 47.2249) < 1e-3, "eigener Standort nicht gesendet: " + JSON.stringify(up));
  eq(await page.locator(".personpin").count(), 2);
  eq(await page.evaluate(() => [...document.querySelectorAll(".livepin,.personpin")].filter((e) => getComputedStyle(e).position !== "absolute").length), 0, "Punkte liegen am richtigen Ort, nicht untereinander verschoben");
  eq(await page.locator(".personpin.own").count(), 1);
  // Echtzeit: neuer Standort von Mia erscheint ohne Abfrage, Löschen entfernt ihn
  for (let i = 0; i < 40 && !log.rt.length; i++) await page.waitForTimeout(100);
  ok(log.rt.length > 0, "Realtime-Kanal nicht geöffnet");
  const before = await page.locator(".personpin:not(.own)").boundingBox();
  log.rtPush({ user_id: FRIEND, trip_id: 22, lat: 47.36, lon: 8.57, acc: 8, updated_at: new Date().toISOString() });
  await page.waitForFunction((b) => { const e = document.querySelector(".personpin:not(.own)"); const r = e?.getBoundingClientRect(); return r && (Math.abs(r.x - b.x) > 5 || Math.abs(r.y - b.y) > 5); }, before, { timeout: 3000 });
  await page.waitForTimeout(300); await shot(page, "43-karte-standort");
  log.rtPush({ user_id: FRIEND }, "DELETE");
  await page.waitForFunction(() => !document.querySelector(".personpin:not(.own)"), null, { timeout: 3000 });
  await page.goto(BASE + "#/einstellungen"); await page.waitForSelector("#locshare");
  ok(await page.isChecked("#locshare"), "Teilen sollte an sein");
  await page.uncheck("#locshare");
  await page.waitForFunction(() => localStorage.getItem("komp-loc") === "0");
  await page.waitForTimeout(300);
  ok(log.posts.some((p) => p[0] === "live-DELETE"), "Standort nicht gelöscht");
  eq(log.errors, []); await ctx.close();
});

await test("Offizielle Schnittstelle (OJP) liefert die Abfahrtstafel", async () => {
  const { ctx, page, log } = await setup(browser);
  const dep = new Date(Date.now() + 6e5).toISOString().slice(0, 19) + "+00:00", arr = new Date(Date.now() + 18e5).toISOString().slice(0, 19) + "+00:00";
  log.ojp = { stationboard: [{ name: "IC 99", category: "IC", number: "99", operator: "11", to: "Zürich HB", stop: { departure: dep, platform: "3", delay: 0, prognosis: {} },
    passList: [{ station: { name: "Rapperswil SG" }, arrival: null, departure: dep, delay: 0, platform: "3" }, { station: { name: "Zürich HB" }, arrival: arr, departure: null, delay: 0, platform: null }] }] };
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  await page.fill("#q", "Rapperswil"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-j]");
  eq(await page.locator("[data-j]").count(), 1); ok(!(await page.textContent("main")).includes("Ersatz-Fahrplan"), "kein Ersatzhinweis erwartet");
  ok(log.ojpHits?.length >= 1, "OJP-Funktion nicht aufgerufen");
  await page.click("[data-j='0']"); await page.waitForSelector("[data-x]"); await page.click("[data-x]:last-of-type");
  await page.waitForSelector("[data-send]"); await page.click("[data-send]"); await page.waitForFunction(() => location.hash.startsWith("#/live/")); // fährt in 10 Min.
  const [, row] = log.posts.find((q) => q[0] === "trips"); eq(row.category, "IC"); eq(row.to_station, "Zürich HB");
  eq(log.errors, []); await ctx.close();
});

await test("Check-in per Standort", async () => {
  const { ctx, page } = await setup(browser);
  await page.goto(BASE + "#/checkin"); await page.click("[data-gps]");
  await page.waitForSelector("[data-j], [data-hit]"); await ctx.close();
});

await test("Check-in ohne Netz wird vorgemerkt", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#late summary");
  await page.click("#late summary"); await page.click("[data-manual]"); await page.fill("#mfrom", "Bern"); await page.fill("#mto", "Thun");
  log.failNet = true;
  await page.click("[data-send]"); await page.waitForFunction(() => JSON.parse(localStorage.getItem("komposition-queue-v1") || "[]").length > 0, null, { timeout: 5000 }).catch(async () => { throw new Error("nicht vorgemerkt; Toast: " + (await page.textContent("#toast")) + " | " + log.errors.join(";")); });
  const q = await page.evaluate(() => JSON.parse(localStorage.getItem("komposition-queue-v1") || "[]"));
  eq(q.length, 1); ok(q[0].row.from_station && q[0].row.to_station, "Orte"); await ctx.close();
});

await test("Fahrzeugseite und Flottenalbum", async () => {
  const { ctx, page } = await setup(browser);
  await page.goto(BASE + "#/fahrzeug/502%20015"); await page.waitForFunction(() => document.querySelector("main")?.textContent.includes("Mia"));
  ok((await page.textContent("main")).includes("Mia"), "Mia fehlt in Fahrerliste");
  await shot(page, "08-vehicle");
  await page.goto(BASE + "#/fahrzeuge"); await page.waitForSelector(".list a.li"); await shot(page, "09-fleet");
  await page.click("[data-tab='album']"); const al = await page.textContent("main");
  for (const w of ["Giruno", "Traverso", "Astoro", "Walzer", "Tango", "Worbla", "NExT", "Seconda", "Felsenegg", "SZU"]) ok(al.includes(w), "Album ohne " + w);
  ok(/^\s*2\s*Baureihen gesammelt/.test(await page.textContent(".al-top")), await page.textContent(".al-top")); eq(await page.locator(".al-neu a").count(), 2, "zuletzt gesammelt"); ok(await page.locator(".al-c").first().evaluate((x) => x.classList.contains("on")), "Gesammeltes zuerst"); eq(await page.locator(".al-c:not(.on) .pbar").count(), 0, "Balken nur nahe am Ziel"); await shot(page, "09b-album");
  // Suche: nur die passende Bahn bleibt
  await page.fill("#al-q", "matterhorn"); eq(await page.locator("[data-al-op]:visible").count(), 1); ok((await page.textContent("[data-al-op]:visible")).includes("Orion"), "Orion fehlt"); await shot(page, "09b-album-suche");
  await page.fill("#al-q", "xyz"); ok(await page.isVisible("[data-al-none]"), "Hinweis fehlt"); await page.fill("#al-q", "");
  // Filter «Fehlt noch», dann eine Karte öffnen: alle Nummern, keine gefahren
  await page.click("[data-show='fehlt']"); eq(await page.locator(".al-c.on").count(), 0); await page.click("[data-show='hab']"); eq(await page.locator(".al-c").count(), 2);
  await page.locator(".al-c", { hasText: "FV-Dosto" }).click(); await page.waitForSelector(".al-t"); eq((await page.locator(".al-t .on").allTextContents()).sort(), ["004", "015"]); ok(/2 gesammelt\s*· es gibt 62/.test(await page.textContent(".al-d")), "FV-Dosto 2 gesammelt"); await shot(page, "09c-album-karte");
  await page.click("header.top a[data-back]"); await page.click("[data-show='alle']"); await page.locator(".al-c", { hasText: "Walzer" }).click(); await page.waitForSelector(".al-t"); ok((await page.textContent(".al-t")).includes("1003"), "Kachel 1003"); ok((await page.textContent(".al-d")).includes("Fehlt noch"), "Walzer fehlt noch");
  // Fahrt: neu im Album, nur bei der eigenen
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector(".al-new"); ok(/Neu im Album: FV-Dosto\s*2 gesammelt/.test(await page.textContent(".al-new")), await page.textContent(".al-new")); await shot(page, "09d-neu");
  await page.goto(BASE + "#/fahrt/3"); await page.waitForFunction(() => document.querySelector("main")?.textContent.includes("Oberdeck")); eq(await page.locator(".al-new").count(), 0); await ctx.close();
});

await test("Profil, Statistik, Karte, Einstellungen", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/ich"); await page.waitForSelector(".p-big"); await shot(page, "10-profile");
  ok((await page.textContent(".p-big")).includes("Punkte"), "grosse Zahlen fehlen");
  eq(await page.locator(".kpis").count(), 0, "Kacheln gehören in den Reiter Statistik");
  ok((await page.textContent("main")).includes("Abzeichen"), "Übersicht ohne Abzeichen");
  await page.click("[data-ptab='fahrten']"); await page.waitForSelector("[data-ptab='fahrten'].on");
  eq(await page.locator(".p-main .trip").count(), 3, "Reiter Fahrten zeigt nicht alle eigenen Fahrten");
  await page.click("[data-ptab='stat']"); await page.waitForSelector(".cal"); await shot(page, "10b-profile-stat");
  const kp = (await page.textContent(".kpis")).replace(/\s+/g, " ");
  ok(kp.includes("Verspätung total") && kp.includes("Längste Serie") && kp.includes("1 Tag"), "Kacheln: " + kp);
  await page.goto(BASE + "#/profil/" + FRIEND); await page.waitForSelector(".p-big"); ok((await page.textContent("main")).includes("Mia"), "Name");
  await page.goto(BASE + "#/karte"); await page.waitForSelector("#map .leaflet-overlay-pane path"); await shot(page, "11-map");
  await page.goto(BASE + "#/einstellungen/konto"); await page.waitForSelector("#pwform"); await shot(page, "12-settings");
  eq(log.errors, []); await ctx.close();
});

await test("CSV-Import: gleichnamiger Ort in einer anderen Stadt gibt keinen Strich durchs Land und keine doppelte Fahrt", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false });
  const t0 = mk({ id: 1, category: "T", train: "4", from_station: "Freiburg, Johanneskirche", to_station: "Freiburg, H.-von-Stephan-Straße", traveled_on: "2026-11-01", dep: "2026-11-01T13:13:00Z", arr: "2026-11-01T13:16:00Z", stops: [{ n: "Freiburg, Johanneskirche", c: [47.9892, 7.8479] }, { n: "Freiburg, H.-von-Stephan-Straße", c: [47.9863, 7.8368] }] }); log.trips.splice(0, log.trips.length, t0);
  await page.route("https://transport.opendata.ch/v1/locations**", (r) => { const q = new URL(r.request().url()).searchParams.get("query") || "", o = (id, name, x, y) => ({ id, name, icon: "tram", coordinate: { x, y } });
    return r.fulfill({ headers: { "access-control-allow-origin": "*" }, json: { stations: /johannes/i.test(q) ? [o("8000001", "Johanneskirche", 48.8315, 9.1756)] : /stephan/i.test(q) ? [o("8000002", "Heinrich-von-Stephan-Straße", 52.0421, 10.3858)] : /bern/i.test(q) ? [o("8507000", "Bern", 46.9488, 7.4391)] : [o("8507100", "Thun", 46.7548, 7.6296)] } }); });
  await page.goto(BASE + "#/umzug/csv"); await page.waitForSelector("#file", { state: "attached" });
  await page.setInputFiles("#file", { name: "f.csv", mimeType: "text/csv", buffer: Buffer.from("Datum;Von;Nach;Abfahrt;Ankunft;Zug\n01.11.2026;Johanneskirche;Heinrich-von-Stephan-Straße;14:13;14:16;Tram 4\n02.11.2026;Johanneskirche;Heinrich-von-Stephan-Straße;14:13;14:16;Tram 4\n03.11.2026;Bern;Thun;10:00;10:18;IC 6\n") });
  await page.click("[data-doimport]"); await page.waitForFunction(() => /importiert/.test(document.querySelector("#mapping").textContent));
  const text = await page.textContent("#mapping"); ok(text.includes("2 Fahrten importiert, 1 waren schon da") && text.includes("Bei 1 Fahrt war der Ort nicht eindeutig"), text);
  const L = log.posts.filter((p) => /^trips/.test(p[0])).flatMap((p) => p[1]), x = L.find((t) => t.traveled_on === "2026-11-02"), b = L.find((t) => t.traveled_on === "2026-11-03");
  eq([L.length, x.from_station, x.stops.map((s) => s.c), x.km], [2, "Johanneskirche", [null, null], 0]); ok(b.km > 20 && b.km < 35 && b.stops[0].c, "Bern–Thun bleibt: " + b.km);
  eq(log.errors, []); await ctx.close();
});

await test("Einstellungen: Gruppen in fester Reihenfolge; Fahrten übernehmen: CSV-Datei mit Knopf auf Deutsch", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/einstellungen"); await page.waitForSelector(".set");
  eq(await page.$$eval(".set .li b", (l) => l.map((x) => x.textContent.trim())), ["Mitteilungen", "Konto", "Träwelling", "Meine Daten", "Kollegen einladen", "Über Komposition"]); ok(await page.locator("main button:visible").count() < 2, "Übersicht ohne Knöpfe");
  await page.waitForFunction(() => document.querySelector("[data-sub=mitteilungen]").textContent === "Aus auf diesem Gerät"); await shot(page, "12b-settings");
  // Datenschutz-Text zum Standort bleibt erhalten, nur eingeklappt
  ok(!(await page.isVisible("text=kein Verlauf")), "langer Standort-Text sollte eingeklappt sein");
  await page.click("details.more summary"); ok(await page.isVisible("text=kein Verlauf"), "Mehr erfahren");
  // Jede Seite: eigener Titel, Zurück führt zur Übersicht
  for (const [k, t] of [["mitteilungen", "Mitteilungen"], ["konto", "Konto"], ["traewelling", "Träwelling"], ["einladen", "Kollegen einladen"], ["ueber", "Über Komposition"], ["daten", "Meine Daten"]]) {
    await page.click(`.li[href='#/einstellungen/${k}']`); await page.waitForFunction((x) => document.querySelector("header.top h1")?.textContent === x, t); await page.waitForTimeout(300); await shot(page, "12-set-" + k);
    if (k === "konto") ok(await page.evaluate(() => document.querySelector(".set-acc").lastElementChild.matches("[data-out]")), "Abmelden nicht unten in Konto");
    if (k === "daten") break; await page.click("header.top a[aria-label*='ur'], header.top .back, header.top [data-back]"); await page.waitForSelector("#quickck");
  }
  eq(await page.locator("#dev, [data-gpx], [data-ics], #file").count(), 0, "Entfernte Teile"); eq(await page.locator(".mv-cta").count(), 1, "ein Eintrag zum Übernehmen");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("[data-export]")]); eq(dl.suggestedFilename(), "komposition-fahrten.csv");
  await page.click(".mv-cta"); await page.click("[data-mvsrc='csv']");
  ok(await page.isVisible("#filebtn") && !(await page.isVisible("#file")), "eigener Datei-Knopf fehlt"); eq((await page.textContent("#filebtn")).trim(), "CSV-Datei wählen"); await shot(page, "12c-uebernehmen-csv");
  // Import über den eigenen Knopf: Datei wird gelesen und die Spalten-Zuordnung erscheint
  await page.setInputFiles("#file", { name: "fahrten.csv", mimeType: "text/csv", buffer: Buffer.from("Datum;Von;Nach;Abfahrt;Ankunft\n2026-01-02;Bern;Thun;23:50;0:08\n") });
  await page.waitForSelector("[data-doimport]"); eq((await page.textContent("#filename")).trim(), "fahrten.csv");
  await page.click("[data-doimport]"); await page.waitForFunction(() => /1 Fahrten importiert/.test(document.querySelector("#mapping").textContent));
  const im = log.posts.filter((p) => p[0].startsWith("trips")).at(-1)[1]; eq((Array.isArray(im) ? im[0] : im).traveled_on, "2026-01-02"); const ro = Array.isArray(im) ? im[0] : im; eq([ro.dep, ro.arr, ro.stops[0].t, ro.stops.at(-1).t], ["2026-01-02T22:50:00.000Z", "2026-01-02T23:08:00.000Z", "2026-01-02T22:50:00.000Z", "2026-01-02T23:08:00.000Z"], "Uhrzeiten, Ankunft nach Mitternacht");
  eq(log.errors, []); await ctx.close();
});

await test("Profil: Topliste zeigt 5 Einträge, «Alle zeigen» klappt den Rest auf; Abzeichen mit nächstem Ziel", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/ich"); await page.waitForSelector(".p-next");
  const nx = (await page.textContent(".p-next")).replace(/\s+/g, " ");
  ok(nx.includes("Nächstes Ziel") && /\d+\/\d+/.test(nx), "Nächstes Ziel: " + nx);
  eq(await page.locator(".badges .badge.off:visible").count(), 0, "Nicht erreichte Abzeichen sollten eingeklappt sein");
  eq(await page.locator(".p-main .badge:visible, .p-hl, [data-invitef]").count(), 0, "Übersicht: nur das Wichtigste"); await page.click("details[data-sec='badges'] > summary"); await page.waitForSelector(".badges .badge.off", { state: "visible" }); ok(await page.locator(".badges .badge:not(.off):visible").count() > 0, "erreichte Abzeichen");
  await page.click("[data-ptab='stat']"); await page.waitForSelector("details[data-sec='rang']"); ok((await page.textContent(".p-hl")).includes("400 km"), "Längste Fahrt: km fehlen");
  ok(!(await page.isVisible("[data-rank='bhf']")), "Ranglisten sollten zu sein");
  await page.click("details[data-sec='rang'] > summary"); await page.waitForSelector("[data-rank='bhf']", { state: "visible" });
  const rows = () => page.locator("[data-rank='bhf'] .p-rk").count();
  eq(await rows(), 5); ok((await page.textContent("[data-rank='bhf'] [data-allk]")).includes("Alle 6 zeigen"), "Knopf «Alle zeigen»");
  await page.click("[data-rank='bhf'] [data-allk]"); await page.waitForFunction(() => document.querySelectorAll("[data-rank='bhf'] .p-rk").length === 6);
  ok((await page.textContent("[data-rank='bhf'] [data-allk]")).includes("Weniger"), "Weniger zeigen");
  eq(await page.locator("[data-rank]").count(), 2, "nur Strecken und Bahnhöfe"); ok(!(await page.textContent(".p-main")).includes("Wochentag"));
  // Neu zeichnen (andere Anzeige im Kalender) lässt Ranglisten offen
  await page.selectOption("[data-calm]", "min"); await page.waitForSelector(".cal i[title*=' Min.']");
  ok(await page.isVisible("[data-rank='bhf']"), "Ranglisten nach Neuzeichnen zu");
  await zeige(page.locator("[data-rank='bhf']")); await shot(page, "10d-profile-rang");
  eq(log.errors, []); await ctx.close();
});

await test("Karte «Züge» im Ausland: Hinweis, laden erst nahe, Infokarte, U-Bahn fehlt, zu voll, Fehler", async () => {
  const { ctx, page, log } = await setup(browser); await page.clock.install(); const now = await page.evaluate(() => Date.now()), iso = (m) => new Date(now + m * 6e4).toISOString(), { encodePolyline } = await import(path.join(ROOT, "js/lib/transitous.js")).then((m) => m.encodePolyline ? m : { encodePolyline: (P) => { let o = "", a = 0, b = 0; const e = (v) => { v = v < 0 ? ~(v << 1) : v << 1; let s = ""; while (v >= 32) { s += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); }; for (const [x, y] of P) { const i = Math.round(x * 1e5), j = Math.round(y * 1e5); o += e(i - a) + e(j - b); a = i; b = j; } return o; } });
  const zug = (id, name, mode, lat, late) => ({ trips: [{ tripId: id, routeShortName: name }], mode, from: { name: "Bochum Hbf" }, to: { name: "Dortmund Hbf", tz: "Europe/Berlin" }, departure: iso(-10), arrival: iso(10), scheduledDeparture: iso(-10 - (late || 0)), scheduledArrival: iso(10 - (late || 0)), realTime: late !== null, polyline: encodePolyline([[lat, 6.95], [lat, 7.15]]) });
  const list = [zug("a", "ICE 1541", "HIGHSPEED_RAIL", 51.45, 23), zug("b", "RE19 (20000)", "REGIONAL_RAIL", 51.5, null), zug("c", "U35", "SUBWAY", 51.4, 0)]; let code = 200; const asked = [];
  await page.route("https://api.transitous.org/api/v1/map/trips**", (r) => { asked.push(new URL(r.request().url()).searchParams); return r.fulfill({ status: code, headers: { "access-control-allow-origin": "*" }, json: code === 200 ? list : { error: "too many trips" } }); });
  log.trains = { v: "1", days: ["2020-01-01"], ops: ["SBB"], cats: ["IC"], stops: [["Mitte", 46.81, 8.225]], geo: {}, trips: [] }; log.trainRt = { at: 1, v: "1", t: [] };
  await page.goto(BASE + "#/karte"); await page.waitForFunction(() => window.L); await page.evaluate(() => L.Map.addInitHook(function () { window.__m = this; })); await page.goto(BASE + "#/feed"); await page.goto(BASE + "#/karte/zuege");
  const hint = () => page.evaluate(() => { const h = document.querySelector("#mhint"); return h.hidden ? "" : h.textContent; }), to = (c, z) => page.evaluate(([c, z]) => __m.setView(c, z, { animate: false }), [c, z]), sees = (sel, t) => page.waitForFunction(([s, t]) => document.querySelector(s)?.textContent === t, [sel, t]);
  await sees("#msum", "0 Züge unterwegs"); eq(await hint(), "", "über der Schweiz kein Hinweis");
  await to([50.5, 8], 6); await sees("#mhint", "Ausland: näher heranzoomen"); await page.clock.runFor(1500); eq(asked.length, 0, "weit draussen wird nichts geladen"); await shot(page, "11d-ausland-weit");
  await to([51.45, 7.05], 10); await page.clock.runFor(1000); await sees("#msum", "2 Züge in diesem Ausschnitt"); eq(await hint(), ""); eq(asked.length, 1); eq(asked[0].get("zoom"), "10");
  eq((await page.locator(".ztip").allTextContents()).sort(), ["ICE 1541", "RE19"], "Züge mit Namen, ohne U-Bahn"); await shot(page, "11e-ausland-nah");
  await page.clock.runFor(20000); eq(asked.length, 1, "gleicher Ausschnitt: nicht nochmals laden"); await page.clock.runFor(95000); for (let i = 0; i < 20 && asked.length < 2; i++) await page.waitForTimeout(50); eq(asked.length, 2, "veraltet: einmal neu");
  const at = async (i) => { const b = await page.locator("#map").boundingBox(), p = await page.evaluate((i) => { let q = null; __m.eachLayer((l) => { if (l.getTooltip?.()?.getContent() === i) q = __m.latLngToContainerPoint(l.getLatLng()); }); return [q.x, q.y]; }, i); await page.mouse.click(b.x + p[0], b.y + p[1]); await page.waitForFunction((t) => [...document.querySelectorAll(".mapinfo")].at(-1)?.textContent.includes(t), i); return (await page.locator(".mapinfo").last().textContent()).replace(/\s+/g, " "); };
  const A = await at("ICE 1541"); ok(/ICE 1541/.test(A) && /Nächster Halt Dortmund Hbf/.test(A) && /\+23 Min\./.test(A) && /An: \d\d:\d\d \+23′/.test(A) && /Transitous/.test(A), "Infokarte: " + A); await shot(page, "11f-ausland-zug");
  await page.evaluate(() => __m.closePopup()); await page.waitForSelector(".mapinfo", { state: "detached" }); await to([51.47, 7.05], 10); await page.waitForTimeout(300); const B = await at("RE19"); ok(/RE19 · Zug 20000/.test(B) && /nur nach Fahrplan/.test(B), "ohne Echtzeit: " + B); await page.evaluate(() => __m.closePopup());
  await page.click('[data-k="fern"]'); await sees("#msum", "1 von 2 Zügen in diesem Ausschnitt"); await page.click('[data-k=""]');
  code = 422; await to([48.85, 2.35], 10); await page.clock.runFor(1000); await sees("#mhint", "Ausland: noch näher heranzoomen"); const n = asked.length; await page.clock.runFor(30000); eq(asked.length, n, "zu voll: nicht weiter fragen");
  code = 500; await to([45.46, 9.19], 11); await page.clock.runFor(1000); await sees("#mhint", "Züge im Ausland gerade nicht erreichbar"); const k = asked.length; await page.clock.runFor(30000); eq(asked.length, k, "nach Fehler eine Minute Pause");
  await ctx.close();
});

await test("Karte «Züge»: alle Züge mit Verspätung, Filter, Infokarte, ohne Echtzeit und ohne Daten", async () => {
  const { ctx, page, log } = await setup(browser);
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Zurich", dateStyle: "short", timeStyle: "short" }).format(Date.now()), day = fmt.slice(0, 10), min = +fmt.slice(11, 13) * 60 + +fmt.slice(14, 16);
  const noon = +new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", hour: "2-digit", hourCycle: "h23" }).format(Date.parse(day + "T12:00:00Z")) - 12, mid = Date.parse(day + "T00:00:00Z") - noon * 36e5, now = Math.round((Date.now() - mid) / 6e4) || min;
  // Zug 1 steht genau in Kartenmitte (langer Halt), 2 und 3 fahren
  log.trains = { v: "1", days: [day], ops: ["SBB"], cats: ["IC", "S"], stops: [["Mitte", 46.81, 8.225], ["Bern", 46.949, 7.439], ["Chur", 46.853, 9.529]], geo: {},
    trips: [["sj:1", "713", "1", 0, 0, "Chur", 1, now - 30, [1, 0, 5, 90, 2, 60, 0], "t1"], ["sj:2", "19527", "5", 1, 0, "Chur", 1, now - 10, [1, 2, 60, 0], "t2"], ["sj:3", "19529", "5", 1, 0, "Bern", 1, now - 10, [2, 1, 60, 0], "t3"]] };
  log.trainRt = { at: 1, v: "1", t: [[day.replace(/-/g, ""), "sj:1", "t1", 0, [1, 420]], [day.replace(/-/g, ""), "sj:3", "t3", 1, []]] };
  await page.goto(BASE + "#/karte"); await page.click('[data-s="zuege"]');
  await page.waitForFunction(() => /^2 Züge unterwegs$/.test(document.querySelector("#msum").textContent)); // der ausgefallene fehlt
  const box = await page.locator("#map").boundingBox(); await page.waitForTimeout(300);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await page.waitForSelector(".mapinfo");
  await page.waitForTimeout(2300);
  const t = (await page.textContent(".mapinfo")).replace(/\s+/g, " ");
  ok(/IC1 · Zug 713/.test(t) && /Bern → Chur/.test(t) && /\+7 Min\./.test(t) && /SBB/.test(t), "Infokarte: " + t); await shot(page, "11c-karte-zuege");
  await page.click('[data-k="late"]'); eq(await page.textContent("#msum"), "1 von 2 Züge unterwegs");
  eq(await page.locator(".ztip").count(), 0, "Schilder erst nahe"); for (let i = 0; i < 6; i++) { await page.click(".leaflet-control-zoom-in"); await page.waitForTimeout(350); }
  await page.waitForSelector(".ztip"); eq(await page.textContent(".ztip"), "IC1"); await shot(page, "11d-karte-zuege-nah");
  await page.click('[data-k="regio"]'); await page.waitForSelector(".mapinfo", { state: "detached" });
  await page.click('[data-s="meine"]'); eq(await page.locator("[data-k]").count(), 0); ok(!/unterwegs/.test(await page.textContent("#msum")), "Zurück zu Meine");
  eq(log.trainHits.length, 1, "höchstens eine Abfrage pro Minute");
  log.trainRt = null; await page.reload(); await page.goto(BASE + "#/karte/zuege"); await page.waitForFunction(() => /3 Züge unterwegs · nur Fahrplan, ohne Echtzeit/.test(document.querySelector("#msum")?.textContent));
  log.trains = null; await page.reload(); await page.waitForFunction(() => /konnten nicht geladen werden/.test(document.querySelector("#msum")?.textContent));
  await ctx.close();
});
await test("Karte: Schrift kommt erst nach der Karte, die Höhe passt sich an", async () => {
  const { ctx, page } = await setup(browser); await page.goto(BASE + "#/karte"); await page.waitForSelector("#map .leaflet-tile-pane", { state: "attached" }); await page.waitForTimeout(500);
  const gap = () => page.evaluate(() => Math.round(document.querySelector("nav.tabs").getBoundingClientRect().top - document.querySelector("#map").getBoundingClientRect().bottom)); const g = await gap();
  for (const d of [-14, 9]) { await page.evaluate((d) => { const e = document.querySelector("header.top"); e.style.boxSizing = "border-box"; e.style.height = e.offsetHeight + d + "px"; }, d); await page.waitForTimeout(150); eq(await gap(), g, "Abstand zur Leiste"); }
  for (const d of [-9, 17]) { await page.evaluate((d) => { const e = document.querySelector("nav.tabs"); e.style.boxSizing = "border-box"; e.style.height = e.offsetHeight + d + "px"; }, d); await page.waitForTimeout(150); eq(await gap(), g, "Abstand, wenn die untere Leiste ihre Höhe ändert"); }
  // Zeile kurz höher und vor dem Zeichnen wieder gleich (Schrift kommt genau dazwischen): Der ResizeObserver sieht nichts
  await page.evaluate(() => { const e = document.querySelector(".msumrow"); e.style.minHeight = "57px"; dispatchEvent(new Event("resize")); e.style.minHeight = ""; }); await page.waitForTimeout(150); eq(await gap(), g, "Abstand, wenn die Schrift zwischen Rechnen und Zeichnen kommt");
  await ctx.close();
});

await test("Karte: erstes Tippen zeigt Infokarte, Knopf öffnet die Fahrt; Auf mich, Alles zeigen, Höhe bis zur Leiste", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const bern = { traveled_on: today, dep: iso(-5), arr: iso(25), route: [[46.949, 7.439], [46.75, 7.63]], stops: [st("Bern", 46.949, 7.439, iso(-5)), st("Thun", 46.755, 7.629, iso(25))] };
  log.trips.unshift(mk({ id: 24, user_id: FRIEND, rider: "Mia", category: "IC", train: "IC 61", from_station: "Bern", to_station: "Thun", ...bern }));
  await page.goto(BASE + "#/karte"); await page.waitForSelector(".livepin");
  await page.evaluate(() => document.fonts.ready.then(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))))); // die Schrift kann nach der Karte kommen und die Kopfzeile verändern
  await page.waitForFunction(() => { const g = document.querySelector("nav.tabs").getBoundingClientRect().top - document.querySelector("#map").getBoundingClientRect().bottom; return g >= 0 && g < 24; }, null, { timeout: 2000 }).catch(() => {}); // Endlage zählt: Die Anpassung kommt ein Bild nach der Schrift
  const r = await page.evaluate(() => ({ map: document.querySelector("#map").getBoundingClientRect().bottom, nav: document.querySelector("nav.tabs").getBoundingClientRect().top, over: document.documentElement.scrollHeight - innerHeight }));
  ok(r.map <= r.nav && r.nav - r.map < 24 && r.over <= 1, "Karte nicht bis zur Leiste: " + JSON.stringify(r));
  await page.click(".livepin"); await page.waitForSelector(".mapinfo");
  await page.waitForTimeout(2500); // Neuzeichnen alle 2 s schliesst die Infokarte nicht
  ok(await page.isVisible(".mapinfo"), "Infokarte nach Neuzeichnen weg");
  const t = (await page.textContent(".mapinfo")).replace(/\s+/g, " ");
  ok(t.includes("Mia") && t.includes("IC61") && t.includes("Bern → Thun") && /an \d\d:\d\d/.test(t) && t.includes("Fahrt öffnen"), "Infokarte: " + t);
  eq(await page.evaluate(() => location.hash), "#/karte", "erstes Tippen darf nicht wegspringen");
  await shot(page, "11b-karte-infokarte");
  await page.click("[data-all]"); await page.waitForTimeout(200);
  await page.click("[data-me]"); await page.waitForTimeout(500);
  const c = await page.evaluate(() => document.querySelectorAll(".leaflet-overlay-pane path").length); ok(c > 0, "Strecken fehlen");
  await page.click("details.minfo summary"); ok(await page.isVisible("text=geteiltem GPS-Standort"), "Legende");
  await page.click("details.minfo summary");
  await page.click(".livepin"); await page.click(".mapinfo a.btn");
  await page.waitForFunction(() => location.hash === "#/fahrt/24");
  eq(log.errors, []); await ctx.close();
});

await test("Rangliste", async () => {
  const { ctx, page, log } = await setup(browser); log.trips.unshift(mk({ id: 41, km: 33, points: 9, dep: new Date(Date.now() - 36e5).toISOString() })); // von heute: nur die letzten 30 Tage zählen
  await page.goto(BASE); await page.waitForSelector(".trip"); await page.click("[data-tab='rang']"); await page.waitForSelector(".meter"); await shot(page, "13-rank");
  eq(await page.locator("[data-tab]").count(), 2); await ctx.close();
});

await test("Like wird gesendet", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE); await page.waitForSelector(".trip"); await page.click("[data-like='3']");
  await page.waitForFunction(() => document.querySelector("[data-like='3']").classList.contains("on"));
  await page.waitForTimeout(200); ok(log.posts.some((p) => p[0] === "like-POST"), "kein POST"); await ctx.close();
});

await test("Bearbeiten und Löschen einer eigenen Fahrt", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-edit]");
  await page.click("[data-edit]"); await page.fill(".sheet [name=note]", "neu"); await page.fill(".sheet [name=price]", "");
  eq(await page.locator(".sheet [name=tags], .sheet [name=seat]").count(), 0); await page.check(".sheet [name=checked]");
  ok(await page.locator(".sheet #oplist option[value='BLS']").count() === 1, "Betreiber-Vorschläge fehlen");
  await page.fill(".sheet [name=op]", "BLS");
  await page.click(".sheet .btn");
  await page.waitForFunction(() => !document.querySelector(".sheet"));
  const patch = log.posts.find((p) => p[0] === "trips-patch")[1];
  eq(patch.note, "neu"); eq(patch.operator, "BLS"); eq(patch.details.checked, true); eq(patch.vehicle_numbers, ["502 015", "502 004"]);
  await page.click("[data-del]"); await page.click(".sheet [data-y]");
  await page.waitForFunction(() => location.hash === "#/" || location.hash === "");
  ok(log.posts.some((p) => p[0] === "trips-delete"), "kein DELETE"); eq(log.errors, []); await ctx.close();
});

await test("Meldung verdeckt keinen Knopf: Tippen geht hindurch, ihr eigener Knopf geht weiter", async () => {
  const { ctx, page, log } = await setup(browser); await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-del]");
  await page.waitForTimeout(500); // Karte und Karten sind da, der Knopf bleibt, wo er ist
  await page.evaluate(async () => { scrollTo({ top: 99999, behavior: "instant" }); const { toast } = await import(location.origin + "/js/ui.js"); toast("Gespeichert"); });
  await page.waitForFunction(() => !document.getElementById("toast").getAnimations().length);
  const b = await page.locator("[data-del]").boundingBox(), t = await page.locator("#toast").boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  ok(y > t.y && y < t.y + t.height, "Meldung liegt nicht über dem Knopf, Test prüft nichts");
  await page.mouse.click(x, y); await page.waitForSelector(".sheet [data-y]", { timeout: 3000 }); await page.click(".sheet [data-n]"); await page.waitForFunction(() => !document.querySelector(".sheet"));
  await page.evaluate(async () => { const { toast } = await import(location.origin + "/js/ui.js"); toast("Weg", { label: "Rückgängig", fn: () => (window.zurueck = 1) }); });
  await page.click("#toast .toast-b"); eq(await page.evaluate(() => window.zurueck), 1); eq(log.errors, []); await ctx.close();
});

await test("Tippen trifft den gedrückten Knopf, auch wenn sich die Seite dabei verschiebt", async () => {
  const { ctx, page, log } = await setup(browser); await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-del]"); await zeige(page.locator("[data-del]")); await page.waitForTimeout(500);
  const b = await page.locator("[data-del]").boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
  await page.evaluate(() => { const d = document.createElement("div"); d.style.height = "70px"; document.querySelector("[data-del]").before(d); }); await page.mouse.up();
  await page.waitForSelector(".sheet [data-y]", { timeout: 3000 }); await page.click(".sheet [data-n]"); await page.waitForFunction(() => !document.querySelector(".sheet"));
  // Weggezogen heisst nicht gedrückt
  const c = await page.locator("[data-del]").boundingBox(); await page.mouse.move(c.x + 60, c.y + 10); await page.mouse.down(); await page.mouse.move(c.x + 60, c.y - 60); await page.mouse.up(); await page.waitForTimeout(300); eq(await page.locator(".sheet").count(), 0);
  eq(log.errors, []); await ctx.close();
});

await test("Zwei schnelle Tipps: das Loslassen vom ersten gibt das Neuzeichnen nicht frei, solange der zweite gedrückt ist", async () => {
  const { ctx, page, log } = await setup(browser); await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-del]"); await page.waitForTimeout(500);
  const r = await page.evaluate(async () => {
    const { emit } = await import(location.origin + "/js/store.js"), b = document.querySelector("[data-del]"), ev = (t) => b.dispatchEvent(new PointerEvent(t, { bubbles: true })), wait = (ms) => new Promise((x) => setTimeout(x, ms));
    ev("pointerdown"); ev("pointerup"); ev("pointerdown"); emit(); await wait(60); const hold = b.isConnected; ev("pointerup"); await wait(60); return [hold, b.isConnected];
  });
  eq(r, [true, false], "gedrückt: Knopf bleibt; danach neu gezeichnet"); eq(log.errors, []); await ctx.close();
});

await test("Tippen geht nicht verloren, wenn die Seite gerade neu gezeichnet wird", async () => {
  const { ctx, page } = await setup(browser); await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-del]"); await zeige(page.locator("[data-del]")); await page.waitForTimeout(500);
  const b = await page.locator("[data-del]").boundingBox(), emit = () => page.evaluate(async () => { const s = await import(location.origin + "/js/store.js"); s.S.trips.find((t) => t.id === 2).note = "neu gezeichnet"; s.emit(); });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await emit(); await page.mouse.up();
  await page.waitForSelector(".sheet [data-y]", { timeout: 3000 }); await page.waitForFunction(() => document.querySelector("main").innerText.includes("neu gezeichnet"), null, { timeout: 3000 });
  // War vorher ein anderer Knopf ausgewählt (z. B. «Bearbeiten» nach dem Speichern), verliert er beim Tippen den Fokus: Das ist kein Loslassen
  await page.click(".sheet [data-n]"); await page.waitForFunction(() => !document.querySelector(".sheet")); await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector("[data-edit]").focus({ preventScroll: true })); await page.evaluate(() => document.querySelector("[data-del]").scrollIntoView({ block: "center" })); await page.waitForTimeout(500);
  const c = await page.locator("[data-del]").boundingBox(); await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await page.mouse.down(); await page.waitForTimeout(60); await emit(); await page.waitForTimeout(60); await page.mouse.up();
  await page.waitForSelector(".sheet [data-y]", { timeout: 3000 }); await ctx.close();
});

await test("Fahrt bearbeiten: Bahnhöfe, Datum, Zeiten, Zugnummer", async () => {
  const { ctx, page, log } = await setup(browser);
  log.trips = log.trips.map((x) => (x.id === 2 ? { ...x, details: { ...x.details, rv: 5, fz: { evu: "SBBP", no: "563", date: "2026-11-30" }, ojp: { j: "j1", d: "2026-11-30" } } } : x));
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-edit]");
  // 1) früher ausgestiegen (Halt im Laufweg) und einen Tag früher, andere Zugnummer
  await page.click("[data-edit]"); await page.waitForSelector(".sheet [name=to]");
  await shot(page, "50-edit-trip"); eq(await page.inputValue(".sheet [name=dep]"), "11:00", "Abfahrt in Ortszeit"); eq(await page.inputValue(".sheet [name=date]"), "2026-11-30");
  await page.fill(".sheet [name=to]", "Sargans"); await page.fill(".sheet [name=date]", "2026-11-29"); await page.fill(".sheet [name=train]", "565");
  await page.click(".sheet button:not([type=button])"); await page.waitForFunction(() => !document.querySelector(".sheet"));
  let p = log.posts.filter((q) => q[0] === "trips-patch").at(-1)[1];
  eq([p.from_station, p.to_station, p.stops.length, p.traveled_on, p.train], ["Zürich HB", "Sargans", 2, "2026-11-29", "565"]);
  eq([p.dep, p.arr], ["2026-11-29T10:00:00.000Z", "2026-11-29T11:00:00.000Z"], "Zeiten vom Halt, dann Datum verschoben");
  eq(p.route, null, "Linie neu"); ok(p.km > 0 && p.km < 118, "km neu: " + p.km);
  eq([p.details.rv, p.details.fz, p.details.ojp?.j, p.details.wagon], [undefined, undefined, "j1", "7"], "Fahrplan-Fahrt bleibt, Reihung und Linienstand weg");
  // 2) anderer Bahnhof (nicht im Laufweg) → Suche, Fahrplan-Fahrt passt nicht mehr
  await page.click("[data-edit]"); await page.waitForSelector(".sheet [name=from]");
  await page.fill(".sheet [name=from]", "Rapperswil"); await page.fill(".sheet [name=arr]", "13:15");
  await page.click(".sheet button:not([type=button])"); await page.waitForFunction(() => !document.querySelector(".sheet"));
  p = log.posts.filter((q) => q[0] === "trips-patch").at(-1)[1];
  ok(p.from_station.startsWith("Rapperswil"), p.from_station); eq(p.stops.length, 2); ok(Array.isArray(p.stops[0].c), "Koordinate");
  eq(p.details.ojp, undefined, "ojp weg"); eq(p.arr, "2026-11-30T12:15:00.000Z", "Ankunft geändert");
  eq(log.errors, []); await ctx.close();
});

await test("Fahrt bearbeiten: zu früh abgefahren eintragen und wieder entfernen", async () => {
  const { ctx, page, log } = await setup(browser); const x = log.trips.find((t) => t.id === 2); x.details = { ...x.details, wagon: "7" };
  await page.goto(BASE + "#/fahrt/2"); await page.click("[data-edit]"); await page.fill("[name=early]", "2"); await zeige(page.locator("[name=early]")); await shot(page, "zu-frueh-form"); await page.click(".sheet form > .btn");
  for (let i = 0; i < 50 && !log.posts.some((p) => p[0] === "trips-patch"); i++) await page.waitForTimeout(100); const d = log.posts.find((p) => p[0] === "trips-patch")[1]; eq(d.details.early, 2); eq(d.details.wagon, "7", "andere Angaben bleiben"); eq(d.delay_min, x.delay_min || 0);
  await zu(page); Object.assign(x, d, { updated_at: new Date(Date.now() + 5e3).toISOString() }); await page.goto(BASE + "?2#/fahrt/2"); await page.waitForFunction(() => document.body?.innerText.includes("2 Min. zu früh (")); await shot(page, "zu-frueh");
  await page.goto(BASE + "?3#/"); await page.waitForSelector(".trip .st.warn"); eq(await page.locator(".trip .st.warn").allInnerTexts(), ["−2'"], "im Feed"); await page.waitForTimeout(500); await shot(page, "zu-frueh-feed"); await page.goto(BASE + "?4#/fahrt/2"); await page.waitForSelector("[data-edit]");
  await page.click("[data-edit]"); eq(await page.inputValue("[name=early]"), "2"); await page.fill("[name=early]", "0"); await page.click(".sheet form > .btn");
  for (let i = 0; i < 50 && log.posts.filter((p) => p[0] === "trips-patch").length < 2; i++) await page.waitForTimeout(100); ok(!("early" in log.posts.filter((p) => p[0] === "trips-patch").at(-1)[1].details), "nicht entfernt");
  eq(log.errors, []); await ctx.close();
});

await test("Alte Fahrt bearbeiten: fehlende Felder, unbekannte Angaben bleiben, Fahrzeug aus Liste", async () => {
  const { ctx, page, log } = await setup(browser);
  // Fahrt aus einer früheren App-Version: Felder fehlen (null), Angaben, die das Formular nicht kennt
  log.trips.push(mk({ id: 77, traveled_on: "2024-03-02", operator: "SOB", vehicle_numbers: null, vehicle_type: null, note: null, delay_min: null,
    details: { tr: { id: "x1" }, rs: "tr", rv: 3, fz: { evu: "SOB", no: "2421", date: "2024-03-02" }, zukunft: { a: 1 }, ticket: "GA", via: ["Pfäffikon SZ"] } }));
  await page.goto(BASE + "#/fahrt/77"); await page.waitForSelector("[data-edit]");
  await page.click("[data-edit]"); await page.waitForSelector(".sheet #fl-ser");
  eq(await page.inputValue(".sheet [name=via]"), "Pfäffikon SZ", "alte Via-Liste (nur Namen)");
  await page.selectOption(".sheet #fl-ser", { label: "Traverso (RABe 526.1)" }); await page.click(".sheet [data-fl='526 105']");
  eq(await page.inputValue(".sheet [name=nr]"), "526 105"); eq(await page.inputValue(".sheet [name=typ]"), "Traverso", "Typ folgt der Wahl");
  await page.selectOption(".sheet [data-tk]", ""); await page.fill(".sheet [name=note]", "nachgetragen");
  await page.click(".sheet button:not([type=button])"); await page.waitForFunction(() => !document.querySelector(".sheet"));
  const patch = log.posts.find((p) => p[0] === "trips-patch")[1];
  eq(patch.vehicle_numbers, ["526 105"]); eq(patch.vehicle_type, "Traverso"); eq(patch.note, "nachgetragen"); eq(patch.delay_min, 0);
  eq(patch.details, { tr: { id: "x1" }, rs: "tr", rv: 3, fz: { evu: "SOB", no: "2421", date: "2024-03-02" }, zukunft: { a: 1 }, via: ["Pfäffikon SZ"] }, "nichts verloren, Ticket geleert");
  ok(!("route" in patch), "Linie bleibt"); eq(log.errors, []); await ctx.close();
});

await test("Android-Zurück: schliesst zuerst Fenster und Check-in-Schritte", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  await page.goto(BASE + "#/"); await page.waitForSelector(".card");
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-edit]");
  await page.click("[data-edit]"); await page.waitForSelector(".sheet");
  await page.goBack(); await page.waitForFunction(() => !document.querySelector(".sheet"));
  eq(await page.evaluate(() => location.hash), "#/fahrt/2");
  await page.click("[data-edit]"); await page.waitForSelector(".sheet [name=note]");
  await page.click(".sheet-bg", { position: { x: 5, y: 5 } }); await page.waitForFunction(() => !document.querySelector(".sheet"));
  await page.waitForTimeout(200);
  await page.goBack(); await page.waitForFunction(() => location.hash === "#/" || location.hash === "");
  // Check-in: Tafel per GPS → Abfahrt → Zurück zeigt die Tafel; «Anderer Bahnhof» → Bahnhof gewählt → Zurück zeigt die Suche, nochmals Zurück verlässt den Check-in
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("[data-j]");
  await page.click("[data-j='0']"); await page.waitForSelector("[data-x]");
  await page.goBack(); await page.waitForSelector("[data-j]");
  eq(await page.evaluate(() => location.hash), "#/checkin");
  await page.click("[data-change]"); await page.waitForSelector("#q");
  await page.fill("#q", "Rapperswil"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-j]");
  await page.goBack(); await page.waitForSelector("#q");
  eq(await page.evaluate(() => location.hash), "#/checkin");
  await page.goBack(); await page.waitForFunction(() => location.hash !== "#/checkin");
  eq(log.errors, []); await ctx.close();
});

await test("Android: App laden, ausblenden, Datei kommt trotz Service Worker", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true, sw: true });
  await page.addInitScript(() => Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140.0 Mobile" }));
  await page.goto(BASE + "#/ich"); await page.waitForSelector(".install [data-apk]"); await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await page.waitForSelector(".install [data-apk]");
  ok(await page.evaluate(() => !!navigator.serviceWorker.controller), "Service Worker läuft nicht");
  const [d] = await Promise.all([page.waitForEvent("download"), page.click(".install [data-apk]")]);
  eq(d.suggestedFilename(), "Komposition.apk"); eq(fs.statSync(await d.path()).size, fs.statSync(path.join(ROOT, "app/komposition.apk")).size);
  const [d2] = await Promise.all([page.waitForEvent("download"), page.evaluate(() => { location.href = "app/komposition.apk"; })]); // Link ohne download
  eq(fs.statSync(await d2.path()).size, fs.statSync(path.join(ROOT, "app/komposition.apk")).size);
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, "apk.png") });
  await page.click("[data-apkoff]"); await page.waitForFunction(() => !document.querySelector(".install"));
  await page.goto(BASE + "#/einstellungen/ueber"); await page.waitForSelector("[data-apk]");
  eq(log.errors, []); await ctx.close();
});

await test("Android im Browser: geteilter Link bietet «In der App öffnen» an, ohne App kommt der Download; sonst nichts", async () => {
  const UA = "Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140.0 Mobile", start = async (ua) => { const x = await setup(browser, { touch: true }); if (ua) await x.page.addInitScript((u) => Object.defineProperty(navigator, "userAgent", { get: () => u }), ua); return x; };
  let { ctx, page, log } = await start(UA); await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-edit]");
  const u = await page.getAttribute(".appbar [data-inapp]", "href");
  ok(u.startsWith("intent://jao101.github.io/komposition/#Intent;scheme=https;package=io.github.jao101.komposition;S.hash=%23%2Ffahrt%2F2;S.browser_fallback_url=") && u.endsWith(";end"), u);
  await shot(page, "app-oeffnen"); const back = decodeURIComponent(/fallback_url=([^;]+)/.exec(u)[1]); ok(back.endsWith("?ohneapp=1#/fahrt/2"), back);
  await page.goto(back); await page.waitForSelector(".appbar [data-apk]"); ok(!page.url().includes("ohneapp"), page.url()); ok(page.url().endsWith("#/fahrt/2")); await shot(page, "app-fehlt");
  await page.click(".appbar .x"); eq(await page.locator(".appbar").count(), 0); await page.reload(); await page.waitForSelector("[data-edit]"); eq(await page.locator(".appbar").count(), 0, "bleibt weg");
  eq(log.errors, []); await ctx.close();
  ({ ctx, page } = await start(UA)); await page.goto(BASE); await page.waitForSelector(".trip"); eq(await page.locator(".appbar").count(), 0, "nicht im Feed"); await ctx.close();
  ({ ctx, page } = await start("")); await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-edit]"); eq(await page.locator(".appbar").count(), 0, "nur Android"); await ctx.close();
});

await test("Android im Browser: App wird im Feed angekündigt, höchstens zweimal, nach dem Laden nie mehr; iPhone und PC sehen nichts", async () => {
  const UA = "Mozilla/5.0 (Linux; Android 10; K) Chrome/159.0.0.0 Mobile Safari/537.36", open = async (page) => { await page.goto(BASE + "?" + Math.random()); await page.waitForSelector(".trip"); }, none = async (page, w) => { await page.waitForTimeout(3200); eq(await page.locator(".sheet-bg").count(), 0, w); };
  const start = async (ua) => { const x = await setup(browser, { touch: true }); if (ua) await x.page.addInitScript((u) => Object.defineProperty(navigator, "userAgent", { get: () => u }), ua); await open(x.page); return x; }, past = (page) => page.evaluate(() => { const [n] = JSON.parse(localStorage["komp-apk-frage"]); localStorage["komp-apk-frage"] = JSON.stringify([n, Date.now() - 4 * 864e5]); });
  let x = await start(UA), p = x.page; await p.waitForSelector(".sheet >> text=Komposition gibt es jetzt als App"); await p.waitForTimeout(500); await shot(p, "app-ankuendigung"); await p.tap(".sheet [data-n]"); await p.waitForSelector(".sheet-bg", { state: "detached" });
  await open(p); await none(p, "nicht gleich nochmals"); await past(p); await open(p); await p.waitForSelector(".sheet [data-apk]");
  const [d] = await Promise.all([p.waitForEvent("download"), p.tap(".sheet [data-apk]")]); eq(d.suggestedFilename(), "Komposition.apk"); await p.waitForSelector(".sheet >> text=App wird geladen"); ok((await p.textContent(".sheet")).includes("Installieren")); await shot(p, "app-ankuendigung-laden"); await p.tap(".sheet [data-n]");
  await past(p); await open(p); await none(p, "geladen: nie mehr"); eq(x.log.errors, []); await x.ctx.close();
  x = await start(""); await none(x.page, "nicht Android"); await x.ctx.close();
});

await test("Android: Installieren-Knopf, Kurzbefehl Unterwegs, Handy-Tastatur", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  await page.goto(BASE + "#/ich"); await page.waitForSelector(".p-head");
  ok(!(await page.$("[data-install]")), "Knopf ohne Angebot des Browsers");
  await page.evaluate(() => { const e = new Event("beforeinstallprompt"); e.prompt = () => { window.__prompted = true; }; e.userChoice = Promise.resolve({ outcome: "accepted" }); window.dispatchEvent(e); });
  await page.waitForSelector("[data-install]"); await page.click("[data-install]");
  ok(await page.evaluate(() => window.__prompted), "Installation nicht angeboten");
  await page.waitForFunction(() => !document.querySelector("[data-install]"));
  await page.goto(BASE + "#/karte/live"); await page.waitForSelector('[data-s="live"].on');
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("[data-change]"); await page.click("[data-change]"); await page.waitForSelector("#q");
  eq(await page.getAttribute("#q", "enterkeyhint"), "search");
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8"));
  ok(m.icons.some((i) => i.purpose === "maskable"), "kein maskable Symbol"); ok(m.shortcuts.some((x) => x.url.endsWith("#/karte/live")), "Kurzbefehl Unterwegs fehlt");
  eq(log.errors, []); await ctx.close();
});

// Ladezeit auf einem schwachen Android-Handy (Prozessor 4× langsamer, langsames Netz). Nur mit PERF=1.
if (process.env.PERF) await test("Leistung: Feed auf schwachem Handy", async () => {
  const { ctx, page } = await setup(browser, { touch: true });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Network.enable");
  if (!process.env.PERF_NONET) await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 300, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const files = []; page.on("request", (r) => { if (r.url().startsWith(BASE)) files.push(r.url().slice(BASE.length)); });
  const t0 = Date.now(); await page.goto(BASE + "#/"); await page.waitForSelector(".card .row", { timeout: 60000 });
  const ms = Date.now() - t0;
  const nav = await page.evaluate(() => { const n = performance.getEntriesByType("navigation")[0]; const p = performance.getEntriesByType("paint").find((x) => x.name === "first-contentful-paint"); return { dcl: Math.round(n.domContentLoadedEventEnd), fcp: Math.round(p?.startTime || 0) }; });
  console.log(`     Feed sichtbar nach ${ms} ms · erster Inhalt ${nav.fcp} ms · DOM fertig ${nav.dcl} ms · ${files.length} Dateien: ${files.join(" ")}`);
  await ctx.close();
});

await test("Feed: Knopf «Aktualisieren» holt Neues, auch die Rangliste hat ihn; ohne Netz sagt er es", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); await page.goto(BASE); await page.waitForSelector(".trip"); await page.waitForTimeout(800); await shot(page, "feed-sync");
  const n = await page.locator(".trip").count(), t = log.trips.find((x) => x.id === 2); log.trips.push({ ...t, id: 77, client_id: null, note: "Ganz neu", updated_at: new Date().toISOString() });
  await page.tap("[data-sync]"); await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("Aktualisiert")); await page.waitForSelector(".trip >> text=Ganz neu"); ok((await page.locator(".trip").count()) >= n); eq(await page.locator("[data-sync].busy").count(), 0);
  await page.goto(BASE + "#/rangliste"); await page.waitForSelector("[data-period]"); eq(await page.locator("[data-sync]").count(), 1); eq(log.errors, []);
  await page.route("**/rest/v1/**", (x) => x.abort("internetdisconnected")); await page.tap("[data-sync]"); await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("Kein Netz")); await ctx.close();
});

await test("Datenschutz und Einstellungen: Kontakt-Adresse öffnet eine E-Mail", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  for (const h of ["#/datenschutz", "#/einstellungen/ueber"]) { await page.goto(BASE + h); const a = page.locator("a[href^='mailto:']"); await a.waitFor(); eq([await a.count(), await a.getAttribute("href"), await a.getAttribute("target")], [1, "mailto:zug474@gmail.com", null], h); await page.evaluate(() => document.querySelector("a[href^='mailto:']").scrollIntoView({ block: "center" })); await shot(page, "kontakt-" + h.slice(2).replace("/", "-")); }
  eq(log.errors, []); await ctx.close();
});

await test("Konto: Abos, Preise und Merker auf allen Geräten; verschiedene Abos fragen einmal", async () => {
  const GA = { kl: "2", ga: true, ht: false, night: false, routes: [] }, HT = { kl: "1", ga: false, ht: true, night: false, routes: [] }, price = { f: [50, 25, 88, 44], ids: [1, 2], m: 0, at: Date.now() }, ls = (page, k) => page.evaluate((x) => localStorage.getItem(x), k);
  const until = async (f) => { for (let i = 0; i < 80 && !(await f()); i++) await new Promise((ok) => setTimeout(ok, 100)); return f(); };
  // Bisher nur auf dem Gerät: geht von selbst ins Konto
  let x = await setup(browser, { touch: true }); await x.page.addInitScript(([a, f]) => { if (!localStorage["komp-abos"]) { localStorage["komp-abos"] = a; localStorage["komp-fares"] = f; localStorage["komp-exit-no"] = "[7]"; } }, [JSON.stringify(GA), JSON.stringify({ "a>b:rail": price })]);
  await x.page.goto(BASE); ok(await until(() => x.log.konto), "nicht gespeichert"); eq([x.log.konto.abos.ga, x.log.konto.fares["a>b:rail"].at, x.log.konto.prefs.exit], [true, price.at, [7]]);
  await x.page.goto(BASE + "#/kosten"); await x.page.click(".pl-abo summary"); await x.page.click(".pl-abo [data-kl='1']"); ok(await until(() => x.log.konto.abos.kl === "1"), "Änderung nicht gespeichert"); ok((await x.page.textContent(".pl-note")).includes("allen deinen Geräten"));
  const n = x.log.kontoPosts.length; await x.page.reload(); await x.page.waitForSelector(".pl-abo"); await x.page.waitForTimeout(1500); eq(x.log.kontoPosts.length, n, "ohne Änderung nichts schreiben"); eq(x.log.errors, []); await x.ctx.close();
  // Neues Gerät: alles da, ohne Frage
  x = await setup(browser, { touch: true }); x.log.konto = { abos: GA, fares: { "a>b:rail": price }, prefs: { exit: [7], cal: "km" } }; await x.page.goto(BASE); ok(await until(async () => (await ls(x.page, "komp-abos")) && JSON.parse(await ls(x.page, "komp-abos")).ga), "Abos nicht übernommen");
  ok((await ls(x.page, "komp-fares")).includes("a>b:rail")); eq(await ls(x.page, "komposition-cal-metric"), "km"); eq(await ls(x.page, "komp-exit-no"), "[7]"); await x.page.waitForTimeout(1800); eq(await x.page.locator(".sheet-bg").count(), 0); eq(x.log.kontoPosts, undefined); eq(x.log.errors, []); await x.ctx.close();
  // Beide verschieden: einmal fragen
  x = await setup(browser, { touch: true }); x.log.konto = { abos: GA, fares: null, prefs: null }; await x.page.addInitScript((a) => { if (!localStorage["komp-abos"]) localStorage["komp-abos"] = a; }, JSON.stringify(HT)); await x.page.goto(BASE);
  await x.page.waitForSelector(".sheet >> text=Welche Abos stimmen?"); await shot(x.page, "konto-frage"); ok((await x.page.textContent(".sheet")).includes("Halbtax, 1. Klasse")); eq(x.log.konto.abos, GA, "vor der Antwort nichts überschreiben"); await x.page.click(".sheet [data-k='hier']"); ok(await until(() => x.log.konto.abos.ht), "Antwort nicht gespeichert");
  await x.page.reload(); await x.page.waitForSelector(".trip"); await x.page.waitForTimeout(2500); eq(await x.page.locator(".sheet-bg").count(), 0, "nur einmal"); eq(x.log.errors, []); await x.ctx.close();
});

await test("Mitteilungen: iPhone-App fragt von selbst, höchstens zweimal; im Browser und auf Android nie", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); log.pushKey = "B".repeat(87);
  await page.addInitScript(() => { if (!sessionStorage.kein) Object.defineProperty(navigator, "standalone", { get: () => true }); window.asked = []; Object.defineProperty(Notification, "permission", { get: () => window.perm || "default" }); Notification.requestPermission = () => { asked.push(navigator.userActivation.isActive); window.perm = "denied"; return Promise.resolve("denied"); }; });
  log.tour = "neu"; await page.goto(BASE); await page.waitForSelector(".to"); await page.waitForTimeout(1200); eq(await page.locator(".sheet-bg").count(), 0, "nicht über der Einführung");
  await page.click("[data-toskip]"); await page.waitForSelector(".sheet >> text=Mitteilungen einschalten?"); await shot(page, "frage"); await page.click(".sheet [data-n]"); await page.waitForFunction(() => !document.querySelector(".sheet-bg"));
  await page.reload(); await page.waitForSelector(".trip"); await page.waitForTimeout(1500); eq(await page.locator(".sheet-bg").count(), 0, "beim Öffnen nur einmal");
  eq(await page.evaluate(async () => (await import("./js/pushfrage.js")).askPush(1)), true); await page.click(".sheet >> text=Erlauben"); await page.waitForSelector("#toast >> text=blockiert");
  eq(await page.evaluate(() => asked), [true], "Apple-Frage direkt beim Tippen"); await page.waitForFunction(() => !document.querySelector(".sheet-bg"));
  eq(await page.evaluate(async () => { window.perm = "default"; const { askPush } = await import("./js/pushfrage.js"); return [askPush(), askPush(1)]; }), [false, false], "nie mehr");
  await page.evaluate(() => { localStorage.removeItem("komp-push-frage"); sessionStorage.kein = "1"; }); await page.reload(); await page.waitForSelector(".trip"); await page.waitForTimeout(1500); eq(await page.locator(".sheet-bg").count(), 0, "im Browser nie");
  eq(log.errors, []); await ctx.close();
});

await test("Mitteilungen: Einstellungen; ein Like meldet der Server gesammelt, nicht sofort", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/einstellungen/mitteilungen"); await page.waitForSelector("#pushcard");
  await page.waitForFunction(() => /noch nicht eingerichtet/.test(document.querySelector("#pushbody").textContent)); // Server ohne Schlüssel
  log.pushKey = "B".repeat(87);
  await page.goto(BASE + "#/"); await page.goto(BASE + "#/einstellungen/mitteilungen"); await page.waitForSelector("[data-pushon]");
  await page.goto(BASE + "#/fahrt/3"); await page.waitForSelector("[data-like]");
  await page.click("[data-like]");
  await page.waitForSelector("[data-like].on"); await page.waitForTimeout(500);
  eq((log.push || []).filter((x) => /^(like|comment):/.test(x)), [], "Likes sammelt der Server, keine Sofortmeldung");
  // Kommentar: nach der Fahrt gesammelt, während der Fahrt sofort
  const kom = async () => { const n = log.posts.filter((p) => p[0] === "comment").length; await page.waitForSelector("[data-com] input"); await page.fill("[data-com] input", "Hoi"); await page.click("[data-com] button"); for (let i = 0; i < 40 && log.posts.filter((p) => p[0] === "comment").length === n; i++) await page.waitForTimeout(100); await page.waitForTimeout(500); return (log.push || []).filter((x) => x.startsWith("comment:")); };
  eq(await kom(), [], "nach der Fahrt gesammelt"); const iso = (m) => new Date(Date.now() + m * 6e4).toISOString(); Object.assign(log.trips.find((t) => t.id === 3), { dep: iso(-10), arr: iso(40), traveled_on: today }); await page.reload(); eq(await kom(), ["comment:1"], "während der Fahrt sofort");
  eq(log.errors, []); await ctx.close();
});

await test("Mitteilungen: Schalter speichert; ohne Netz springt er zurück", async () => {
  const { ctx, page, log } = await setup(browser); log.pushRow = { prefs: { social: false } };
  await page.addInitScript(() => { const sub = { endpoint: "https://push.test/1" }; navigator.serviceWorker.getRegistration = async () => ({ pushManager: { getSubscription: async () => sub } }); });
  await page.goto(BASE + "#/einstellungen/mitteilungen"); await page.waitForSelector("[data-pp]"); eq(await page.locator("[data-pp]:checked").count(), 4);
  const sx = page.locator("[data-pp=stoerung]"), toast = (t) => page.waitForFunction((x) => { const e = document.getElementById("toast"); return !e.hidden && e.textContent.includes(x); }, t);
  await sx.click(); await toast("Gespeichert"); eq(await sx.isChecked(), false); eq(log.pushRow, { prefs: { social: false, sx: false } });
  log.pushFail = true; await sx.click(); await toast("Nicht gespeichert"); eq(await sx.isChecked(), false, "springt zurück"); ok(await sx.isEnabled()); eq(log.pushRow.prefs.sx, false);
  log.pushFail = false; await sx.click(); await page.waitForFunction(() => document.querySelector("[data-pp=stoerung]").checked && !document.querySelector("[data-pp=stoerung]").disabled); eq(log.pushRow, { prefs: { social: false, sx: true } }); await ctx.close();
});

await test("Speichern fragt nach: Zeiten überschneiden sich, Nummer unvollständig", async () => {
  const { ctx, page, log } = await setup(browser);
  log.trips.push(mk({ id: 9, from_station: "Chur", to_station: "Landquart", train: "13", category: "IR", traveled_on: "2026-11-30", dep: "2026-11-30T12:00:00Z", arr: "2026-11-30T12:20:00Z" }));
  const save = () => page.click(".sheet form .btn:not([type=button])"), patches = () => log.posts.filter((q) => q[0] === "trips-patch");
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-edit]"); await page.click("[data-edit]"); await page.waitForSelector(".sheet [name=arr]");
  await page.fill(".sheet [name=arr]", "13:15"); await page.fill(".sheet [name=nr]", "502-015, 502"); await page.fill(".sheet [name=op]", "SBB"); await save();
  await page.waitForSelector(".sheet [data-y]"); const t = await page.textContent(".sheet:has([data-y])");
  ok(t.includes("überschneiden") && t.includes("Chur – Landquart") && t.includes("«502»"), t); await page.waitForTimeout(400); await shot(page, "51-rueckfrage");
  await page.click(".sheet [data-n]"); await page.waitForFunction(() => !document.querySelector(".sheet [data-y]"));
  eq([patches().length, await page.inputValue(".sheet [name=arr]")], [0, "13:15"], "Eingaben bleiben, nichts gespeichert");
  await page.fill(".sheet [name=nr]", "502-015"); await save(); await page.waitForSelector(".sheet [data-y]"); await page.click(".sheet [data-y]");
  await page.waitForFunction(() => !document.querySelector(".sheet")); eq(patches().at(-1)[1].vehicle_numbers, ["502 015"]);
  // Nur die Notiz geändert: keine Rückfrage
  await page.click("[data-edit]"); await page.waitForSelector(".sheet [name=note]"); await page.fill(".sheet [name=note]", "x"); await save(); await page.waitForFunction(() => !document.querySelector(".sheet"));
  eq(log.errors, []); await ctx.close();
});

await test("Check-in fragt nach, wenn man laut App noch in einem anderen Zug ist", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  log.trips.unshift(mk({ id: 44, category: "IC", train: "5", traveled_on: "2026-12-17", dep: "2026-12-17T15:30:00Z", arr: "2026-12-17T16:40:00Z" }));
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("[data-j]"); await page.tap("[data-j='4']"); await page.waitForSelector("[data-x]"); await page.tap("[data-x]:last-of-type");
  await page.waitForSelector("[data-send]"); await page.tap("[data-send]"); await page.waitForSelector(".sheet [data-n]");
  ok((await page.textContent(".sheet")).includes("überschneiden")); await page.tap(".sheet [data-n]"); await page.waitForFunction(() => !document.querySelector(".sheet"));
  ok(!log.posts.some((p) => p[0] === "trips"), "nichts gespeichert"); ok(!(await page.isDisabled("[data-send]")), "Knopf wieder frei");
  await page.tap("[data-send]"); await page.waitForSelector(".sheet [data-y]"); await page.tap(".sheet [data-y]"); await page.waitForFunction(() => !location.hash.startsWith("#/checkin"));
  eq(log.posts.filter((p) => p[0] === "trips").length, 1); eq(log.errors, []); await ctx.close();
});

await test("Fremde Fahrt hat keine Bearbeiten-/Lösch-Knöpfe", async () => {
  const { ctx, page } = await setup(browser);
  await page.goto(BASE + "#/fahrt/3"); await page.waitForSelector("#tmap");
  eq(await page.locator("[data-edit],[data-del]").count(), 0); await ctx.close();
});

await test("Umsteigen: frisch angekommene Fahrt bietet Weiterfahrt an", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now();
  log.trips = [mk({ id: 9, to_station: "Rapperswil", from_station: "Zürich HB", dep: new Date(now - 36e5).toISOString(), arr: new Date(now - 6e5).toISOString() }), ...log.trips];
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("[data-transfer]");
  await page.click("[data-transfer]"); await page.waitForSelector("[data-j]"); await page.click("[data-j='0']");
  await page.waitForSelector("[data-x]"); await page.click("[data-x]"); await page.waitForSelector("[data-send]"); await page.click("[data-send]");
  await page.waitForFunction(() => location.hash.startsWith("#/fahrt/"));
  eq(log.posts.find((p) => p[0] === "trips")[1].previous_id, 9); eq(log.errors, []); await ctx.close();
});

await test("Leeres Profil: Hinweis und Knopf zum Einchecken; Nachtragen öffnet das Feld", async () => {
  const { ctx, page, log } = await setup(browser); log.trips = log.trips.filter((t) => t.user_id !== ME);
  await page.goto(BASE + "#/ich"); await page.waitForSelector(".e-t"); await shot(page, "10c-profile-leer");
  ok((await page.textContent("main")).includes("Erste Fahrt einchecken"), "Knopf fehlt");
  await page.click("[data-late]"); await page.waitForSelector("#late[open]");
  eq(log.errors, []); await ctx.close();
});

await test("Profil ohne Migration: kein Bearbeiten-Knopf, App läuft", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/ich"); await page.waitForSelector(".p-big"); await page.waitForTimeout(300);
  eq(await page.locator("[data-editprofile]").count(), 0); eq(log.errors, []); await ctx.close();
});

await test("Profil mit Migration: Bio sichtbar, Bio speichern", async () => {
  const { ctx, page, log } = await setup(browser);
  log.profiles = [{ user_id: FRIEND, bio: "Dosto-Fan", avatar_path: null }];
  await page.goto(BASE + "#/profil/" + FRIEND); await page.waitForFunction(() => document.body.textContent.includes("Dosto-Fan"));
  await page.goto(BASE + "#/ich"); await page.waitForSelector("[data-editprofile]"); await shot(page, "15-profile-edit");
  await page.click("[data-editprofile]"); await page.fill(".sheet textarea", "Zugfan aus Rapperswil"); await page.click(".sheet .btn");
  await page.waitForFunction(() => !document.querySelector(".sheet"));
  eq(log.posts.find((p) => p[0] === "profile")[1], { user_id: ME, bio: "Zugfan aus Rapperswil", avatar_path: null });
  await page.waitForFunction(() => document.body.textContent.includes("Zugfan aus Rapperswil")); eq(log.errors, []); await ctx.close();
});

await test("Folgen ohne Migration: keine Folgen-Knöpfe", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/profil/" + FRIEND); await page.waitForFunction(() => document.body.textContent.includes("Mia")); await page.waitForTimeout(300);
  eq(await page.locator("[data-follow],[data-scope=folge]").count(), 0); eq(log.errors, []); await ctx.close();
});

await test("Folgen mit Migration: folgen, Feed-Filter, entfolgen", async () => {
  const { ctx, page, log } = await setup(browser);
  log.follows = [];
  await page.goto(BASE + "#/profil/" + FRIEND); await page.waitForSelector("[data-follow]");
  await page.click("[data-follow]"); await page.waitForFunction(() => document.querySelector("[data-follow]").textContent.includes("Folge ich"));
  await page.waitForTimeout(300); eq(log.posts.find((p) => p[0] === "follow")[1], { followee_id: FRIEND });
  await page.goto(BASE); await page.waitForSelector("[data-scope=folge]"); await page.click("[data-scope=folge]");
  eq(await page.locator(".trip").count(), 4); // Mia + meine
  await page.goto(BASE + "#/profil/" + FRIEND); await page.waitForSelector("[data-follow]"); await page.click("[data-follow]");
  await page.waitForFunction(() => document.querySelector("[data-follow]").textContent.trim() === "Folgen");
  await page.waitForTimeout(300); ok(log.posts.some((p) => p[0] === "unfollow"), "kein DELETE"); eq(log.errors, []); await ctx.close();
});

await test("Warteschlange sendet nicht doppelt", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.addInitScript((me) => { if (!localStorage.getItem("komposition-queue-v1")) localStorage.setItem("komposition-queue-v1", JSON.stringify([{ uid: me, price: "", at: 1, row: { from_station: "Bern", to_station: "Thun", stops: [], km: 0, rider: "Dilan", train: "", vehicle_type: "", vehicle_numbers: [], delay_min: 0, note: "", is_private: false, details: {}, traveled_on: "2026-12-01" } }])); }, ME);
  await page.goto(BASE); await page.waitForSelector(".trip");
  await page.evaluate(() => { window.dispatchEvent(new Event("online")); window.dispatchEvent(new Event("online")); });
  await page.waitForTimeout(800);
  eq(log.posts.filter((p) => p[0] === "trips").length, 1, "Anzahl POSTs"); eq(log.errors, []); await ctx.close();
});

await test("Warteschlange: zwei gleiche Handfahrten am selben Tag gehen beide raus", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.addInitScript((me) => { if (!localStorage.getItem("komposition-queue-v1")) { const r = (at) => ({ uid: me, price: "", at, row: { from_station: "Bern", to_station: "Thun", stops: [], km: 0, rider: "Dilan", train: "", vehicle_type: "", vehicle_numbers: [], delay_min: 0, note: "", is_private: false, details: {}, traveled_on: "2026-12-01" } }); localStorage.setItem("komposition-queue-v1", JSON.stringify([r(1), r(2)])); } }, ME);
  await page.goto(BASE); await page.waitForSelector(".trip"); await page.waitForTimeout(800);
  eq(log.posts.filter((p) => p[0] === "trips").length, 2, "Anzahl POSTs"); eq(log.errors, []); await ctx.close();
});

await test("Abgelehnte Check-ins sind sichtbar und lassen sich verwerfen", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.addInitScript((me) => { if (!localStorage.getItem("komposition-queue-failed-v1")) localStorage.setItem("komposition-queue-failed-v1", JSON.stringify([{ uid: me, price: "", at: 1, error: "new row violates row-level security policy", row: { from_station: "Bern", to_station: "Thun" } }])); }, ME);
  await page.goto(BASE + "#/einstellungen"); await page.waitForSelector("[data-clearfail]");
  ok((await page.textContent("main")).includes("Bern → Thun"), "abgelehnter Check-in nicht angezeigt");
  await page.click("[data-clearfail]"); await page.waitForFunction(() => !document.querySelector("[data-clearfail]"));
  eq(await page.evaluate(() => JSON.parse(localStorage.getItem("komposition-queue-failed-v1"))), []); eq(log.errors, []); await ctx.close();
});

await test("Check-in: Verkehrsmittel wählen (Bus) und von Hand mit Schiff speichern", async () => {
  const { ctx, page, log } = await setup(browser);
  const isoS = (m) => new Date(Date.now() + m * 6e4).toISOString().slice(0, 17) + "00+00:00";
  const r = (name, cat, num, to, m) => ({ name, category: cat, number: num, operator: "11", to, stop: { departure: isoS(m), platform: "1", delay: 0, prognosis: {} }, passList: [{ station: { name: "Rapperswil SG" }, departure: isoS(m) }, { station: { name: to }, arrival: isoS(m + 10) }] });
  const bus = [r("B 991", "B", "991", "Kempraten", 2), r("B 993", "B", "993", "Jona", 6), r("B 995", "B", "995", "Wagen", 9)];
  log.ojp = (stop, t) => ({ stationboard: t === "bus" ? bus : [r("S 7", "S", "7", "Winterthur", 4), bus[0]] });
  
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  eq(await page.locator("[data-mode]").count(), 0, "Verkehrsmittel sind auf der Tafel, nicht auf dem Start");
  await page.fill("#q", "Rapperswil"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-mode='bus']"); await page.waitForSelector("[data-j]");
  eq(await page.locator("[data-mode]").evaluateAll((l) => l.map((e) => e.dataset.mode + (e.classList.contains("on") ? "*" : ""))), ["all*", "rail", "bus"], "Alle + nur vorhandene Arten");
  eq(await page.locator(".bd-row").count(), 2, "Zug und Bus auf einer Tafel");
  eq(log.ojpT, ["all"], "eine Abfrage für alles");
  await page.click("[data-mode='bus']"); await page.waitForFunction(() => document.querySelector("[data-mode='bus']")?.classList.contains("on"));
  await page.waitForFunction(() => document.querySelectorAll(".bd-row").length === 3);
  eq(log.ojpT, ["all", "bus"], "wenige Busse: nur Bus neu geladen");
  ok((await page.textContent(".bd-row >> nth=0")).includes("Kempraten"), "Bus-Tafel");
  await page.click("[data-mode='all']"); await page.waitForFunction(() => document.querySelectorAll(".bd-row").length === 2);
  eq(log.ojpT, ["all", "bus"]);
  await page.click("[data-change]"); await page.waitForSelector("#late summary");
  await page.click("#late summary"); await page.click("[data-manual]");
  await page.selectOption("#mmode", "ship"); await page.fill("#mfrom", "Rapperswil"); await page.fill("#mto", "Zürich"); await page.fill("#mop", "ZSG"); await page.click("[data-send]");
  await page.waitForFunction(() => location.hash.startsWith("#/fahrt/"));
  const [, row] = log.posts.find((p) => p[0] === "trips");
  eq(row.category, "BAT"); eq(row.operator, "ZSG"); eq(log.errors, []); await ctx.close();
});

await test("Check-in von Hand: Fahrzeug aus Liste wählen statt tippen", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  await page.fill("#q", "Rapperswil"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']"); await page.waitForSelector("[data-j]");
  await page.click("[data-change]"); await page.waitForSelector("#late summary"); await page.click("#late summary"); await page.click("[data-manual]");
  await page.fill("#mfrom", "Gossau SG"); await page.fill("#mto", "Appenzell"); await page.fill("#mop", "AB"); await page.press("#mop", "Tab");
  ok(await page.isVisible("#fl-ser"), "Liste fehlt");
  eq(await page.locator("#fl-ser optgroup").first().getAttribute("label"), "AB", "Bahn des Betreibers zuerst");
  await page.selectOption("#fl-ser", { label: "Walzer (ABe 4/12)" }); await page.waitForSelector(".fl-tiles button");
  eq(await page.locator(".fl-tiles button").count(), 5);
  await page.click("[data-fl='ABe 4/12 Walzer 1003']"); await page.click("[data-fl='ABe 4/12 Walzer 1005']"); await page.click("[data-fl='ABe 4/12 Walzer 1005']");
  eq(await page.inputValue("#nr"), "ABe 4/12 Walzer 1003", "Nummer übernommen");
  ok(await page.getAttribute("[data-fl='ABe 4/12 Walzer 1003']", "class").then((c) => c.includes("on")), "Kachel markiert");
  await shot(page, "49-fleet-pick");
  await page.click("[data-send]"); await page.waitForFunction(() => location.hash.startsWith("#/fahrt/"));
  const [, row] = log.posts.find((p) => p[0] === "trips");
  eq(row.vehicle_numbers, ["ABe 4/12 Walzer 1003"]); eq(row.vehicle_type, "Walzer"); eq(log.errors, []); await ctx.close();
});

await test("VZO-Bus: Modell wählen, Wagennummer eintippen, im Flottenalbum", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  await page.fill("#q", "Rapperswil"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']"); await page.waitForSelector("[data-j]");
  await page.click("[data-change]"); await page.waitForSelector("#late summary"); await page.click("#late summary"); await page.click("[data-manual]");
  await page.selectOption("#mmode", "bus"); await page.fill("#mfrom", "Rapperswil SG"); await page.fill("#mto", "Jona"); await page.fill("#mop", "VZO"); await page.press("#mop", "Tab");
  eq(await page.locator("#fl-ser optgroup").first().getAttribute("label"), "VZO", "Betrieb des Betreibers zuerst");
  eq(await page.locator("#fl-ser optgroup[label='VZO'] option").allTextContents(), ["Citaro (Standardbus)", "Citaro G (Gelenkbus)", "eCitaro (Elektrobus)", "Sprinter (Kleinbus)"]);
  await page.selectOption("#fl-ser", { label: "Citaro G (Gelenkbus)" }); await page.waitForSelector("#fl-nr");
  await page.fill("#fl-nr", "114"); await page.press("#fl-nr", "Enter");
  await page.waitForSelector("[data-fl='VZO Citaro G 114'].on");
  eq(await page.inputValue("#nr"), "VZO Citaro G 114", "Nummer übernommen");
  await page.click("[data-send]"); await page.waitForFunction(() => location.hash.startsWith("#/fahrt/"));
  const [, row] = log.posts.find((p) => p[0] === "trips");
  eq(row.vehicle_numbers, ["VZO Citaro G 114"]); eq(row.vehicle_type, "Mercedes Citaro G"); eq(row.operator, "VZO");
  await page.evaluate(() => (location.hash = "#/fahrzeuge")); await page.click("[data-tab='album']"); await page.waitForSelector(".fleet-op"); // ohne Neuladen: die neue Fahrt ist da
  const sum = await page.locator(".al-c.on", { hasText: "Gelenkbus" }).textContent(); ok(sum.includes("1 gesammelt"), "Album: " + sum);
  await page.locator(".al-c.on", { hasText: "Gelenkbus" }).click(); await page.waitForSelector(".al-t .on"); eq((await page.textContent(".al-t .on")).trim(), "114");
  eq(log.errors, []); await ctx.close();
});

for (const [cat, mode, kmWanted] of [["B", "road", 7], ["T", "rail", 7], ["M", "rail", 7], ["BAT", "ship", 7], ["IC", "rail", 7], ["GB", null, 5]]) {
  await test(`Linie je Verkehrsmittel: ${cat} → ${mode ?? "Luftlinie, gestrichelt"}`, async () => {
    const { ctx, page, log } = await setup(browser);
    log.trips = [mk({ id: 900, category: cat, train: "1", stops: [{ n: "A", c: [47.2, 8.8] }, { n: "B", c: [47.22, 8.85] }], km: 5, route: null }), ...log.trips];
    log.routeResp = { km: 7, line: [[47.2, 8.8], [47.21, 8.82], [47.22, 8.85]], src: "test" };
    await page.goto(BASE + "#/fahrt/900"); await page.waitForSelector("#tmap path.leaflet-interactive"); await page.waitForTimeout(900);
    eq(log.routes || [], mode ? [mode] : [], "Routenart");
    const patch = log.posts.find((p) => p[0] === "trips-patch");
    if (mode) eq(patch?.[1].km, kmWanted, "km aus der Route"); else ok(!patch, "Seilbahn darf nicht umgerechnet werden");
    const dashed = await page.evaluate(() => [...document.querySelectorAll("#tmap path")].some((p) => p.getAttribute("stroke-dasharray")));
    eq(dashed, cat === "GB", "gestrichelt nur bei Seilbahn"); eq(log.errors, []); await ctx.close();
  });
}

await test("Routing-Ausfall: Linie wird nur vorläufig gespeichert (ohne Version)", async () => {
  const { ctx, page, log } = await setup(browser);
  log.trips = [mk({ id: 901, category: "IC", train: "1", stops: [{ n: "A", c: [47.2, 8.8] }, { n: "B", c: [47.22, 8.85] }], km: 5, route: null }), ...log.trips];
  log.routeResp = { km: 5, line: [[47.2, 8.8], [47.22, 8.85]], src: "brouter-seg", straight: 1, failed: 1 };
  await page.goto(BASE + "#/fahrt/901"); await page.waitForSelector("#tmap path.leaflet-interactive"); await page.waitForTimeout(900);
  const patch = log.posts.find((p) => p[0] === "trips-patch");
  ok(patch, "Linie gespeichert"); eq(patch[1].details?.rv, undefined, "ohne Version, damit sie später neu berechnet wird");
  eq(log.errors, []); await ctx.close();
});

await test("PC: Check-in nur mit der Tastatur (N, Tippen, Enter, Esc)", async () => {
  const { ctx, page, log } = await setup(browser, { viewport: { width: 1440, height: 900 } });
  await page.goto(BASE); await page.waitForSelector(".trip");
  await page.keyboard.press("n"); await page.waitForSelector("#q");
  await page.waitForFunction(() => document.activeElement?.id === "q");
  await page.keyboard.type("Rapperswil"); await page.waitForSelector("[data-hit]");
  await page.keyboard.press("Enter"); await page.waitForSelector("[data-j]");
  await page.waitForFunction(() => document.activeElement?.dataset.j === "0");
  await page.keyboard.press("ArrowDown"); await page.waitForFunction(() => document.activeElement?.dataset.j !== undefined && document.activeElement?.dataset.j !== "0");
  await page.keyboard.press("Enter"); await page.waitForSelector("#xq");
  await page.waitForFunction(() => document.activeElement?.id === "xq");
  await page.keyboard.press("Escape"); await page.waitForSelector("[data-j]");
  await page.keyboard.press("Escape"); await page.waitForSelector("#q");
  eq(log.errors, []); await ctx.close();
});

await test("PC: Seitenleiste, Feed mit rechter Spalte, grosse Karte bei der Fahrt", async () => {
  const { ctx, page, log } = await setup(browser, { viewport: { width: 1440, height: 900 } });
  log.trips.unshift(mk({ id: 41, km: 33, points: 9, dep: new Date(Date.now() - 36e5).toISOString() })); // von heute: Die Rangliste zeigt nur die letzten 30 Tage
  await page.goto(BASE); await page.waitForSelector(".trip");
  const nav = await page.evaluate(() => { const n = document.querySelector("nav.tabs").getBoundingClientRect(); return { w: n.width, h: n.height, d: [...document.querySelectorAll("nav.tabs a.d")].filter((a) => a.offsetParent).length }; });
  ok(nav.w > 200 && nav.w < 300 && nav.h > 800, "Seitenleiste links " + JSON.stringify(nav)); eq(nav.d, 4, "Rangliste, Reisen, Störungen, Einstellungen in der Leiste");
  ok(await page.isVisible("aside.side"), "rechte Spalte"); ok(!(await page.isVisible(".m-seg")), "keine Tabs oben");
  await page.click("nav.tabs a[href='#/rangliste']"); await page.waitForSelector(".meter"); ok(await page.isVisible("nav.tabs a[href='#/rangliste'].on"), "Rangliste aktiv");
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("#tmap");
  const mh = await page.evaluate(() => document.querySelector("#tmap").getBoundingClientRect().height); ok(mh > 600, "Karte gross: " + mh);
  ok(await page.isVisible(".t-acts [data-edit]"), "Bearbeiten oben");
  await page.click(".t-acts [data-edit]"); await page.waitForSelector(".sheet"); const sb = await page.evaluate(() => document.querySelector(".sheet").getBoundingClientRect()); ok(sb.bottom < 900 - 10, "Dialog in der Mitte");
  eq(log.errors, []); await ctx.close();
});

for (const [w, h, name] of [[320, 568, "iPhone SE (klein)"], [360, 740, "Android klein"], [768, 1024, "Tablet"], [1280, 800, "PC"]]) {
  await test(`Kein seitliches Überlaufen: ${name}, ${w} px`, async () => {
    const { ctx, page, log } = await setup(browser, { viewport: { width: w, height: h }, touch: w < 700 });
    log.profiles = []; log.follows = [];
    const bad = [];
    for (const r of ["#/", "#/checkin", "#/fahrt/2", "#/fahrt/4", "#/fahrzeuge", "#/fahrzeug/502%20015", "#/ich", "#/karte", "#/einstellungen"]) {
      await page.goto(BASE + r); await page.waitForSelector("main"); await page.waitForTimeout(500);
      const o = await page.evaluate(() => { const w = document.documentElement.clientWidth; const wide = [...document.querySelectorAll("main *")].filter((e) => !e.closest(".leaflet-container, .chips.scroll") && e.getBoundingClientRect().right > w + 1).slice(0, 2).map((e) => e.tagName + "." + e.className); return { over: document.documentElement.scrollWidth - w, wide }; });
      if (o.over > 1 || o.wide.length) bad.push(`${r}: +${o.over}px ${o.wide.join(",")}`);
    }
    eq(bad, []); eq(log.errors, []); await ctx.close();
  });
}

await test("Touch-Gerät: Check-in per Tippen bis zum Bestätigen", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true, viewport: { width: 390, height: 844 } });
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("[data-j]", { timeout: 5000 }).catch(async () => { throw new Error((await page.textContent("main")).replace(/\s+/g, " ").slice(0, 400) + " | " + log.errors.join(";")); }); // Handy: Tafel des nächsten Bahnhofs ohne Tippen
  await page.tap("[data-j='4']"); await page.waitForSelector("[data-x]"); await page.tap("[data-x]");
  await page.waitForSelector("[data-send]"); await ctx.close();
});

// Tafel mit Abfahrten ab jetzt (OJP): S 7 in 4 Min. mit Gleisänderung, IR 35 in 12 Min.
const liveBoard = (log) => {
  const isoS = (m) => new Date(Date.now() + m * 6e4).toISOString().slice(0, 17) + "00+00:00";
  const row = (name, cat, num, to, m, o = {}) => ({ name, category: cat, number: num, operator: "11", to, stop: { departure: isoS(m), platform: o.pl || "2", platformPlan: o.plan || o.pl || "2", delay: 0, prognosis: {} },
    passList: [{ station: { name: "Rapperswil SG" }, arrival: null, departure: isoS(m), delay: 0, platform: "2" }, { station: { name: "Meilen" }, arrival: isoS(m + 15), departure: null, delay: 0, platform: null }, { station: { name: to }, arrival: isoS(m + 35), departure: null, delay: 0, platform: null }] });
  log.ojp = { stationboard: [row("S 7", "S", "7", "Winterthur", 4, { pl: "3", plan: "1" }), row("IR 35", "IR", "35", "Chur", 12)] };
};

await test("Check-in: GPS-Start direkt auf der Tafel, 4 Taps bis eingecheckt", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  liveBoard(log);
  await page.goto(BASE + "#/"); await page.waitForSelector(".trip");
  await page.tap("nav.tabs a.fab"); // Tap 1: «+»
  await page.waitForSelector(".bd-row", { timeout: 8000 });
  eq(await page.locator("#q").count(), 0, "keine Suche, wenn der Standort klappt");
  eq(await page.textContent(".ck-st h2"), "Rapperswil SG", "alle Halte in der Nähe");
  ok(await page.locator("[data-near]").count() >= 2, "Chips für Bahnhöfe in der Nähe fehlen");
  eq(await page.locator("[data-mode]").count(), 0, "nur Züge: kein Verkehrsmittel wählen nötig");
  ok(/(^|\s)[345]Min\./.test(await page.textContent(".bd-row >> nth=0")), "«in X Min.» fehlt");
  ok(await page.$(".bd-row >> nth=0 >> .bd-pl.chg"), "Gleisänderung nicht markiert");
  await page.waitForTimeout(200); await shot(page, "60-gps-tafel");
  await page.tap("[data-j='1']"); // Tap 2: Zug
  await page.waitForSelector("[data-x]"); await page.tap("[data-x]:last-of-type"); // Tap 3: Ausstieg
  await page.waitForSelector("[data-send]"); await page.waitForTimeout(200); await shot(page, "61-bestaetigen");
  await page.tap("[data-send]"); // Tap 4: Einchecken
  await page.waitForFunction(() => location.hash.startsWith("#/live/"));
  const [, r] = log.posts.find((q) => q[0] === "trips"); eq(r.from_station, "Rapperswil SG"); eq(r.to_station, "Chur"); eq(r.category, "IR"); eq(r.is_private, false);
  eq(log.errors, []); await ctx.close();
});

await test("Schnell einchecken: Ausstieg antippen genügt, Rückgängig; zuerst Angaben ausfüllen; in den Einstellungen ausschalten; Nachtragen fragt", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true, quick: true }); liveBoard(log);
  const exit = async () => { await page.goto(BASE + "#/checkin"); await page.waitForSelector(".bd-row"); await page.tap("[data-j='1']"); await page.waitForSelector("[data-x]"); };
  await exit(); await page.tap("[data-x] >> nth=0"); await page.waitForSelector("[data-sure=go]"); const q = (await page.textContent(".sheet")).replace(/\s+/g, " "); ok(q.includes("Hier einchecken?") && q.includes("Rapperswil SG") && q.includes("Meilen") && q.includes("Gleis 2"), "Rückfrage: " + q); await page.waitForTimeout(500); await shot(page, "62-schnell");
  // anderer Halt: Fenster zu, nichts gespeichert, weiter auf «Ausstieg»
  await page.goBack(); await page.waitForSelector(".sheet-bg", { state: "detached" }); ok(await page.isVisible("[data-x]"), "noch auf «Ausstieg»"); eq(log.posts.filter((x) => x[0] === "trips").length, 0, "ohne Bestätigung nichts gespeichert");
  await page.evaluate(() => { window.blitz = false; new MutationObserver(() => { if (document.querySelector("[data-send]")) window.blitz = true; }).observe(document.body, { childList: true, subtree: true }); });
  await page.tap("[data-x]:last-of-type"); await page.tap("[data-sure=go]"); await page.waitForFunction(() => location.hash.startsWith("#/live/"));
  const P = () => log.posts.filter((q) => q[0] === "trips"); eq(P().length, 1, "genau einmal gespeichert"); eq(await page.evaluate(() => window.blitz), false, "«Bestätigen» blitzt auf"); eq(P()[0][1].to_station, "Chur"); eq(P()[0][1].is_private, false);
  await page.waitForSelector("#toast .toast-b"); ok((await page.textContent("#toast")).includes("Rückgängig")); await page.waitForTimeout(200); await shot(page, "62-schnell-live");
  const del = page.waitForRequest((r) => r.method() === "DELETE" && r.url().includes("/trips"), { timeout: 5000 }); await page.tap("#toast .toast-b"); await del; await page.waitForFunction(() => location.hash === "#/");
  eq(log.errors, []); await ctx.close();
  // Zuerst Angaben ausfüllen: nur für diesen Check-in
  const b = await setup(browser, { touch: true, quick: true }); liveBoard(b.log); const p = b.page;
  await p.goto(BASE + "#/checkin"); await p.waitForSelector(".bd-row"); await p.tap("[data-j='1']"); await p.waitForSelector("[data-x]");
  await p.tap("[data-x]:last-of-type"); await p.tap("[data-sure=fill]"); await p.waitForSelector("#d-priv", { state: "attached" }); await p.waitForTimeout(2800); eq(b.log.posts.filter((q) => q[0] === "trips").length, 0, "nicht von selbst gesendet");
  await p.goto(BASE + "#/einstellungen"); await p.waitForSelector("#quickck"); ok(await p.isChecked("#quickck"), "ohne Wahl an"); await p.locator("#quickck").scrollIntoViewIfNeeded(); await shot(p, "62-schnell-einstellung"); await p.tap("#quickck");
  eq(await p.evaluate(() => localStorage.getItem("komp-quick")), "0"); eq(b.log.errors, []); await b.ctx.close();
  // Nachtragen (Zeit gewählt): Angaben kommen weiterhin
  const c = await setup(browser, { touch: true, quick: true }), n = c.page;
  await n.goto(BASE + "#/checkin"); await n.waitForSelector("[data-j]"); await n.tap("[data-whent]"); await n.tap("[data-shift='-30']"); await n.waitForSelector("[data-j]"); await n.tap("[data-j]"); await n.waitForSelector("[data-x]");
  await n.tap("[data-x]"); await n.waitForSelector("[data-send]"); ok(!(await n.$("[data-sure]")), "beim Nachtragen nicht"); await n.waitForTimeout(2800); eq(c.log.posts.filter((q) => q[0] === "trips").length, 0); await c.ctx.close();
});

// Langsames Netz: Adressen, die auf [Muster, ms] passen, antworten um so viel später
const zaeh = (page, L) => page.addInitScript((L) => { const f = window.fetch; window.__lag = L; window.fetch = async (u, o) => { const x = window.__lag.find(([m]) => String(u?.url || u).includes(m)); if (x) await new Promise((r) => setTimeout(r, x[1])); return f(u, o); }; }, L);
await test("Langsames Netz: Tafel wartet nicht auf die Halte rundum, der Rest kommt dazu, Hinweis statt Stille", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); await zaeh(page, [["locations?", 5000], ["stop=8576090", 4000]]);
  const isoS = (m) => new Date(Date.now() + m * 6e4).toISOString().slice(0, 17) + "00+00:00";
  const r = (cat, num, to, m) => ({ name: `${cat} ${num}`, category: cat, number: num, operator: "11", to, stop: { departure: isoS(m), platform: "", delay: 0, prognosis: {} }, passList: [{ station: { name: "x" }, departure: isoS(m) }, { station: { name: to }, arrival: isoS(m + 9) }] });
  log.ojp = (stop) => ({ stationboard: stop === "8503110" ? [r("S", "7", "Winterthur", 6)] : stop === "8576090" ? [r("B", "991", "Kempraten", 3)] : [] });
  await page.goto(BASE + "#/checkin"); await page.waitForSelector(".bd-row", { timeout: 4500 }); // vor der Antwort auf die Suche nach Halten
  eq(await page.locator(".bd-row").count(), 1); ok((await page.textContent(".bd-row")).includes("Winterthur"), "Bahnhof zuerst");
  await page.waitForFunction(() => document.querySelector("main").textContent.includes("Weitere Halte in der Nähe laden noch"), null, { timeout: 8000 }); eq(await page.locator(".bd-row").count(), 1, "Tafel bleibt stehen");
  await page.waitForFunction(() => document.querySelectorAll(".bd-row").length === 2, null, { timeout: 8000 }); ok(!(await page.textContent("main")).includes("laden noch"), "Hinweis bleibt stehen");
  eq(log.ojpHits.filter((x) => x === "8503110").length, 1, "Bahnhof nur einmal geladen");
  eq(log.errors, []); await ctx.close();
});
await test("Langsames Netz: Bahnhof antippen zeigt sofort die Tafel; zurück bleibt zurück; Bahnhöfe vom Gerät brauchen keine Suche", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false, touch: true }); await zaeh(page, [["locations?", 6000], ["geocode", 6000]]); liveBoard(log);
  log.trips = [mk({ id: 41, from_station: "Jona, Bühl", to_station: "Chur", dep: new Date(Date.now() - 864e5).toISOString(), arr: new Date(Date.now() - 86e6).toISOString() })];
  await page.goto(BASE + "#/checkin"); await page.tap("[data-st='Chur']"); await page.waitForSelector(".bd-row", { timeout: 2500 }); // ohne Suche
  await page.tap("[data-change]"); await page.tap("[data-st='Jona, Bühl']"); await page.waitForFunction(() => document.querySelector(".ck-st h2")?.textContent === "Jona, Bühl" && document.querySelector(".skel"), null, { timeout: 1500 });
  await page.waitForFunction(() => document.querySelector("main").textContent.includes("Das Netz ist langsam"), null, { timeout: 5500 }); await shot(page, "64-langsam");
  await page.tap("[data-change]"); await page.waitForSelector("#q"); await page.waitForTimeout(2600); ok(await page.$("#q"), "die späte Antwort reisst einen von der Suche weg");
  eq(log.errors, []); await ctx.close();
});
await test("Live-Seite bei langsamem Netz: nicht «pünktlich» ohne Daten, Hinweis, Ersatz nach 6 s, letzter Stand nach Neustart", async () => {
  const iso = (m) => new Date(Date.now() + m * 6e4).toISOString(), stops = [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Meilen", 47.2696, 8.6436, iso(6)), st("Zürich HB", 47.3779, 8.5403, iso(20))];
  const { ctx, page, log } = await setup(browser, { geo: false, touch: true }); await zaeh(page, [["live=1", 9000]]);
  log.trips.unshift(mk({ id: 21, traveled_on: today, train: "18566", dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c), details: { line: "7", ojp: { j: "J21", d: today } } }));
  const call = (i, d, q) => ({ name: stops[i].n, arr: i ? stops[i].t : null, arrEst: i ? new Date(Date.parse(stops[i].t) + d * 6e4).toISOString() : null, dep: stops[i].t, depEst: new Date(Date.parse(stops[i].t) + d * 6e4).toISOString(), quay: q });
  log.ojpLive = { cancelled: false, situations: [], calls: [call(0, 0, "1"), call(1, 4, "2"), call(2, 4, "33")] };
  log.ojp = () => ({ stationboard: [{ name: "S 7", category: "S", number: "18566", operator: "11", to: "Zürich HB", ojp: { j: "J21", d: today }, stop: { departure: stops[0].t, platform: "1", delay: 0, prognosis: {} }, passList: [{ station: { name: "Rapperswil" }, departure: stops[0].t }, { station: { name: "Meilen" }, arrival: stops[1].t, delay: 2 }, { station: { name: "Zürich HB" }, arrival: stops[2].t, delay: 2 }] }] });
  const top = async () => (await page.textContent("#lvtop")).replace(/\s+/g, " "), has = (x, ms, m) => page.waitForFunction((x) => document.querySelector("#lvtop")?.textContent.includes(x), x, { timeout: ms }).catch(async () => { throw new Error(m + ": " + await top()); });
  await page.goto(BASE + "#/live/21"); await page.waitForSelector(".lv-name"); ok((await top()).includes("laut Fahrplan") && !(await top()).includes("pünktlich"), "ohne Live-Daten nie pünktlich: " + await top());
  await has("Live-Daten laden noch", 4000, "Hinweis fehlt"); await shot(page, "live-langsam");
  await has("+2'", 8000, "Tafel als Ersatz fehlt"); await has("+4'", 6000, "OJP gilt, sobald es da ist"); ok(!(await top()).includes("laden noch"), "Hinweis bleibt stehen");
  eq(log.ojpLiveHits.length, 1, "nicht mehrere Abfragen zugleich");
  // Neustart mit hängendem Netz: letzter Stand vom Gerät
  await page.reload(); await page.waitForSelector(".lv-name"); await has("+4'", 1500, "letzter Stand fehlt");
  eq(log.errors, []); await ctx.close();
});
await test("Live-Seite: Server antwortet nicht, Hinweis und neuer Versuch, danach pünktlich", async () => {
  const iso = (m) => new Date(Date.now() + m * 6e4).toISOString(), stops = [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Zürich HB", 47.3779, 8.5403, iso(20))];
  const { ctx, page, log } = await setup(browser, { geo: false, touch: true });
  await page.addInitScript(() => { const f = window.fetch; window.__weg = true; window.fetch = (u, o) => (window.__weg && /timetable|opendata|search\.ch/.test(String(u?.url || u)) ? Promise.reject(new TypeError("Failed to fetch")) : f(u, o)); });
  log.trips.unshift(mk({ id: 21, traveled_on: today, train: "18566", dep: iso(-10), arr: iso(20), stops, route: stops.map((s) => s.c), details: { line: "7", ojp: { j: "J21", d: today } } }));
  log.ojpLive = { cancelled: false, situations: [], calls: stops.map((s, i) => ({ name: s.n, arr: i ? s.t : null, arrEst: i ? s.t : null, dep: s.t, depEst: s.t, quay: "1" })) };
  await page.goto(BASE + "#/live/21"); await page.waitForFunction(() => document.querySelector("#lvtop")?.textContent.includes("nicht erreichbar"), null, { timeout: 6000 }); ok((await page.textContent("#lvtop")).includes("laut Fahrplan"));
  await page.evaluate(() => { window.__weg = false; }); await page.waitForFunction(() => /pünktlich/.test(document.querySelector("#lvtop")?.textContent) && !/nicht erreichbar/.test(document.querySelector("#lvtop").textContent), null, { timeout: 22000 });
  await ctx.close();
});
await test("Deine Strecke: ab zwei Fahrten und als Rückfahrt von heute, beim Umsteigen nicht", async () => {
  const at = (h) => new Date(Date.now() - h * 36e5).toISOString(), day = (h) => new Date(Date.now() - h * 36e5).toLocaleDateString("sv", { timeZone: "Europe/Zurich" });
  for (const [L, want] of [[[[72, "Rapperswil SG", "Chur"], [48, "Rapperswil SG", "Chur"]], ["Chur"]], [[[72, "Rapperswil SG", "Chur"]], []], [[[.5, "Winterthur", "Rapperswil SG"]], []], [[[1.2, "Winterthur", "Rapperswil SG"]], day(1.4) === day(0) ? ["Winterthur"] : []]]) {
    const { ctx, page, log } = await setup(browser, { touch: true }); liveBoard(log);
    log.trips = L.map(([h, a, b], i) => mk({ id: 50 + i, from_station: a, to_station: b, traveled_on: day(h + .2), dep: at(h + .2), arr: at(h) }));
    await page.goto(BASE + "#/checkin"); await page.waitForSelector(".bd-row"); eq(await page.locator(".ck-quick .grow > b").allTextContents(), want.map((x) => "→ " + x), JSON.stringify(L));
    eq(log.errors, []); await ctx.close();
  }
});

await test("Check-in ab Standort: eine Tafel für alle Halte in der Nähe, Bus am Nachbarhalt einchecken", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  const isoS = (m) => new Date(Date.now() + m * 6e4).toISOString().slice(0, 17) + "00+00:00";
  const r = (name, cat, num, to, m, from) => ({ name, category: cat, number: num, operator: "11", to, stop: { departure: isoS(m), platform: cat === "B" ? "" : "2", delay: 0, prognosis: {} },
    passList: [{ station: { name: from, coordinate: { x: 47.2251, y: 8.8166 } }, departure: isoS(m) }, { station: { name: "Kreuz", coordinate: { x: 47.23, y: 8.83 } }, arrival: isoS(m + 4) }, { station: { name: to, coordinate: { x: 47.24, y: 8.84 } }, arrival: isoS(m + 9) }] });
  log.ojp = (stop) => ({ stationboard: stop === "8503110" ? [r("S 7", "S", "7", "Winterthur", 6, "Rapperswil SG")]
    : stop === "8576090" ? [r("B 991", "B", "991", "Kempraten", 3, "Rapperswil SG, Bahnhof"), r("B 993", "B", "993", "Jona", 9, "Rapperswil SG, Bahnhof")]
      : stop === "8591746" ? [r("B 993", "B", "993", "Jona", 10, "Rapperswil SG, Bahnhof Süd")] : [] });
  await page.goto(BASE + "#/checkin"); await page.waitForSelector(".bd-row", { timeout: 8000 });
  await page.waitForFunction(() => document.querySelectorAll(".bd-row").length === 3);
  eq(await page.textContent(".ck-st h2"), "Rapperswil SG");
  const rows = await page.locator(".bd-row").evaluateAll((l) => l.map((e) => e.textContent.replace(/\s+/g, " ")));
  eq(await page.locator(".ck-st h2").allTextContents(), ["Rapperswil SG", "Rapperswil SG, Bahnhof"]); ok(rows[0].includes("Winterthur") && rows[1].includes("Kempraten") && rows[2].includes("Jona"), "Tafel: " + rows.join(" | "));
  eq(await page.locator("[data-mode]").count(), 0, "nach Haltestelle getrennt: keine Filter"); eq(await page.locator(".ck-all").allTextContents(), ["Alle Züge", "Alle Busse"]);
  await page.waitForTimeout(200); await shot(page, "63-naehe-tafel");
  // Bus am Nachbarhalt: Halt der Fahrt ist der Bushalt
  await page.tap(".bd-row >> nth=1"); await page.waitForSelector("[data-x]");
  ok((await page.textContent("main")).includes("ab Rapperswil SG, Bahnhof"), "Ausstieg: ab Bushalt");
  await page.tap("[data-back]"); await page.waitForSelector(".bd-row");
  eq(await page.textContent(".ck-st h2"), "Rapperswil SG", "zurück: wieder die Nähe-Tafel");
  await page.tap(".bd-row >> nth=1"); await page.waitForSelector("[data-x]"); await page.tap("[data-x]:last-of-type");
  await page.waitForSelector("[data-send]"); await page.tap("[data-send]");
  await page.waitForFunction(() => /#\/(live|fahrt)\//.test(location.hash));
  const [, t] = log.posts.find((q) => q[0] === "trips");
  eq([t.from_station, t.to_station, t.category, t.train], ["Rapperswil SG, Bahnhof", "Kempraten", "B", "991"]);
  // Einzelner Halt per Knopf, dann wieder alle
  await page.goto(BASE + "#/abfahrten"); await page.waitForSelector("[data-near='0']");
  await page.tap("[data-near='0']"); await page.waitForFunction(() => document.querySelector(".ck-st h2")?.textContent === "Rapperswil SG");
  await page.waitForFunction(() => document.querySelectorAll(".bd-row").length === 1);
  await page.tap("[data-nearall]"); await page.waitForFunction(() => document.querySelectorAll(".bd-row").length === 3);
  eq(log.errors, []); await ctx.close();
});

await test("Fahrt erkennen: GPS bewegt sich entlang der S6, Einstieg wählen, einchecken", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  const { decodePolyline } = await import("../../js/lib/transitous.js");
  const SEG = FX("tr-maptrips-rapperswil.json"), TRIP = FX("tr-trip-s6.json");
  const s6 = SEG.find((s) => s.trips[0].routeShortName === "S6" && s.from.name === "Schmerikon");
  // Aufzeichnung so verschieben, dass die S6 gerade zwischen Schmerikon und Blumenau ist
  const mid = (Date.parse(s6.departure) + Date.parse(s6.arrival)) / 2, shift = Math.round((Date.now() - mid) / 6e4) * 6e4;
  const mv = (o) => JSON.parse(JSON.stringify(o).replace(/"(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ)"/g, (x, t) => JSON.stringify(new Date(Date.parse(t) + shift).toISOString())));
  const segs = mv(SEG), trip = mv(TRIP), L = decodePolyline(s6.polyline, 5), P = (f) => L[Math.round(f * (L.length - 1))];
  await page.route("https://api.transitous.org/**", (r) => {
    const u = new URL(r.request().url()); (log.tr ||= []).push(u.pathname);
    const body = u.pathname.endsWith("/map/trips") ? segs : u.pathname.endsWith("/trip") ? trip : [];
    return r.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
  });
  const dep = trip.legs[0].intermediateStops.find((x) => x.name === "Schmerikon").scheduledDeparture, iso = (t) => new Date(t).toISOString().slice(0, 19) + "+00:00";
  log.ojp = (stop) => ({ stationboard: stop === "8503115" ? [{ name: "S6", category: "S", number: "6", operator: "11", to: "Rapperswil SG", stop: { departure: iso(dep), platform: "2", delay: 0, prognosis: {} },
    passList: [{ station: { name: "Schmerikon", coordinate: { x: 47.2252, y: 8.9434 } }, departure: iso(dep) }, { station: { name: "Blumenau", coordinate: { x: 47.2238, y: 8.8413 } }, arrival: iso(Date.parse(dep) + 6 * 6e4) }, { station: { name: "Rapperswil SG", coordinate: { x: 47.2251, y: 8.8166 } }, arrival: iso(Date.parse(dep) + 10 * 6e4) }] }] : [] });
  await ctx.setGeolocation({ latitude: P(0.4)[0], longitude: P(0.4)[1] });
  await page.goto(BASE + "#/checkin");
  await page.waitForFunction(() => !document.querySelector("main .skel") && /Im Moment fährt nichts mehr|Schmerikon/.test(document.querySelector("main")?.textContent || "")); // fertige Tafel: die Überschrift beim Laden ist nur kurz da
  await page.waitForTimeout(800);
  await ctx.setGeolocation({ latitude: P(0.5)[0], longitude: P(0.5)[1] }); // etwa 400 m weiter: man fährt
  await page.waitForSelector(".ck-ride [data-ride]", { timeout: 8000 });
  const card = (await page.textContent(".ck-ride")).replace(/\s+/g, " ");
  ok(card.includes("Du fährst wohl mit") && card.includes("S6") && card.includes("Schmerikon → Blumenau") && card.includes("Transitous"), "Karte: " + card);
  await page.waitForTimeout(200); await shot(page, "64-fahrt-erkannt");
  await page.tap(".ck-ride [data-ride='0']"); await page.waitForSelector("[data-rideat]");
  const stops = await page.locator("[data-rideat]").evaluateAll((l) => l.map((e) => e.textContent.replace(/\s+/g, " ").trim()));
  ok(stops[0].startsWith("Schmerikon") && stops.at(-1).startsWith("Schwanden GL") && !stops.some((x) => x.startsWith("Blumenau")), "Einstiege: " + stops.join(" | "));
  await page.tap("[data-rideat='0']"); await page.waitForSelector("[data-x]");
  ok((await page.textContent("main")).includes("ab Schmerikon"), "Ausstieg ab Schmerikon");
  await page.tap("[data-x]:last-of-type"); await page.waitForSelector("[data-send]"); await page.tap("[data-send]");
  await page.waitForFunction(() => /#\/(live|fahrt)\//.test(location.hash));
  const [, t] = log.posts.find((q) => q[0] === "trips");
  eq([t.from_station, t.to_station, t.category], ["Schmerikon", "Rapperswil SG", "S"]);
  ok(log.tr.some((x) => x.endsWith("/map/trips")), "map/trips abgefragt");
  eq(log.errors, []); await ctx.close();
});

await test("Fahrt erkennen von Hand: nichts gefunden zeigt einen Hinweis", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("[data-ridefind]", { timeout: 8000 });
  await page.tap("[data-ridefind]"); await page.waitForSelector(".ck-ride");
  await page.waitForFunction(() => /Keine Fahrt erkannt/.test(document.querySelector(".ck-ride")?.textContent || ""), null, { timeout: 15000 });
  await page.tap("[data-rideno]"); await page.waitForSelector(".ck-ride", { state: "detached" });
  ok(await page.locator("[data-ridefind]").count() === 1, "Knopf wieder da");
  eq(log.errors, []); await ctx.close();
});

await test("Check-in: Wagenreihung im Schritt Ausstieg (Sektoren, Kurzinfo, Fahrtrichtung)", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false });
  const sp = (sectors) => [{ sectors, stopPoint: { name: "Rapperswil SG", uic: 8503110 }, track: "4", accessToPreviousVehicle: true }];
  const car = (position, typeCodeName, sectors, props = {}) => ({ position, number: 0, vehicleIdentifier: { typeCodeName, evn: "94 85 0 511 0" + position + "0-0" }, formationVehicleAtScheduledStops: sp(sectors), vehicleProperties: { length: 25, ...props } });
  log.fz = { formations: [{ formationVehicles: [car(1, "Bt", "D", { number2class: 60 }), car(2, "B", "D,C", { numberBikeHooks: 8 }), car(3, "AB", "C,B", { number1class: 30, number2class: 40 }), car(4, "B", "B,A", { accessibilityProperties: { disabledCompartment: true } })] }] };
  // Zugänge und Auslastung am Einstieg (für jede Zugnummer gleich)
  log.acc = { at: 1, st: { 8503110: { n: "Rapperswil SG", c: [47.2248, 8.8168], g: { 4: { A: "TR", C: "L" } } } } };
  log.occ = { n: ["Rapperswil SG", "Jona"], r: ["0 1"], t: {} }; for (let k = 0; k < 4e4; k++) log.occ.t[k] = [0, "13"];
  await page.goto(BASE + "#/checkin"); await page.fill("#q", "Rapperswil"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-j]"); await page.click("[data-j]");
  await page.click("[data-fz]"); await page.waitForSelector("#fzbox .pf-car", { timeout: 8000 });
  const txt = (await page.textContent("#fzbox")).replace(/\s+/g, " ");
  ok(txt.includes("Wagenreihung") && txt.includes("Gleis 4") && txt.includes("1. Klasse: Sektor B–C") && txt.includes("Velo: Sektor C–D") && txt.includes("Rollstuhl: Sektor A–B"), "Kurzinfo: " + txt);
  eq((await page.locator("#fzbox .pf-band span").allTextContents()).join(""), "ABCD");
  await page.waitForSelector("#fzbox .occ"); await page.waitForSelector("#fzbox .lv-acc");
  const oc = (await page.textContent("#fzbox .occ")).replace(/\s+/g, " "); ok(/Auslastung ab Rapperswil SG .*1\. Klasse ?wenig besetzt.*2\. Klasse ?stark besetzt/.test(oc) && !oc.includes("Ab "), "Auslastung: " + oc);
  eq(await page.locator("#fzbox .pf-band span").evaluateAll((L) => L.map((x) => x.querySelectorAll("svg").length)), [2, 0, 1, 0]);
  ok((await page.textContent("#fzbox .fz-dir")).includes("››"), "Fahrtrichtung nach rechts (Fahrzeug 1 bei D)");
  ok(await page.isVisible("#xq"), "Ausstieg-Suche bleibt"); await shot(page, "ck-wagenreihung");
  // Bestätigen: Wagen antippen füllt Klasse, Fahrzeug und Position
  await page.click("[data-x]"); await page.waitForSelector("#veh .pf-car");
  await page.click("#veh .pf-car[data-car='2']"); await page.waitForSelector("#veh .pf-car.me");
  ok((await page.textContent("#veh .fz-picked")).includes("2. Fahrzeug · 2. Klasse · Sektor C–D"), "Auswahl: " + await page.textContent("#veh .fz-picked"));
  eq(await page.inputValue("#d-class"), "2. Klasse");
  const unit = await page.locator("#veh .chip.on").allTextContents(); await shot(page, "ck-wagen-gewaehlt");
  await page.click("[data-send]"); await page.waitForFunction(() => location.hash.startsWith("#/fahrt/") || location.hash.startsWith("#/live/"));
  const [, row] = log.posts.find((p) => p[0] === "trips");
  eq(row.details.wpos, 2); eq(row.details.class, "2. Klasse"); ok(unit.length <= 1, "höchstens ein Fahrzeug gewählt: " + unit);
  eq(log.errors, []); await ctx.close();
});

await test("Wagenreihung IC 8 (echte Daten): 14 statt 28 Fahrzeuge, Modul angeschrieben, Wagen 18 deklassiert", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false });
  log.fz = JSON.parse(fs.readFileSync(new URL("../fixtures/fz-ic8-829.json", import.meta.url), "utf8").replaceAll('"Brig"', '"Rapperswil SG"').replaceAll("8501609", "8503110"));
  await page.goto(BASE + "#/checkin"); await page.fill("#q", "Rapperswil"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-j]"); await page.click("[data-j]"); await page.click("[data-fz]"); await page.waitForSelector("#fzbox .pf-car", { timeout: 8000 });
  eq(await page.locator("#fzbox .pf-car b").allTextContents(), ["Lok", "18", "19", "20", "9", "7", "8", "6", "5", "4", "2", "3", "1", "Lok"]);
  eq((await page.locator("#fzbox .pf-to .on").allTextContents()), ["Modul"]);
  eq(await page.locator("#fzbox .pf-car[data-car='4'] small").textContent(), "2. Kl. dekl.");
  ok((await page.textContent("#fzbox .fz-sum")).includes("Deklassiert: Wagen 18, Sektor A"));
  const fit = await page.locator("#fzbox .pf-car small").evaluateAll((L) => L.every((x) => x.scrollWidth <= x.parentElement.clientWidth)); ok(fit, "Text passt ins Kästchen");
  await shot(page, "ck-modul"); await page.click("[data-x]"); await page.waitForSelector("#veh .pf-car");
  await page.click("#veh .pf-car[data-car='4']"); await page.waitForSelector("#veh .pf-car.me"); eq(await page.inputValue("#d-class"), "2. Klasse");
  ok((await page.textContent("#veh .fz-picked")).includes("deklassiert")); await shot(page, "ck-modul-wahl");
  eq(log.errors, []); await ctx.close();
});

await test("Wagenreihung vom Ersatzweg: nur die Reihung pro Halt, trotzdem Wagen, Sektoren und Wagenwahl; bleibt für die Live-Seite", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }), full = JSON.parse(fs.readFileSync(new URL("../fixtures/fz-ic8-829.json", import.meta.url), "utf8").replaceAll('"Brig"', '"Rapperswil SG"').replaceAll("8501609", "8503110"));
  log.fz = { formationsAtScheduledStops: full.formationsAtScheduledStops, lastUpdate: full.lastUpdate, ersatz: "stop_based" };
  await page.goto(BASE + "#/checkin"); await page.fill("#q", "Rapperswil"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-j]"); await page.click("[data-j]"); await page.click("[data-fz]"); await page.waitForSelector("#fzbox .pf-car", { timeout: 8000 });
  eq(await page.locator("#fzbox .pf-car b").allTextContents(), ["Lok", "18", "19", "20", "9", "7", "8", "6", "5", "4", "2", "3", "1", "Lok"]); ok((await page.textContent("#fzbox")).includes("Gleis 3"), "Gleis"); await shot(page, "ck-ersatz");
  await page.click("[data-x]"); await page.waitForSelector("#veh .pf-car"); await page.click("#veh .pf-car[data-car='6']"); await page.waitForSelector("#veh .pf-car.me"); await shot(page, "ck-ersatz-wahl");
  await page.click("[data-send]"); await page.waitForFunction(() => /^#\/(fahrt|live)\//.test(location.hash)); const [, row] = log.posts.find((p) => p[0] === "trips"); ok(row.details.fz?.no, "Zug für die Live-Seite gemerkt"); eq(row.vehicle_numbers || [], []);
  eq(log.errors, []); await ctx.close();
});

await test("Check-in im fahrenden Zug: eben abgefahrene Züge eingeklappt, aufklappen, einchecken", async () => {
  const { ctx, page, log } = await setup(browser);
  const isoS = (m) => new Date(Date.now() + m * 6e4).toISOString().slice(0, 17) + "00+00:00";
  const row = (name, cat, num, to, m) => ({ name, category: cat, number: num, operator: "11", to, stop: { departure: isoS(m), platform: "2", platformPlan: "2", delay: 0, prognosis: {} },
    passList: [{ station: { name: "Rapperswil SG" }, arrival: null, departure: isoS(m), delay: 0, platform: "2" }, { station: { name: to }, arrival: isoS(m + 35), departure: null, delay: 0, platform: null }] });
  log.ojp = { stationboard: [row("S 15", "S", "15", "Zürich HB", -6), row("IR 35", "IR", "35", "Chur", 10)] };
  await page.goto(BASE + "#/abfahrten"); await page.waitForSelector(".bd-row", { timeout: 10000 });
  eq(await page.locator(".bd-row").count(), 1, "abgefahrener Zug ist eingeklappt");
  ok((await page.textContent("[data-gone]")).includes("Schon im Zug?"), "Hinweis auf abgefahrene Züge fehlt");
  await page.click("[data-gone]"); await page.waitForSelector(".bd-row.past");
  const t = (await page.textContent(".bd-row.past")).replace(/\s+/g, " ");
  ok(t.includes("Zürich HB") && /vor [567]Min\./.test(t), "abgefahrener Zug: " + t);
  await page.click(".bd-row.past"); await page.waitForSelector("[data-x]", { timeout: 8000 });
  await page.click("[data-x]:last-of-type"); await page.waitForSelector("[data-send]"); await page.click("[data-send]");
  await page.waitForFunction(() => location.hash.startsWith("#/live/")); // läuft schon
  const [, r] = log.posts.find((q) => q[0] === "trips"); eq(r.to_station, "Zürich HB"); eq(r.category, "S");
  eq(log.errors, []); await ctx.close();
});

await test("Check-in: Zeitwahl auf der Tafel eingeklappt, öffnet sich beim Antippen", async () => {
  const { ctx, page } = await setup(browser, { touch: true });
  const boards = []; page.on("request", (r) => r.url().includes("/stationboard") && boards.push(decodeURIComponent(r.url())));
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("[data-j]");
  eq(await page.locator("[data-shift], #wdate").count(), 0, "Zeitwahl müsste eingeklappt sein");
  eq((await page.textContent("[data-whent]")).trim(), "Jetzt");
  await page.tap("[data-whent]"); await page.waitForSelector("[data-shift='30']");
  ok(await page.isVisible("#wdate") && await page.isVisible("[data-now].on"), "Datum/Jetzt fehlen");
  await page.waitForTimeout(200); await shot(page, "62-zeitwahl-offen");
  const n = boards.length;
  // kurz vor Mitternacht steht das Datum davor
  await page.tap("[data-shift='30']"); await page.waitForFunction(() => /^ab (\d\d\.\d\d\.\d{4} )?\d\d:\d\d/.test(document.querySelector("[data-whent]")?.textContent.trim()));
  await page.waitForSelector("[data-j]"); ok(boards.length > n, "Tafel nicht neu geladen");
  await page.tap("[data-whent]"); await page.waitForFunction(() => !document.querySelector("[data-shift]"));
  ok(/^ab (\d\d\.\d\d\.\d{4} )?\d\d:\d\d$/.test((await page.textContent("[data-whent]")).trim()), "eingeklappte Zeile zeigt die Zeit nicht");
  await ctx.close();
});

await test("Check-in bestätigen: Schalter «Nur für mich», Nummer hinter Link, kein doppeltes Zurück, Knopf frei", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("[data-j]");
  await page.tap("[data-j='4']"); await page.waitForSelector("[data-x]"); await page.tap("[data-x]:last-of-type");
  await page.waitForSelector("[data-send]"); await page.waitForSelector("[data-u='502 015']");
  ok(await page.isVisible("#d-priv"), "Schalter muss ohne «Mehr Angaben» sichtbar sein");
  eq(await page.getAttribute("#d-priv", "role"), "switch");
  ok(!(await page.isVisible("#nr")), "Nummernfeld gehört hinter den Link");
  eq(await page.locator("main [data-back]").count(), 1, "nur ein Zurück, oben");
  // Knopf liegt über der Leiste unten, auch ganz oben auf der Seite
  const free = () => page.evaluate(() => { const b = document.querySelector("[data-send]").getBoundingClientRect(), n = document.querySelector("nav.tabs").getBoundingClientRect(); return b.bottom <= n.top - 20 && b.top >= 0 && b.bottom <= innerHeight; });
  await page.evaluate(() => window.scrollTo(0, 0)); ok(await free(), "Einchecken verdeckt oder nicht im Bild");
  await page.tap("#nrfix summary"); await page.waitForSelector("#nr", { state: "visible" });
  eq(await page.inputValue("#nr"), "", "noch nichts gewählt");
  await page.tap("[data-u='502 015']"); ok(await page.isVisible("#nr"), "Link muss offen bleiben"); eq(await page.inputValue("#nr"), "502 015");
  await page.tap("label[for=d-priv]"); ok(await page.isChecked("#d-priv"), "Schalter lässt sich nicht antippen");
  await page.waitForTimeout(200); await shot(page, "63-nur-fuer-mich");
  await page.tap("[data-send]"); await page.waitForFunction(() => location.hash.startsWith("#/fahrt/"));
  const [, r] = log.posts.find((q) => q[0] === "trips"); eq(r.is_private, true); eq(r.vehicle_numbers, ["502 015"]);
  ok(r.details.fz?.no && r.details.fz?.evu, "Wagenreihung (details.fz) fehlt: " + JSON.stringify(r.details));
  eq(log.errors, []); await ctx.close();
});

await test("Check-in: Fehlerkarten (kein GPS, Bahnhof nicht gefunden, keine Abfahrten)", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true, geo: false });
  await page.goto(BASE + "#/checkin"); await page.waitForSelector(".ck-err[data-err='gps']", { timeout: 15000 });
  const t = (await page.textContent(".ck-err")).replace(/\s+/g, " ");
  ok(t.includes("Standort") && t.includes("Erlaube"), "Hinweis auf die Berechtigung fehlt: " + t);
  ok(await page.isVisible(".ck-err [data-gps]") && await page.isVisible(".ck-err [data-find]"), "Knöpfe «Nochmals» und «Bahnhof suchen» fehlen");
  ok(await page.isVisible("#q"), "Suche fehlt");
  await page.waitForSelector(".ck-recent .chip"); const chips = await page.locator(".ck-recent .chip").count(); ok(chips >= 1 && chips <= 4, "höchstens 4 letzte Bahnhöfe, waren " + chips);
  ok(!(await page.isVisible("[data-manual]")), "«Von Hand» steckt unter «Andere Fahrt erfassen»");
  ok(!(await page.isVisible(".kbd-hint")), "Tastatur-Tipp nur am PC");
  await page.waitForTimeout(200); await shot(page, "64-fehler-kein-gps");
  await page.tap(".ck-err [data-find]"); await page.waitForFunction(() => document.activeElement?.id === "q");
  // Bahnhof gibt es nicht
  await page.route("https://transport.opendata.ch/**", (r) => r.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(new URL(r.request().url()).pathname.endsWith("/stationboard") ? { stationboard: [] } : { stations: [] }) }));
  await page.goto(BASE + "#/checkin/Xyzwil"); await page.waitForSelector(".ck-err[data-err='notfound']");
  ok((await page.textContent(".ck-err")).includes("Xyzwil"), "Name fehlt in der Karte");
  // Bahnhof ohne Abfahrten
  await page.unroute("https://transport.opendata.ch/**");
  await page.route("https://transport.opendata.ch/**", (r) => r.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(new URL(r.request().url()).pathname.endsWith("/stationboard") ? { station: {}, stationboard: [] } : FX("loc-rapperswil.json")) }));
  await page.goto(BASE + "#/"); await page.goto(BASE + "#/checkin/Rapperswil"); await page.waitForSelector(".ck-err[data-err='none']", { timeout: 15000 });
  ok(await page.isVisible(".ck-err [data-retry]") && await page.isVisible(".ck-err [data-find]"), "Knöpfe fehlen bei «Keine Abfahrten»");
  await shot(page, "65-fehler-keine-abfahrten"); ok(/fährt .* nichts\./.test(await page.textContent(".ck-err")), "Satz unvollständig");
  eq(log.errors, []); await ctx.close();
});

await test("Nach dem Einchecken: laufende Fahrt auf die Live-Seite, nachgetragene auf die Fahrt-Seite", async () => {
  const { ctx, page, log } = await setup(browser);
  liveBoard(log);
  await page.goto(BASE + "#/abfahrten/Rapperswil"); await page.waitForSelector(".bd-row");
  await page.click("[data-j='0']"); await page.waitForSelector("[data-x]"); await page.fill("#xq", "Meilen"); await page.click("[data-x]");
  await page.waitForSelector("[data-send]"); await page.click("[data-send]");
  await page.waitForFunction(() => /^#\/live\/\d+$/.test(location.hash));
  const id = await page.evaluate(() => location.hash.split("/")[2]);
  eq(log.posts.filter((q) => q[0] === "trips").at(-1)[1].to_station, "Meilen"); ok(+id > 100, "Live-Seite der neuen Fahrt erwartet: " + id);
  await page.waitForFunction(() => document.querySelector("main")?.textContent.includes("Meilen"));
  // Nachgetragen (aufgezeichnete Tafel liegt in der Vergangenheit)
  delete log.ojp;
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  await page.fill("#q", "Rapperswil"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-j]"); await page.click("[data-j='0']"); await page.waitForSelector("[data-x]"); await page.click("[data-x]:last-of-type");
  await page.waitForSelector("[data-send]"); await page.click("[data-send]"); await page.waitForFunction(() => location.hash.startsWith("#/fahrt/"));
  eq(log.errors, []); await ctx.close();
});

await test("Service Worker: installiert und speichert die ganze App-Hülle", async () => {
  const { ctx, page, log } = await setup(browser, { sw: true });
  await page.goto(BASE); await page.waitForSelector(".trip");
  const r = await page.evaluate(async () => {
    await Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error("Service Worker wurde nicht aktiv (Installation fehlgeschlagen?)")), 8000))]);
    const keys = await (await caches.open((await caches.keys())[0])).keys();
    return { n: keys.length, paths: keys.map((k) => new URL(k.url).pathname) };
  });
  const sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
  const want = [...sw.match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]).length;
  eq(r.n, want, "gecachte Dateien"); eq(log.errors, []); await ctx.close();
});

await test("Mitteilungen: Kachel, Fahrt als Bild und Knöpfe; kaputte Daten zeigen das Logo", async () => {
  const { ctx, page, log } = await setup(browser, { sw: true });
  await page.goto(BASE); await page.waitForSelector(".trip"); await page.evaluate(() => navigator.serviceWorker.ready);
  const w = ctx.serviceWorkers()[0] || (await ctx.waitForEvent("serviceworker"));
  const look = (d) => w.evaluate((x) => self.notiLook(x), d);
  const pic = (o) => ({ l: "RE1", k: "re", h: "Nächster Halt Kandersteg", ht: "10:40", z: "10:51", zt: "Ankunft Goppenstein", d: 0, n: 6, i: 4, a: ["Bern", "09:39"], b: ["Goppenstein", "10:51"], ...o });
  const all = { fahrt: { tile: ["Ankunft", "10:51"], pic: pic({ f: .8 }), acts: [["Anschlüsse", "./#/live/1/conn"], ["Halte", "./#/live/1/stops"], ["Zu viel", "./"]] },
    lang: { tile: ["Gleis", "21/22 A-D", "warn"], pic: pic({ l: "S 12", k: "s", h: "Nächster Halt Yverdon-les-Bains, Champ-Pittet", zt: "Ankunft La Chaux-de-Fonds-Grenier", d: 12, n: 20, i: 0, b: ["La Chaux-de-Fonds-Grenier", "10:51"] }) },
    da: { tile: ["Ankunft", "10:51", "ok"], pic: pic({ h: "Angekommen in Goppenstein", ht: "", n: 6, i: 6 }) }, stoerung: { tile: ["Störung", "!", "bad"] }, person: { av: "test" } };
  for (const [k, d] of Object.entries(all)) {
    const r = await look(d); ok(/^data:image\/png/.test(r.icon), k + ": Kachel fehlt"); eq(!!r.image, !!d.pic, k + ": Bild"); eq(r.actions.length, Math.min(2, d.acts?.length || 0));
    const size = await page.evaluate(async (u) => { const i = new Image(); i.src = u; await i.decode(); return [i.width, i.height]; }, r.image || r.icon); eq(size, d.pic ? [1200, 600] : [192, 192]);
    if (SHOTS) for (const n of ["icon", "image"]) if (r[n]) fs.writeFileSync(path.join(SHOTS, `noti-${k}-${n}.png`), Buffer.from(r[n].split(",")[1], "base64"));
  }
  eq(await w.evaluate(() => self.fonts.size), 2, "Schrift der App geladen");
  eq((await look({ pic: { l: "S7" } })).image, undefined); eq((await look({})).icon, undefined);
  // Ganzer Weg: Push-Ereignis -> Mitteilung mit allem
  const n = await w.evaluate((d) => new Promise((done, no) => { // der Testbrowser zeigt keine Mitteilungen: Aufruf abfangen
    self.registration.showNotification = async (t, o) => done({ t, icon: o.icon.slice(0, 10), badge: o.badge, data: o.data }); setTimeout(() => no(new Error("keine Mitteilung")), 6000);
    self.dispatchEvent(new PushEvent("push", { data: JSON.stringify(d) }));
  }), { title: "Kandersteg 10:40, Gleis 1", body: "Ankunft", url: "./#/live/1", tag: "t", silent: true, quiet: "https://x.test/live-push?quiet=1.a", ...all.fahrt });
  eq([n.t, n.icon, n.badge.split("/").at(-1), n.data.acts[0][1]], ["Kandersteg 10:40, Gleis 1", "data:image", "badge-96.png", "./#/live/1/conn"]);
  // Weggewischt: der Server erfährt es (sonst käme sie jede Minute wieder); andere Mitteilungen melden nichts
  const off = await w.evaluate((data) => { const got = [], f = self.fetch; self.fetch = async (u, o) => { got.push([u, o.method]); return new Response(""); };
    for (const d of [data, { url: "./" }]) { const e = new Event("notificationclose"); e.notification = { data: d }; e.waitUntil = () => {}; self.dispatchEvent(e); } self.fetch = f; return got; }, n.data);
  eq(off, [["https://x.test/live-push?quiet=1.a", "POST"]]);
  // Der Punkt wandert zwischen zwei Halten
  const at = []; for (const f of [.1, .9]) at.push((await look({ pic: pic({ f }) })).image); ok(at[0] !== at[1], "Punkt bleibt stehen");
  eq(log.errors, []); await ctx.close();
});

await test("Android-App: laufende Fahrt geht mit Schlüssel an die App, gelöscht verschwindet sie; Teilen, Speichern, Einstellungen", async () => {
  const { ctx, page, log } = await setup(browser); const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  log.trips.unshift(mk({ id: 31, category: "B", train: "591", from_station: "Goppenstein, Bahnhof", to_station: "Gampel, Dorf", traveled_on: today, dep: iso(-5), arr: iso(10), stops: [st("Goppenstein, Bahnhof", 46.36, 7.75, iso(-5)), st("Gampel, Dorf", 46.31, 7.74, iso(10))] }));
  await page.route("https://yxqvgmqafgfdzpvdlvhe.supabase.co/functions/v1/live-push**", (r) => r.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": "application/json" }, body: JSON.stringify({ k: { 31: "abc" } }) }));
  await page.addInitScript(() => { window.got = []; window.KompApp = { postMessage: (m) => { m = JSON.parse(m); got.push(m); if (m.t === "hello") setTimeout(() => KompApp.onmessage?.({ data: JSON.stringify({ notify: window.erlaubt || false, v: 2 }) })); if (m.t === "perm") { window.erlaubt = true; KompApp.onmessage({ data: JSON.stringify({ notify: true }) }); } } }; });
  await page.goto(BASE); await page.waitForSelector(".trip");
  await page.waitForFunction(() => got.some((m) => m.t === "trips" && m.list[0]?.k === "abc"));
  const t = await page.evaluate(() => got.findLast((m) => m.t === "trips")); eq(t.list.length, 1); eq([t.list[0].id, t.list[0].l, t.list[0].c, t.list[0].b, t.list[0].s.length], [31, "Bus 591", "bus", "Gampel, Dorf", 2]);
  const n = await page.evaluate(() => got.filter((m) => m.t === "trips").length);
  await page.evaluate(async () => { const s = await import("./js/store.js"); s.emit(); s.emit(); }); await page.waitForTimeout(200);
  eq(await page.evaluate(() => got.filter((m) => m.t === "trips").length), n, "Gleiches nicht nochmals senden");
  await page.evaluate(async () => { const { S, emit } = await import("./js/store.js"); S.trips = S.trips.filter((x) => x.id !== 31); emit(); });
  await page.waitForFunction(() => got.findLast((m) => m.t === "trips").list.length === 0);
  // Teilen und Speichern gehen an die App
  await page.evaluate(async () => { await navigator.share({ title: "T", files: [new File(["abc"], "x.png", { type: "image/png" })] }); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["a;b"], { type: "text/csv" })); a.download = "f.csv"; a.click(); });
  await page.waitForFunction(() => got.some((m) => m.t === "save"));
  eq(await page.evaluate(() => got.filter((m) => m.t === "share" || m.t === "save").map((m) => [m.t, m.name, m.type, atob(m.data)])), [["share", "x.png", "image/png", "abc"], ["save", "f.csv", "text/csv", "a;b"]]);
  await page.evaluate(() => { location.hash = "#/einstellungen/mitteilungen"; }); await page.click("[data-appnotify]"); await page.waitForSelector("text=Live-Mitteilung deiner Fahrt ist an");
  eq(await page.locator("[data-apptest]").count(), 0);
  // Neue App-Datei: alte Apps (v 2) bleiben still, neuere bekommen den Hinweis beim Öffnen und den Knopf in den Einstellungen
  ok(!(await page.isVisible("#appver")));
  await page.route("**/app/version.json", (r) => r.fulfill({ json: { code: 9, name: "9.1" } }));
  await page.addInitScript(() => { window.got = []; window.KompApp = { postMessage: (m) => { m = JSON.parse(m); got.push(m); if (m.t === "hello") setTimeout(() => KompApp.onmessage?.({ data: JSON.stringify({ notify: true, v: 5, name: "2.3" }) })); } }; });
  // Die erste Antwort («Aktualisiert auf …») kommt spät: Der Hinweis auf die neue Version muss trotzdem stehen bleiben
  let first = true; await page.route("**/app/version.json", async (r) => { if (first) { first = false; await new Promise((ok) => setTimeout(ok, 800)); } return r.fulfill({ json: { code: 9, name: "9.1" } }); });
  await page.goto(BASE + "#/einstellungen"); await page.reload(); await page.waitForTimeout(1500); await page.click("text=App-Version 9.1 ist da >> button"); eq(await page.evaluate(() => got.filter((m) => m.t === "update").length), 1);
  await page.waitForSelector("text=App-Version 2.3"); await page.click("[data-appupdate]"); await page.waitForFunction(() => got.filter((m) => m.t === "update").length === 2);
  // Nach dem Update einmal sagen, was neu ist; danach nicht mehr
  await page.unroute("**/app/version.json"); await page.route("**/app/version.json", (r) => r.fulfill({ json: { code: 9, name: "9.1", news: "Neues Startbild" } }));
  await page.addInitScript(() => { const k = window.KompApp; window.KompApp = { postMessage: (m) => { if (JSON.parse(m).t === "hello") setTimeout(() => KompApp.onmessage?.({ data: JSON.stringify({ notify: true, v: 9, name: "9.1", up: true }) })); else k.postMessage(m); } }; });
  await page.reload(); await page.waitForSelector("#toast >> text=Aktualisiert auf 9.1: Neues Startbild"); eq(await page.evaluate(() => localStorage.getItem("komp-appv")), "9");
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/app-neu.png` });
  await page.evaluate(() => { location.hash = "#/einstellungen/ueber"; }); await page.reload(); await page.waitForSelector("text=Das ist die neuste Version"); ok(!(await page.isVisible("#toast")));
  eq(log.errors, []); await ctx.close();
});

await test("Manifest: installierbar (Name, Symbole, Startseite, Anzeige)", async () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.webmanifest"), "utf8"));
  ok(m.name && m.start_url && m.display === "standalone", "Felder");
  ok(m.icons.some((i) => i.sizes === "512x512") && m.icons.every((i) => fs.existsSync(path.join(ROOT, i.src))), "Symbole fehlen");
});

await test("Bewegung beim Einchecken: Strecke füllt sich, Haken im Knopf, Live-Seite, Kapsel mit Ring; Zahlen und Karte enden richtig", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true, motion: true }); liveBoard(log);
  const f = async (n) => { if (SHOTS) await shot(page, "flow-" + n); };
  await page.goto(BASE + "#/abfahrten/Rapperswil"); await page.waitForSelector(".bd-row"); await page.waitForTimeout(700);
  await page.tap("[data-j='0']"); await page.waitForSelector(".trk [data-x]"); await page.waitForTimeout(700); await f("1");
  const box = await page.locator(".trk [data-x]").last().boundingBox(); await page.touchscreen.tap(box.x + 60, box.y + 20); await page.touchscreen.tap(box.x + 60, box.y + 20); // doppelt getippt zählt einmal
  await page.waitForSelector(".trk-fill", { state: "attached" }); /* nur 0,3 s da und beginnt mit Höhe 0 */ await page.waitForTimeout(120); await f("2");
  await page.waitForSelector("[data-send]"); ok(await page.isVisible(".ck-kopf h2 >> text=Bestätigen")); await page.waitForTimeout(700); await f("3");
  await page.tap("[data-send]"); await page.waitForSelector(".btn-done svg"); await page.waitForTimeout(250); await f("4"); ok(!(await page.$(".ck-find")), "Startseite blitzt nicht auf");
  await page.waitForFunction(() => /^#\/live\/\d+$/.test(location.hash)); eq(log.posts.filter((q) => q[0] === "trips").length, 1, "einmal gespeichert"); await page.waitForTimeout(260); await f("5"); await page.waitForTimeout(1200); await f("6");
  await page.evaluate(() => { location.hash = "#/ich"; }); await page.waitForSelector(".p-big b"); await page.waitForTimeout(250); await f("7");
  await page.waitForTimeout(1500); await f("8"); ok(await page.isVisible("#lband .lb-ring"), "Ring in der Kapsel");
  const km = await page.evaluate(async () => { const { mine } = await import("./js/store.js"), { num } = await import("./js/lib/format.js"); return num(mine().reduce((n, t) => n + t.km, 0)); }); eq((await page.textContent(".p-big b")).trim(), km, "Zahl endet genau");
  await page.evaluate(() => { location.hash = "#/fahrt/2"; }); await page.waitForSelector("#tmap path.leaflet-interactive"); await page.waitForTimeout(700); await f("9"); await page.waitForTimeout(1600);
  ok(!(await page.$("#tmap path[pathLength]")), "Linie ist fertig gezeichnet"); await ctx.close();
});

await test("Träwelling im Konto: neuer Browser ist verbunden, erneuerter Zugang wird geteilt, Trennen gilt überall, Störung trennt nicht", async () => {
  const get = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("komposition-trwl") || "null")), has = (page, a) => page.waitForFunction((a) => (JSON.parse(localStorage.getItem("komposition-trwl") || "null")?.access || null) === a, a);
  const { ctx, page, log } = await setup(browser); let status = 200, refreshes = 0;
  await page.route("https://traewelling.de/**", (r) => {
    const q = r.request(), h = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type" }, u = new URL(q.url());
    if (q.method() === "OPTIONS") return r.fulfill({ status: 204, headers: h });
    const J = (s, b) => r.fulfill({ status: s, headers: { ...h, "content-type": "application/json" }, body: JSON.stringify(b) });
    if (u.pathname === "/oauth/token") { refreshes++; return status === 200 ? J(200, { access_token: "neu-2", refresh_token: "r-2", expires_in: 3600 }) : J(status, {}); }
    return q.headers().authorization === "Bearer neu-2" ? J(200, { data: { username: "testperson" } }) : J(401, {});
  });
  // Neuer Browser: Verbindung kommt aus dem Konto, samt Schalter
  log.link = { access: "alt-1", refresh: "r-1", exp: 1, username: "testperson", mirror: false };
  await page.goto(BASE + "#/einstellungen/traewelling"); await has(page, "alt-1"); await page.waitForSelector("[data-trwloff]"); ok(!(await page.isChecked("#trwlmirror")), "Schalter aus dem Konto"); ok(!(await page.$("[data-trwlsave]")), "schon gespeichert");
  const ask = () => page.evaluate(async () => { const m = await import("./js/traewelling.js"); return Promise.all([m.api("/auth/user"), m.api("/auth/user")]).then((x) => x[0].data.username, (e) => "Fehler: " + e.message); });
  // Störung bei Träwelling beim Erneuern: Verbindung bleibt
  status = 503; ok((await ask()).startsWith("Fehler")); eq((await get(page)).access, "alt-1"); ok(log.link, "bleibt im Konto");
  // Erneuern: einmal, und der neue Zugang steht im Konto
  status = 200; refreshes = 0; eq(await ask(), "testperson"); eq(refreshes, 1, "nur einmal erneuert"); eq([log.link.access, log.link.refresh], ["neu-2", "r-2"]);
  // Anderes Gerät hat schon erneuert: dessen Zugang gilt, ohne selbst zu erneuern
  await page.evaluate(() => { const k = "komposition-trwl", a = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify({ ...a, access: "alt-1", refresh: "r-1" })); });
  refreshes = 0; eq(await ask(), "testperson"); eq(refreshes, 0, "vom anderen Gerät übernommen");
  // Der Server erneuert gerade: warten und seinen Zugang nehmen, nicht selbst erneuern
  await page.evaluate(() => { const k = "komposition-trwl", a = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify({ ...a, access: "alt-3", refresh: "r-1" })); });
  Object.assign(log.link, { access: "alt-3", refresh: "r-1", lock_at: new Date().toISOString() }); setTimeout(() => Object.assign(log.link, { access: "neu-2", refresh: "r-3" }), 1000);
  refreshes = 0; eq(await ask(), "testperson"); eq(refreshes, 0, "der Server hat erneuert"); eq((await get(page)).refresh, "r-3");
  // Trennen klappt nicht (Störung): bleibt verbunden. Danach überall getrennt
  log.linkDown = true; await page.click("[data-trwloff]"); await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("nicht geklappt")); ok(await get(page), "noch verbunden");
  log.linkDown = false; await page.click("[data-trwloff]"); await page.waitForSelector("[data-trwlcon]"); eq(log.link, null); eq(await get(page), null);
  // Bisherige Verbindung nur in diesem Browser: bleibt dort, bis man sie speichert
  await page.evaluate(() => localStorage.setItem("komposition-trwl", JSON.stringify({ access: "neu-2", refresh: "r-2", exp: Date.now() + 3e6, user: "testperson" })));
  await page.reload(); await page.waitForSelector("[data-trwlsave]"); await page.waitForTimeout(500); eq(log.link, null, "nicht ungefragt gespeichert"); await page.click("[data-trwlsave]"); await page.waitForFunction(() => !document.querySelector("[data-trwlsave]")); eq([log.link.access, log.link.username], ["neu-2", "testperson"]);
  // Auf einem anderen Gerät getrennt: beim nächsten Öffnen auch hier
  log.link = null; await page.reload(); await has(page, null); await ctx.close();
});

await test("Träwelling, automatisch eingecheckt: zuerst ist der Server dran, die App holt erst danach nach", async () => {
  const { ctx, page, log } = await setup(browser), iso = (m) => new Date(Date.now() + m * 6e4).toISOString(); let sent = 0;
  await page.route("https://traewelling.de/**", (r) => {
    const q = r.request(), h = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type", "access-control-allow-methods": "*" }, p = new URL(q.url()).pathname.replace("/api/v1", "");
    if (q.method() === "OPTIONS") return r.fulfill({ status: 204, headers: h });
    const J = (d) => r.fulfill({ status: 200, headers: { ...h, "content-type": "application/json" }, body: JSON.stringify({ data: d }) });
    if (p === "/trains/checkin") { sent++; return J({ status: { id: 4242 } }); }
    if (p === "/trips") return J({ tripId: "m1", lineName: "S5" });
    if (p.startsWith("/trains/station/")) return J({ id: /47\.2/.test(q.url()) ? 1 : 2, name: /47\.2/.test(q.url()) ? "Bubikon" : "Uster", latitude: 47.27, longitude: 8.82 });
    return J([]);
  });
  log.link = { access: "a", refresh: "r", exp: Date.now() + 3e6, username: "testperson", mirror: true };
  const T = mk({ id: 61, from_station: "Bubikon", to_station: "Uster", dep: iso(-4), arr: iso(10), stops: [st("Bubikon", 47.27, 8.82, iso(-4)), st("Uster", 47.35, 8.72, iso(10))], details: { auto: 1 } }); log.trips.unshift(T);
  const los = async () => { await page.goto(BASE); await page.reload(); await page.waitForFunction(async () => { const { S } = await import("./js/store.js"), { trwlAccount } = await import("./js/traewelling.js"); return S.loaded && trwlAccount()?.saved; }); await page.evaluate(async () => { await (await import("./js/trwlsend.js")).resend(); }); };
  await los(); await page.waitForTimeout(500); eq(sent, 0, "Server ist noch dran");
  T.dep = iso(-9); T.stops[0].t = T.dep; T.updated_at = new Date().toISOString(); await los(); for (let i = 0; i < 30 && !sent; i++) await page.waitForTimeout(200); eq(sent, 1, "von der App nachgeholt");
  await ctx.close();
});

await test("Bewegung am PC: Kacheln auf «Ich» springen nicht, wenn die Seite im Hintergrund fertig rechnet", async () => {
  const { ctx, page } = await setup(browser, { motion: true }); await page.setViewportSize({ width: 1200, height: 800 }); await page.goto(BASE); await page.waitForSelector(".trip"); await page.waitForTimeout(1800);
  await page.evaluate(() => localStorage.setItem("komp-netz:" + "11111111-1111-4111-8111-111111111111", JSON.stringify({ part: .5, full: 9 }))); // alter Stand: die Seite zeichnet sich einmal neu
  const r = await page.evaluate(() => new Promise((ok) => {
    [...document.querySelectorAll("nav.tabs a")].find((a) => a.getAttribute("href") === "#/ich").click(); let first = null, cut = false; const t0 = performance.now();
    const f = () => { const e = document.querySelector(".p-head"); if (e) { first ||= e; if (e !== first && !cut) cut = performance.now() - t0; } performance.now() - t0 < 1800 ? requestAnimationFrame(f) : ok({ cut }); }; requestAnimationFrame(f);
  }));
  ok(r.cut === false || r.cut > 450, "mitten in der Bewegung neu gezeichnet: " + JSON.stringify(r)); ok(r.cut !== false, "Seite wird danach noch aktualisiert"); await ctx.close();
});

await test("Bewegung am Handy: Menü und Live-Kapsel bleiben beim Tabwechsel stehen (Seite wird nie breiter als der Bildschirm)", async () => {
  const { ctx, page } = await setup(browser, { motion: true, touch: true }); await page.goto(BASE); await page.waitForSelector(".trip"); await page.waitForTimeout(1800);
  for (const h of ["#/karte", "#/fahrzeuge", "#/ich", "#/checkin", "#/"]) {
    const r = await page.evaluate((h) => new Promise((ok) => {
      const w = innerWidth, y = document.querySelector("nav.tabs").getBoundingClientRect().bottom, t0 = performance.now(); let W = 0, D = 0; location.hash = h;
      const f = () => { W = Math.max(W, document.documentElement.scrollWidth - w, innerWidth - w); D = Math.max(D, Math.abs(document.querySelector("nav.tabs").getBoundingClientRect().bottom - y)); performance.now() - t0 < 800 ? requestAnimationFrame(f) : ok({ W, D }); }; requestAnimationFrame(f);
    }), h);
    ok(r.W <= 0 && (r.D < 1 || h === "#/checkin" || h === "#/"), h + " Seite wird breiter oder Menü springt: " + JSON.stringify(r));
  }
  await ctx.close();
});

await test("Träwelling-Hinweis im Feed: nur wer verbunden, aber nicht gespeichert hat; speichern, später, Störung", async () => {
  const { ctx, page, log } = await setup(browser); const link = { access: "tok-9", refresh: "r-9", exp: Date.now() + 3e6, user: "testperson" };
  const again = async (a) => { await page.evaluate((a) => (a ? localStorage.setItem("komposition-trwl", JSON.stringify(a)) : localStorage.removeItem("komposition-trwl")), a); await page.reload(); await page.waitForSelector(".trip"); await page.waitForTimeout(500); };
  await page.goto(BASE); await page.waitForSelector(".trip"); await page.waitForTimeout(500); eq(await page.locator("#trwlhint").count(), 0, "nicht verbunden: kein Hinweis");
  await again(link); await page.waitForSelector("#trwlhint"); eq(log.link, undefined, "nicht ungefragt gespeichert"); await shot(page, "99-trwl-hinweis");
  await page.setViewportSize({ width: 340, height: 740 }); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "zu breit"); await page.setViewportSize({ width: 390, height: 844 });
  await page.click("[data-trwllater]"); await page.waitForFunction(() => !document.querySelector("#trwlhint")); await again(link); eq(await page.locator("#trwlhint").count(), 0, "später: zwei Wochen Ruhe");
  await page.evaluate(() => localStorage.setItem("komposition-trwl-later", Date.now() - 1000)); await again(link); await page.waitForSelector("#trwlhint");
  await page.click("[data-trwlsave]"); await page.waitForFunction(() => !document.querySelector("#trwlhint") && document.querySelector("#toast").textContent.includes("Im Konto gespeichert")); eq(log.link.access, "tok-9");
  await page.reload(); await page.waitForSelector(".trip"); await page.waitForTimeout(500); eq(await page.locator("#trwlhint").count(), 0, "gespeichert: kein Hinweis");
  log.link = null; log.linkDown = true; await again(link); eq(await page.locator("#trwlhint").count(), 0, "Störung: kein Hinweis"); await ctx.close();
});

await test("Bewegung: Seite wächst aus der Karte und kehrt zurück, Ziehen ändert nichts, Tabs, Fenster mit ×; nichts bleibt liegen", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true, motion: true });
  const cdp = await ctx.newCDPSession(page); await cdp.send("Animation.enable"); const speed = (r) => cdp.send("Animation.setPlaybackRate", { playbackRate: r });
  const frame = async (n) => { if (SHOTS) { await page.waitForTimeout(1500); await shot(page, "bewegung-" + n); } };
  // Ruhe: keine Hülle mehr sichtbar, nichts verschoben, Seite ganz zu sehen
  const calm = async (w) => { await speed(1); await page.waitForFunction(() => { const r = document.getElementById("root"); return !r.classList.contains("moving") && !r.getAttribute("style")?.match(/transform: \w|clip-path: \w/) && ![...document.body.children].some((e) => e.inert && e.style.display !== "none") && r.getAnimations().length === 0; }, null, { timeout: 4000 }).catch(() => { throw new Error("nicht zur Ruhe gekommen: " + w); }); };
  await page.goto(BASE); await page.waitForSelector(".trip"); await calm("Start");
  await page.evaluate(() => scrollTo({ top: 120, behavior: "instant" }));
  if (SHOTS) await speed(.12);
  await page.locator(".trip a[href='#/fahrt/2']").first().tap(); await page.waitForSelector("header.top a[data-back]");
  ok(await page.evaluate(() => document.getElementById("root").getAnimations().some((a) => a.effect.getKeyframes()[0].clipPath?.startsWith("inset("))), "wächst aus der Karte");
  await frame("auf"); await calm("Fahrt offen"); eq(await page.evaluate(() => scrollY), 0);
  if (SHOTS) await speed(.12);
  await page.tap("header.top a[data-back]"); await page.waitForSelector(".trip"); await frame("zu"); await calm("zurück im Feed"); eq(await page.evaluate(() => scrollY), 120, "an der alten Stelle");
  // An der Kopfzeile ziehen: die Seite bleibt, zurück geht es nur mit dem Knopf
  const drag = async (dy, name) => { const p = (y) => [{ x: 250, y }]; await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: p(30) }); for (let i = 1; i <= 8; i++) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: p(30 + dy * i / 8) }); await page.waitForTimeout(30); } if (name && SHOTS) {  await shot(page, "bewegung-" + name); } await page.waitForTimeout(120); await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); };
  await page.locator(".trip a[href='#/fahrt/2']").first().tap(); await page.waitForSelector("header.top a[data-back]"); await calm("wieder offen");
  await drag(260); await calm("gezogen"); eq(await page.evaluate(() => location.hash), "#/fahrt/2"); await page.tap("header.top a[data-back]"); await page.waitForSelector(".trip"); await calm("wieder im Feed");
  // Tabs, Check-in, Einstellungen
  for (const h of ["#/karte", "#/fahrzeuge", "#/ich", "#/"]) { await page.tap(`nav.tabs a[href='${h}']:not(.brand)`); await page.waitForFunction((x) => document.querySelector("nav.tabs a.on")?.getAttribute("href") === x, h); await calm(h); }
  if (SHOTS) await speed(.12);
  await page.tap("nav.tabs a.fab"); await page.waitForFunction(() => document.querySelector("h1")?.textContent === "Einchecken"); await frame("plus"); await calm("Check-in"); await page.tap("nav.tabs a[href='#/ich']"); await page.waitForSelector("a[href='#/einstellungen']"); await calm("vom Check-in weg");
  // Schnell hintereinander: nichts bleibt hängen
  await page.evaluate(async () => { for (const h of ["#/karte", "#/fahrt/2", "#/", "#/fahrzeuge", "#/einstellungen", "#/"]) { location.hash = h; await new Promise((r) => setTimeout(r, 60)); } });
  await page.waitForSelector(".trip"); await calm("schnell gewechselt");
  // Fenster: × schliesst
  await page.goto(BASE + "#/fahrt/1"); await page.waitForSelector("header.top a[data-back]"); await page.locator("button:has-text('Bearbeiten')").first().tap(); await page.waitForSelector(".sheet"); await page.waitForTimeout(500); eq(await page.locator(".grab").count(), 0);
  await drag(260); eq(await page.locator(".sheet").count(), 1, "Ziehen schliesst nicht"); await page.tap(".sheet [data-sheetx]");
  await page.waitForSelector(".sheet-bg", { state: "detached" }); await calm("Fenster zu"); eq(await page.evaluate(() => location.hash), "#/fahrt/1", "Seite bleibt");
  eq(log.errors, []); await ctx.close();
});

await test("Handy: Tippflächen gross genug, Symbol-Knöpfe beschriftet", async () => {
  const { ctx, page } = await setup(browser, { touch: true });
  const bad = [];
  for (const h of ["#/", "#/rangliste", "#/kosten", "#/checkin", "#/karte", "#/fahrzeuge", "#/ich", "#/einstellungen", "#/fahrt/2", "#/fahrt/3"]) {
    await page.goto(BASE + h); await page.waitForTimeout(700);
    bad.push(...(await page.evaluate((h) => [...document.querySelectorAll("a[href],button,select,input:not([type=hidden]),summary,[role=tab]")].filter((e) => {
      // Kästchen in einer Beschriftung: die ganze Zeile ist die Tippfläche
      const r = (e.matches("input[type=checkbox]") && e.closest("label") || e).getBoundingClientRect(); if (!r.width || !r.height || getComputedStyle(e).visibility === "hidden") return false;
      if (e.closest(".leaflet-container,.badges,.tiles,.cal") && !e.matches(".leaflet-control-zoom a")) return false;
      const inline = getComputedStyle(e).display === "inline" && e.closest("p,.mu,.note,.empty,div") && !e.matches("button");
      // Auswahl-Chips, Link-Tags, Aktionen unter der Karte und ×-Knöpfe: mindestens 44 px hoch
      const strict = e.matches(".chip, a.tag, .acts button, .acts a, .x-btn, .btn.q") && r.height < 43.5;
      const small = strict || !inline && (r.height < 40 && r.width < 40 || r.height < 32);
      const unnamed = !(e.textContent.trim() || e.getAttribute("aria-label") || e.title || e.labels?.length || e.placeholder);
      return small || unnamed;
    }).map((e) => `${h} ${e.tagName.toLowerCase()}.${e.className} "${(e.textContent || e.getAttribute("aria-label") || "").trim().slice(0, 20)}" ${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`), h)));
  }
  eq(bad, [], "zu klein oder ohne Beschriftung");
  await ctx.close();
});

await test("Störungen: Seite mit Suche und Liften, Feed-Hinweis, Tafel-Banner, Live-Meldung", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); // Handy: Tafel per GPS
  // Live: Fahrt Morges → Genève, Störung Lausanne – Genève
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const stops = [st("Morges", 46.5107, 6.4947, iso(-10)), st("Nyon", 46.3828, 6.2392, iso(5)), st("Genève", 46.2101, 6.1424, iso(20))];
  log.trips.unshift(mk({ id: 21, traveled_on: today, dep: iso(-10), arr: iso(20), from_station: "Morges", to_station: "Genève", stops, route: stops.map((s) => s.c) }));
  log.sxEdit = (x) => x.replaceAll("Eschenbach LU", "Rapperswil SG"); // eine Störung an Rapperswil SG (Tafel per GPS)
  await page.goto(BASE + "#/stoerungen"); await page.waitForSelector(".sx-card");
  await page.click("[data-sxtab='alle']"); await page.waitForSelector(".sx-card");
  const all = (await page.textContent("main")).replace(/\s+/g, " ");
  ok(all.includes("Unterbruch Hochdorf - Rapperswil SG") && all.includes("Einschränkung Lausanne - Genève"), "Störungen fehlen: " + all.slice(0, 300));
  ok(all.includes("Lifte ausser Betrieb") && all.includes("opentransportdata.swiss"), "Lifte oder Quelle fehlen");
  await page.fill("#sxq", "Genève"); await page.waitForTimeout(200);
  eq(await page.locator(".stack > .sx-card").count(), 1, "Suche");
  await shot(page, "sx-seite");
  await page.goto(BASE); await page.waitForSelector(".sxblock .f-row");
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("[data-j]");
  await page.waitForSelector("a.sx-here", { timeout: 8000 });
  ok((await page.textContent("a.sx-here")).includes("Unterbruch Hochdorf - Rapperswil SG"), "Banner auf Tafel");
  await shot(page, "sx-tafel");
  await page.goto(BASE + "#/live/21"); await page.waitForSelector(".lv-name");
  await page.waitForFunction(() => document.querySelector("#lvmid .lv-hint")?.textContent.includes("Lausanne - Genève"), null, { timeout: 8000 });
  await shot(page, "sx-live");
  eq(log.errors, []); await ctx.close();
});

await test("Geplante Störungen: Tab «Geplant» mit Zeiten, Live-Meldung zur Baustelle", async () => {
  const { ctx, page, log } = await setup(browser);
  const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const stops = [st("Sonceboz-Sombeval", 47.196, 7.172, iso(-10)), st("Tavannes", 47.220, 7.198, iso(5)), st("Moutier", 47.279, 7.372, iso(20))];
  log.trips.unshift(mk({ id: 21, traveled_on: today, dep: iso(-10), arr: iso(20), from_station: "Sonceboz-Sombeval", to_station: "Moutier", stops, route: stops.map((s) => s.c) }));
  await page.goto(BASE + "#/stoerungen"); await page.waitForSelector("[data-sxtab='geplant']");
  await page.click("[data-sxtab='geplant']"); await page.waitForSelector(".sx-card");
  const txt = (await page.textContent("main")).replace(/\s+/g, " ");
  ok(/Geplant \(6\)/.test(txt), "Anzahl: " + txt.slice(0, 200));
  ok(txt.includes("Beschränkter Platz für Reisegepäck") && txt.includes("weitere Male"), "mehrere Zeiten: " + txt.slice(0, 600));
  ok(txt.includes("bis auf Weiteres") || txt.includes("bis "), "Dauer fehlt");
  ok((await page.locator(".sx-ic svg").count()) > 0, "Baustellen-Zeichen");
  await shot(page, "sxp-geplant");
  await page.goto(BASE + "#/live/21"); await page.waitForSelector(".lv-name");
  await page.waitForFunction(() => document.querySelector("#lvmid .lv-hint")?.textContent.includes("Unterbruch Sonceboz-Sombeval - Moutier"), null, { timeout: 8000 });
  await shot(page, "sxp-live");
  eq(log.errors, []); await ctx.close();
});

await test("Startseite ohne Session: was die App kann, Umzug, Anmelden; schmal ohne Überlauf; mit Einladung", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.goto(BASE + "?nologin=1"); await page.waitForSelector("#login"); await shot(page, "14-login");
  const t = (await page.textContent(".land")).replace(/\s+/g, " ");
  ok(t.includes("Jede Fahrt festhalten") && t.includes("Wagenreihung") && t.includes("Schon bei Träwelling oder Viaduct?") && t.includes("auf Einladung"), "Inhalt");
  eq(await page.locator("#login button[value=up]").count(), 0, "ohne Einladung kein Konto erstellen");
  await page.click(".land-hero [data-tologin]"); await page.waitForFunction(() => document.activeElement?.id === "email");
  ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "kein Überlauf (390 px)");
  await page.setViewportSize({ width: 360, height: 740 }); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "kein Überlauf (360 px)");
  await page.setViewportSize({ width: 1280, height: 860 }); await page.evaluate(() => scrollTo(0, 0)); await shot(page, "14b-landing-pc");
  await page.goto(BASE + "?nologin=1&einladung=abc"); await page.waitForSelector("#login");
  ok((await page.textContent(".land")).includes("Du bist eingeladen"), "Einladung"); eq(await page.locator("#login button[value=up]").count(), 1);
  eq(log.errors, []); await ctx.close();
});

await test("Schweiz freifahren: Prozent, Kantone, Karte, nächstes Ziel; private Fahrten nur für einen selbst", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  const net = JSON.parse(fs.readFileSync(path.join(ROOT, "data/netz.json"), "utf8")), ride = (k) => net.s.filter((s) => s[0] === k);
  // Je Stück eine Fahrt genau auf dem Gleis: Appenzell Innerrhoden öffentlich, Nidwalden privat. Der Bus im Kanton Uri zählt nicht.
  const { decodePolyline } = await import(path.join(ROOT, "js/lib/transitous.js"));
  const mids = (l) => (l.length > 2 ? l : [l[0], [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2], l[1]]);
  let id = 5000; const trips = (k, o) => ride(k).map((s) => mk({ id: id++, from_station: s[2], to_station: s[3], km: s[1], route: mids(decodePolyline(s[4], 5)), traveled_on: "2026-11-03", details: { rv: 5 }, ...o }));
  log.trips = [...trips("AI", {}), ...trips("NW", { is_private: true }), ...trips("UR", { category: "B" }).slice(0, 5), ...trips("ZG", { user_id: FRIEND, rider: "Mia" })];
  await page.goto(BASE + "#/karte"); await page.click(".nz-link"); await page.waitForSelector(".nz-pct");
  ok(/0\.7 %/.test(await page.textContent(".nz-pct")) && /von 5['’]?117 km gefahren/.test(await page.textContent(".nz-pct")), await page.textContent(".nz-pct")); ok(/2 von 26 fertig/.test(await page.textContent(".nz-kl")), "private Fahrt zählt für mich");
  await page.waitForSelector("#nmap canvas"); await page.waitForTimeout(400); await shot(page, "netz");
  // Kantone eine Ebene tiefer, Zurück-Taste und Pfeil gehen je eine Ebene hinauf
  await page.click("[data-kantone]"); await page.waitForSelector(".nz-k"); eq(await page.textContent("header.top h1"), "Kantone"); ok(await page.locator("#nmap").isHidden(), "ohne Karte"); ok(await page.locator("[data-share]").isHidden(), "Teilen nur in der Übersicht"); await shot(page, "netz-kantone");
  const rows = await page.locator(".nz-k").allTextContents(); eq(rows.length, 26, "alle Kantone");
  const row = (n) => rows.find((r) => r.includes(n));
  ok(/fertig\s*100 %/.test(row("Appenzell Innerrhoden")), row("Appenzell Innerrhoden")); ok(/fertig/.test(row("Nidwalden"))); ok(/^\s*Uri\s*noch \d+ km\s*0 %/.test(row("Uri")), "Bus zählt nicht: " + row("Uri"));
  await page.click(".nz-k[data-k=BE]"); await page.waitForSelector(".nz-c"); eq(await page.textContent("header.top h1"), "Bern"); ok(/Noch \d+ Strecken offen/.test(await page.textContent(".nz-c"))); eq(await page.locator(".nz-g").count(), 8); await page.waitForTimeout(600); await shot(page, "netz-bern"); await page.click("[data-all]"); await page.waitForFunction(() => document.querySelectorAll(".nz-g").length > 8);
  // Strecke antippen: auf der Karte hervorgehoben. Ohne Tabelle kein Knopf zum Markieren
  const first = await page.textContent(".nz-g b"); await page.click(".nz-g >> nth=0"); await page.waitForSelector(".nz-s"); eq(await page.textContent(".nz-s h2"), first); ok(/noch offen/.test(await page.textContent(".nz-s"))); eq(await page.locator("[data-mark]").count(), 0); await page.waitForTimeout(600); await shot(page, "netz-strecke");
  await page.goBack(); await page.waitForSelector(".nz-c"); await page.click("header.top [data-back]"); await page.waitForSelector(".nz-k"); await page.click("header.top [data-back]"); await page.waitForSelector(".nz-pct"); eq(await page.textContent("header.top h1"), "Schweiz freifahren"); ok(await page.locator("#nmap").isVisible());
  // Prozent steht danach bei «Karte», unter «Ich» kein zweiter Link; bei anderen zählen nur öffentliche Fahrten
  await page.goto(BASE + "#/ich"); await page.waitForSelector(".ko-cta"); eq(await page.locator(".nz-cta").count(), 0);
  await page.goto(BASE + "#/karte"); await page.waitForSelector(".nz-link"); ok(/0\.7 %/.test(await page.textContent(".nz-link")), await page.textContent(".nz-link"));
  await page.goto(BASE + "#/profil/" + FRIEND); await page.waitForSelector(".nz-cta"); await page.click(".nz-cta"); await page.waitForSelector(".nz-kl"); ok(/nur öffentliche/.test(await page.textContent(".nz-info")), "Hinweis bei anderen"); eq(await page.locator("[data-share]").count(), 0);
  await page.click("[data-g] >> nth=0"); await page.waitForSelector(".nz-s"); eq(await page.locator(".nz-s .btn").count(), 0, "bei anderen nichts zum Markieren"); await page.goBack(); await page.click("[data-kantone]"); await page.waitForSelector(".nz-k"); ok(/fertig/.test(await page.locator(".nz-k").filter({ hasText: "Zug" }).first().textContent()), "Mia: Zug komplett");
  await page.goto(BASE + "#/karte"); await page.waitForSelector(".nz-link"); await page.click(".nz-link"); await page.waitForSelector(".nz-kl");
  eq(log.errors, []); await ctx.close();
});

await test("Schweiz freifahren: neu entdeckt nach der Fahrt, Rangliste nur öffentlich, Abzeichen, Bild teilen", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  const net = JSON.parse(fs.readFileSync(path.join(ROOT, "data/netz.json"), "utf8")), { decodePolyline } = await import(path.join(ROOT, "js/lib/transitous.js"));
  const mids = (l) => (l.length > 2 ? l : [l[0], [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2], l[1]]);
  let id = 5000; const trips = (k, o) => net.s.filter((s) => s[0] === k).map((s) => mk({ id: id++, from_station: s[2], to_station: s[3], km: s[1], route: mids(decodePolyline(s[4], 5)), traveled_on: "2026-11-03", dep: new Date(Date.parse("2026-11-03T06:00:00Z") + id * 6e4).toISOString(), details: { rv: 5 }, ...o }));
  const ai = trips("AI", {}), zg = trips("ZG", { user_id: FRIEND, rider: "Mia" }), nw = trips("NW", { is_private: true }), again = { ...ai[0], id: 9000, dep: "2026-11-09T06:00:00Z", traveled_on: "2026-11-09" };
  log.trips = [...ai, ...zg, ...nw, again];
  // Letzte Fahrt in Innerrhoden: neue km und Kanton komplett; nochmals gleich gefahren: kein Hinweis
  await page.goto(BASE + "#/fahrt/" + ai.at(-1).id); await page.waitForSelector(".nz-new"); const nt = await page.textContent(".nz-new"); ok(/\+[\d.]+ km neu entdeckt/.test(nt) && /Appenzell Innerrhoden komplett/.test(nt), nt); await shot(page, "netz-neu");
  await page.goto(BASE + "#/fahrt/9000"); await page.waitForSelector("[data-new]", { state: "attached" }); await page.waitForTimeout(700); eq(await page.locator(".nz-new").count(), 0, "nichts Neues");
  // Abzeichen
  await page.goto(BASE + "#/ich"); await page.waitForFunction(() => [...document.querySelectorAll(".badge:not(.off)")].some((b) => b.textContent.includes("Kanton komplett"))); eq(await page.locator(".badge:not(.off)", { hasText: "10 % der Schweiz" }).count(), 0);
  // Rangliste: Mia (Zug, 37 km) vor mir; meine private Fahrt in Nidwalden zählt hier nicht
  await page.goto(BASE + "#/rangliste"); await page.click("[data-period=netz]"); await page.waitForSelector("#fb a.li"); const R = await page.locator("#fb a.li").allTextContents();
  eq(R.length, 2); ok(/Mia.*37 km · 1 Kanton komplett.*0\.7 %/s.test(R[0]) && /Dilan.*19 km · 1 Kanton komplett.*0\.3 %/s.test(R[1]), R.join(" || ")); await shot(page, "netz-rang");
  await page.click("[data-period='30']"); ok(await page.locator("#fb").innerText().then((t) => /Punkte wie bei/.test(t)), "zurück zu 30 Tage");
  // Bild: nur öffentliche Fahrten
  await page.evaluate(() => { navigator.canShare = () => true; navigator.share = async (d) => { window.shared = { text: d.text, size: d.files[0].size, type: d.files[0].type, url: URL.createObjectURL(d.files[0]) }; }; });
  await page.evaluate(() => { location.hash = "#/netz"; }); await page.waitForSelector("[data-share]:not([hidden])"); ok(/Bild zum Teilen zählen nur öffentliche/.test(await page.textContent(".nz-info")), "Hinweis zum Bild");
  await page.click("[data-share]"); await page.waitForFunction(() => window.shared); const sh = await page.evaluate(() => window.shared); ok(/0\.3 % vom Schweizer Bahnnetz/.test(sh.text) && sh.size > 2e4 && sh.type === "image/png", JSON.stringify(sh));
  if (SHOTS) fs.writeFileSync(path.join(SHOTS, "netz-bild.png"), Buffer.from(await page.evaluate(async () => { const b = new Uint8Array(await (await fetch(window.shared.url)).arrayBuffer()); let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s); }), "base64"));
  eq(log.errors, []); await ctx.close();
});

await test("Schweiz freifahren: früher gefahren markieren und zurücknehmen, kleine Lücken, Verbindung suchen mit neuen km", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); log.marks = []; log.plans = [];
  const net = JSON.parse(fs.readFileSync(path.join(ROOT, "data/netz.json"), "utf8")), { decodePolyline } = await import(path.join(ROOT, "js/lib/transitous.js"));
  const mids = (l) => (l.length > 2 ? l : [l[0], [(l[0][0] + l[1][0]) / 2, (l[0][1] + l[1][1]) / 2], l[1]]);
  // Ganzer Kanton Zürich gefahren, ausser Wallisellen – Dietlikon
  let id = 5000; log.trips = net.s.filter((s) => s[0] === "ZH" && !(/^(Wallisellen|Dietlikon)/.test(s[2]) && /^(Wallisellen|Dietlikon)/.test(s[3]))).map((s) => mk({ id: id++, from_station: s[2], to_station: s[3], km: s[1], route: mids(decodePolyline(s[4], 5)), traveled_on: "2026-11-03", details: { rv: 5 } }));
  await page.goto(BASE + "#/netz"); await page.waitForSelector(".nz-l"); const sum = ".nz-pct .mu", pct0 = await page.textContent(sum), L = page.locator(".nz-l").first(); ok(/Kleine Lücken/.test(await L.textContent()) && /Wallisellen – Dietlikon|Dietlikon – Wallisellen/.test(await L.textContent()), await L.textContent());
  const open = async () => { await page.locator(".nz-g", { hasText: "Dietlikon" }).first().click(); await page.waitForSelector(".nz-s[data-state=open]"); }; await open(); await page.waitForTimeout(500); await shot(page, "netz-luecke");
  // Gefahrene Linie daneben antippen: nur ein Hinweis, die Auswahl bleibt. Lage aus den zwei Kreisen an den Enden
  const gap = net.s.filter((s) => /^(Wallisellen|Dietlikon)/.test(s[2]) && /^(Wallisellen|Dietlikon)/.test(s[3])), X = gap.flatMap((s) => decodePolyline(s[4], 5)), ort = (n) => { const s = gap.find((s) => s[2] === n || s[3] === n), l = decodePolyline(s[4], 5); return s[2] === n ? l[0] : l.at(-1); }, K = await page.locator("#nmap .leaflet-overlay-pane path").evaluateAll((L) => L.map((e) => { const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })); eq(K.length, 2, "Anfang und Ende markiert");
  K.sort((p, q) => p[0] - q[0]); const E = [ort("Wallisellen"), ort("Dietlikon")].sort((p, q) => p[1] - q[1]), px = ([la, lo]) => [K[0][0] + (lo - E[0][1]) / (E[1][1] - E[0][1]) * (K[1][0] - K[0][0]), K[0][1] + (la - E[0][0]) / (E[1][0] - E[0][0]) * (K[1][1] - K[0][1])];
  const B = await page.locator("#nmap").boundingBox(), dist = (p) => Math.min(...X.map(px).map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))), P = net.s.filter((s) => s[0] === "ZH" && !gap.includes(s)).flatMap((s) => decodePolyline(s[4], 5)).map(px).filter((p) => p[0] > B.x + 60 && p[0] < B.x + B.width - 30 && p[1] > B.y + 90 && p[1] < B.y + B.height - 40 && dist(p) > 40)[0];
  ok(P, "gefahrene Linie in der Nähe"); await page.mouse.click(...P); await page.waitForSelector(".leaflet-popup-content"); ok(/gefahren ✓/.test(await page.textContent(".leaflet-popup-content"))); eq(await page.locator(".nz-s[data-state=open]").count(), 1);
  // Markieren: sofort hell, im Konto gespeichert; wieder wegnehmen geht
  await page.click("[data-mark='1']"); await page.waitForSelector(".nz-s[data-state=early]"); ok(/früher gefahren/.test(await page.textContent(".nz-s")) && /In der Rangliste und im Bild zum Teilen zählen nur erfasste Fahrten/.test(await page.textContent(".nz-s"))); ok(log.marks.length > 0, "gespeichert"); await page.waitForTimeout(400); await shot(page, "netz-markiert");
  await page.goBack(); await page.waitForSelector(".nz-pct"); ok((await page.textContent(sum)) !== pct0, "zählt mit"); eq(await page.locator(".nz-g", { hasText: "Dietlikon" }).count(), 0);
  await page.reload(); await page.waitForSelector(".nz-pct"); await page.waitForFunction((p) => document.querySelector(".nz-pct .mu")?.textContent !== p, pct0);
  // Rangliste ohne Markierung
  await page.evaluate(() => { location.hash = "#/rangliste"; }); await page.click("[data-period=netz]"); await page.waitForSelector("#fb a.li"); ok((await page.textContent("#fb a.li")).includes(pct0.split(" ")[0] + " km"), `Rangliste nur erfasst: ${pct0}`);
  await page.evaluate(() => { location.hash = "#/netz"; }); await page.waitForSelector(".nz-kl");
  log.marksDown = true; const marked = log.marks.length; await page.evaluate(() => import("./js/marken.js").then((m) => m.setMarks(m.marked(), false)).catch(() => {})); eq(log.marks.length, marked); ok((await page.textContent(sum)) !== pct0, "Speichern klappt nicht: alter Stand kommt zurück"); log.marksDown = false;
  await page.evaluate(() => import("./js/marken.js").then((m) => m.setMarks(m.marked(), false))); eq(log.marks, []); await page.waitForFunction((p) => document.querySelector(".nz-pct .mu").textContent === p, pct0);
  // Nur ein Teil einer langen Strecke
  await page.locator(".nz-l").nth(1).locator(".nz-g").first().click(); await page.waitForSelector(".nz-s summary"); const ganz = await page.textContent(".nz-s h2"); await page.click(".nz-s summary"); await page.selectOption("#nzbis", "1"); await page.waitForFunction((t) => document.querySelector(".nz-s h2").textContent !== t, ganz); ok(await page.locator("#nzbis").isVisible(), "Auswahl bleibt offen"); await shot(page, "netz-teil");
  await page.click("[data-mark='1']"); await page.waitForSelector(".nz-s[data-state=early]"); ok(log.marks.length > 0); await page.click("[data-mark='0']"); await page.waitForSelector(".nz-s[data-state=open]"); eq(log.marks, []); await page.goBack(); await page.waitForSelector(".nz-pct");
  // Verbindung suchen: Reisen mit Von und Nach, gleich gesucht; neue km beim Treffer
  await open(); const asked = ["Wallisellen", "Dietlikon"].map((n) => page.waitForRequest((r) => !r.url().startsWith(BASE) && decodeURIComponent(r.url()).includes(n))); await page.click("[data-reise]"); await Promise.all(asked); await page.waitForSelector("#pfrom"); ok(await page.inputValue("#pfrom") && await page.inputValue("#pto"), "ausgefüllt"); await page.waitForFunction(() => document.querySelector(".pl-c") || document.querySelector(".empty"));
  await page.goBack(); await page.waitForSelector(".nz-kl"); eq(log.errors.filter((e) => !/500/.test(e)), []); await ctx.close();
});

await test("Handy schmal (360 px): nichts ragt über den Bildschirmrand", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true, viewport: { width: +(process.env.W || 360), height: 740 } });
  const bad = [];
  const scan = (where) => page.evaluate((where) => {
    const W = innerWidth, out = [];
    if (document.documentElement.scrollWidth > W + 1) out.push(`${where}: Seite ${document.documentElement.scrollWidth}px breit`);
    for (const e of document.querySelectorAll("body *")) {
      const r = e.getBoundingClientRect(); if (!r.width || !r.height || e.closest(".leaflet-container")) continue;
      if (r.right <= W + 1 && r.left >= -1) continue;
      // in einem eigenen Scroll- oder abgeschnittenen Bereich ist das gewollt (z. B. Wagenreihe, Chips)
      let clip = false; for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if (o !== "visible") { const ar = a.getBoundingClientRect(); if (ar.right <= W + 1 && ar.left >= -1) { clip = true; break; } } }
      if (clip || getComputedStyle(e).position === "fixed" && getComputedStyle(e).visibility === "hidden") continue;
      out.push(`${where}: <${e.tagName.toLowerCase()} class="${e.className}"> ${Math.round(r.left)}–${Math.round(r.right)} «${(e.textContent || "").trim().slice(0, 30)}»`);
    }
    return out;
  }, where);
  for (const h of ["#/", "#/rangliste", "#/kosten", "#/checkin", "#/karte", "#/karte/live", "#/fahrzeuge", "#/ich", "#/einstellungen", "#/fahrt/2", "#/fahrt/3", "#/abfahrten", "#/netz", "#/album/sbb-fv-dosto-rabe-502"]) {
    await page.goto(BASE + h); await page.waitForTimeout(900); bad.push(...await scan(h)); await shot(page, "schmal-" + (h.replace(/\W+/g, "-").replace(/^-|-$/g, "") || "feed"));
  }
  for (const tab of await page.goto(BASE + "#/ich").then(() => page.waitForSelector("[data-ptab]")).then(() => page.locator("[data-ptab]").evaluateAll((l) => l.map((e) => e.dataset.ptab)))) {
    await page.click(`[data-ptab='${tab}']`); await page.waitForTimeout(400); bad.push(...await scan("#/ich " + tab)); await shot(page, "schmal-ich-" + tab);
  }
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-edit]"); await page.click("[data-edit]"); await page.waitForSelector(".sheet"); await page.waitForTimeout(600); bad.push(...await scan("Bearbeiten")); await shot(page, "schmal-bearbeiten");
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("[data-j]"); bad.push(...await scan("Tafel")); await shot(page, "schmal-tafel"); // Handy: Tafel per GPS await page.click("[data-j]"); await page.waitForTimeout(1200); bad.push(...await scan("Ausstieg")); await shot(page, "schmal-ausstieg");
  const fv = [...new Set(bad)]; ok(!fv.length, "ragt über den Rand:\n" + fv.slice(0, 40).join("\n")); await ctx.close();
});

// ---------- Schlechtes Netz, Start, Abmelden (Prüfung Dezember 2026) ----------
const SBX = "https://yxqvgmqafgfdzpvdlvhe.supabase.co", tick = (ms) => new Promise((r) => setTimeout(r, ms));
const jsonX = (r, b, s = 200) => r.fulfill({ status: s, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(b) });

await test("Flügelzug: RE 1 ab Bern, Ausstieg im Zugteil nach Zweisimmen", async () => {
  const { ctx, page, log } = await setup(browser);
  const iso = (m) => new Date(Date.now() + m * 6e4).toISOString().slice(0, 17) + "00+00:00";
  const z = (category, number, j, ...S) => ({ name: category + number, category, number, trainNumber: { JA: "4169", JB: "4269", JZ: "6821" }[j], operator: "BLS", to: S.at(-1)[0], ojp: { j, d: today }, stop: { departure: iso(S[0][1]), platform: "9", delay: 0, prognosis: {} },
    passList: S.map(([name, m, x, y], i) => ({ station: { name, coordinate: { type: "WGS84", x, y } }, arrival: i ? iso(m) : null, departure: i < S.length - 1 ? iso(m) : null, delay: 0, platform: null })) });
  const SP = ["Spiez", 41, 46.6864, 7.6801], S2 = ["Spiez", 43, 46.6864, 7.6801];
  log.ojp = (stop) => ({ stationboard: stop === "8507483" ? [z("RE", "1", "JB", S2, ["Kandersteg", 70, 46.495, 7.6717], ["Brig", 110, 46.3194, 7.9881]), z("R", "11", "JZ", S2, ["Wimmis", 52, 46.676, 7.6397], ["Zweisimmen", 90, 46.5533, 7.3733])]
    : [z("RE", "1", "JA", ["Bern", 10, 46.9488, 7.4391], ["Thun", 30, 46.7549, 7.6296], SP)] });
  // Reihung: vorne 515 001 (Sektor A, B) nach Zweisimmen, hinten 515 002 (Sektor C, D) nach Brig
  const car = (position, unit, sectors, stop) => ({ position, vehicleIdentifier: { evn: "94850" + unit.replace(" ", "") + "0", typeCodeName: "B" }, vehicleProperties: { length: 26, number2class: 60 },
    formationVehicleAtScheduledStops: [{ stopPoint: { name: stop, uic: stop === "Bern" ? 8507000 : 8507483 }, track: "9", sectors }] });
  await page.route(SBX + "/functions/v1/formation**", (r) => { if (r.request().method() === "OPTIONS") return r.fallback(); const t = new URL(r.request().url()).searchParams.get("train");
    return jsonX(r, { formations: [{ formationVehicles: t === "4169" ? [car(1, "515 001", "A", "Bern"), car(2, "515 001", "B", "Bern"), car(3, "515 002", "C", "Bern"), car(4, "515 002", "D", "Bern")] : t === "4269" ? [car(1, "515 002", "E", "Spiez")] : [car(1, "515 001", "A", "Spiez")] }] }); });
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q");
  await page.fill("#q", "Bern"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-j]"); await page.click("[data-j='0']"); await page.waitForSelector("[data-w='1']");
  const txt = (await page.textContent("main")).replace(/\s+/g, " ");
  ok(txt.includes("Bis Spiez zusammen") && txt.includes("Zugteil nach Brig") && txt.includes("Zugteil nach Zweisimmen"), "Zugteile: " + txt);
  await page.waitForFunction(() => document.querySelectorAll(".ck-part").length === 2);
  eq(await page.$$eval(".ck-part", (E) => E.map((e) => e.textContent)), ["Sektor C–D · 515 002", "Sektor A–B · 515 001"]);
  await page.click("[data-fz]"); await page.waitForSelector(".pf-to"); eq(await page.$$eval(".pf-to span", (E) => E.map((e) => e.textContent)), ["→ Zweisimmen", "→ Brig"]);
  await shot(page, "50-fluegelzug");
  await page.click("[data-w='0'] >> nth=1"); await page.waitForSelector("[data-send]"); ok((await page.textContent("main")).includes("Brig"), "Brig gewählt");
  await page.click("main [data-back]"); await page.waitForSelector("[data-w='1']"); // zurück: beide Zugteile wieder da
  await page.click("[data-w='1'] >> nth=1"); await page.waitForSelector("[data-send]");
  ok((await page.textContent("#veh")).includes("Dein Zugteil nach Zweisimmen: Sektor A–B"), "eigener Zugteil"); eq(await page.locator("#veh .pf-car.short").count(), 2);
  await page.click("#veh [data-car='4']"); ok((await page.textContent("#veh")).includes("Dieser Wagen fährt nach Brig, nicht nach Zweisimmen"), "Hinweis falscher Wagen"); await shot(page, "51-fluegelzug-wagen");
  await page.click("#veh [data-car='1']"); ok(!(await page.textContent("#veh")).includes("nicht nach Zweisimmen"), "richtiger Wagen"); await page.click("[data-send]"); await page.waitForFunction(() => location.hash.startsWith("#/live/"));
  const [, row] = log.posts.find((q) => q[0] === "trips");
  eq(row.to_station, "Zweisimmen"); eq(row.stops.map((s) => s.n), ["Bern", "Thun", "Spiez", "Wimmis", "Zweisimmen"]);
  eq(row.vehicle_numbers, ["515 001"]); eq(row.details.ojp.j, "JA"); eq(row.details.ojp2.j, "JZ");
  eq(log.errors, []); await ctx.close();
});

const toConfirm = async (page, i = 1) => { // Check-in bis «Bestätigen»
  await page.goto(BASE + "#/checkin/Rapperswil"); await page.waitForSelector("[data-j]"); await page.locator("[data-j]:not(.gone)").nth(i).click();
  await page.locator("[data-x]").last().click(); await page.waitForSelector("[data-send]"); await tick(500);
};
const queued = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("komposition-queue-v1") || "[]").length);

await test("Ohne Netz eingecheckt: wird später auch zu Träwelling geschickt", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); const got = [];
  await page.addInitScript(() => localStorage.setItem("komposition-trwl", JSON.stringify({ access: "t", refresh: "r", exp: Date.now() + 864e5, user: "testperson" })));
  await page.route("https://traewelling.de/**", (r) => {
    const q = r.request(), p = new URL(q.url()).pathname, J = (b, s = 200) => jsonX(r, b, s); if (q.method() === "OPTIONS") return J({}, 204);
    const row = log.posts.filter((x) => x[0] === "trips").at(-1)?.[1];
    if (p.endsWith("/statuses")) return J({ data: [], links: { next: null } });
    if (p.endsWith("/nearby")) return J({ data: { id: 11, name: "Rapperswil" } });
    if (p.endsWith("/departures")) return J({ data: [{ tripId: "t1", line: { name: "x", fahrtNr: row.train }, plannedWhen: row.dep, when: row.dep }] });
    if (p.endsWith("/trains/trip")) { const h = (id, s, a, d) => ({ station: { id, name: s.n, latitude: s.c[0], longitude: s.c[1] }, arrivalPlanned: a, departurePlanned: d }); return J({ data: { stopovers: [h(1, row.stops[0], null, row.dep), h(2, row.stops.at(-1), row.arr, null)] } }); }
    if (p.endsWith("/checkin")) { got.push(1); return J({ data: { status: { id: 903 } } }, 201); }
    return J({}, 404);
  });
  log.failNet = true; await toConfirm(page); await page.click("[data-send]"); await page.waitForSelector(".banner.pend"); eq([await queued(page), got.length], [1, 0]); log.failNet = false;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await page.waitForFunction(() => localStorage.getItem("komposition-queue-v1") === "[]" && localStorage.getItem("komposition-trwl-wait") === null, null, { timeout: 8000 });
  eq(got.length, 1, "bei Träwelling"); ok(log.posts.some((x) => x[0] === "trips-patch" && x[1].details?.trwl === 903), "Nummer gespeichert"); eq(log.errors, []); await ctx.close();
});

await test("Zug hört im Fahrplan vor dem Ziel auf: Rest kommt dazu, sonst steht ein Hinweis", async () => {
  const { ctx, page, log } = await setup(browser);
  await page.route(/api\.transitous/, (r) => jsonX(r, {}, 404));
  const iso = (m) => new Date(Date.now() + m * 6e4).toISOString().slice(0, 17) + "00+00:00";
  const z = (number, to, j, ...L) => ({ name: "IC" + number, category: "IC", number, operator: "SBB", to, ojp: { j, d: today }, stop: { departure: iso(L[0][1]), platform: "9", delay: 0, prognosis: {} },
    passList: L.map(([name, m, x, y], i) => ({ station: { name, coordinate: { type: "WGS84", x, y } }, arrival: i ? iso(m) : null, departure: i < L.length - 1 ? iso(m) : null, delay: 0, platform: null })) });
  const CH = ["Chur", 10, 46.8534, 9.529], ZH = (m) => ["Zürich HB", m, 47.3779, 8.5403];
  log.ojp = (stop) => ({ stationboard: stop === "8503000" ? [z("3", "Chur", "J0", ZH(87), ["Chur", 160, 46.8534, 9.529]), z("3", "Basel SBB", "J2", ZH(91), ["Basel SBB", 145, 47.5476, 7.5897])]
    : [z("3", "Basel SBB", "J1", CH, ZH(85)), z("8", "Romanshorn", "J3", CH, ZH(86))] });
  await page.goto(BASE + "#/checkin"); await page.waitForSelector("#q"); await page.fill("#q", "Chur"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']");
  await page.waitForSelector("[data-j]"); await page.click("[data-j='1']"); await page.waitForSelector("text=Die Halte nach Zürich HB fehlen im Fahrplan"); await page.click("main [data-back]");
  await page.waitForSelector("[data-j]"); await page.click("[data-j='0']"); await page.waitForSelector("[data-w='0']"); ok((await page.textContent("main")).includes("Weiter nach Basel SBB"), "Weiterlauf");
  await page.click("[data-w='0']"); await page.waitForSelector("[data-send]"); await page.click("[data-send]"); await page.waitForFunction(() => location.hash.startsWith("#/live/"));
  const [, row] = log.posts.find((q) => q[0] === "trips"); eq(row.stops.map((s) => s.n), ["Chur", "Zürich HB", "Basel SBB"]); eq(row.details.ojp2, { j: "J2", d: today, n: "Zürich HB" });
  eq(log.errors, []); await ctx.close();
});

await test("Weitergefahren über den Trennbahnhof: Ziel ändern holt Halte und Live-Daten des zweiten Zugteils", async () => {
  const { ctx, page, log } = await setup(browser);
  const min0 = Math.floor(Date.now() / 6e4) * 6e4, iso = (m) => new Date(min0 + m * 6e4).toISOString().slice(0, 17) + "00+00:00";
  const z = (category, number, j, ...L) => ({ name: category + number, category, number, trainNumber: "1", operator: "BLS", to: L.at(-1)[0], ojp: { j, d: today }, stop: { departure: iso(L[0][1]), platform: "9", delay: 0, prognosis: {} },
    passList: L.map(([name, m, x, y], i) => ({ station: { name, coordinate: { type: "WGS84", x, y } }, arrival: i ? iso(m) : null, departure: i < L.length - 1 ? iso(m) : null, delay: 0, platform: null })) });
  const BE = ["Bern", -50, 46.9488, 7.4391], TH = ["Thun", -30, 46.7549, 7.6296], SP = (m) => ["Spiez", m, 46.6864, 7.6801];
  log.ojp = (stop) => ({ stationboard: stop === "8507483" ? [z("RE", "1", "JB", SP(-17), ["Brig", 50, 46.3194, 7.9881]), z("R", "11", "JZ", SP(-17), ["Zweisimmen", 30, 46.5533, 7.3733])] : [z("RE", "1", "JA", BE, TH, SP(-19))] });
  const st = ([n, m, x, y]) => ({ n, c: [x, y], t: iso(m) });
  log.trips = log.trips.map((x) => (x.id === 2 ? { ...x, category: "RE", train: "1", operator: "BLS", traveled_on: today, from_station: "Bern", to_station: "Thun", dep: iso(-50), arr: iso(-30), stops: [st(BE), st(TH)], details: { ojp: { j: "JA", d: today }, wagon: "7" } } : x));
  await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-edit]");
  const change = async (to) => { await page.click("[data-edit]"); await page.waitForSelector(".sheet [name=to]"); await page.fill(".sheet [name=to]", to); await page.click(".sheet button:not([type=button])"); await page.waitForFunction(() => !document.querySelector(".sheet [name=to]")); return log.posts.filter((q) => q[0] === "trips-patch").at(-1)[1]; };
  let p = await change("Brig");
  eq(p.stops.map((x) => x.n), ["Bern", "Thun", "Spiez", "Brig"]); eq(Date.parse(p.arr), Date.parse(iso(50)), "Ankunft in Brig");
  eq([p.details.ojp.j, p.details.ojp2, p.details.wagon], ["JA", { j: "JB", d: today, n: "Spiez" }, "7"]);
  await page.goto(BASE + "#/"); await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-edit]");
  eq(log.errors, []); await ctx.close();
});

await test("Träwelling, Flügelzug: Zugteil nach Brig über den Trennbahnhof gefunden, keine eigene Fahrt", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); const tw = []; let sent = null;
  const min0 = Math.floor(Date.now() / 6e4) * 6e4, at = (m) => new Date(min0 - 36e5 + m * 6e4).toISOString();
  const X = { Bern: [11, 46.94896, 7.43858], Spiez: [12, 46.68654, 7.67968], Goppenstein: [13, 46.36775, 7.75502], Zweisimmen: [14, 46.5533, 7.3733] };
  const halt = (n, m, ab = m) => ({ id: 100 + m, station: { id: X[n][0], name: n === "Bern" ? "Bern, Hauptbahnhof" : n, latitude: X[n][1], longitude: X[n][2] }, arrivalPlanned: at(m), departurePlanned: at(ab) });
  const st2 = (n, m, ab) => ({ n, c: X[n].slice(1), t: at(m), ...(ab ? { ab: at(ab) } : {}) });
  log.trips = [mk({ id: 78, user_id: ME, category: "RE", train: "1", operator: "BLS", from_station: "Bern", to_station: "Goppenstein", dep: at(0), arr: at(53), stops: [st2("Bern", 0), st2("Spiez", 31, 33), st2("Goppenstein", 53)],
    details: { trwlredo: 556, rt: { d: 0 }, ojp: { j: "ch:1:sjyid:100015:4165-001", d: today }, ojp2: { j: "ch:1:sjyid:100015:4265-003", d: today } } }), ...log.trips];
  await page.addInitScript(() => localStorage.setItem("komposition-trwl", JSON.stringify({ access: "t", refresh: "r", exp: Date.now() + 864e5, user: "testperson" })));
  await page.route("https://traewelling.de/**", (r) => {
    const q = r.request(), u = new URL(q.url()), p = u.pathname, J = (b, s = 200) => jsonX(r, b, s); if (q.method() === "OPTIONS") return J({}, 204);
    if (q.method() === "DELETE") { tw.push("weg " + p.split("/").at(-1)); return J({}); }
    if (p.endsWith("/nearby")) { const la = +u.searchParams.get("latitude"), n = Object.keys(X).find((k) => Math.abs(X[k][1] - la) < 0.01); return J({ data: { id: X[n][0], name: n, latitude: X[n][1], longitude: X[n][2] } }); }
    const d = (tripId, name, m) => ({ tripId, line: { name, fahrtNr: null }, plannedWhen: at(m), when: at(m) });
    if (p.endsWith("/station/11/departures")) return J({ data: [d("zweisimmen", "RE 1", 0)] });
    if (p.endsWith("/station/12/departures")) return J({ data: [d("zweisimmen", "R 11", 33), d("brig", "RE 1", 33), d("spaeter", "RE 1", 70)] });
    if (p.endsWith("/trains/trip")) return J({ data: { stopovers: [halt("Bern", 0), halt("Spiez", 31, 33), u.searchParams.get("hafasTripId") === "brig" ? halt("Goppenstein", 53) : halt("Zweisimmen", 80)] } });
    if (p.endsWith("/api/v1/trips")) { tw.push("eigene Fahrt"); return J({ data: { tripId: "x", lineName: "RE 1" } }, 201); }
    if (p.endsWith("/checkin")) { sent = JSON.parse(q.postData()); tw.push("neu"); return J({ data: { status: { id: 905 } } }, 201); }
    return J({}, 404);
  });
  await page.goto(BASE + "#/"); for (let i = 0; i < 80 && !sent; i++) await tick(100);
  await tick(300); eq(tw, ["weg 556", "neu"]); eq([sent.tripId, sent.start, sent.destination, sent.departure, sent.arrival], ["brig", 11, 13, at(0), at(53)]);
  eq(log.errors, []); await ctx.close();
});

await test("Falscher Check-in bei Träwelling: beim Öffnen gelöscht und richtig neu eingecheckt", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); const tw = []; let sent = null;
  const min0 = Math.floor(Date.now() / 6e4) * 6e4, at = (m) => new Date(min0 - 36e5 + m * 6e4).toISOString(), P = [["Jona, Molkereistrasse", [47.23045, 8.8371], 0], ["Jona, Bahnhof", [47.2298, 8.83484], 0], ["Jona, Bollwies", [47.22968, 8.84252], 2], ["Jona, Jona-Center", [47.23004, 8.84791], 2]];
  const row = mk({ id: 77, user_id: ME, category: "B", train: "995", from_station: "Jona, Bahnhof", to_station: "Jona, Jona-Center", dep: at(0), arr: at(2), stops: [1, 3].map((i) => ({ n: P[i][0], c: P[i][1], t: at(P[i][2]) })), details: { trwlredo: 555, rt: { d: 1 } } }); log.trips = [row, ...log.trips];
  await page.addInitScript(() => localStorage.setItem("komposition-trwl", JSON.stringify({ access: "t", refresh: "r", exp: Date.now() + 864e5, user: "testperson" })));
  await page.route("https://traewelling.de/**", (r) => {
    const q = r.request(), p = new URL(q.url()).pathname, J = (b, s = 200) => jsonX(r, b, s); if (q.method() === "OPTIONS") return J({}, 204);
    if (q.method() === "DELETE") { tw.push("weg " + p.split("/").at(-1)); return J({}); }
    if (p.endsWith("/nearby")) return J({ data: { id: 12, name: "Jona, Bahnhof" } });
    if (p.endsWith("/departures")) return J({ data: [{ tripId: "b", line: { name: "995" }, plannedWhen: row.dep, when: row.dep }] });
    if (p.endsWith("/trains/trip")) return J({ data: { stopovers: P.map(([name, c, m], i) => ({ station: { id: 11 + i, name, latitude: c[0], longitude: c[1] }, arrivalPlanned: at(m), departurePlanned: at(m) })) } });
    if (p.endsWith("/checkin")) { sent = JSON.parse(q.postData()); tw.push("neu"); return J({ data: { status: { id: 556 } } }, 201); }
    return J({}, 404);
  });
  await page.goto(BASE); await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("nachgeholt"), null, { timeout: 8000 });
  eq(tw, ["weg 555", "neu"]); eq([sent.start, sent.destination], [12, 14], "Halte"); const d = log.posts.filter((x) => x[0] === "trips-patch" && x[1].details?.trwl).at(-1)[1].details; eq([d.trwl, d.trwlredo ?? null, d.rt.d], [556, null, 1]);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await tick(800); eq(tw.length, 2, "nur einmal"); eq(log.errors, []); await ctx.close();
});

await test("Falsches Ziel bei Träwelling: beim Öffnen geändert, doppelter Check-in gelöscht", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); const tw = []; let bad = true;
  const P = [["Hinwil, Zürichstrasse", [47.30679, 8.81979]], ["Wetzikon ZH, Bahnhof Süd", [47.31728, 8.7918]], ["Wetzikon ZH, Bahnhof", [47.31803, 8.79229]]].map(([name, c], i) => ({ id: 90 + i, station: { id: 11 + i, name, latitude: c[0], longitude: c[1] }, arrivalPlanned: new Date(Date.now() - 36e5 + i * 3e5).toISOString(), departurePlanned: new Date(Date.now() - 36e5 + i * 3e5).toISOString() }));
  log.trips = [mk({ id: 78, user_id: ME, category: "B", train: "870", from_station: P[0].station.name, to_station: P[1].station.name, dep: P[0].departurePlanned, arr: P[1].arrivalPlanned, stops: [0, 1].map((i) => ({ n: P[i].station.name, c: [P[i].station.latitude, P[i].station.longitude], t: P[i].arrivalPlanned })), details: { trwl: 701, trwlfix: { id: 700, weg: 701 } } }), ...log.trips];
  await page.addInitScript(() => localStorage.setItem("komposition-trwl", JSON.stringify({ access: "t", refresh: "r", exp: Date.now() + 864e5, user: "testperson" })));
  await page.route("https://traewelling.de/**", (r) => {
    const q = r.request(), p = new URL(q.url()).pathname, J = (b, s = 200) => jsonX(r, b, s); if (q.method() === "OPTIONS") return J({}, 204);
    if (q.method() !== "GET") { if (bad) return J({ message: "x" }, 500); tw.push([q.method(), p.split("/").at(-1), JSON.parse(q.postData() || "{}").destinationId ?? 0]); return J({ data: {} }); }
    if (p.endsWith("/status/700")) return J({ data: { checkin: { hafasId: "h", lineName: "870", origin: P[0], destination: P[2] } } });
    if (p.endsWith("/trains/trip")) return J({ data: { stopovers: P } });
    return J({}, 404);
  });
  await page.goto(BASE); await page.waitForSelector(".trip"); await tick(1200); eq(log.posts.filter((x) => x[0] === "trips-patch" && x[1].details?.trwl).length, 0, "Fehler: nichts ändern"); bad = false;
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("nachgeholt"), null, { timeout: 8000 });
  eq(tw, [["PUT", "700", 12], ["DELETE", "701", 0]]); const d = log.posts.filter((x) => x[0] === "trips-patch" && x[1].details?.trwl).at(-1)[1].details; eq([d.trwl, d.trwlfix ?? null], [700, null]);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await tick(800); eq(tw.length, 2, "nur einmal");  await ctx.close();
});

await test("Nicht öffentlicher Check-in bei Träwelling: beim Öffnen öffentlich gemacht", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); const tw = [];
  log.trips = [mk({ id: 79, user_id: ME, details: { trwl: 710, trwlpub: 1 } }), mk({ id: 80, user_id: ME, details: { trwl: 711, trwlpub: 1 } }), mk({ id: 81, user_id: ME, details: { trwl: 712 } }), ...log.trips];
  await page.addInitScript(() => localStorage.setItem("komposition-trwl", JSON.stringify({ access: "t", refresh: "r", exp: Date.now() + 864e5, user: "testperson" })));
  await page.route("https://traewelling.de/**", (r) => { const q = r.request(), id = new URL(q.url()).pathname.split("/").at(-1); if (q.method() !== "PUT") return jsonX(r, {}, q.method() === "OPTIONS" ? 204 : 404); tw.push([id, JSON.parse(q.postData())]); return id === "711" ? jsonX(r, { message: "x" }, 403) : jsonX(r, { data: { visibility: 0 } }); });
  await page.goto(BASE); await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("nachgeholt"), null, { timeout: 8000 });
  eq(tw.sort((a, b) => a[0] - b[0]), [["710", { visibility: 0 }], ["711", { visibility: 0 }]]); const P = log.posts.filter((x) => x[0] === "trips-patch" && x[1].details?.trwl).map((x) => x[1].details); eq(P.map((d) => [d.trwl, d.trwlpub ?? null]), [[710, null]], "nur die geglückte ist erledigt"); await ctx.close();
});

await test("Check-in: Notiz und Schalter bleiben beim Zurückgehen", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); await toConfirm(page);
  await page.click("#more summary"); await page.fill("#d-note", "Fensterplatz"); await page.fill("#d-wagon", "42"); await page.check("#d-priv");
  await page.goBack(); await page.waitForSelector("#xq"); await page.locator("[data-x]").last().click(); await page.waitForSelector("[data-send]");
  eq([await page.inputValue("#d-note"), await page.inputValue("#d-wagon"), await page.isChecked("#d-priv"), await page.isVisible("#d-note")], ["Fensterplatz", "42", true, true]);
  await page.goBack(); await page.waitForSelector("#xq"); await page.goBack(); await page.waitForSelector("[data-j]"); await page.locator("[data-j]:not(.gone)").nth(2).click(); await page.waitForSelector("[data-x]"); await page.locator("[data-x]").last().click(); await page.waitForSelector("[data-send]");
  eq([await page.inputValue("#d-note"), await page.inputValue("#d-wagon")], ["Fensterplatz", ""], "anderer Zug: Wagen gilt nicht mehr");
  await page.click("[data-send]"); await tick(600); const b = log.posts.find((x) => x[0] === "trips")[1]; eq([b.note, b.is_private], ["Fensterplatz", true]);
  await page.evaluate(() => (location.hash = "#/")); await tick(200); await toConfirm(page, 3); eq(await page.inputValue("#d-note"), "", "neue Fahrt beginnt leer"); eq(log.errors, []); await ctx.close();
});

await test("SOB: ohne Angaben dort fragt die App bei der SBB", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); const evu = [];
  await page.route(SBX + "/functions/v1/formation**", (r) => { if (r.request().method() === "OPTIONS") return r.fallback(); const e = new URL(r.request().url()).searchParams.get("evu"); evu.push(e); return e === "SOB" ? jsonX(r, { error: "upstream", status: 400 }, 502) : r.fallback(); });
  await page.goto(BASE + "#/checkin/Rapperswil"); await page.waitForSelector("[data-j]"); await page.waitForTimeout(300);
  const n = await page.locator("[data-j]").count(); for (let i = 0; i < n && !evu.includes("SOB"); i++) { evu.length = 0; await page.locator("[data-j]").nth(i).click(); await page.waitForSelector("[data-x]"); await tick(500); if (!evu.includes("SOB")) { await page.goBack(); await page.waitForSelector("[data-j]"); } }
  eq(evu, ["SOB", "SBBP"]); await page.locator("[data-x]").last().click(); await page.waitForSelector("#veh [data-u]"); await ctx.close();
});

await test("Start lädt nur das Nötige, übrige Seiten kommen nach", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); const js = []; page.on("request", (r) => { const p = new URL(r.url()).pathname; if (p.includes("/js/")) js.push(p); });
  await page.goto(BASE); await page.waitForSelector(".trip"); ok(!js.some((p) => /views\/(checkin|settings|map|review)\.js/.test(p)), "zu viel am Start: " + js.filter((p) => p.includes("views/")));
  await page.waitForFunction(() => performance.getEntriesByType("resource").some((x) => x.name.endsWith("views/privacy.js")), null, { timeout: 15000 });
  for (const h of ["#/checkin", "#/ich", "#/kosten", "#/karte", "#/fahrzeuge", "#/einstellungen", "#/datenschutz"]) { await page.evaluate((x) => (location.hash = x), h); await page.waitForFunction((x) => location.hash === x && document.querySelector("main")?.children.length, h); }
  eq(await page.innerText("header.top h1"), "Datenschutz"); await shot(page, "95-datenschutz"); eq(log.errors, []); await ctx.close();
});

await test("Seite lässt sich nicht laden: Meldung, nochmals versuchen geht", async () => {
  const { ctx, page } = await setup(browser, { geo: false }); let bad = true;
  await page.route(/\/js\/views\/costs\.js/, (r) => (bad ? r.abort("failed") : r.fallback()));
  await page.goto(BASE); await page.waitForSelector(".trip"); await page.evaluate(() => (location.hash = "#/kosten"));
  await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("nicht laden")); ok(await page.locator(".trip").count(), "alte Seite bleibt");
  bad = false; await page.click("#toast button"); await page.waitForFunction(() => /Kosten/.test(document.querySelector("header.top h1").textContent)); await ctx.close();
});

await test("Konto löschen: nur mit dem eigenen Namen, danach alles weg vom Gerät", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); const rpc = []; let fail = true;
  await page.route(SBX + "/rest/v1/rpc/delete_my_account", (r) => { if (r.request().method() === "OPTIONS") return r.fallback(); rpc.push(1); return fail ? jsonX(r, { message: "x" }, 500) : r.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } }); });
  await page.route(SBX + "/storage/v1/**", (r) => (r.request().method() === "OPTIONS" ? r.fallback() : jsonX(r, [])));
  await page.goto(BASE + "#/einstellungen/konto"); await page.waitForSelector("[data-delacc]"); await shot(page, "96-konto"); await page.click("[data-delacc]"); await page.waitForSelector("#delname");
  await page.fill("#delname", "Jemand"); ok(await page.isDisabled(".sheet .danger"), "falscher Name"); await page.fill("#delname", "dilan"); await shot(page, "97-loeschen"); await page.click(".sheet .danger");
  await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("liess sich nicht löschen")); ok(await page.evaluate(() => !!localStorage.getItem("komposition-name")), "bei Fehler bleibt alles");
  fail = false; await page.evaluate(() => addEventListener("pagehide", () => { sessionStorage.setItem("rest", "rest:" + Object.keys(localStorage).filter((k) => /^komp|auth-token/.test(k)).join()); }));
  await page.addInitScript(() => localStorage.removeItem("sb-yxqvgmqafgfdzpvdlvhe-auth-token")); // der Testrahmen meldet sonst beim Neuladen wieder an
  await page.click(".sheet .danger"); await page.waitForSelector("[data-privacy]", { timeout: 10000 });
  eq([rpc.length, await page.evaluate(() => sessionStorage.getItem("rest"))], [2, "rest:"]);
  await page.click("[data-privacy]"); ok((await page.innerText(".sheet")).includes("Wer was sieht")); await ctx.close();
});

await test("Start: alles nur einmal laden", async () => {
  const { ctx, page } = await setup(browser); const n = {};
  page.on("request", (r) => { const u = new URL(r.url()); if (r.method() === "GET" && u.pathname.startsWith("/rest/v1/")) n[u.pathname.slice(9)] = (n[u.pathname.slice(9)] || 0) + 1; });
  await page.goto(BASE); await page.waitForSelector(".trip"); await tick(1500);
  eq([n.members, n.trips, n.likes, n.profiles], [1, 1, 1, 1], "Abfragen"); await ctx.close();
});

await test("Start: Serverfehler ist kein «nicht freigeschaltet»", async () => {
  const { ctx, page } = await setup(browser); await page.route(SBX + "/rest/v1/members**", (r) => jsonX(r, { message: "x" }, 503));
  await page.goto(BASE); await page.waitForSelector("#again"); // zum ersten Mal auf diesem Gerät
  ok(!(await page.innerText("#root")).includes("freigeschaltet"), "falsche Meldung");
  await page.unroute(SBX + "/rest/v1/members**"); await page.click("#again"); await page.waitForSelector(".trip");
  await page.route(SBX + "/rest/v1/**", (r) => jsonX(r, { message: "x" }, 503));
  await page.reload(); await page.waitForSelector(".trip"); await tick(800);
  eq(await page.locator(".trip").count(), 4, "gespeicherter Stand"); await ctx.close();
});

await test("Start: abgelaufene Anmeldung ohne Netz zeigt sofort den gespeicherten Stand", async () => {
  const { ctx, page } = await setup(browser); await page.goto(BASE); await page.waitForSelector(".trip"); await tick(500);
  await page.evaluate(() => { const k = "sb-yxqvgmqafgfdzpvdlvhe-auth-token", s = JSON.parse(localStorage.getItem(k)); s.expires_at = Math.floor(Date.now() / 1000) - 600; localStorage.setItem(k, JSON.stringify(s)); });
  await page.route(SBX + "/**", (r) => r.abort("internetdisconnected"));
  await page.reload(); await page.waitForSelector(".trip", { timeout: 3000 });
  await tick(12000); eq(await page.locator(".trip").count(), 4, "Fahrten bleiben"); ok(!(await page.locator("#login").count()), "Anmeldeseite"); await ctx.close();
});

await test("Check-in: hängendes Senden speichert nur einmal", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); let n = 0;
  await page.route(SBX + "/rest/v1/trips**", async (r) => { if (r.request().method() === "POST") { n++; await tick(2500); } return r.fallback(); });
  await toConfirm(page); await page.click("[data-send]"); await tick(200);
  eq(await page.innerText("[data-send]"), "Wird gesendet …");
  await page.evaluate(() => (location.hash = "#/")); await tick(200); await page.evaluate(() => (location.hash = "#/checkin")); await tick(400);
  eq(await page.locator("[data-send]:enabled").count(), 0, "Knopf wieder aktiv"); await tick(3500);
  eq(n, 1, "Einfügungen"); ok(/^[0-9a-f-]{36}$/.test(log.posts.find((p) => p[0] === "trips")[1].client_id), "Kennung fehlt"); await ctx.close();
});

await test("Check-in: gleicher Zug nochmals fragt nach", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); const n = () => log.posts.filter((p) => p[0] === "trips").length;
  await toConfirm(page); await page.click("[data-send]"); await page.waitForFunction(() => /#\/(live|fahrt)/.test(location.hash));
  await page.evaluate(() => (location.hash = "#/")); await tick(200); await toConfirm(page); await page.click("[data-send]"); await page.waitForSelector(".sheet [data-n]");
  await page.click(".sheet [data-n]"); await tick(400); eq(n(), 1, "ohne Rückfrage gespeichert");
  await page.click("[data-send]"); await page.click(".sheet [data-y]"); await tick(1000); eq(n(), 2, "bewusst nochmals"); await ctx.close();
});

await test("Warteschlange: Antwort verloren gibt keine zweite Fahrt, Senden ohne Online-Ereignis", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); const seen = [];
  await page.route(SBX + "/rest/v1/trips**", async (r) => {
    const q = r.request(), u = new URL(q.url());
    if (q.method() === "POST") { const id = JSON.parse(q.postData()).client_id; if (seen.includes(id)) return jsonX(r, { code: "23505", message: "duplicate key" }, 409); seen.push(id); return r.abort("connectionreset"); } // angekommen, Antwort verloren
    if (q.method() === "GET" && u.searchParams.get("client_id")) return jsonX(r, [{ id: 900, points: 5 }]);
    return r.fallback();
  });
  await toConfirm(page); await page.click("[data-send]"); await page.waitForSelector(".banner.pend"); eq(await queued(page), 1);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await page.waitForFunction(() => localStorage.getItem("komposition-queue-v1") === "[]"); await tick(300);
  eq(seen.length, 1, "Fahrten"); eq(await page.locator(".banner.pend").count(), 0, "Hinweis weg"); eq(await page.evaluate(() => localStorage.getItem("komposition-queue-failed-v1")), null); await ctx.close();
});

await test("Warteschlange: gescheiterte Doppelt-Prüfung sendet nicht", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); log.failNet = true;
  await toConfirm(page); await page.click("[data-send]"); await page.waitForSelector(".banner.pend"); log.failNet = false;
  const f = (r) => (r.request().method() === "GET" && new URL(r.request().url()).searchParams.get("dep") ? jsonX(r, { message: "x" }, 500) : r.fallback());
  await page.route(SBX + "/rest/v1/trips**", f); const n = () => log.posts.filter((p) => p[0] === "trips").length, before = n();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await tick(1200); eq([n(), await queued(page)], [before, 1], "zu früh gesendet");
  await page.unroute(SBX + "/rest/v1/trips**", f); await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); await tick(1200); eq([n(), await queued(page)], [before + 1, 0]); await ctx.close();
});

await test("Check-in: Neuladen scheitert nach dem Speichern", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); await toConfirm(page);
  await page.route(SBX + "/rest/v1/likes**", (r) => jsonX(r, { code: "57014", message: "canceling statement due to statement timeout" }, 500));
  await page.click("[data-send]"); await page.waitForFunction(() => /#\/(live|fahrt)\/\d+/.test(location.hash)); await tick(800);
  ok((await page.textContent("#toast")).includes("Eingecheckt"), "Meldung"); ok((await page.innerText("main")).includes("Rapperswil"), "Fahrt nicht da"); eq(log.errors, []); await ctx.close();
});

await test("Check-in: späte Fahrzeug-Antwort landet nicht beim nächsten Zug", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); let k = 0;
  await page.route(SBX + "/functions/v1/formation**", async (r) => { const first = ++k === 1; if (first) await tick(2500); return jsonX(r, { formationsAtScheduledStops: [{ formation: { vehicles: [{ evn: first ? "948505020152" : "948505110420" }] } }] }).catch(() => {}); });
  await page.goto(BASE + "#/checkin/Rapperswil"); await page.waitForSelector("[data-j]"); await page.locator("[data-j]:not(.gone)").nth(0).click(); await page.waitForSelector("[data-x]"); await tick(200);
  await page.evaluate(() => (location.hash = "#/")); await tick(200); await toConfirm(page); await tick(3000);
  await page.click("[data-send]"); await tick(800); eq(log.posts.find((p) => p[0] === "trips")[1].vehicle_numbers, ["511 042"]); await ctx.close();
});

await test("Karten: Haltenamen werden nie als HTML ausgeführt", async () => {
  const { ctx, page, log } = await setup(browser, { viewport: { width: 1200, height: 800 } }); const n = Date.now(), iso = (x) => new Date(x).toISOString();
  log.trips.unshift(mk({ id: 78, from_station: "Bern", to_station: "Olten", dep: iso(n - 6e5), arr: iso(n + 18e5), stops: ["A", "B", "C"].map((x, i) => st(x + '<i class="probe">x</i>', 46.95 + i * 0.1, 7.44 + i * 0.1, iso(n - 6e5 + i * 12e5))) }));
  for (const h of ["#/fahrt/78", "#/karte"]) {
    await page.goto(BASE + h); await page.waitForSelector("path.leaflet-interactive"); await tick(800);
    const r = await page.evaluate(() => { let tips = 0, bad = 0; document.querySelectorAll("path.leaflet-interactive").forEach((p) => { p.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); if (document.querySelector(".leaflet-tooltip")) tips++; if (document.querySelector(".probe")) bad++; p.dispatchEvent(new MouseEvent("mouseout", { bubbles: true })); }); return { tips, bad }; });
    ok(r.tips > 0, h + ": kein Tooltip geprüft"); eq(r.bad, 0, h);
  }
  for (const f of ["trip", "live", "map", "netz"]) for (const m of fs.readFileSync(path.join(ROOT, `js/views/${f}.js`), "utf8").matchAll(/bindTooltip\((.{4})/g)) eq(m[1], "esc(", f + ".js: Tooltip ohne Schutz");
  await ctx.close();
});

await test("Abmelden löscht Persönliches vom Gerät und warnt vor Ungesendetem", async () => {
  const { ctx, page } = await setup(browser); await page.goto(BASE); await page.waitForSelector(".trip"); await tick(500);
  await page.evaluate((me) => { localStorage.setItem("komposition-trwl", '{"access":"test","exp":4e12}'); localStorage.setItem("komp-loc", "0"); localStorage.setItem("komposition-queue-failed-v1", JSON.stringify([{ id: "a", uid: me, row: { from_station: "A", to_station: "B" }, error: "x" }])); }, ME);
  await page.goto(BASE + "#/einstellungen/konto"); await page.waitForSelector("[data-out]"); await page.click("[data-out]"); await page.click(".sheet [data-n]"); await tick(300);
  ok(await page.locator("[data-out]").count(), "trotz Abbrechen abgemeldet");
  await page.click("[data-out]"); await page.click(".sheet [data-y]"); await page.waitForSelector("#login"); await tick(500);
  eq(await page.evaluate(() => Object.keys(localStorage).filter((k) => !/^sb-/.test(k) && k !== "komp-loc")), [], "bleibt liegen"); eq(await cacheOf(page), null, "Fahrten noch auf dem Gerät"); await ctx.close();
});

// ---------- Bedienung und Anmeldung (Paket 2) ----------
await test("Anmelden: mit Einladung ist «Konto erstellen» der Hauptknopf, Fehler auf Deutsch bleiben stehen", async () => {
  const { ctx, page } = await setup(browser); const hits = [];
  await page.route(SBX + "/auth/v1/**", (r) => { if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: CORS }); hits.push([new URL(r.request().url()).pathname, JSON.parse(r.request().postData() || "{}")]); return jsonX(r, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400); });
  await page.goto(BASE + "?nologin=1&einladung=abc"); await page.waitForSelector("#login");
  await page.fill("#email", "a@example.invalid"); await page.fill("#pw", "langgenug1"); await page.press("#pw", "Enter"); await page.waitForSelector("#lmsg:not([hidden])");
  ok(hits[0][0].endsWith("/signup"), "Enter erstellt kein Konto: " + hits[0][0]);
  await page.click("#swap"); eq(await page.inputValue("#email"), "a@example.invalid"); await page.fill("#pw", "langgenug1"); await page.press("#pw", "Enter"); await page.waitForSelector("#lmsg:not([hidden])");
  ok(hits[1][0].endsWith("/token"), "Enter meldet nicht an"); eq(await page.innerText("#lmsg"), "E-Mail oder Passwort stimmt nicht.");
  await tick(4200); ok(await page.isVisible("#lmsg"), "Meldung verschwindet");
  await page.evaluate(() => localStorage.removeItem("einladung")); await page.goto(BASE + "?nologin=2"); await page.waitForSelector("#login"); await page.fill("#email", "a@example.invalid"); await page.click("#login button[value=link]"); await page.waitForSelector("#lmsg:not([hidden])");
  eq(hits.at(-1)[1].create_user, false, "Login-Link legt ohne Einladung ein Konto an"); await ctx.close();
});

await test("Nicht freigeschaltet: Einladungslink einfügen führt zum Beitritt", async () => {
  const { ctx, page } = await setup(browser, { noMember: true }); await page.goto(BASE); await page.waitForSelector("#code");
  await page.fill("#inv", "https://example.invalid/?einladung=xyz9"); await page.click("#code .btn"); await page.waitForSelector("#jname"); eq(await page.evaluate(() => localStorage.getItem("einladung")), "xyz9"); await ctx.close();
});

await test("Fenster: Fokus, Escape, Rückfrage bei Eingaben, Beschriftungen verbunden", async () => {
  const { ctx, page, log } = await setup(browser); await page.goto(BASE + "#/fahrt/2"); await page.waitForSelector("[data-edit]"); await page.click("[data-edit]");
  ok(await page.evaluate(() => document.querySelector(".sheet").contains(document.activeElement)), "Fokus nicht im Fenster");
  eq(await page.evaluate(() => [...document.querySelectorAll(".sheet label.f")].filter((l) => !l.control).map((l) => l.textContent)), [], "Beschriftung ohne Feld");
  await page.keyboard.press("Escape"); await page.waitForFunction(() => !document.querySelector(".sheet"));
  await tick(200); await page.click("[data-edit]"); await page.fill(".sheet [name=note]", "wichtig");
  await page.click(".sheet-bg", { position: { x: 5, y: 5 } }); await page.waitForSelector(".sheet [data-n]"); await page.click(".sheet [data-n]"); await tick(300);
  eq(await page.inputValue(".sheet [name=note]"), "wichtig", "Eingabe weg");
  await page.goBack(); await page.waitForSelector(".sheet [data-n]"); await page.click(".sheet [data-n]"); await tick(300); eq(await page.inputValue(".sheet [name=note]"), "wichtig", "Eingabe weg nach Zurück");
  await page.click("[data-sheetx]"); await page.click(".sheet [data-y]"); await page.waitForFunction(() => !document.querySelector(".sheet")); eq(await page.evaluate(() => location.hash), "#/fahrt/2");
  await tick(200); const price = []; await page.route(SBX + "/rest/v1/trip_prices**", (r) => { if (!["GET", "OPTIONS"].includes(r.request().method())) price.push(r.request().method()); return r.fallback(); });
  await page.click("[data-edit]"); await page.fill(".sheet [name=note]", "neu"); await page.click(".sheet form > .btn"); await page.waitForFunction(() => !document.querySelector(".sheet")); eq(price, [], "Preis unnötig angefasst"); eq(log.errors, []); await ctx.close();
});

await test("Fahrplan-Ausfall ist kein Tippfehler", async () => {
  const { ctx, page } = await setup(browser, { geo: false }); const H = ["https://transport.opendata.ch/**", "https://search.ch/**", "https://api.transitous.org/**"]; const cut = (r) => r.abort();
  for (const h of H) await page.route(h, cut);
  await page.goto(BASE + "#/abfahrten/Rapperswil"); await page.waitForSelector("[data-err=load]", { timeout: 15000 });
  for (const h of H) await page.unroute(h, cut); await page.click(".ck-err [data-retry]"); await page.waitForSelector("[data-j]", { timeout: 15000 }); await ctx.close();
});

await test("Stammstrecke: 2 Taps bis eingecheckt, rückgängig; Nachtragen ab der Tafel", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); await page.goto(BASE + "#/checkin/Rapperswil"); await page.waitForSelector("[data-j]");
  eq(await page.locator("[data-quick]").count(), 0, "ohne Stammstrecke");
  const shiftB = await page.evaluate(async () => { // aufgezeichnete Tafel auf «in 5 Minuten» verschieben
    const B = await (await import(location.origin + "/js/api.js")).stationboard("8503110", "", "all"), by = Date.now() + 3e5 - Date.parse(B[0].stop.departure);
    return JSON.parse(JSON.stringify(B).replace(/"\d{4}-\d\d-\d\dT\d\d:\d\d[^"]*"/g, (t) => JSON.stringify(new Date(Date.parse(JSON.parse(t)) + by).toISOString()))); });
  log.ojp = { stationboard: shiftB }; await page.reload(); await page.waitForSelector("[data-j]:not(.gone):not(.past)");
  // Zug auf der Tafel und einer seiner Halte werden zur Stammstrecke
  const [from, to] = await page.evaluate(async () => { document.querySelector("[data-j]:not(.gone):not(.past)").click(); await new Promise((r) => setTimeout(r, 400)); const x = [...document.querySelectorAll("[data-x]")].at(-1).querySelector("b").textContent; return [document.querySelector("main").innerText.match(/ab (.+?), \d\d:\d\d/)[1], x]; });
  for (let i = 0; i < 3; i++) log.trips.push(mk({ id: 60 + i, from_station: from, to_station: to, traveled_on: "2026-09-0" + (i + 1), dep: `2026-09-0${i + 1}T06:00:00Z`, arr: `2026-09-0${i + 1}T06:40:00Z` }));
  const tw = []; // auch bei Träwelling: «Rückgängig» nimmt beide Check-ins zurück
  await page.route("https://traewelling.de/**", (r) => {
    const q = r.request(), p = new URL(q.url()).pathname, h = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization,content-type", "access-control-allow-methods": "GET,POST,DELETE", "content-type": "application/json" };
    if (q.method() !== "OPTIONS") tw.push(q.method() + " " + p);
    const b = p.endsWith("/nearby") ? { data: { id: 11, name: from } } : p.endsWith("/departures") ? { data: [] } : p.endsWith("/trips") ? { data: { tripId: "man-1", lineName: "S 7" } } : p.endsWith("/checkin") ? { data: { status: { id: 888 } } } : {};
    return r.fulfill({ status: q.method() === "OPTIONS" ? 204 : 200, headers: h, body: q.method() === "OPTIONS" ? "" : JSON.stringify(b) });
  });
  await page.evaluate(() => localStorage.setItem("komposition-trwl", JSON.stringify({ access: "tok-1", refresh: null, exp: Date.now() + 3e6, user: "testperson" })));
  await page.goto(BASE + "#/"); await page.reload(); await waitCache(page, (c) => c.trips.some((t) => t.traveled_on === "2026-09-03")); // eigene Fahrten sind da
  await page.evaluate(() => (location.hash = "#/checkin/Rapperswil")); await page.waitForSelector("[data-quick]", { timeout: 8000 }); await shot(page, "p2-quick"); await page.click("[data-quick]"); await page.waitForSelector(".toast-b");
  const row = log.posts.find((p) => p[0] === "trips")[1]; eq([row.from_station, row.to_station], [from, to]);
  await page.click(".toast-b"); await tick(600); ok(log.posts.some((p) => p[0] === "trips-delete"), "nicht rückgängig");
  await page.waitForFunction(() => document.querySelector("#toast").textContent.includes("gelöscht, auch bei Träwelling")); ok(tw.includes("POST /api/v1/trains/checkin") && tw.at(-1) === "DELETE /api/v1/status/888", "Träwelling: " + tw.join(", ")); eq(log.errors, []);
  await page.goto(BASE + "#/checkin/Rapperswil"); await page.waitForSelector("[data-latef]"); await page.click("[data-latef]"); await page.waitForSelector("#late[open]"); await ctx.close();
});

await test("Ausfallender Zug: Warnung und Rückfrage beim Einchecken", async () => {
  const { ctx, page, log } = await setup(browser, { geo: false }); await page.goto(BASE + "#/checkin/Rapperswil"); await page.waitForSelector("[data-j]");
  const board = await page.evaluate(async () => (await import(location.origin + "/js/api.js")).stationboard("8503110", "", "all")); board.forEach((j) => { j.cancelled = true; j.stop.cancelled = true; }); log.ojp = { stationboard: board };
  await page.reload(); await page.waitForSelector(".bd-row.gone"); await page.locator(".bd-row.gone").last().click(); await page.waitForSelector(".banner.bad"); await page.locator("[data-x]").last().click(); await page.waitForSelector("[data-send]"); ok(await page.isVisible(".banner.bad"), "Warnung fehlt beim Bestätigen");
  await page.click("[data-send]"); await page.waitForSelector(".sheet [data-n]"); await page.click(".sheet [data-n]"); await tick(300); eq(log.posts.filter((p) => p[0] === "trips").length, 0);
  // Schnell einchecken: nur einmal fragen, mit dem Ausfall im Titel
  await page.evaluate(() => localStorage.setItem("komp-quick", "1")); await page.reload(); await page.waitForSelector(".bd-row.gone"); await page.locator(".bd-row.gone").last().click(); await page.waitForSelector("[data-x]"); await page.locator("[data-x]").last().click();
  await page.waitForSelector("[data-sure=go]"); ok((await page.textContent(".sheet h3")).includes("Zug fällt aus")); await page.click("[data-sure=go]"); await page.waitForFunction(() => /^#\/(live|fahrt)\//.test(location.hash)); eq(log.posts.filter((p) => p[0] === "trips").length, 1); await ctx.close();
});

await test("Leerer Feed und «Folge ich» erklären den nächsten Schritt", async () => {
  const { ctx, page, log } = await setup(browser); log.follows = []; await page.goto(BASE); await page.waitForSelector("[data-scope=folge]"); await page.click("[data-scope=folge]");
  await page.waitForFunction(() => document.querySelector("main").textContent.includes("Du folgst noch niemandem")).catch(() => { throw new Error("Hinweis fehlt"); });
  log.trips.length = 0; await page.reload(); await page.waitForSelector("[data-invitef]"); await shot(page, "p2-leer"); eq(await page.title(), "Feed · Komposition"); await ctx.close();
});

// ---------- Tempo und Standort (Paket 3) ----------
await test("Erster Start mit vielen Fahrten: neuste zuerst, dann alle; Seiten zu je 1000 Zeilen", async () => {
  const { ctx, page, log } = await setup(browser); const q = [];
  for (let i = 0; i < 1300; i++) log.trips.push(mk({ id: 2000 + i, user_id: FRIEND, rider: "Mia", train: String(i), traveled_on: "2025-03-01", dep: "2025-03-01T08:00:00Z", arr: "2025-03-01T09:00:00Z" }));
  log.comments = Array.from({ length: 1005 }, (_, i) => ({ id: i + 1, trip_id: 3, user_id: FRIEND, author: "Mia", body: "K" + i, created_at: new Date().toISOString() }));
  const cut = (u, L) => L.slice(+(u.searchParams.get("offset") || 0), +(u.searchParams.get("offset") || 0) + Math.min(1000, +(u.searchParams.get("limit") || 1000)));
  await page.route(SBX + "/rest/v1/comments**", (r) => (r.request().method() === "GET" ? jsonX(r, cut(new URL(r.request().url()), log.comments)) : r.fallback()));
  await page.route(SBX + "/rest/v1/trips**", async (r) => { const u = new URL(r.request().url()); if (r.request().method() !== "GET" || u.searchParams.get("select") === "id") return r.fallback(); q.push(+u.searchParams.get("limit")); if (q.length > 1) await tick(1200); return jsonX(r, cut(u, log.trips)); });
  await page.goto(BASE); await page.waitForSelector(".trip"); eq(q[0], 50, "zuerst nur die neusten"); const n = () => page.evaluate(async () => { const { S } = await import(location.origin + "/js/store.js"); return [S.trips.length, S.comments.length, S.partial]; });
  eq((await n())[2], true, "Rest kommt noch"); for (let i = 0; i < 100 && (await n())[2]; i++) await tick(100); eq(await n(), [1304, 1005, false]);
  eq(log.errors, []); await ctx.close();
});

await test("Abgleich ohne Änderung zeichnet nicht neu", async () => {
  const { ctx, page, log } = await setup(browser); await page.goto(BASE + "#/ich"); await page.waitForSelector(".p-main"); await tick(800);
  await page.evaluate(async () => { const m = await import(location.origin + "/js/store.js"); window.__n = 0; m.on(() => window.__n++); await m.load(); await m.load(); }); eq(await page.evaluate(() => window.__n), 0, "neu gezeichnet");
  log.trips.unshift(mk({ id: 79, from_station: "Olten", to_station: "Aarau" })); await page.evaluate(async () => (await import(location.origin + "/js/store.js")).load()); ok((await page.evaluate(() => window.__n)) > 0, "Änderung nicht gezeichnet"); await ctx.close();
});

await test("Service Worker: zweiter Start ganz ohne Server", async () => {
  const { ctx, page } = await setup(browser, { sw: true }); await page.goto(BASE); await page.waitForSelector(".trip"); await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForFunction(() => navigator.serviceWorker.controller); await waitCache(page, (c) => c.trips.length);
  await ctx.setOffline(true); await page.reload(); await page.waitForSelector(".trip", { timeout: 5000 }); await ctx.close();
});

// ---------- Funklöcher ----------
await test("Funkloch: Folgen und Bio bleiben, Likes und Kommentare gehen nicht verloren", async () => {
  const { ctx, page, log } = await setup(browser); const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  log.profiles = [{ user_id: ME, bio: "Hallo Bio", avatar_path: null }]; log.follows = [{ follower_id: ME, followee_id: FRIEND }];
  log.trips.unshift(mk({ id: 21, traveled_on: today, dep: iso(-10), arr: iso(20), stops: [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Zürich HB", 47.3779, 8.5403, iso(20))] }));
  await page.goto(BASE); await page.waitForSelector(".trip"); await waitCache(page, (c) => c.trips.length); await page.waitForFunction(() => localStorage.getItem("komp-follows") && localStorage.getItem("komp-profiles"));
  await page.route(/^https:/, (r) => r.abort("internetdisconnected")); await page.reload(); await page.waitForSelector(".trip"); await page.waitForSelector(".banner:has-text('Kein Netz')"); // Kaltstart ohne Netz
  await page.evaluate(() => { location.hash = "#/ich"; }); await page.waitForFunction(() => document.querySelector("main").innerText.includes("Hallo Bio")); ok((await page.innerText("main")).includes("folgt 1"), "Folgen verschwunden");
  await page.evaluate((f) => { location.hash = "#/profil/" + f; }, FRIEND); await page.waitForSelector("[data-follow]"); await page.click("[data-follow]"); await tick(500);
  ok((await page.innerText("[data-follow]")).includes("Folge ich"), "Entfolgen ohne Netz muss zurückspringen");
  await page.evaluate(() => { location.hash = "#/fahrt/3"; }); await page.waitForSelector("[data-like='3']"); await page.click("[data-like='3']"); await tick(500);
  eq(await page.evaluate(async () => (await import(location.origin + "/js/store.js")).S.likes.length), 0, "Like ohne Netz bleibt fälschlich stehen");
  await page.fill("[data-com] input", "Gute Fahrt"); await page.press("[data-com] input", "Enter"); await tick(500); eq(await page.inputValue("[data-com] input"), "Gute Fahrt", "Text des Kommentars weg");
  await page.evaluate(() => { location.hash = "#/stoerungen"; }); await page.waitForFunction(() => document.querySelector("main").innerText.includes("Störungen konnten nicht geladen werden")); ok(!(await page.innerText("main")).includes("(0)"), "«0 Störungen» ohne Daten");
  await page.evaluate(() => { location.hash = "#/live/21/conn"; }); await page.waitForFunction(() => document.querySelector("main").innerText.includes("Ohne Netz gibt es keine Anschlüsse"));
  eq(log.errors, []); await ctx.close();
});

await test("Funkloch: Reiseabschnitt bleibt eingecheckt, auch wenn Check-in oder Reise erst später gesendet werden", async () => {
  const { ctx, page, log } = await setup(browser); const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  const leg = (a, b, x, y) => ({ dep: iso(x), arr: iso(y), from: { n: a }, to: { n: b }, dir: b, cat: "S", line: "7", no: "1" });
  log.plans = [{ id: 300, user_id: ME, from_station: "Rapperswil", to_station: "Bern", dep: iso(10), arr: iso(120), created_at: iso(-90), legs: [leg("Rapperswil SG", "Zürich HB", 10, 45), leg("Zürich HB", "Bern", 60, 120)] }];
  const S = (f, a) => page.evaluate(`(async (a) => { const s = await import(location.origin + "/js/store.js"), p = await import(location.origin + "/js/plans.js"); return (${f})(s, p, a); })(${JSON.stringify(a ?? null)})`);
  const legs = () => S("(s) => s.S.plans[0].legs.map((l) => l.trip ?? null)");
  await page.goto(BASE); await page.waitForSelector(".pl-next");
  // 1. Check-in selbst nur vorgemerkt
  log.failNet = true; const row = { client_id: "aaaaaaaa-0000-4000-8000-000000000001", rider: "Dilan", from_station: "Rapperswil SG", to_station: "Zürich HB", stops: [], km: 30, traveled_on: today, dep: iso(10), arr: iso(45), train: "S7", category: "S", vehicle_numbers: [], details: {} };
  eq(await S("async (s, p, r) => { const x = await s.insertTrip(r); p.legDone(300, 0, x.id, r.client_id); return !!x.queued; }", row), true, "nicht vorgemerkt");
  eq(await legs(), ["wartet", null]); await S("(s) => s.load().catch(() => {})"); eq(await legs(), ["wartet", null], "nach dem Abgleich weg"); ok(!log.posts.some((x) => x[0] === "plan-patch"), "zu früh gesendet");
  log.failNet = false; await S("(s) => s.flushQueue()"); for (let i = 0; i < 40 && !log.posts.some((x) => x[0] === "plan-patch"); i++) await tick(100);
  const id = log.trips.find((t) => t.client_id === row.client_id)?.id; ok(id, "Fahrt fehlt"); eq(log.plans[0].legs.map((l) => l.trip ?? null), [id, null], "Abschnitt im Konto"); eq(await legs(), [id, null]);
  // 2. Fahrt gespeichert, aber die Reise liess sich nicht ändern: nach dem Neustart nachgeholt
  const stop = (r) => (r.request().method() === "PATCH" ? r.abort("failed") : r.fallback()); await page.route(/rest\/v1\/plans/, stop);
  await S("(s, p) => p.legDone(300, 1, 777)"); await tick(300); await S("(s) => s.load()"); eq(await legs(), [id, 777], "Markierung weg"); eq(log.plans[0].legs[1].trip ?? null, null);
  await page.unroute(/rest\/v1\/plans/, stop); await page.reload(); for (let i = 0; i < 60 && !log.plans[0].legs[1].trip; i++) await tick(100); eq(log.plans[0].legs.map((l) => l.trip), [id, 777], "nicht nachgeholt");
  await tick(200); eq(await page.evaluate(() => localStorage.getItem("komp-plans-legs")), "[]"); eq(log.errors, []); await ctx.close();
});

await test("Funkloch: Check-in ohne Netz erscheint sofort, Anschluss und offene Seite überleben das Senden", async () => {
  const { ctx, page, log } = await setup(browser); const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString(); log.trips.length = 0;
  const S = (f, a) => page.evaluate(`(async (a) => { const s = await import(location.origin + "/js/store.js"), c = await import(location.origin + "/js/passes.js"); return (${f})(s, a, c); })(${JSON.stringify(a ?? null)})`);
  const row = (n, a, b, x, y, more = {}) => ({ client_id: "aaaaaaaa-0000-4000-8000-00000000000" + n, rider: "Dilan", from_station: a, to_station: b, stops: [st(a, 47.2266, 8.8184, iso(x)), st(b, 47.3779, 8.5403, iso(y))], km: 30, traveled_on: today, dep: iso(x), arr: iso(y), train: "S7", category: "S", vehicle_numbers: [], details: {}, ...more });
  await page.goto(BASE); await page.waitForSelector("main"); await tick(500); log.failNet = true;
  const add = (r) => S("async (s, r) => { const x = await s.insertTrip(r); s.emit(); return x.tmp; }", r);
  const a = await add(row(1, "Rapperswil SG", "Zürich HB", -10, 30)), b = await add(row(2, "Zürich HB", "Bern", 40, 100, { previous_id: a })), c = await add(row(3, "Bern", "Thun", 120, 140));
  ok(a >= 2e9 && a < 2 ** 31, "vorläufige Nummer " + a); await page.waitForSelector(".card.live"); eq(await page.locator(".trip").count(), 3); ok((await page.innerText(".trip")).includes("wird noch gesendet"), "Hinweis fehlt"); eq(await page.locator(".trip [data-like]").count(), 0); await shot(page, "wartet-feed");
  // Neustart ohne Netz: noch da
  await S("(s) => s.load().catch(() => {})"); eq(await page.locator(".trip").count(), 3, "nach dem Abgleich weg");
  // Billett setzen landet in der Warteliste, verwerfen auch
  await S("(s, a, c) => c.saveTickets([a], 'GA', '2. Klasse')", a);
  await page.evaluate((c) => { location.hash = "#/fahrt/" + c; }, c); await page.waitForSelector("[data-del]"); ok((await page.innerText("main")).includes("Wird gesendet, sobald du wieder Netz hast"), "Hinweis auf der Fahrt-Seite"); eq(await page.locator("[data-com],[data-like]").count(), 0); eq(await page.locator("[data-edit]").count(), 1); await shot(page, "wartet-fahrt");
  await page.click("[data-del]"); await page.click(".sheet .btn:has-text('Verwerfen')"); await page.waitForFunction(() => location.hash === "#/"); eq(await S("(s) => s.pending().length"), 2);
  // Live-Seite offen, dann kommt das Netz zurück
  await page.evaluate((a) => { location.hash = "#/live/" + a; }, a); await page.waitForFunction(() => document.querySelector("main").innerText.includes("Zürich HB")); await shot(page, "wartet-live");
  log.failNet = false; eq(await S("(s) => s.flushQueue()"), 2); const T = log.trips, A = T.find((t) => t.to_station === "Zürich HB"), B = T.find((t) => t.to_station === "Bern");
  eq(T.length, 2); eq(B.previous_id, A.id, "Anschluss"); eq(A.details.ticket, "GA"); ok(!T.some((t) => "wait" in t || t.id >= 2e9), "vorläufige Angaben gesendet");
  await tick(500); ok((await page.innerText("main")).includes("Zürich HB"), "offene Live-Seite verloren"); eq(await S("(s, a) => [s.tripById(a).id, s.S.trips.length, s.S.trips.some((t) => t.wait)]", a), [A.id, 2, false]);
  eq(log.errors, []); await ctx.close();
});

await test("Funkloch: wartende Fahrt bearbeiten, auch wenn sie gerade gesendet wird oder schon angekommen ist", async () => {
  const { ctx, page, log } = await setup(browser); const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString(); log.trips.length = 0;
  const S = (f, a) => page.evaluate(`(async (a) => { const s = await import(location.origin + "/js/store.js"); return (${f})(s, a); })(${JSON.stringify(a ?? null)})`);
  const row = (n, x) => ({ client_id: "bbbbbbbb-0000-4000-8000-00000000000" + n, rider: "Dilan", from_station: "Rapperswil SG", to_station: "Zürich HB", stops: [st("Rapperswil SG", 47.2266, 8.8184, iso(x)), st("Meilen", 47.27, 8.645, iso(x + 15)), st("Zürich HB", 47.3779, 8.5403, iso(x + 40))], km: 30, traveled_on: today, dep: iso(x), arr: iso(x + 40), train: "S7", category: "S", vehicle_numbers: [], details: {}, note: "", ...{} });
  await page.goto(BASE); await page.waitForSelector("main"); await tick(500); log.failNet = true;
  const add = (r) => S("async (s, r) => { const x = await s.insertTrip(r); s.emit(); return x.tmp; }", r), a = await add(row(1, -10)), b = await add(row(2, 60)), c = await add(row(3, 200));
  const change = async (id, f) => { await page.evaluate((h) => { location.hash = h; }, "#/fahrt/" + id); await page.waitForFunction((h) => location.hash === h && document.querySelector("[data-edit]"), "#/fahrt/" + id); await page.click("[data-edit]"); for (const [k, v] of Object.entries(f)) await page.fill(`.sheet [name=${k}]`, v); await page.click(".sheet form > .btn:last-child"); await page.waitForFunction(() => !document.querySelector(".sheet")); };
  await change(a, { note: "Im Tunnel", wagon: "3", to: "Meilen", price: "4.5" }); await page.waitForFunction(() => document.querySelector("main").innerText.includes("Im Tunnel")); ok((await page.innerText("main")).includes("Rapperswil SG → Meilen"), "Ausstieg"); await shot(page, "wartet-bearbeitet");
  eq(log.posts.filter((p) => /^trips/.test(p[0])).length, 0, "ohne Netz gesendet"); await page.reload(); await page.waitForFunction(() => document.querySelector("main")?.innerText.includes("Im Tunnel")); // bleibt nach einem Neustart
  // b ist beim ersten Versuch schon angekommen (nur die Antwort fehlte) und wird danach bearbeitet, mit neuem Ausstieg
  await change(b, { note: "Später", to: "Meilen" }); log.trips.push(mk({ ...row(2, 60), id: 77 }));
  // c wird bearbeitet, während sie gerade gesendet wird
  log.failNet = false; log.postWait = 1500; const run = S("(s) => s.flushQueue()"); for (let i = 0; i < 100 && !log.posts.some((p) => p[0] === "trips" && p[1].client_id.endsWith("3")); i++) await tick(100);
  ok(await S("(s, id) => s.patchPending(id, () => ({ note: 'Unterwegs' }))", c), "Änderung während des Sendens"); await run;
  const P = log.posts.filter((p) => p[0] === "trips").map((p) => p[1]), U = log.posts.filter((p) => p[0] === "trips-patch").map((p) => p[1]);
  eq(P.map((x) => x.client_id.at(-1)), ["1", "3"], "nichts doppelt"); eq([P[0].note, P[0].to_station, P[0].details.wagon], ["Im Tunnel", "Meilen", "3"]); eq(U.map((x) => [x.note, x.to_station]), [["Später", "Meilen"], ["Unterwegs", "Zürich HB"]]);
  ok(!U.some((x) => "client_id" in x || "wait" in x), "nur Angaben zur Fahrt"); ok(log.posts.some((p) => p[0] === "price" && p[1].price === 4.5), "Preis fehlt"); eq(await S("(s, id) => s.tripById(id)?.id", b), 77, "offene Seite findet die echte Fahrt"); eq(await S("(s) => [s.pending().length, s.S.trips.filter((t) => t.wait).length]"), [0, 0]); eq(log.errors, []); await ctx.close();
});

await test("Standseilbahn: Karte zeigt den echten Verlauf, Luftseilbahn bleibt gerade", async () => {
  const { ctx, page, log } = await setup(browser);
  log.trips = [mk({ id: 91, category: "GB", train: "2225", from_station: "Crans-Montana gare", to_station: "Sierre/Siders (funi)", route: null, details: {}, stops: [st("Crans-Montana gare", 46.31296, 7.48922), st("Bluche", 46.31109, 7.49914), st("Sierre/Siders (funi)", 46.29278, 7.52989)] }),
    mk({ id: 92, category: "GB", train: "26", from_station: "Adliswil (Luftseilbahnstation)", to_station: "Felsenegg", route: null, details: {}, stops: [st("Adliswil (Luftseilbahnstation)", 47.31318, 8.52004), st("Felsenegg", 47.31014, 8.50741)] }), ...log.trips];
  const bends = async (id) => { await page.goto(BASE + "#/fahrt/" + id); await page.waitForFunction(() => [...document.querySelectorAll(".leaflet-overlay-pane path")].some((p) => /L/.test(p.getAttribute("d")))); await tick(300); return page.evaluate(() => Math.max(...[...document.querySelectorAll(".leaflet-overlay-pane path")].map((p) => (p.getAttribute("d").match(/L/g) || []).length))); };
  const n = await bends(91); ok(n > 8, "gerade Linie: " + n); await shot(page, "standseilbahn"); await page.goto(BASE + "#/einstellungen"); await page.waitForFunction(() => !document.querySelector(".leaflet-overlay-pane")); eq(await bends(92), 1);
  eq(log.errors, []); await ctx.close();
});

await test("Standort teilen: erst fragen, Nein gilt, Rest nach der Ankunft löschen", async () => {
  const { ctx, page, log } = await setup(browser, { share: false }); const now = Date.now(), iso = (m) => new Date(now + m * 6e4).toISOString();
  log.trips.unshift(mk({ id: 21, traveled_on: today, dep: iso(-10), arr: iso(20), stops: [st("Rapperswil", 47.2266, 8.8184, iso(-10)), st("Zürich HB", 47.3779, 8.5403, iso(20))] }));
  await page.goto(BASE); await page.waitForSelector(".card.live"); await tick(1000); ok(!log.posts.some((p) => p[0] === "live-POST"), "ohne Zustimmung gesendet");
  await page.goto(BASE + "#/einstellungen"); await page.waitForSelector("#locshare"); ok(!(await page.isChecked("#locshare")), "darf nicht an sein"); await page.check("#locshare"); await tick(300); await ctx.setGeolocation({ latitude: 47.2252, longitude: 8.8169 }); await tick(1200); // neuer GPS-Punkt: der simulierte Standort meldet sich sonst nur in den ersten Sekunden
  ok(log.posts.some((p) => p[0] === "live-POST"), "nach Zustimmung nicht gesendet");
  // App war bei der Ankunft zu: beim nächsten Öffnen wird der Punkt gelöscht
  Object.assign(log.trips[0], { arr: iso(-1), updated_at: new Date(Date.now() + 5e3).toISOString() }); log.trips[0].stops[1].t = iso(-1); const n = log.posts.length; await page.goto(BASE + "#/"); await page.reload(); await page.waitForSelector(".trip"); await tick(1500);
  ok(log.posts.slice(n).some((p) => p[0] === "live-DELETE"), "Punkt bleibt liegen"); await ctx.close();
});

await test("Feed: Hinweise nur schmale Zeilen, erste Fahrt weit oben", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); await page.goto(BASE); await page.waitForSelector(".trip"); await page.waitForSelector(".sxblock .f-row"); await tick(400);
  const r = await page.evaluate(() => ({ top: document.querySelector(".trip").getBoundingClientRect().top, rows: [...document.querySelectorAll(".f-top .f-row")].map((e) => e.offsetHeight) }));
  ok(r.rows.length && r.rows.every((h) => h <= 48), "Zeilen: " + r.rows); ok(r.top < 285, "erste Fahrt erst bei " + r.top); await shot(page, "80-feed-schlank");
  await page.click("[data-scope=meine]"); eq(await page.getAttribute("[data-scope=meine]", "aria-pressed"), "true"); eq(log.errors, []); await ctx.close();
});

await test("Fahrt-Seite: jede Angabe einmal, Knöpfe auf einer Zeile, «Gefällt mir» sichtbar, lange Halteliste zu", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  const at = (i) => `2026-11-20T08:${String(10 + i * 4)}:00Z`;
  log.trips.push(mk({ id: 90, km: 33, points: 9, delay_min: 4, traveled_on: "2026-11-20", dep: at(0), arr: at(11), vehicle_numbers: ["502 015"], vehicle_type: "FV-Dosto", stops: Array.from({ length: 12 }, (_, i) => st("Halt " + (i + 1), 47.2 + i / 100, 8.8 - i / 50, at(i))) }));
  await page.goto(BASE + "#/fahrt/90"); await page.waitForSelector(".t-acts"); await tick(500); await shot(page, "81-fahrt-schlank");
  const head = (await page.textContent(".t-head")).replace(/\s+/g, " ");
  eq(head.split("9 P").length - 1, 1, "Punkte einmal: " + head); ok(head.includes("33 km · +4' Verspätung"), head);
  const y = await page.evaluate(() => [...document.querySelectorAll(".t-acts button")].map((b) => Math.round(b.getBoundingClientRect().top))); eq(y.length, 4); eq(new Set(y).size, 1, "eine Zeile");
  eq(await page.getAttribute("[data-like]", "aria-pressed"), "false"); await page.click("[data-like]"); await page.waitForSelector("[data-like].on[aria-pressed=true]"); await tick(300); eq(log.posts.filter((p) => p[0].startsWith("like")).map((p) => p[0]), ["like-POST"], "nicht gleich zurückgenommen");
  ok(!(await page.isVisible(".tl")), "lange Liste zu"); await page.click(".t-stops summary"); ok(await page.isVisible(".tl"), "aufklappen");
  await page.evaluate(async () => (await import(location.origin + "/js/store.js")).emit()); ok(await page.isVisible(".tl"), "bleibt offen");
  await zeige(page.locator(".t-info")); await shot(page, "81-fahrt-unten"); eq(log.errors, []); await ctx.close();
});

await test("Einchecken: Züge weit oben, Nebenwege auf einer Zeile und ohne Wischen sichtbar", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); liveBoard(log); await page.goto(BASE + "#/checkin"); await page.waitForSelector(".bd [data-j]"); await tick(400); await shot(page, "82-tafel-schlank");
  const r = await page.evaluate(() => ({ top: Math.round(document.querySelector(".bd").getBoundingClientRect().top), more: [...document.querySelectorAll(".ck-such>*")].map((e) => { const q = e.getBoundingClientRect(); return [Math.round(q.top), q.right <= innerWidth, q.height >= 44]; }) }));
  eq(r.more.length, 2); eq(new Set(r.more.map((m) => m[0])).size, 1, "eine Zeile"); ok(r.more.every((m) => m[1] && m[2]), JSON.stringify(r.more)); ok(r.top <= 250, "Tafel erst bei " + r.top);
  await page.setViewportSize({ width: 360, height: 740 }); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "zu breit"); eq(log.errors, []); await ctx.close();
});

await test("Sammelalbum: Fotos mit Fotograf und Lizenz, sonst die Zeichnung", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); await page.route("**/img/fz/sbb-astoro*", (r) => r.fulfill({ status: 404, body: "" }));
  await page.goto(BASE + "#/fahrzeuge"); await page.click("[data-tab='album']"); await page.waitForSelector(".al-c");
  const g = page.locator(".al-c", { hasText: "Giruno" }), a = page.locator(".al-c", { hasText: "Astoro" }); await zeige(a); await page.waitForFunction(() => [...document.querySelectorAll(".al-c")].find((x) => x.textContent.includes("Astoro")).querySelector("svg").getBoundingClientRect().width > 20);
  eq(await a.locator("img").count(), 0, "kaputtes Foto muss weg"); await zeige(g); await page.waitForFunction(() => [...document.querySelectorAll(".al-c img")].some((i) => i.src.includes("giruno") && i.complete && i.naturalWidth === 640)); await shot(page, "09f-fotos");
  await g.click(); await page.waitForSelector(".al-d .al-q"); ok(/^Foto: .+, (CC|gemeinfrei)/.test(await page.textContent(".al-q")), await page.textContent(".al-q"));
  ok((await page.getAttribute(".al-q a", "href")).startsWith("https://commons.wikimedia.org/wiki/File:"), "Link zum Original"); await shot(page, "09f-foto-seite");
  await page.goto(BASE + "#/fahrzeug/502%20015"); await page.waitForSelector(".al-q"); await shot(page, "09f-foto-fahrzeug"); eq(log.errors.filter((e) => !/404/.test(e)), []); await ctx.close();
});
await test("Sammelalbum: eigenes Foto hochladen, warten, entfernen, prüfen und freigeben", async () => {
  const JPG = fs.readFileSync("img/fz/sbb-giruno-rabe-501.webp"), K = "vbz-citaro-standardbus", { ctx, page, log } = await setup(browser, { touch: true }), up = [];
  await page.route(SBX + "/storage/v1/**", (r) => {
    const q = r.request(), p = new URL(q.url()).pathname, m = q.method(); if (m === "OPTIONS") return r.fallback();
    if (p.includes("/sign/") && m === "POST") return jsonX(r, JSON.parse(q.postData()).paths.map((x) => ({ path: x, signedURL: `/object/sign/fahrzeugfotos/${x}?token=t`, error: null })));
    if (m === "GET") return r.fulfill({ status: 200, contentType: "image/webp", body: JPG }); up.push(m + " " + p); return jsonX(r, m === "DELETE" ? [] : { Key: "x", Id: "1" });
  });
  await page.goto(BASE + "#/fahrzeuge"); await page.click("[data-tab='album']"); await page.waitForSelector(".al-c"); const chip = page.locator("[data-show='foto']"); const n = +/\d+/.exec(await chip.textContent())[0]; await chip.click(); eq(await page.locator(".al-c").count(), n); eq(await page.locator(".al-c img").count(), 0);
  await page.goto(BASE + "#/album/" + K); await page.waitForSelector(".al-mit"); ok(/Hilf mit/.test(await page.textContent(".al-mit"))); await shot(page, "09g-hilf-mit");
  const wahl = page.waitForEvent("filechooser"); await page.click("[data-foto]"); await (await wahl).setFiles({ name: "bus.webp", mimeType: "image/webp", buffer: JPG }); await page.waitForSelector(".sheet [data-up]"); await tick(300); await shot(page, "09g-vorschau");
  await page.click("[data-up]"); await page.waitForFunction(() => /Danke für dein Foto/.test(document.querySelector(".al-mit")?.textContent || "")); ok(up[0].startsWith(`POST /storage/v1/object/fahrzeugfotos/${ME}/${K}-`), up[0]);
  eq(Object.keys(JSON.parse(log.posts.find(([k]) => k === "foto-POST")[1])).sort(), ["card", "path"]); eq(await page.locator(".al-d img").count(), 0, "ungeprüft noch nicht gross"); await shot(page, "09g-wartet");
  await page.click("[data-fweg]"); await page.click(".sheet [data-y]"); await page.waitForSelector("[data-foto]"); eq(log.fotos, []); ok(up.some((x) => x.startsWith("DELETE")), "Datei bleibt liegen");
  // prüfen
  log.reviewer = true; log.fotos = [{ id: 90, card: K, user_id: FRIEND, path: `${FRIEND}/${K}-1.jpg`, rider: "Mia", status: "neu" }];
  await page.goto(BASE + "#/fahrzeuge"); await page.reload(); await page.click("[data-tab='album']"); await page.waitForSelector("text=1 Foto wartet auf deine Prüfung"); await page.click("text=1 Foto wartet auf deine Prüfung"); await page.waitForSelector("[data-fok]"); await shot(page, "09g-pruefen");
  await page.click("[data-fok]"); await page.waitForFunction(() => document.querySelector(".al-d .al-q")?.textContent === "Foto: Mia"); eq(await page.locator(".al-mit").count(), 0); eq(await page.locator(".al-d img").count(), 1); await shot(page, "09g-fertig"); eq(log.errors, []); await ctx.close();
});
await test("Sammelalbum: Letzte Chance mit Liste, Einzelseite und Quelle", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); await page.goto(BASE + "#/fahrzeuge"); await page.click("[data-tab='album']"); await page.waitForSelector(".al-last");
  eq(await page.locator(".al-last .li:visible").count(), 3); await shot(page, "83-letzte-chance"); await page.click(".al-last summary"); ok(await page.locator(".al-last .li:visible").count() > 8, "weitere fehlen"); await shot(page, "83-letzte-chance-alle");
  await page.setViewportSize({ width: 360, height: 740 }); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "zu breit");
  const sec = page.locator(".al-last .li", { hasText: "Seconda" }); await zeige(sec); await tick(100); const y = await page.evaluate(() => scrollY); ok(y > 50, "nicht gescrollt"); await sec.click(); await page.waitForSelector(".al-lc"); eq(await page.evaluate(() => scrollY), 0, "neue Seite oben");
  await page.click("[data-back]"); await page.waitForSelector(".al-last"); ok(await page.evaluate(() => scrollY) > 50, "zurück an die alte Stelle"); ok(await page.locator(".al-last details[open]").count(), "Liste bleibt offen"); await page.locator(".al-last .li", { hasText: "Seconda" }).click(); await page.waitForSelector(".al-lc"); const d = await page.textContent(".al-lc"); ok(/S8 Bern–Bätterkinden/.test(d) && /Quelle: rbs\.ch/.test(d), d); await shot(page, "83-letzte-chance-karte");
  await page.goto(BASE + "#/album/sbb-giruno-rabe-501"); await page.waitForSelector(".al-d"); eq(await page.locator(".al-lc").count(), 0); eq(log.errors, []); await ctx.close();
});

await test("Reise: Preise mit Halbtax, GA, Strecken-Abo und ohne Preis", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); log.plans = [];
  const price = (re) => page.waitForFunction((s) => new RegExp(s).test(document.querySelector(".pl-p")?.textContent || ""), re.source, { timeout: 5000 });
  await page.goto(BASE + "#/reise"); await page.fill("#pfrom", "Rapperswil"); await page.fill("#pto", "Bern"); await page.click("[data-plsearch]"); await page.waitForSelector(".pl-c");
  await price(/^CHF \d+\.\d\d$/); const full = +(await page.textContent(".pl-p")).slice(4); await shot(page, "84-preise");
  await page.click(".pl-abo summary"); await page.check("[data-abo='ht']"); await price(new RegExp("^CHF " + (full / 2).toFixed(2))); ok((await page.textContent(".pl-abo summary")).includes("Halbtax · 2. Klasse"), "Abo-Zeile"); eq(await page.inputValue("#pto"), "Rapperswil SG", "Eingabe bleibt");
  await page.click("[data-kl='1']"); await price(new RegExp("^CHF " + (full * 0.85).toFixed(2))); await page.click("[data-kl='2']");
  await shot(page, "84-abos"); await page.setViewportSize({ width: 360, height: 740 }); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "zu breit"); await page.setViewportSize({ width: 390, height: 844 });
  await page.fill("#rafrom", "Rapperswil"); await page.fill("#rato", "Rapperswil"); await page.press("#rato", "Enter"); await page.waitForSelector(".pl-ra"); await price(/^im Abo$/); // gleiche Verbindung: alles gedeckt
  await page.click("[data-radel='0']"); await price(/^CHF/); await page.check("[data-abo='ga']"); await price(/^im Abo$/);
  await page.reload(); await page.waitForSelector(".pl-abo"); ok((await page.textContent(".pl-abo summary")).includes("GA · 2. Klasse"), "bleibt gespeichert");
  eq(await page.evaluate(async () => { const { emit } = await import("./js/store.js"); document.querySelector(".pl-abo summary").click(); emit(); await new Promise((r) => setTimeout(r, 100)); return document.querySelector(".pl-abo").open; }), true, "gerade geöffnet und neu gezeichnet: bleibt offen");
  await page.uncheck("[data-abo='ga']"); log.noFare = true; await page.fill("#pfrom", "Rapperswil"); await page.fill("#pto", "Bern"); await page.click("[data-plsearch]"); await price(/^Preis unbekannt$/);
  eq(log.errors.filter((e) => !/404/.test(e)), []); await ctx.close();
});

await test("Ich: Meine Abos und Wert der Fahrten, Preis auf der Fahrt-Seite", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); log.noFare = false;
  const R = (id, o) => mk({ id, category: "S", train: "S 5", from_station: "Rapperswil", to_station: "Bern", stops: [], traveled_on: today, ...o }); // ohne Koordinaten: nur der Name zählt
  log.trips.splice(0, log.trips.length, R(90, {}), R(91, { from_station: "Wien", to_station: "Linz", stops: [st("Wien", 48.2, 16.4), st("Linz", 48.3, 14.3)] }));
  await page.goto(BASE + "#/ich"); await page.waitForSelector(".ko-cta"); eq(await page.locator(".p-worth, .pl-abo, .p-pass").count(), 0, "bei «Ich» nur eine Zeile"); await shot(page, "85-ich"); await page.click(".ko-cta");
  await page.waitForSelector(".p-worth"); eq((log.fare || []).length, 0, "ohne Abo nichts von selbst holen");
  ok((await page.textContent(".p-worth")).includes("Was hätten deine Fahrten gekostet"));
  // aufgezeichnete Verbindung Rapperswil → Bern hat Umstiege: keine direkte, also kein Preis
  await page.click("[data-worthgo]"); await page.waitForFunction(() => /0 von 2 Fahrten gerechnet · 2 ohne Preis/.test(document.querySelector(".p-worth").textContent));
  await page.evaluate(() => localStorage.setItem("komp-fares", JSON.stringify({ "rapperswil>bern:rail": { f: [50, 25, 88, 44], ids: [1, 2], m: 0, at: Date.now() } })));
  await page.reload(); await page.waitForSelector(".p-chf"); eq(await page.textContent(".p-chf"), "CHF 50"); ok((await page.textContent(".p-worth")).includes("Mit Halbtax: CHF 25"));
  await page.click(".pl-abo summary"); await page.check("[data-abo='ht']"); ok(/Dein Halbtax hat dir gespart/.test(await page.textContent(".p-worth")) && (await page.textContent(".p-chf")) === "CHF 25", "Halbtax");
  await page.check("[data-abo='ga']"); eq(await page.textContent(".p-chf"), "CHF 50"); ok(/Dein GA hat dir gespart/.test(await page.textContent(".p-worth"))); ok(await page.evaluate(() => document.querySelector(".pl-abo").open), "Karte bleibt offen");
  await page.click(".pl-abo summary"); await shot(page, "85-ich-abos"); await page.setViewportSize({ width: 360, height: 740 }); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "zu breit");
  await page.goto(BASE + "#/fahrt/90"); await page.waitForSelector("[data-fare] .li"); const f = (await page.textContent("[data-fare]")).replace(/\s+/g, " "); ok(f.includes("CHF 50.00") && f.includes("im Abo"), f); await shot(page, "85-fahrt-preis");
  await page.goto(BASE + "#/profil/" + FRIEND); await page.waitForSelector(".p-head"); eq(await page.locator(".p-worth, .pl-abo").count(), 0, "bei anderen nicht");
  await ctx.close();
});

await test("Einzelbillett heisst im Ausland ohne Zusatz", async () => {
  const { ctx, page, log } = await setup(browser);
  log.trips.splice(0, log.trips.length, mk({ id: 90, category: "ZUG", train: "1233", from_station: "Haymarket", to_station: "Edinburgh Waverley", stops: [{ n: "Haymarket", c: [55.9458, -3.2184] }, { n: "Edinburgh Waverley", c: [55.9524, -3.1922] }], details: { ticket: "Einzelbillett", class: "2. Klasse" } }));
  await page.goto(BASE + "#/fahrt/90"); await page.waitForSelector("[data-ticket] .val"); eq(await page.textContent("[data-ticket] .val"), "Einzelbillett");
  await page.click("[data-ticket]"); await page.waitForSelector(".sheet [data-tk]"); eq(await page.textContent(".sheet option[value=Einzelbillett]"), "Einzelbillett"); eq(await page.inputValue(".sheet [data-tk]"), "Einzelbillett");
  await ctx.close();
});

await test("Billett auswählen: bei einer Fahrt, für viele auf einmal, im Check-in-Feld «Anderes»", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true });
  const R = (id, on, details = {}) => mk({ id, category: "S", train: "S 5", from_station: "Rapperswil", to_station: "Bern", stops: [], traveled_on: on, dep: on + "T08:00:00Z", arr: on + "T09:00:00Z", details });
  log.trips.splice(0, log.trips.length, { ...R(90, "2026-12-01"), stops: [{ n: "Rapperswil", c: [47.2249, 8.8168] }, { n: "Bern", c: [46.9489, 7.4391] }] }, R(91, "2026-12-02", { fz: { a: 1 } }), R(92, "2026-12-03", { ticket: "Halbtax" }), mk({ id: 93, user_id: FRIEND, rider: "Mia", details: { ticket: "Halbtax" } }));
  await page.goto(BASE + "#/kosten"); await page.evaluate(() => localStorage.setItem("komp-fares", JSON.stringify({ "rapperswil>bern:rail": { f: [50, 25, 88, 44], ids: [1, 2], m: 0, at: Date.now() } })));
  await page.goto(BASE + "#/fahrt/90"); await page.reload(); await page.waitForSelector("[data-ticket]"); ok((await page.textContent(".t-fare")).includes("Nicht angegeben"));
  await page.click("[data-ticket]"); await page.waitForSelector(".sheet [data-tk]"); eq(await page.textContent(".sheet option[value=Einzelbillett]"), "Einzelbillett ohne Halbtax"); ok(!(await page.isVisible(".sheet [name=ticket]")), "Textfeld nur bei Anderes"); eq(await page.locator(".sheet-x svg").count(), 1, "Kreuz als Symbol"); ok(await page.evaluate(() => { const b = document.querySelector(".sheet"); return b.scrollWidth <= b.clientWidth; }), "Fenster zu breit"); await tick(400); await shot(page, "86-billett");
  await page.selectOption(".sheet [data-tk]", "Einzelbillett"); await page.selectOption(".sheet [name=class]", "1. Klasse"); await page.click(".sheet form > .btn"); await page.waitForFunction(() => !document.querySelector(".sheet"));
  eq(log.posts.find((p) => p[0] === "tickets")[1], { p_ids: [90], p_ticket: "Einzelbillett", p_class: "1. Klasse" });
  await page.waitForFunction(() => /Einzelbillett ohne Halbtax/.test(document.querySelector(".t-fare").textContent)); const f = await page.textContent(".t-fare"); ok(f.split("CHF 88.00").length === 3, f); await shot(page, "86-fahrt-billett");
  await page.goto(BASE + "#/kosten"); await page.waitForSelector("[data-manytickets]"); await page.click("[data-manytickets]"); eq(await page.textContent(".sheet option[value=Einzelbillett]"), "Einzelbillett", "ohne bestimmte Fahrt"); eq(await page.textContent("[data-tkgo]"), "Für 1 Fahrt setzen");
  await page.uncheck(".sheet [name=only]"); eq(await page.textContent("[data-tkgo]"), "Für 3 Fahrten setzen"); await page.fill("#tk-from", "2026-12-02"); eq(await page.textContent("[data-tkgo]"), "Für 2 Fahrten setzen"); await shot(page, "86-viele");
  await page.click("[data-tkgo]"); await page.waitForFunction(() => !document.querySelector(".sheet")); const b = log.posts.filter((p) => p[0] === "tickets").at(-1)[1]; eq([b.p_ids.sort(), b.p_ticket, b.p_class], [[91, 92], "GA", null]);
  await page.waitForFunction(() => /GA2 Fahrten/.test(document.querySelector(".p-by")?.textContent || "")); eq(await page.textContent(".p-chf"), "CHF 100"); await shot(page, "86-ich-billette"); await page.setViewportSize({ width: 360, height: 740 }); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "zu breit");
  eq(log.trips.find((t) => t.id === 91).details, { fz: { a: 1 }, ticket: "GA" }, "andere Angaben bleiben");
  await page.goto(BASE + "#/fahrt/91"); await page.click("[data-ticket]"); await page.selectOption(".sheet [data-tk]", "*"); await page.fill(".sheet [name=ticket]", "Interrail"); await page.click(".sheet form > .btn"); await page.waitForFunction(() => /Interrail/.test(document.querySelector(".t-fare")?.textContent || "") && !document.querySelector(".sheet")); ok((await page.textContent(".t-fare")).includes("Preis eintragen"));
  await page.click("[data-ticket]"); await page.selectOption(".sheet [data-tk]", "GA"); await page.selectOption(".sheet [name=class]", "1. Klasse"); await page.click(".sheet form > .btn"); await page.waitForFunction(() => /Klassenwechsel in die 1\. KlasseCHF 19\.00/.test(document.querySelector(".t-fare")?.textContent.replace(/\s+/g, " ").replace(/ CHF/g, "CHF") || "")); await tick(400); await shot(page, "86-klassenwechsel");
  await page.goto(BASE + "#/fahrt/93"); await page.waitForSelector(".t-head"); eq(await page.locator("[data-ticket]").count(), 0, "fremde Fahrt"); eq(log.errors, []); await ctx.close();
});

await test("Interrail: Fahrten im Zeitraum einzeln auswählen, höchstens so viele Tage wie im Pass", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); log.passes = [];
  const R = (id, on, details, to, h = "08") => mk({ id, category: "IC", train: "1", from_station: "Rapperswil", to_station: to, stops: [], traveled_on: on, dep: `${on}T${h}:00:00Z`, arr: `${on}T${h}:50:00Z`, details, price: null });
  const I = { ticket: "Interrail", class: "1. Klasse" };
  log.trips.splice(0, log.trips.length, R(90, "2026-12-01", I, "Paris"), R(91, "2026-12-02", I, "Lyon"), R(92, "2026-12-03", I, "Lille"), R(95, "2026-12-03", I, "Nancy", "12"), R(93, "2026-12-04", {}, "Metz"), R(94, "2026-12-05", { ticket: "GA", class: "2. Klasse" }, "Bern"), R(96, "2026-11-20", { ticket: "GA" }, "Chur"));
  await page.goto(BASE + "#/kosten"); await page.click("[data-passadd]"); await page.fill("#pa-days", "2"); await page.selectOption("#pa-class", "1. Klasse"); await page.fill("#pa-to", "2026-12-31"); await page.click(".sheet form > .btn");
  await page.waitForSelector(".sheet [name=t]"); eq(await page.$$eval(".sheet [name=t]", (L) => L.map((x) => [+x.value, x.checked])), [[90, true], [91, true], [92, true], [95, true], [93, false], [94, false]]);
  const save = ".pk-foot .btn"; ok((await page.textContent("[data-count]")).startsWith("4 Fahrten an 3 von 2 Reisetagen.") && await page.isDisabled(save), "zu viele Tage"); ok(!(await page.isVisible("#pd-other")));
  await page.click("[data-day='2026-12-01']"); await page.uncheck(".sheet [value='91']"); await page.uncheck(".sheet [value='95']"); await page.check(".sheet [value='94']"); eq(await page.textContent("[data-count]"), "2 Fahrten an 2 von 2 Reisetagen."); ok(await page.isVisible("#pd-other"));
  await page.check(".sheet [value='93']"); ok(await page.isDisabled(save)); await page.uncheck(".sheet [value='94']"); await tick(3500); await shot(page, "87-fahrten"); await page.click(save);
  await page.waitForFunction(() => !document.querySelector(".sheet") && /2 von 2 Reisetagen gebraucht · 2 Fahrten/.test(document.querySelector(".p-pass").textContent));
  eq(log.posts.filter((p) => p[0] === "tickets").map((p) => p[1]), [{ p_ids: [90, 91, 95], p_ticket: "Einzelbillett", p_class: null }, { p_ids: [93], p_ticket: "Interrail", p_class: "1. Klasse" }]);
  await page.click("[data-passfit]"); await page.click("[data-day='2026-12-04']"); await page.check(".sheet [value='94']"); await page.selectOption("#pd-other", "GA"); await page.click(save); await page.waitForSelector(".sheet", { state: "detached" });
  eq(log.posts.filter((p) => p[0] === "tickets").slice(2).map((p) => p[1]), [{ p_ids: [93], p_ticket: "GA", p_class: null }, { p_ids: [94], p_ticket: "Interrail", p_class: null }], "GA-Fahrt umgestellt, Klasse bleibt");
  eq(log.errors, []); await ctx.close();
});

await test("Pässe: Tages-Upgrade zählt einmal pro Tag, Interrail mit Reisetagen und Kosten", async () => {
  const { ctx, page, log } = await setup(browser, { touch: true }); log.passes = [];
  const R = (id, on, h, details, to = "Bern") => mk({ id, category: "S", train: "S 5", from_station: "Rapperswil", to_station: to, stops: [], traveled_on: on, dep: `${on}T${h}:00:00Z`, arr: `${on}T${h}:50:00Z`, details });
  const G = { ticket: "GA", class: "1. Klasse" }, I = { ticket: "Interrail", class: "1. Klasse" };
  log.trips.splice(0, log.trips.length, R(90, "2026-12-01", "08", G), R(91, "2026-12-01", "14", G), R(92, "2026-12-03", "08", I, "Paris"), R(93, "2026-12-03", "12", I, "Lyon"), R(94, "2026-12-05", "08", I, "Paris"));
  await page.goto(BASE + "#/kosten"); await page.evaluate(() => localStorage.setItem("komp-fares", JSON.stringify({ "rapperswil>bern:rail": { f: [50, 25, 88, 44], ids: [1, 2], m: 0, at: Date.now() } })));
  await page.goto(BASE + "#/fahrt/90"); await page.reload(); await page.waitForFunction(() => /Klassenwechsel/.test(document.querySelector(".t-fare")?.textContent || ""));
  await page.click("[data-ticket]"); ok(!(await page.isVisible("#tk-up"))); await page.check(".sheet [name=up]"); ok(await page.isVisible("#tk-up")); await page.click(".sheet form > .btn"); ok(await page.isVisible("#tk-up"), "ohne Preis bleibt das Fenster offen");
  await page.fill("#tk-up", "33"); await tick(400); await shot(page, "87-upgrade"); await page.click(".sheet form > .btn"); await page.waitForFunction(() => !document.querySelector(".sheet") && /33\.00 für den Tag/.test(document.querySelector(".t-fare").textContent));
  const b = log.posts.find((p) => p[0] === "pass")[1]; eq([b.kind, b.price, b.starts_on, b.ends_on], ["upgrade", 33, "2026-12-01", "2026-12-01"]); ok(!(await page.textContent(".t-fare")).includes("Klassenwechsel")); await shot(page, "87-fahrt-upgrade");
  await page.goto(BASE + "#/fahrt/91"); await page.waitForFunction(() => /33\.00 für den Tag/.test(document.querySelector(".t-fare")?.textContent || ""));
  await page.goto(BASE + "#/kosten"); await page.waitForSelector(".p-pass"); eq(await page.textContent(".p-chf"), "CHF 143"); ok((await page.textContent(".p-pass")).includes("3 Fahrten mit Interrail ohne Pass"));
  await page.click("[data-passadd]"); eq([await page.inputValue("#pa-name"), await page.inputValue("#pa-days"), await page.inputValue("#pa-from"), await page.inputValue("#pa-to")], ["Interrail", "2", "2026-12-03", "2026-12-05"]);
  await page.fill("#pa-price", "300"); await page.fill("#pa-days", "4"); await page.selectOption("#pa-class", "1. Klasse"); await page.click('[data-months="2"]'); eq(await page.inputValue("#pa-to"), "2027-02-02"); await tick(400); await shot(page, "87-pass"); await page.click(".sheet form > .btn");
  await page.waitForSelector(".sheet [name=t]"); eq(await page.textContent("[data-count]"), "3 Fahrten an 2 von 4 Reisetagen."); await page.click(".pk-foot .btn"); await page.waitForSelector(".sheet", { state: "detached" }); ok(!log.posts.some((p) => p[0] === "tickets" && p[1].p_ticket !== "GA"), "nichts geändert, nichts gesendet");
  await page.waitForFunction(() => /2 von 4 Reisetagen gebraucht · 3 Fahrten/.test(document.querySelector(".p-pass").textContent)); const t = await page.textContent(".p-pass"); ok(t.includes("CHF 150.00") && t.includes("CHF 100.00"), t); await zeige(page.locator(".p-pass")); await tick(400); await shot(page, "87-ich-pass");
  await page.setViewportSize({ width: 360, height: 740 }); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "zu breit");
  await page.goto(BASE + "#/fahrt/92"); await page.waitForFunction(() => /Kosten pro Fahrt.*100\.00.*2 von 4/s.test(document.querySelector(".t-fare")?.textContent || ""));
  await page.goto(BASE + "#/fahrt/90"); await page.waitForSelector("[data-ticket]"); await page.click("[data-ticket]"); await page.uncheck(".sheet [name=up]"); await page.click(".sheet form > .btn"); await page.waitForFunction(() => !document.querySelector(".sheet")); eq(log.passes.map((p) => p.kind), ["pass"]);
  eq(log.errors, []); await ctx.close();
});

await test("Billett im Ausland: beim Einchecken erfassen, danach automatisch vorgeschlagen, ältere Fahrten zuordnen", async () => {
  const { ctx, page, log } = await setup(browser); log.passes = [];
  const toConfirm = async () => {
    await page.goto(BASE + "#/checkin"); await page.reload(); await page.waitForSelector("#q"); await page.fill("#q", "Wien Meidling"); await page.waitForSelector("[data-hit]"); await page.click("[data-hit='0']"); await page.waitForSelector("[data-j]");
    const i = await page.evaluate(() => [...document.querySelectorAll("[data-j]")].findIndex((b) => b.textContent.includes("Flughafen Wien"))); await page.click(`[data-j='${i}']`);
    await page.waitForFunction(() => document.querySelectorAll("[data-x]").length >= 2, null, { timeout: 8000 }); await page.fill("#xq", "Flughafen"); await page.waitForSelector("[data-x]"); await page.click("[data-x]"); await page.waitForSelector("[data-send]");
  };
  await toConfirm(); await page.waitForSelector("[data-tknew]"); ok((await page.textContent("#tkbox")).includes("Billett gekauft?")); await page.click("#more summary"); await page.fill("#d-note", "Fensterplatz");
  await page.click("[data-tknew]"); await page.waitForSelector("#pa-name"); const day = await page.inputValue("#pa-from"); eq([await page.inputValue("#pa-to"), await page.inputValue("#pa-area"), await page.inputValue("#pa-cur")], [day, "abroad", "EUR"]);
  await page.fill("#pa-name", "Baden-Württemberg-Ticket"); await page.fill("#pa-price", "29.5"); await page.selectOption("#pa-class", "2. Klasse"); await tick(400); await shot(page, "88-erfassen"); await page.click(".sheet form > .btn"); await page.waitForFunction(() => !document.querySelector(".sheet"));
  const b = log.posts.find((p) => p[0] === "pass")[1]; eq([b.kind, b.name, b.price, b.currency, b.area, b.days, b.starts_on, b.ends_on], ["pass", "Baden-Württemberg-Ticket", 29.5, "EUR", "abroad", null, day, day]);
  await page.waitForSelector("[data-tkset].on"); eq([await page.textContent("[data-tkset].on"), await page.inputValue("#d-ticket"), await page.inputValue("#d-class"), await page.inputValue("#d-note")], ["Baden-Württemberg-Ticket", "Baden-Württemberg-Ticket", "2. Klasse", "Fensterplatz"]);
  await page.click('[data-tkset=""]'); eq(await page.inputValue("#d-ticket"), ""); eq(await page.textContent("[data-tkset].on"), "Anderes"); await page.selectOption("#d-ticket-s", "Baden-Württemberg-Ticket"); await page.waitForFunction(() => /Baden/.test(document.querySelector("[data-tkset].on").textContent));
  await toConfirm(); await page.waitForSelector("[data-tkset].on"); eq(await page.inputValue("#d-ticket"), "Baden-Württemberg-Ticket", "beim nächsten Mal schon gewählt"); await zeige(page.locator("#tkbox")); await tick(400); await shot(page, "88-checkin");
  await page.setViewportSize({ width: 360, height: 740 }); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "zu breit"); await page.click("[data-send]"); await page.waitForFunction(() => location.hash.startsWith("#/fahrt/") && history.state?.kh === location.hash); await page.waitForSelector(".t-fare"); await page.waitForTimeout(300); // Seite ganz da, sonst lädt «reload» unten noch die alte Adresse
  eq(log.posts.find((q) => q[0] === "trips")[1].details.ticket, "Baden-Württemberg-Ticket");
  // ältere Fahrten ohne Billett: Ausland passt, Schweiz nicht
  const R = (id, a, z, c1, c2, details = {}) => mk({ id, category: "RE", from_station: a, to_station: z, stops: [{ n: a, c: c1 }, { n: z, c: c2 }], traveled_on: day, dep: day + "T08:00:00Z", arr: day + "T09:00:00Z", details, updated_at: new Date(Date.now() + 6e4).toISOString() }); // neuer als der letzte Abgleich, auch wenn die App gerade lädt
  log.trips.splice(0, log.trips.length, R(90, "Singen", "Radolfzell", [47.759, 8.841], [47.737, 8.968]), R(91, "Konstanz", "Singen", [47.658, 9.177], [47.759, 8.841]), R(92, "Bern", "Thun", [46.949, 7.439], [46.755, 7.63]));
  await page.goto(BASE + "#/fahrt/92"); await page.waitForFunction(() => history.state?.kh === "#/fahrt/92"); await page.reload(); await page.waitForSelector(".t-fare"); eq(await page.locator("[data-usepass]").count(), 0, "Schweizer Fahrt");
  await page.goto(BASE + "#/fahrt/90"); await page.waitForSelector("[data-usepass]"); await zeige(page.locator("[data-usepass]")); await shot(page, "88-fahrt"); await page.click("[data-usepass]"); await page.waitForFunction(() => /Kosten pro Fahrt.*EUR 29\.50/s.test(document.querySelector(".t-fare").textContent) && !document.querySelector("[data-usepass]"));
  await page.goto(BASE + "#/kosten"); await page.waitForSelector("[data-passfit]"); eq(await page.textContent("[data-passfit]"), "1 passende Fahrt ohne Billett"); await page.click("[data-passfit]"); ok((await page.textContent(".sheet")).includes("Konstanz → Singen")); ok(await page.isChecked(".sheet [name=t]")); await tick(400); await shot(page, "88-zuordnen"); await page.click(".sheet form > .btn");
  await page.waitForFunction(() => /EUR 14\.75 pro Fahrt/.test(document.querySelector(".p-pass").textContent)); eq(log.trips.map((t) => t.details.ticket || ""), ["Baden-Württemberg-Ticket", "Baden-Württemberg-Ticket", ""]); await zeige(page.locator(".p-pass")); await tick(300); await shot(page, "88-ich");
  eq(log.errors, []); await ctx.close();
});

await test("An- und Abfahrtszeit an jedem Halt: Einchecken, gespeichert, Fahrt-Seite, Live-Seite, Reisen", async () => {
  const { ctx, page, log } = await setup(browser); const min0 = Math.floor(Date.now() / 6e4) * 6e4, at = (m) => new Date(min0 + m * 6e4).toISOString(), hm = (s) => page.evaluate((x) => new Date(x).toLocaleTimeString("de-CH", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit" }), s);
  const p = (n, a, d, c) => ({ station: { name: n, coordinate: { type: "WGS84", x: c[0], y: c[1] } }, arrival: a, departure: d, delay: 0, platform: "1" });
  const T = [at(5), at(15), at(18), at(30), at(31), at(45)];
  log.ojp = { stationboard: [{ name: "IC 3", category: "IC", number: "3", operator: "11", to: "Chur", stop: { departure: T[0], platform: "8", delay: 0, prognosis: {} }, passList: [p("Rapperswil SG", null, T[0], [47.225, 8.817]), p("Ziegelbrücke", T[1], T[2], [47.137, 9.06]), p("Sargans", T[3], T[4], [47.045, 9.446]), p("Chur", T[5], null, [46.853, 9.529])] }] };
  await page.goto(BASE + "#/checkin/Rapperswil"); await page.waitForSelector("[data-j]"); await page.click("[data-j='0']"); await page.waitForSelector("[data-x]");
  const rows = await page.locator("[data-x]").allTextContents(), z = await Promise.all(T.map(hm)); ok(rows[0].includes(`${z[1]}ab ${z[2]}`), rows.join("|")); ok(rows[1].includes(z[3])); ok(rows[2].includes(z[5]) && !rows[2].includes("ab"), rows[2]); await shot(page, "89-ausstieg");
  await page.setViewportSize({ width: 360, height: 740 }); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "zu breit");
  await page.click("[data-x]:last-of-type"); await page.waitForSelector("[data-send]"); await page.click("[data-send]"); await page.waitForSelector(".lv-stops, .tl"); // Seite nach dem Einchecken fertig, sonst lädt das Neuladen unten noch sie
  const row = log.posts.find((q) => q[0] === "trips")[1]; eq(row.stops.map((s) => [s.t, s.ab || null]), [[T[0], null], [T[1], T[2]], [T[3], T[4]], [T[5], null]]);
  log.trips.splice(0, log.trips.length, mk({ id: 95, category: "IC", train: "3", from_station: "Rapperswil SG", to_station: "Chur", dep: at(-12), arr: at(28), traveled_on: at(0).slice(0, 10), stops: [{ n: "Rapperswil SG", c: [47.225, 8.817], t: at(-12) }, { n: "Ziegelbrücke", c: [47.137, 9.06], t: at(-2), ab: at(3) }, { n: "Sargans", c: [47.045, 9.446], t: at(13), ab: at(14) }, { n: "Chur", c: [46.853, 9.529], t: at(28) }] }));
  await page.goto(BASE + "#/fahrt/95"); await page.waitForFunction(() => history.state?.kh === "#/fahrt/95"); await page.reload(); await page.waitForSelector(".tl .anab"); const tl = await page.locator(".tl .s").allTextContents(); ok(tl[0].endsWith(`ab${await hm(at(-12))}`) && tl[1].endsWith(`an${await hm(at(-2))}ab${await hm(at(3))}`) && tl[3].endsWith(`an${await hm(at(28))}`), tl.join("|")); await page.evaluate(() => document.querySelector(".tl").scrollIntoView({ block: "center" })); await shot(page, "89-fahrt");
  await page.goto(BASE + "#/live/95"); await page.waitForSelector(".lv-stops .anab"); if (await page.$("[data-past][aria-expanded=false]")) await page.click("[data-past]"); const lv = await page.locator(".lv-s").allTextContents(); ok(lv.some((x) => /an\d\d:\d\dab\d\d:\d\d/.test(x) && x.includes("Sargans")), lv.join("|")); ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "Live zu breit"); await page.evaluate(() => document.querySelector(".lv-stops").scrollIntoView({ block: "center" })); await shot(page, "89-live");
  log.connMid = true; await page.goto(BASE + "#/reise"); await page.fill("#pfrom", "Rapperswil"); await page.fill("#pto", "Bern"); await page.click("[data-plsearch]"); await page.waitForSelector("[data-plc]"); if (!(await page.$(".pl-legs"))) await page.click("[data-plc='0']"); await page.waitForSelector(".pl-mid"); await page.click(".pl-mid summary"); ok(/an\d\d:\d\dab\d\d:\d\d/.test(await page.textContent(".pl-mid")), await page.textContent(".pl-mid")); await page.evaluate(() => document.querySelector(".pl-mid").scrollIntoView({ block: "center" })); await shot(page, "89-reise");
  eq(log.errors, []); await ctx.close();
});

await browser.close(); server.close();
console.log(`\n${passed} bestanden, ${failed} fehlgeschlagen`);
process.exit(failed ? 1 : 0);
