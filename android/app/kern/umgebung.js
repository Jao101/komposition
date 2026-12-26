// Kleine Umgebung für QuickJS (kein Browser): Netz, Zeit, Speicher und Zeitzonen kommen aus der App (Kern.kt, Funktionen __host_*).
(() => {
  const g = globalThis, H = g.__host;
  g.self = g.window = g; g.global = g;
  const say = (l) => (...a) => H.log(l + " " + a.map((x) => (x instanceof Error ? `${x.message}\n${x.stack || ""}` : typeof x === "string" ? x : JSON.stringify(x))).join(" "));
  g.console = { log: say("D"), info: say("I"), debug() {}, warn: say("W"), error: say("E"), trace() {} };

  // ---- Zeitgeber ----
  const T = new Map(), still = new Map(); let tid = 0;
  g.setTimeout = (f, ms = 0, ...a) => { const id = ++tid; T.set(id, () => { T.delete(id); f(...a); }); H.timer(id, Math.max(0, +ms || 0)); return id; };
  // Kurze Takte (unter einer Minute) zeichnen oder prüfen nur für den Bildschirm: Ist die App weg, ruhen sie und laufen beim Öffnen weiter. Das spart Akku.
  g.setInterval = (f, ms = 0, ...a) => { const id = ++tid, every = Math.max(10, +ms || 0), next = () => { if (every < 6e4 && g.document?.hidden) still.set(id, every); else H.timer(id, every); }; T.set(id, () => { next(); f(...a); }); next(); return id; };
  g.clearTimeout = g.clearInterval = (id) => { if (T.delete(id)) H.clear(id); };
  g.__fire = (id) => { const f = T.get(id); if (f) try { f(); } catch (e) { console.error(e); } };
  g.requestAnimationFrame = (f) => setTimeout(() => f(Date.now()), 16); g.cancelAnimationFrame = clearTimeout;
  g.queueMicrotask ||= (f) => Promise.resolve().then(f);
  g.performance ||= { now: (() => { const t0 = Date.now(); return () => Date.now() - t0; })() };
  g.structuredClone ||= (x) => JSON.parse(JSON.stringify(x));

  // ---- Ereignisse und Abbruch ----
  g.Event ||= class { constructor(t, o = {}) { this.type = t; Object.assign(this, o); } preventDefault() {} stopPropagation() {} };
  g.CustomEvent ||= class extends g.Event { constructor(t, o = {}) { super(t); this.detail = o.detail; } };
  g.EventTarget ||= class {
    #l = {};
    addEventListener(t, f, o) { (this.#l[t] ||= []).push({ f, once: !!o?.once }); }
    removeEventListener(t, f) { this.#l[t] = (this.#l[t] || []).filter((x) => x.f !== f); }
    dispatchEvent(e) { for (const x of [...(this.#l[e.type] || [])]) { if (x.once) this.removeEventListener(e.type, x.f); try { typeof x.f === "function" ? x.f.call(this, e) : x.f.handleEvent(e); } catch (er) { console.error(er); } } this["on" + e.type]?.(e); return true; }
  };
  g.DOMException ||= class extends Error { constructor(m, n = "Error") { super(m); this.name = n; } };
  g.AbortSignal = class extends EventTarget {
    aborted = false; reason = undefined;
    _do(r) { if (this.aborted) return; this.aborted = true; this.reason = r ?? new DOMException("The operation was aborted.", "AbortError"); this.dispatchEvent(new Event("abort")); }
    throwIfAborted() { if (this.aborted) throw this.reason; }
    static timeout(ms) { const s = new AbortSignal(); s._t = setTimeout(() => s._do(new DOMException("The operation timed out.", "TimeoutError")), ms); return s; }
    static abort(r) { const s = new AbortSignal(); s._do(r); return s; }
    static any(L) { const s = new AbortSignal(); for (const x of L) x.aborted ? s._do(x.reason) : x.addEventListener("abort", () => s._do(x.reason)); return s; }
  };
  g.AbortController = class { signal = new AbortSignal(); abort(r) { this.signal._do(r); } };
  const win = new EventTarget(), doc = new EventTarget();
  for (const k of ["addEventListener", "removeEventListener", "dispatchEvent"]) g[k] = win[k].bind(win);
  doc.hidden = false; doc.visibilityState = "visible"; doc.querySelector = () => null; doc.querySelectorAll = () => []; doc.getElementById = () => null; doc.getElementsByTagName = () => []; doc.currentScript = { tagName: "SCRIPT", src: "https://jao101.github.io/komposition/vendor/supabase.js" }; g.document = doc;
  g.location = { href: "https://jao101.github.io/komposition/", origin: "https://jao101.github.io", pathname: "/komposition/", hostname: "jao101.github.io", protocol: "https:", host: "jao101.github.io", search: "", hash: "", assign: (u) => H.emit("login", String(u)) }; // assign: nur für die Anmeldung bei Träwelling
  g.history = { state: null, replaceState() {}, pushState() {}, back() {}, go() {} };
  // Standort: Die App fragt das Recht ab und meldet jede Position mit __geo(id, …)
  const geo = new Map(); let gn = 0;
  const locate = (ok, err, o, watch) => { const id = ++gn; geo.set(id, { ok, err, watch }); H.geo(id, watch, Math.round(o?.timeout ?? 0), Math.round(o?.maximumAge ?? 0)); return id; };
  const geoStop = (id) => { if (geo.delete(id)) H.geostop(id); };
  g.__geo = (id, r) => { const x = geo.get(id); if (!x) return; if (!x.watch) geo.delete(id); r = JSON.parse(r); try { if (r.code) x.err?.(r); else x.ok(r); } catch (e) { console.error(e); } };
  g.navigator = { onLine: true, userAgent: "Komposition", language: "de-CH", vibrate: (p) => { H.emit("vibrate", JSON.stringify([].concat(p))); return true; },
    geolocation: { getCurrentPosition: (ok, err, o) => { locate(ok, err, o, false); }, watchPosition: (ok, err, o) => locate(ok, err, o, true), clearWatch: geoStop },
    permissions: { query: async () => place }, wakeLock: { request: async () => { H.emit("awake", "1"); return { addEventListener() {}, release: async () => H.emit("awake", "0") }; } } };
  const place = { state: "prompt", onchange: null }; // Standort erlaubt? Meldet die App beim Start und nach jeder Antwort
  g.__place = (on) => { const s = on ? "granted" : "prompt"; if (place.state !== s) { place.state = s; place.onchange?.(); } };
  g.__online = (on) => { if (navigator.onLine === on) return; navigator.onLine = on; dispatchEvent(new Event(on ? "online" : "offline")); };
  g.__hidden = (h) => { if (doc.hidden === h) return; doc.hidden = h; doc.visibilityState = h ? "hidden" : "visible"; if (!h) { for (const [id, ms] of still) if (T.has(id)) H.timer(id, ms); still.clear(); } doc.dispatchEvent(new Event("visibilitychange")); };

  // ---- Speicher (Text) ----
  const store = {
    getItem: (k) => H.lget(String(k)) ?? null, setItem: (k, v) => { H.lset(String(k), String(v)); }, removeItem: (k) => { H.ldel(String(k)); },
    key: (i) => JSON.parse(H.lkeys())[i] ?? null, get length() { return JSON.parse(H.lkeys()).length; },
  };
  g.localStorage = new Proxy(store, { ownKeys: () => JSON.parse(H.lkeys()), getOwnPropertyDescriptor: (_, k) => ({ enumerable: true, configurable: true, value: H.lget(String(k)) }) });
  const sess = new Map(); g.sessionStorage = { getItem: (k) => sess.get(k) ?? null, setItem: (k, v) => { sess.set(k, String(v)); }, removeItem: (k) => { sess.delete(k); }, clear: () => sess.clear() };

  // ---- Text, Base64, Zufall ----
  const A = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  g.btoa = (s) => { s = String(s); let o = ""; for (let i = 0; i < s.length; i += 3) { const a = s.charCodeAt(i), b = s.charCodeAt(i + 1), c = s.charCodeAt(i + 2), n = (a << 16) | ((b || 0) << 8) | (c || 0); if (a > 255 || b > 255 || c > 255) throw new DOMException("btoa", "InvalidCharacterError"); o += A[n >> 18] + A[(n >> 12) & 63] + (i + 1 < s.length ? A[(n >> 6) & 63] : "=") + (i + 2 < s.length ? A[n & 63] : "="); } return o; };
  g.atob = (s) => { s = String(s).replace(/[\s=]/g, ""); let o = "", n = 0, k = 0; for (const c of s) { const v = A.indexOf(c); if (v < 0) throw new DOMException("atob", "InvalidCharacterError"); n = (n << 6) | v; k += 6; if (k >= 8) { k -= 8; o += String.fromCharCode((n >> k) & 255); } } return o; };
  g.TextEncoder ||= class { encode(s) { const e = unescape(encodeURIComponent(String(s))), u = new Uint8Array(e.length); for (let i = 0; i < e.length; i++) u[i] = e.charCodeAt(i); return u; } };
  g.TextDecoder ||= class { decode(u) { let s = ""; for (const b of new Uint8Array(u?.buffer || u || [])) s += String.fromCharCode(b); return decodeURIComponent(escape(s)); } };
  const hex = (n) => H.random(n);
  g.crypto = {
    getRandomValues: (u) => { const h = hex(u.byteLength), b = new Uint8Array(u.buffer, u.byteOffset, u.byteLength); for (let i = 0; i < b.length; i++) b[i] = parseInt(h.substr(i * 2, 2), 16); return u; },
    randomUUID: () => { const h = hex(16); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${"89ab"[parseInt(h[16], 16) & 3]}${h.slice(17, 20)}-${h.slice(20)}`; },
    subtle: { digest: async (_, d) => { const h = H.sha256([...new Uint8Array(d.buffer || d)].map((x) => x.toString(16).padStart(2, "0")).join("")); return Uint8Array.from(h.match(/../g), (x) => parseInt(x, 16)).buffer; } },
  };

  // ---- Adressen ----
  const dec = (s) => { try { return decodeURIComponent(s.replace(/\+/g, " ")); } catch { return s; } }, enc = (s) => encodeURIComponent(s).replace(/%20/g, "+").replace(/[!'()~]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  g.URLSearchParams = class {
    #l = []; #up = null;
    constructor(x = "") {
      if (typeof x === "string") { for (const p of x.replace(/^\?/, "").split("&")) if (p) { const i = p.indexOf("="); this.#l.push(i < 0 ? [dec(p), ""] : [dec(p.slice(0, i)), dec(p.slice(i + 1))]); } }
      else if (x && typeof x[Symbol.iterator] === "function") for (const [k, v] of x) this.#l.push([String(k), String(v)]);
      else for (const k of Object.keys(x || {})) this.#l.push([k, String(x[k])]);
    }
    _on(f) { this.#up = f; return this; } #ch() { this.#up?.(this.toString()); }
    append(k, v) { this.#l.push([String(k), String(v)]); this.#ch(); }
    set(k, v) { const i = this.#l.findIndex((x) => x[0] === k); if (i < 0) this.#l.push([String(k), String(v)]); else { this.#l[i][1] = String(v); this.#l = this.#l.filter((x, j) => x[0] !== k || j === i); } this.#ch(); }
    get(k) { return this.#l.find((x) => x[0] === k)?.[1] ?? null; } getAll(k) { return this.#l.filter((x) => x[0] === k).map((x) => x[1]); } has(k) { return this.#l.some((x) => x[0] === k); }
    delete(k) { this.#l = this.#l.filter((x) => x[0] !== k); this.#ch(); } forEach(f) { this.#l.forEach(([k, v]) => f(v, k, this)); }
    keys() { return this.#l.map((x) => x[0])[Symbol.iterator](); } values() { return this.#l.map((x) => x[1])[Symbol.iterator](); } entries() { return this.#l.map((x) => [...x])[Symbol.iterator](); } [Symbol.iterator]() { return this.entries(); }
    get size() { return this.#l.length; } toString() { return this.#l.map(([k, v]) => `${enc(k)}=${enc(v)}`).join("&"); }
  };
  g.URL = class U {
    constructor(u, base) {
      u = String(u instanceof U ? u.href : u); let m = /^([a-z][a-z0-9+.-]*:)\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(u);
      if (!m && base != null) { const b = new U(base); m = /^([a-z][a-z0-9+.-]*:)\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i.exec(u.startsWith("//") ? b.protocol + u : u.startsWith("/") ? b.origin + u : u.startsWith("?") ? b.origin + b.pathname + u : b.origin + b.pathname.replace(/[^/]*$/, "") + u); }
      if (!m) throw new TypeError("Invalid URL: " + u);
      this.protocol = m[1].toLowerCase(); const at = m[2].lastIndexOf("@"); this.host = m[2].slice(at + 1).toLowerCase(); [this.username, this.password = ""] = at < 0 ? ["", ""] : m[2].slice(0, at).split(":");
      const out = []; for (const p of (m[3] || "/").split("/").slice(1)) p === ".." ? out.pop() : p !== "." && out.push(p); this.pathname = "/" + out.join("/"); this._s = m[4] && m[4] !== "?" ? m[4] : ""; this.hash = m[5] && m[5] !== "#" ? m[5] : "";
    }
    get hostname() { return this.host.replace(/:\d+$/, ""); } get port() { return /:(\d+)$/.exec(this.host)?.[1] || ""; } get origin() { return this.protocol + "//" + this.host; }
    get search() { return this._s; } set search(v) { v = String(v); this._s = !v || v === "?" ? "" : v[0] === "?" ? v : "?" + v; this._p = null; }
    get searchParams() { return (this._p ||= new URLSearchParams(this._s)._on((s) => { this._s = s ? "?" + s : ""; })); }
    get href() { return this.origin + this.pathname + this._s + this.hash; } toString() { return this.href; } toJSON() { return this.href; }
  };

  // ---- Netz ----
  g.Headers = class {
    #m = new Map();
    constructor(x) { if (x instanceof Headers || Array.isArray(x) || x instanceof Map) for (const [k, v] of x) this.append(k, v); else for (const k of Object.keys(x || {})) this.append(k, x[k]); }
    append(k, v) { k = String(k).toLowerCase(); this.#m.set(k, this.#m.has(k) ? this.#m.get(k) + ", " + v : String(v)); } set(k, v) { this.#m.set(String(k).toLowerCase(), String(v)); }
    get(k) { return this.#m.get(String(k).toLowerCase()) ?? null; } has(k) { return this.#m.has(String(k).toLowerCase()); } delete(k) { this.#m.delete(String(k).toLowerCase()); }
    forEach(f) { this.#m.forEach((v, k) => f(v, k, this)); } keys() { return this.#m.keys(); } values() { return this.#m.values(); } entries() { return this.#m.entries(); } [Symbol.iterator]() { return this.#m.entries(); }
  };
  g.Response = class {
    constructor(b, o = {}) { this._b = b ?? ""; this.status = o.status ?? 200; this.statusText = o.statusText || ""; this.headers = new Headers(o.headers); this.ok = this.status >= 200 && this.status < 300; this.url = o.url || ""; this.body = null; this.bodyUsed = false; }
    async text() { return this._b; } async json() { return JSON.parse(this._b); } async arrayBuffer() { return new TextEncoder().encode(this._b).buffer; } clone() { return new Response(this._b, this); }
  };
  g.Request = class { constructor(u, o = {}) { this.url = String(u?.url || u); Object.assign(this, o); this.headers = new Headers(o.headers); } };
  g.FormData = class { }; g.Blob = class { constructor(p = [], o = {}) { this.parts = p; this.type = o.type || ""; } };
  const F = new Map(); let fid = 0;
  g.fetch = (u, o = {}) => new Promise((ok, no) => {
    const s = o.signal; if (s?.aborted) return no(s.reason);
    const id = ++fid, end = () => F.delete(id); F.set(id, (r) => { end(); if (s?._t) clearTimeout(s._t); r.error ? no(new TypeError("Failed to fetch: " + r.error)) : ok(new Response(r.body, r)); });
    s?.addEventListener("abort", () => { if (F.has(id)) { end(); H.abort(id); no(s.reason); } });
    H.fetch(id, String(u?.url || u), JSON.stringify({ method: o.method || "GET", headers: Object.fromEntries(new Headers(o.headers)), body: o.body == null ? null : o.body.b64 ? "" : String(o.body), b64: o.body?.b64 }));
  });
  g.__done = (id) => { const r = { ...JSON.parse(H.meta(id)), body: H.body(id) }; F.get(id)?.(r); };
  // Echtzeit-Verbindung (Standorte der anderen)
  const W = new Map(); let wid = 0;
  g.WebSocket = class {
    static CONNECTING = 0; static OPEN = 1; static CLOSING = 2; static CLOSED = 3; readyState = 0; binaryType = "blob"; onopen = null; onmessage = null; onerror = null; onclose = null;
    constructor(u) { this.url = String(u); this._id = ++wid; W.set(this._id, this); H.ws(this._id, this.url); }
    send(t) { if (this.readyState === 1) H.wssend(this._id, String(t)); }
    close(c, r) { if (this.readyState > 1) return; this.readyState = 2; H.wsclose(this._id); this._end(c || 1000, r || ""); }
    _end(code, reason) { if (this.readyState === 3) return; this.readyState = 3; W.delete(this._id); this.onclose?.({ type: "close", code, reason, wasClean: code === 1000 }); }
  };
  g.__ws = (id, k, d) => { const w = W.get(id); if (!w) return; try { if (k === "open") { w.readyState = 1; w.onopen?.({ type: "open" }); } else if (k === "text") w.onmessage?.({ type: "message", data: d }); else { if (k === "error") w.onerror?.({ type: "error", message: d }); w._end(k === "error" ? 1006 : 1000, d); } } catch (e) { console.error(e); } };
  // Bewegungssensor (Laufruhe): läuft nur, solange jemand zuhört; Werte kommen gesammelt [[x, y, z, ms], …]
  g.DeviceMotionEvent = class extends g.Event {};
  const add = g.addEventListener, rem = g.removeEventListener, ears = new Set();
  g.addEventListener = (t, f, o) => { add(t, f, o); if (t === "devicemotion") { ears.add(f); if (ears.size === 1) H.motion(true); } };
  g.removeEventListener = (t, f) => { rem(t, f); if (t === "devicemotion" && ears.delete(f) && !ears.size) H.motion(false); };
  g.__motion = (L) => { for (const [x, y, z, timeStamp] of JSON.parse(L)) dispatchEvent(new DeviceMotionEvent("devicemotion", { accelerationIncludingGravity: { x, y, z }, timeStamp })); };

  // ---- Datum und Zahlen (QuickJS kennt kein Intl): nur die Formen, die js/ braucht. tests: kern.test.mjs vergleicht mit dem echten Intl ----
  const off = new Map(), z = (ms, tz) => { const k = tz + Math.floor(ms / 9e5); let r = off.get(k); if (!r) { r = H.zone(tz, ms); if (!r) throw new RangeError("Invalid time zone: " + tz); off.set(k, (r = r.split("|"))); if (off.size > 4000) off.clear(); } return { min: +r[0], ab: r[1] }; };
  const DOW = ["So.", "Mo.", "Di.", "Mi.", "Do.", "Fr.", "Sa."], DOWE = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"], MON = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sept.", "Okt.", "Nov.", "Dez."], MONL = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  const p2 = (n) => String(n).padStart(2, "0"), NUMS = ["year", "month", "day", "hour", "minute", "second"];
  function parts(ms, loc, o) {
    if (!Number.isFinite(ms)) throw new RangeError("Invalid time value");
    const t = z(ms, o.timeZone || "Europe/Zurich"), d = new Date(ms + t.min * 6e4), v = { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds(), dow: d.getUTCDay() };
    const f = (k) => { if (k === "month" && o.month === "short") return MON[v.month - 1]; if (k === "month" && o.month === "long") return MONL[v.month - 1]; return o[k] === "2-digit" ? p2(v[k] % 100) : String(v[k]); };
    const L = [], add = (type, value) => L.push({ type, value }), lit = (s) => L.length && add("literal", s);
    if (loc.startsWith("sv")) { if (o.year) add("year", f("year")); if (o.month) { lit("-"); add("month", p2(v.month)); } if (o.day) { lit("-"); add("day", p2(v.day)); } if (o.hour) { lit(" "); add("hour", p2(v.hour)); add("literal", ":"); add("minute", p2(v.minute)); if (o.second) { add("literal", ":"); add("second", p2(v.second)); } } return L; }
    if (o.weekday) add("weekday", (loc.startsWith("de") ? DOW : DOWE)[v.dow]);
    if (loc.startsWith("de")) { const w = o.month === "short" || o.month === "long"; if (o.day) { lit(", "); add("day", f("day")); } if (o.month) { lit(w ? ". " : "."); add("month", f("month")); } if (o.year) { lit(w ? " " : "."); add("year", f("year")); } }
    else for (const k of ["month", "day", "year"]) if (o[k]) { lit("/"); add(k, f(k)); }
    if (o.hour) { lit(", "); add("hour", o.hour === "2-digit" || o.minute ? p2(v.hour) : f("hour")); } if (o.minute) { if (o.hour) add("literal", ":"); add("minute", p2(v.minute)); } if (o.second) { add("literal", ":"); add("second", p2(v.second)); }
    if (o.timeZoneName) { lit(" "); add("timeZoneName", t.ab); }
    return L;
  }
  const lang = (l) => String(Array.isArray(l) ? l[0] : l || "de-CH"), D3 = { year: "numeric", month: "numeric", day: "numeric" }, T3 = { hour: "2-digit", minute: "2-digit", second: "2-digit" };
  const any = (o, K) => K.some((k) => o?.[k]);
  const text = (d, l, o) => { l = lang(l); const s = parts(+d, l, o).map((x) => x.value).join(""); return l.startsWith("de") && o.hour && !o.minute && !any(o, ["day", "month", "year"]) ? s + " Uhr" : s; };
  const fmt = (n, o = {}) => { n = +n || 0; const hi = o.maximumFractionDigits ?? Math.max(3, o.minimumFractionDigits ?? 0), lo = o.minimumFractionDigits ?? 0; let s = Math.abs(+(Math.round(+(Math.abs(n) + "e" + hi)) + "e-" + hi)).toFixed(hi); if (s.includes(".")) { let [a, b] = s.split("."); while (b.length > lo && b.endsWith("0")) b = b.slice(0, -1); s = b ? a + "." + b : a; } const [a, b] = s.split("."); return (n < 0 && +s ? "-" : "") + a.replace(/\B(?=(\d{3})+$)/g, "'") + (b ? "." + b : ""); };
  g.Intl = {
    DateTimeFormat: class { constructor(l, o = {}) { this.l = lang(l); this.o = any(o, [...NUMS, "weekday"]) ? o : { ...D3, ...o }; if (o.timeZone) z(0, o.timeZone); } format(d = Date.now()) { return text(d, this.l, this.o); } formatToParts(d = Date.now()) { return parts(+d, this.l, this.o); } resolvedOptions() { return { timeZone: this.o.timeZone || "Europe/Zurich", locale: this.l }; } },
    NumberFormat: class { constructor(l, o = {}) { this.o = o; } format(n) { return fmt(n, this.o); } },
  };
  const def = (o, k, v) => Object.defineProperty(o, k, { value: v, configurable: true, writable: true });
  def(Date.prototype, "toLocaleDateString", function (l, o = {}) { return text(this, l, any(o, ["year", "month", "day", "weekday"]) ? o : { ...D3, ...o }); });
  def(Date.prototype, "toLocaleTimeString", function (l, o = {}) { return text(this, l, any(o, ["hour", "minute", "second"]) ? o : { ...T3, ...o }); });
  def(Date.prototype, "toLocaleString", function (l, o = {}) { return text(this, l, any(o, [...NUMS, "weekday"]) ? o : { ...D3, ...T3, ...o }); });
  def(Number.prototype, "toLocaleString", function (l, o) { return fmt(this, o); });
  const fold = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  def(String.prototype, "localeCompare", function (b) { const x = fold(this), y = fold(b); return x < y ? -1 : x > y ? 1 : String(this) < String(b) ? 1 : String(this) > String(b) ? -1 : 0; });
})();
