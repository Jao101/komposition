// Service Worker: Die App-Hülle startet immer aus dem Speicher (schnell, auch ohne Netz) und wird nur als Ganzes ersetzt.
// V ist die Prüfsumme der Hülle (npm run version): Ändert sich eine Datei, lädt der Browser im Hintergrund alle neu.
// Daten (Supabase, Fahrplan, Karten-Kacheln) gehen immer direkt ans Netz; die App hält ihren eigenen Datenstand in IndexedDB.
const V = "komposition-shell-b011e349bb00";
const SHELL = ["./", "index.html", "css/app.css", "manifest.webmanifest", "icon-180.png", "icon-512.png", "icon-192.png", "icon-maskable-192.png", "icon-maskable-512.png", "badge-96.png", "vendor/supabase.js", "vendor/leaflet.js", "vendor/leaflet.css", "vendor/onest.woff2", "vendor/onest-ext.woff2",
  "js/main.js", "js/pushfrage.js", "js/konto.js", "js/lib/konto.js", "js/motion.js", "js/api.js", "js/store.js", "js/ui.js", "js/live.js", "js/gleis.js", "js/lib/gleis.js", "js/noti.js", "js/native.js", "js/livenotiz.js", "js/liveseite.js", "js/nummer.js", "js/lib/nummer.js", "js/kartenseite.js", "js/setzseite.js", "js/viaductseite.js", "js/umzugseite.js", "js/reiseseite.js", "js/zugseite.js", "js/netzseite.js", "js/stoerseite.js", "js/ichseite.js", "js/rueckseite.js", "js/fahrzeugseite.js", "js/fahrzeugfotos.js", "js/kostenseite.js", "js/weiter.js", "js/umsteig.js", "data/umsteig.json", "data/halte.json", "js/lib/halte.js", "js/lib/wings.js", "js/lib/joinlive.js", "js/laufruhe.js", "js/lib/ruhe.js", "js/locshare.js", "js/install.js", "js/tour.js", "js/tourmap.js", "js/wakelock.js", "js/push.js", "js/profiles.js", "js/follows.js", "js/maps.js", "js/lib/util.js", "js/lib/kv.js", "js/lib/pushprefs.js", "js/lib/geo.js", "js/lib/format.js", "js/lib/types.js", "js/lib/fleetdata.js", "js/lib/segcache.js", "js/lib/seil.js", "js/lib/seildata.js", "js/lib/livepos.js", "js/lib/connections.js", "js/lib/coaches.js", "js/lib/points.js", "js/lib/csv.js", "js/lib/modes.js", "js/lib/stats.js", "js/lib/tags.js", "js/lib/searchch.js", "js/lib/stops.js", "js/lib/via.js", "js/lib/hybrid.js", "js/lib/linecalc.js", "js/lib/transitous.js", "js/lib/trainpick.js", "js/lib/together.js",
  "js/lib/stay.js", "js/lib/ausland.js", "js/auslandzuege.js", "js/lib/sbblinie.js", "js/views/cards.js", "js/views/feed.js", "js/views/checkin.js", "js/views/trip.js", "js/views/vehicles.js", "js/views/profile.js", "js/views/costs.js", "js/views/privacy.js", "js/views/csvimport.js", "js/views/map.js", "js/trainlayer.js", "js/trains.js", "js/worth.js", "js/lib/worth.js", "js/abocard.js", "js/ticketpick.js", "js/tripsave.js", "js/checkin.js", "js/passes.js", "js/lib/passes.js", "js/lib/chborder.js", "js/lib/tickets.js", "js/lib/trains.js", "js/views/settings.js", "js/views/live.js", "js/views/formation.js", "js/views/fleetpick.js", "js/views/board.js", "js/lib/liveprog.js", "js/lib/board.js", "js/lib/tripedit.js", "js/lib/sx.js", "js/sx.js", "js/views/sx.js", "js/lib/access.js", "js/lib/occ.js", "js/access.js", "js/occ.js", "js/lib/plans.js", "js/plans.js", "js/views/plan.js", "js/views/plancard.js", "js/views/reise.js", "js/reiselive.js", "js/lib/planlive.js", "js/lib/detect.js", "js/lib/checkout.js", "js/checkout.js", "js/views/exitcard.js", "js/lib/sync.js", "js/lib/review.js", "js/views/review.js", "js/lib/trwl.js", "js/lib/trwlpush.js", "js/views/move.js", "js/traewelling.js", "js/lib/viaduct.js", "js/lib/viaductout.js", "js/views/push.js", "js/trwllink.js", "js/trwlsend.js", "js/lib/tripcard.js", "js/views/tripshare.js", "js/lib/netz.js", "js/netz.js", "js/marken.js", "js/views/netz.js", "js/lib/album.js", "js/lib/foto.js", "js/lib/fotodata.js", "js/lib/lastcall.js", "js/lib/fares.js", "js/fares.js"];

