/* FaceMoz — service worker: guarda a app (abre sem rede). Anúncios e fotos do Supabase vão à rede; fotos ficam em cache depois de vistas. */
var CACHE = 'facemoz-1bead8d671', FOTOS = 'facemoz-fotos', F = ["./", "index.html", "config.js", "manifest.webmanifest", "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/og.png"];
self.addEventListener('install', function (e) { e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(F); }).then(function () { return self.skipWaiting(); })); });
self.addEventListener('activate', function (e) { e.waitUntil(caches.keys().then(function (ks) { return Promise.all(ks.filter(function (k) { return k !== CACHE && k !== FOTOS; }).map(function (k) { return caches.delete(k); })); }).then(function () { return self.clients.claim(); })); });
self.addEventListener('fetch', function (e) {
  var r = e.request, u = new URL(r.url);
  if (r.method !== 'GET') return;
  if (/\/storage\/v1\/object\/public\//.test(u.pathname)) { e.respondWith(caches.open(FOTOS).then(function (c) { return c.match(r).then(function (h) { return h || fetch(r).then(function (x) { if (x.ok) c.put(r, x.clone()); return x; }); }); })); return; }
  if (u.origin !== location.origin) return;
  if (r.mode === 'navigate') { e.respondWith(fetch(r).then(function (x) { var c = x.clone(); caches.open(CACHE).then(function (k) { k.put('index.html', c); }); return x; }).catch(function () { return caches.match('index.html'); })); return; }
  e.respondWith(caches.match(r).then(function (h) { return h || fetch(r); }));
});
