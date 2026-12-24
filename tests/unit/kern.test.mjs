// Native App (android/beta): Die kleine Umgebung für QuickJS muss Zeiten, Zahlen und Adressen gleich schreiben wie der Browser.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const zone = (tz, ms) => { try {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(ms).map((x) => [x.type, x.value]));
  const ab = new Intl.DateTimeFormat("de-CH", { timeZone: tz, timeZoneName: "short" }).formatToParts(ms).find((x) => x.type === "timeZoneName").value;
  return `${(Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000) / 6e4}|${ab}`; } catch { return null; } };
const L = new Map();
const host = { log() {}, timer() {}, clear() {}, zone, random: (n) => "ab".repeat(n), lget: (k) => L.get(k) ?? null, lset: (k, v) => L.set(k, v), ldel: (k) => L.delete(k), lkeys: () => JSON.stringify([...L.keys()]) };
const ctx = vm.createContext({ __host: host });
// wie QuickJS: ohne Intl und Browser-Klassen
vm.runInContext("delete globalThis.Intl;" + fs.readFileSync("android/beta/kern/umgebung.js", "utf8"), ctx);
const run = (c) => vm.runInContext(c, ctx);

const DATES = ["2026-01-05T06:07:08Z", "2026-03-29T00:59:59Z", "2026-03-29T01:00:00Z", "2026-07-31T22:30:00Z", "2026-10-25T00:30:00Z", "2026-12-24T23:05:00Z", "2027-09-09T12:00:00Z"], TZ = ["Europe/Zurich", "Europe/London", "America/New_York", "UTC"];
const FORMS = [
  ["toLocaleTimeString", "de-CH", { hour: "2-digit", minute: "2-digit" }], ["toLocaleString", "sv", {}], ["toLocaleDateString", "sv", {}], ["toLocaleDateString", "sv-SE", {}],
  ["toLocaleDateString", "de-CH", { day: "numeric", month: "short", year: "numeric" }], ["toLocaleDateString", "de-CH", { weekday: "short", day: "numeric", month: "short" }],
  ["toLocaleDateString", "de-CH", { day: "numeric", month: "long", year: "numeric" }], ["toLocaleDateString", "de-CH", {}], ["toLocaleString", "de-CH", { hour: "2-digit", hour12: false }], ["toLocaleString", "en-GB", { hour: "2-digit", hourCycle: "h23" }],
];
test("Umgebung der nativen App: Datum und Zeit wie im Browser", () => {
  for (const d of DATES) for (const timeZone of TZ) for (const [f, l, o] of FORMS) { const a = { ...o, timeZone }; assert.equal(run(`new Date("${d}").${f}("${l}", ${JSON.stringify(a)})`), new Date(d)[f](l, a), `${d} ${f} ${l} ${JSON.stringify(a)}`); }
  assert.throws(() => run(`new Intl.DateTimeFormat("en", { timeZone: "Mond/Krater" })`));
  const o = `{ timeZone: "Europe/Zurich", weekday: "short", hour: "2-digit", hourCycle: "h23" }`, P = (x) => Object.fromEntries(x.filter((y) => y.type !== "literal").map((y) => [y.type, y.value]));
  for (const d of DATES) assert.deepEqual(P(JSON.parse(run(`JSON.stringify(new Intl.DateTimeFormat("en-GB", ${o}).formatToParts(${Date.parse(d)}))`))), P(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Zurich", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(Date.parse(d))));
});
test("Umgebung der nativen App: Zahlen, Adressen, Base64", () => {
  for (const n of [0, 5, 999, 1000, 12345.678, 0.05, 1.005, -3.5, 1e7]) for (const o of [{}, { maximumFractionDigits: 0 }, { maximumFractionDigits: 1 }, { minimumFractionDigits: 1, maximumFractionDigits: 1 }, { minimumFractionDigits: 2, maximumFractionDigits: 2 }]) assert.equal(run(`(${n}).toLocaleString("de-CH", ${JSON.stringify(o)})`), n.toLocaleString("de-CH", o), `${n} ${JSON.stringify(o)}`);
  const u = "https://a.supabase.co/rest/v1/trips?select=*&x=a%20b+c"; const f = `(() => { const u = new URL("${u}"); u.searchParams.append("order", "id.desc,n.asc"); u.searchParams.set("q", "Zürich HB & (x)"); return u.toString(); })()`;
  assert.equal(run(f), eval(f)); assert.equal(run(`new URL("rest/v1/", "https://a.co/x/y").href`), "https://a.co/x/rest/v1/"); assert.equal(run(`String(new URLSearchParams({ a: "ö ä", b: 1 }))`), String(new URLSearchParams({ a: "ö ä", b: 1 })));
  for (const s of ["", "a", "ab", "abc", "äÿ"]) { assert.equal(run(`btoa(${JSON.stringify(s)})`), btoa(s)); assert.equal(run(`atob("${btoa(s)}")`), s); }
  assert.equal(run(`["Zürich", "Aarau", "Zug", "Äsch"].sort((a, b) => a.localeCompare(b)).join()`), ["Zürich", "Aarau", "Zug", "Äsch"].sort((a, b) => a.localeCompare(b, "de")).join());
});
test("Umgebung der nativen App: Bewegungssensor läuft nur, solange jemand zuhört", () => {
  const on = []; host.motion = (x) => on.push(x);
  run(`var S = [], hear = (e) => S.push([e.accelerationIncludingGravity.z, e.timeStamp]); __motion("[[0,0,1,1]]"); window.addEventListener("devicemotion", hear); __motion("[[0,0,9.8,10.5],[0,1,9.7,27]]"); window.removeEventListener("devicemotion", hear); window.removeEventListener("devicemotion", hear); __motion("[[0,0,1,1]]")`);
  assert.deepEqual(on, [true, false]); assert.equal(run("JSON.stringify(S)"), "[[9.8,10.5],[9.7,27]]"); assert.ok(run(`"DeviceMotionEvent" in window`));
});
test("Umgebung der nativen App: dauerhafte Verbindung öffnen, senden, empfangen, abbrechen", () => {
  const log = []; Object.assign(host, { ws: (id, u) => log.push("auf " + u), wssend: (id, t) => log.push("send " + t), wsclose: () => log.push("zu") });
  run(`var E = [], w = new WebSocket("wss://a.co/x"); for (const k of ["open", "message", "error", "close"]) w["on" + k] = (e) => E.push(k + (e.data || "")); w.send("zu früh"); __ws(w._id, "open", ""); w.send("hallo"); __ws(w._id, "text", "ja"); w.close(); __ws(w._id, "text", "zu spät")`);
  assert.deepEqual(log, ["auf wss://a.co/x", "send hallo", "zu"]); assert.equal(run("E.join()"), "open,messageja,close");
  run(`E = []; w = new WebSocket("wss://a.co/x"); w.onerror = () => E.push("error"); w.onclose = (e) => E.push(e.code); __ws(w._id, "error", "weg")`); assert.equal(run("E.join()"), "error,1006"); assert.equal(run("w.readyState"), 3);
});
test("Umgebung der nativen App: Standort-Erlaubnis und Bildschirm anlassen", async () => {
  const out = []; host.emit = (t, d) => out.push(t + d);
  await run(`(async () => { var p = await navigator.permissions.query({ name: "geolocation" }); P = [p.state]; p.onchange = () => P.push(p.state); __place(true); __place(true); const l = await navigator.wakeLock.request("screen"); await l.release(); })()`);
  assert.equal(run("P.join()"), "prompt,granted"); assert.deepEqual(out, ["awake1", "awake0"]);
});
