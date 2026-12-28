// Service worker template. Built into dist/sw.js with the precache manifest
// and a content hash injected by the Vite plugin.
const VERSION = '__VERSION__';
const PRECACHE = __PRECACHE__;

const CACHE_PREFIX = 'wireless-move-';
const CACHE_NAME = CACHE_PREFIX + VERSION;
const SCOPE_URL = new URL('./', self.registration.scope);
const INDEX_URL = new URL('./index.html', self.registration.scope).href;
const NOT_FOUND_URL = new URL('./404.html', self.registration.scope).href;

function isAppRoute(pathname) {
  return (
    pathname === SCOPE_URL.pathname ||
    pathname === SCOPE_URL.pathname.replace(/\/$/, '') ||
    pathname === new URL(INDEX_URL).pathname
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const urls = PRECACHE.map((path) => new URL(path, self.registration.scope).href);
      await cache.addAll(urls);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
          .map((key) => caches.delete(key)),
      );
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (!url.pathname.startsWith(SCOPE_URL.pathname)) return;

  // Pages are network-first so a fresh deploy is picked up, with the cached
  // shell as the offline fallback.
  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          return await fetch(request);
        } catch {
          const cache = await caches.open(CACHE_NAME);
          // Hosts may send "Vary: Origin"; the shell is identical for every request.
          const shell =
            (await cache.match(INDEX_URL, { ignoreVary: true })) ||
            (await cache.match(SCOPE_URL.href, { ignoreVary: true }));
          if (isAppRoute(url.pathname)) return shell || Response.error();
          const notFound = await cache.match(NOT_FOUND_URL, { ignoreVary: true });
          if (!notFound) return shell || Response.error();
          // Unknown addresses get the precached 404 page with a real 404 status.
          return new Response(await notFound.blob(), {
            status: 404,
            statusText: 'Not Found',
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
      })(),
    );
    return;
  }

  // Hashed assets and fonts never change under the same URL: cache-first.
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      // Hosts may send "Vary: Origin" while module requests and precache
      // requests differ in headers; the hashed asset is the same either way.
      const cached = await cache.match(request, { ignoreSearch: true, ignoreVary: true });
      if (cached) return cached;
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        cache.put(request, response.clone()).catch(() => {});
      }
      return response;
    })(),
  );
});
