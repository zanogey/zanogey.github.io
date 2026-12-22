/* MOVAYAKO PWA — service worker: guarda só a «casca» da app (ficheiros locais).
 * Pedidos à API (Supabase), mapas e moradas vão sempre à rede — nunca são guardados aqui. */
var CACHE = 'movayako-shell-1.0.2';
var SHELL = ['./', './index.html', './style.css', './config.js', './icons.js', './lugares.js', './app.js',
  './vendor/maplibre-gl.js', './vendor/maplibre-gl.css', './vendor/leaflet.js', './vendor/leaflet.css',
  './vendor/inter-latin-wght-normal.woff2', './manifest.webmanifest',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon-180.png', './icons/favicon-32.png'];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('movayako-shell-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;            // API, mapas, Photon: sempre rede
  if (req.mode === 'navigate') {                               // páginas: rede primeiro, cache se sem Internet
    e.respondWith(fetch(req).then(function (r) {
      var cp = r.clone(); caches.open(CACHE).then(function (c) { c.put('./index.html', cp); }); return r;
    }).catch(function () { return caches.match('./index.html'); }));
    return;
  }
  e.respondWith(caches.match(req, { ignoreSearch: true }).then(function (hit) {   // ficheiros da app: cache, actualiza por trás
    var net = fetch(req).then(function (r) { if (r && r.ok) { var cp = r.clone(); caches.open(CACHE).then(function (c) { c.put(req, cp); }); } return r; }).catch(function () { return hit; });
    return hit || net;
  }));
});
