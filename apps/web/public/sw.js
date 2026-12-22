/*
 * Shows /offline.html when a page cannot be loaded. It never stores answers from the site: tickets
 * and customer data do not stay on the device.
 */
const CACHE = 'helpdesk-offline-v1';
const OFFLINE = '/offline.html';
const IGNORED = ['/api/', '/socket.io', '/widget'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(new Request(OFFLINE, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('helpdesk-offline-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.mode !== 'navigate' || request.method !== 'GET') return;
  const { pathname } = new URL(request.url);
  if (IGNORED.some((prefix) => pathname.startsWith(prefix))) return;
  event.respondWith(
    fetch(request).catch(async () => (await caches.match(OFFLINE)) ?? Response.error()),
  );
});
