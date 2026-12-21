// Service Worker: App-Hülle offline verfügbar. Netz zuerst, Cache als Rückfall.
// Daten (Supabase, Fahrplan, Karten-Kacheln) gehen immer direkt ans Netz; die App hält ihren eigenen Datenstand in localStorage.
const V = "komposition-shell-v1";
const SHELL = ["./", "index.html", "css/app.css", "manifest.webmanifest", "icon-180.png", "icon-512.png", "icon-192.png", "icon-maskable-192.png", "icon-maskable-512.png", "vendor/supabase.js", "vendor/leaflet.js", "vendor/leaflet.css",
  "js/main.js", "js/api.js", "js/store.js", "js/ui.js", "js/live.js", "js/locshare.js", "js/install.js", "js/wakelock.js", "js/push.js", "js/profiles.js", "js/follows.js", "js/maps.js", "js/lib/util.js", "js/lib/geo.js", "js/lib/format.js", "js/lib/types.js", "js/lib/fleetdata.js", "js/lib/segcache.js", "js/lib/livepos.js", "js/lib/ics.js", "js/lib/connections.js", "js/lib/coaches.js", "js/lib/points.js", "js/lib/csv.js", "js/lib/modes.js", "js/lib/stats.js", "js/lib/tags.js", "js/lib/searchch.js", "js/lib/stops.js", "js/lib/gpx.js", "js/lib/via.js", "js/lib/hybrid.js", "js/lib/linecalc.js", "js/lib/transitous.js", "js/lib/trainpick.js", "js/lib/together.js",
  "js/views/cards.js", "js/views/feed.js", "js/views/checkin.js", "js/views/trip.js", "js/views/vehicles.js", "js/views/profile.js", "js/views/map.js", "js/views/settings.js", "js/views/live.js", "js/views/formation.js", "js/views/fleetpick.js", "js/views/board.js", "js/lib/liveprog.js", "js/lib/board.js", "js/lib/tripedit.js", "js/lib/sx.js", "js/sx.js", "js/views/sx.js", "js/lib/access.js", "js/access.js", "js/lib/plans.js", "js/plans.js", "js/views/plan.js", "js/lib/detect.js", "js/lib/checkout.js", "js/checkout.js", "js/views/exitcard.js", "js/lib/sync.js", "js/lib/review.js", "js/views/review.js", "js/lib/trwl.js", "js/views/move.js", "js/traewelling.js", "js/lib/viaduct.js", "js/views/push.js", "js/lib/tripcard.js", "js/views/tripshare.js", "js/lib/netz.js", "js/netz.js", "js/views/netz.js", "js/lib/album.js"];

self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== V).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  // no-cache: beim Server nachfragen (ETag), sonst liefert der Browser bis 10 Min. alte Dateien und neue Versionen kommen verspätet an
  e.respondWith(fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }).then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((x) => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html"))));
});

// ---- Mitteilungen (Web Push) ----
// Die Edge-Funktionen «push» und «live-push» schicken { title, body, url, tag, silent?, sticky? }. Antippen öffnet die App an dieser Stelle.
self.addEventListener("push", (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || "Komposition", {
    // silent: Live-Mitteilung der Fahrt, ersetzt sich bei jedem Halt ohne Ton und Vibration
    body: d.body || "", tag: d.tag, renotify: !!d.tag && !d.silent, silent: !!d.silent, requireInteraction: !!d.sticky, icon: "icon-192.png", badge: "icon-maskable-192.png", lang: "de-CH",
    data: { url: d.url || "./" },
  }));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || "./", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    const w = list.find((c) => c.url.startsWith(self.registration.scope));
    if (w) { w.navigate(url).catch(() => {}); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
