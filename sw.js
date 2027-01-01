// CoDH App service worker: makes the app installable and keeps the app shell
// available when the network is flaky. API calls are never cached.
const CACHE = 'codh-shell-v12';
const SHELL = [
  '/',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/vendor/tailwind.js',
  '/vendor/react.js',
  '/vendor/react-dom.js',
  '/vendor/babel.js',
  '/vendor/jszip.js',
  '/assets/csc-leave-template.xlsx'
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) =>
    cache.addAll(SHELL).then(() => self.skipWaiting())
  ));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never intercept live data or uploaded files.
  if (url.pathname.startsWith('/api/')) return;

  // Pages: network first so users always get the latest version, cache as fallback.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put('/', copy));
          return res;
        })
        .catch(() => caches.match('/'))
    );
    return;
  }

  // Static assets (own icons + CDN libraries): stale-while-revalidate.
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && (res.ok || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data?.json() || {};
  } catch {
    payload = { body: event.data?.text() || '' };
  }
  const title = typeof payload.title === 'string' ? payload.title.slice(0, 120) : 'CoDH App';
  const body = typeof payload.body === 'string' ? payload.body.slice(0, 240) : 'You have a new update.';
  let targetUrl = '/?openNotifications=1';
  try {
    const candidate = new URL(payload.url || targetUrl, self.location.origin);
    if (candidate.origin === self.location.origin) targetUrl = `${candidate.pathname}${candidate.search}${candidate.hash}`;
  } catch {
    // Keep the in-app notifications page as the safe fallback.
  }
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    tag: typeof payload.tag === 'string' ? payload.tag.slice(0, 160) : undefined,
    data: { url: targetUrl },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  let target;
  try {
    target = new URL(event.notification.data?.url || '/', self.location.origin);
    if (target.origin !== self.location.origin) target = new URL('/', self.location.origin);
  } catch {
    target = new URL('/', self.location.origin);
  }

  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const appWindow = windows.find(client => new URL(client.url).origin === self.location.origin);
    if (appWindow) {
      await appWindow.navigate(target.href);
      return appWindow.focus();
    }
    return self.clients.openWindow(target.href);
  })());
});
