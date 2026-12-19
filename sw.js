// Service Worker: App-Hülle offline verfügbar. Netz zuerst, Cache als Rückfall.
// Daten (Supabase, Fahrplan, Karten-Kacheln) gehen immer direkt ans Netz; die App hält ihren eigenen Datenstand in localStorage.
const V = "komposition-shell-v1";
const SHELL = ["./", "index.html", "css/app.css", "manifest.webmanifest", "icon-180.png", "icon-512.png", "icon-192.png", "icon-maskable-192.png", "icon-maskable-512.png", "vendor/supabase.js", "vendor/leaflet.js", "vendor/leaflet.css",
  "js/main.js", "js/api.js", "js/store.js", "js/ui.js", "js/live.js", "js/locshare.js", "js/install.js", "js/wakelock.js", "js/profiles.js", "js/follows.js", "js/maps.js", "js/lib/util.js", "js/lib/geo.js", "js/lib/format.js", "js/lib/types.js", "js/lib/fleetdata.js", "js/lib/segcache.js", "js/lib/livepos.js", "js/lib/ics.js", "js/lib/points.js", "js/lib/csv.js", "js/lib/modes.js", "js/lib/stats.js", "js/lib/tags.js", "js/lib/searchch.js", "js/lib/stops.js", "js/lib/gpx.js", "js/lib/via.js", "js/lib/hybrid.js", "js/lib/linecalc.js", "js/lib/transitous.js", "js/lib/together.js",
  "js/views/cards.js", "js/views/feed.js", "js/views/checkin.js", "js/views/trip.js", "js/views/vehicles.js", "js/views/profile.js", "js/views/map.js", "js/views/settings.js"];

self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== V).map((x) => caches.delete(x)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  // no-cache: beim Server nachfragen (ETag), sonst liefert der Browser bis 10 Min. alte Dateien und neue Versionen kommen verspätet an
  e.respondWith(fetch(e.request.url, { cache: "no-cache", credentials: "same-origin" }).then((r) => { if (r.ok) { const c = r.clone(); caches.open(V).then((x) => x.put(e.request, c)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html"))));
});
