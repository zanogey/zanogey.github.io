/* MOVAYAKO 1.1.7 — service worker: REDE PRIMEIRO para os ficheiros da app (cada abertura traz a versão publicada mais recente);
 * sem Internet usa a cópia guardada. Pedidos à API (Supabase), mapas e moradas vão sempre à rede e nunca são guardados. */
var CACHE = 'movayako-shell-1.1.7';
var SHELL = ["./", "./index.html", "./style.css", "./theme.js", "./glcheck.js", "./config.js", "./icons.js", "./lugares.js", "./app.js", "./version.json", "./vendor/maplibre-gl.js", "./vendor/maplibre-gl.css", "./vendor/leaflet.js", "./vendor/leaflet.css", "./vendor/inter-latin-wght-normal.woff2", "./toque/pedido.wav", "./manifest.webmanifest", "./icons/icon-192.png", "./icons/icon-512.png", "./icons/apple-touch-icon-180.png", "./icons/favicon-32.png"];
self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(SHELL.map(function (u) { return new Request(u, { cache: 'reload' }); })); }).then(function () { return self.skipWaiting(); }));
});
self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('movayako-shell-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});
self.addEventListener('message', function (e) { if (e.data === 'skip') self.skipWaiting(); });
// 1.1.1: tocar na notificação de pedido abre/mostra a app
self.addEventListener('notificationclick', function (e) {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (cs) {
    for (var i = 0; i < cs.length; i++) { if ('focus' in cs[i]) return cs[i].focus(); }
    return self.clients.openWindow ? self.clients.openWindow('./') : null;
  }));
});
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.indexOf(new URL(self.registration.scope).pathname) !== 0) return;
  if (/version\.json$/.test(url.pathname)) return;                       // verificação de versão: sempre rede
  e.respondWith(fetch(req, { cache: 'no-cache' }).then(function (r) {
    if (r && r.ok) { var cp = r.clone(); caches.open(CACHE).then(function (c) { c.put(req.mode === 'navigate' ? './index.html' : req, cp); }); }
    return r;
  }).catch(function () { return caches.match(req.mode === 'navigate' ? './index.html' : req, { ignoreSearch: true }); }));
});
