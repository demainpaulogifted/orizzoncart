const CACHE = 'orizzoncart-marketplace-v7';
const CACHE_PREFIX = 'orizzoncart-marketplace-';

// The same script is also registered at "/" for admin push notifications.
// Only the root registration handles Marketplace page requests.
const registrationPath =
  new URL(self.registration.scope).pathname.replace(/\/+$/, '') || '/';
const isMarketplaceWorker = registrationPath === '/';
const isLegacyMarketplaceWorker = registrationPath === '/marketplace';

const SHELL = [
  '/',
  '/manifest-marketplace.json',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-512-maskable.png'
];

function isMarketplacePath(pathname) {
  return pathname === '/' || pathname.startsWith('/marketplace/');
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    if (isMarketplaceWorker) {
      const cache = await caches.open(CACHE);
      await Promise.allSettled(SHELL.map((url) => cache.add(url)));
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    // Legacy '/marketplace'-scoped worker (pre-swap installs): wipe its caches and
    // retire it so installed PWAs fall through to the network and the root worker.
    if (isLegacyMarketplaceWorker) {
      const legacyKeys = await caches.keys();
      await Promise.all(
        legacyKeys
          .filter((key) => key.startsWith(CACHE_PREFIX))
          .map((key) => caches.delete(key))
      );
      await self.registration.unregister();
      return;
    }
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Root worker remains available for admin push but never caches the main site.
  if (
    !isMarketplaceWorker ||
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    !isMarketplacePath(url.pathname)
  ) {
    return;
  }

  if (event.request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(event.request);
        if (response.ok) {
          const cache = await caches.open(CACHE);
          await cache.put(event.request, response.clone());
        }
        return response;
      } catch {
        return (
          await caches.match(event.request) ||
          await caches.match('/') ||
          Response.error()
        );
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const matched = await cache.match(event.request);
    if (matched) return matched;

    const response = await fetch(event.request);
    if (
      response.ok &&
      /\.(?:png|svg|webp|woff2|json)$/i.test(url.pathname)
    ) {
      await cache.put(event.request, response.clone());
    }
    return response;
  })());
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {}

  event.waitUntil(
    self.registration.showNotification(data.title || 'OrizzonCart', {
      body: data.body || '',
      icon: '/icon-192.png',
      badge: '/icon-192.png',
      data: { url: data.url || '/' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url =
    (event.notification.data && event.notification.data.url) || '/';

  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return clients.openWindow(url);
    })
  );
});