const DATA = "komposition-data-v1", FOTO = "komposition-foto-v1", FILES = new Set(SHELL.map((f) => new URL(f, self.registration.scope).pathname));
// no-cache: beim Server nachfragen, sonst liefert der Browser bis 10 Min. alte Dateien
self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL.map((f) => new Request(f, { cache: "no-cache" })))).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== V && x !== DATA && x !== FOTO).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin || u.pathname.endsWith("/sw.js") || /\/app\/[^/]+$/.test(u.pathname)) return; // app/: Android-App, immer direkt vom Server
  const page = e.request.mode === "navigate" && u.pathname.startsWith(new URL(self.registration.scope).pathname);
  if (page || FILES.has(u.pathname)) { e.respondWith(caches.open(V).then((c) => c.match(page ? "index.html" : u.pathname)).then((r) => r || fetch(e.request))); return; }
  // Fotos im Sammelalbum: einmal laden, dann aus dem Speicher (neues Foto = neue Prüfsumme in der Adresse)
  if (u.pathname.includes("/img/fz/")) { e.respondWith(caches.open(FOTO).then((c) => c.match(e.request.url).then((r) => r || fetch(e.request).then((n) => { if (n.ok) c.put(e.request.url, n.clone()); return n; })))); return; }
  // Übrige eigene Dateien (z. B. Bahnnetz): Netz zuerst, nach 4 s ohne Antwort der gespeicherte Stand
  const old = () => caches.open(DATA).then((c) => c.match(u.pathname));
  const net = fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }).then((r) => { if (r.ok) { const c = r.clone(); caches.open(DATA).then((x) => x.put(u.pathname, c)); } return r; });
  const slow = new Promise((r) => setTimeout(r, 4000)).then(old).then((r) => r || net);
  e.respondWith(Promise.race([net, slow]).catch(() => old().then((r) => r || Response.error())));
});

// ---- Mitteilungen (Web Push) ----
// Die Edge-Funktionen «push», «live-push» und «disruptions» schicken { title, body, url, tag, silent?, sticky? } und fürs Aussehen { tile, av, pic, acts }
// (gezeichnet in js/noti.js). Antippen oder ein Knopf öffnet die App an dieser Stelle.
importScripts("js/noti.js");
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data?.text() }; }
  e.waitUntil(self.notiLook(d).then((look) => self.registration.showNotification(d.title || "Komposition", {
    // silent: Live-Mitteilung der Fahrt, ersetzt sich jede Minute ohne Ton und Vibration
    icon: "icon-192.png", ...look, body: d.body || "", tag: d.tag, renotify: !!d.tag && !d.silent, silent: !!d.silent, requireInteraction: !!d.sticky, badge: "badge-96.png", lang: "de-CH",
    data: { url: d.url || "./", acts: d.acts || [], quiet: d.quiet },
  })));
});
// Live-Mitteilung weggewischt: dem Server sagen, sonst käme sie nach einer Minute wieder
self.addEventListener("notificationclose", (e) => { const u = e.notification.data?.quiet; if (u) e.waitUntil(fetch(u, { method: "POST", mode: "no-cors", keepalive: true }).catch(() => {})); });
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const { url: to, acts } = e.notification.data || {};
  const url = new URL((e.action && acts?.[+e.action]?.[1]) || to || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const w = list.find((c) => c.url.startsWith(self.registration.scope));
    if (w) { w.navigate(url).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
