// Lucky Wheel Predictor service worker — network-first so updates
// always win over cache; cache is only an offline fallback.
var CACHE = "lwp-v10";
var SHELL = [
  "./",
  "index.html",
  "css/style.css?v=10",
  "js/config.js?v=10",
  "js/model.js?v=10",
  "js/seed.js?v=10",
  "js/app.js?v=10",
  "manifest.json"
];

self.addEventListener("install", function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }));
  self.skipWaiting();
});

self.addEventListener("activate", function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener("fetch", function (e) {
  if (e.request.method !== "GET") return;
  var url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; // Supabase/CDN: network
  // Network-first: a fresh copy always replaces any stale cached shell.
  e.respondWith(
    fetch(e.request).then(function (res) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(e.request, copy); });
      return res;
    }).catch(function () {
      return caches.match(e.request, { ignoreSearch: true });
    })
  );
});
