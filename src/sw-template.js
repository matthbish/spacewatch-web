// SpaceWatch service worker. Caches the app shell only — launch data is never cached here, so
// the app itself stays the single authority on what's fresh, stale, or offline.
const VERSION = '__VERSION__';
const CACHE = `spacewatch-shell-${VERSION}`;
const PRECACHE = JSON.parse('__PRECACHE__');

self.addEventListener('install', (event) => {
  // Files without a hash in their name skip the browser's own cache: a page from just before the
  // deploy would point at scripts this version doesn't have.
  const files = PRECACHE.map((path) => (path.startsWith('assets/') ? path : new Request(path, { cache: 'reload' })));
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(files)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('spacewatch-shell-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Pages: network first so a deploy shows up right away, cached shell when offline. The fetched
  // page isn't kept: right after a deploy it belongs with scripts only the next worker has.
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () => (await caches.open(CACHE)).match('./', { ignoreVary: true })));
    return;
  }

  // Hashed build assets and icons never change under the same URL: cache first. ignoreVary
  // because module scripts are requested with an Origin header the precache request lacked, and
  // the server's Vary would otherwise make every offline lookup miss.
  event.respondWith(caches.match(request, { ignoreVary: true }).then((cached) => cached || fetch(request)));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.location.href).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      const existing = clients.find((c) => c.url.startsWith(self.registration.scope));
      if (existing) return existing.focus().then((c) => c.navigate(url));
      return self.clients.openWindow(url);
    }),
  );
});
