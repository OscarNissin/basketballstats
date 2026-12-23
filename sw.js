// Koripallotilastot offline cache. Change the version when you want to force a refresh.
const CACHE = 'tilastot-v4';
// Ei './index.html': Cloudflare ohjaa sen osoitteeseen './', eikä ohjattua vastausta voi käyttää sivun latauksessa.
const FILES = ['./', './src/core/game.js', './src/app/sync.js', './src/app/config.js', './qrcode.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
// Serve from cache right away, fetch a fresh copy in the background for next time.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request, {ignoreSearch: true});
    const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || net;
  }));
});
