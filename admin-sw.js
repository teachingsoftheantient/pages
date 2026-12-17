/* Kachabali Admin PWA Service Worker — GitHub Pages subpath safe */
const CACHE_NAME = 'kachabali-admin-shell-v2';
const SHELL_ASSETS = [
  './admin.html',
  './admin-manifest.webmanifest',
  './icon.svg',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        SHELL_ASSETS.map((url) =>
          cache.add(new Request(url, { cache: 'reload' })).catch(() => undefined)
        )
      )
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k.startsWith('kachabali-admin-') && k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Only handle same-origin requests; never intercept Firebase Auth, Firestore, GeoIP, or CDNs
  if (url.origin !== self.location.origin) return;

  // Never cache heatmap iframe previews or non-admin landing pages inside the admin shell cache
  if (url.searchParams.has('heatmap')) return;

  const isAdminDoc = url.pathname.endsWith('/admin.html') || req.mode === 'navigate';
  const isPwaAsset =
    url.pathname.endsWith('/admin-manifest.webmanifest') ||
    url.pathname.endsWith('/icon.svg') ||
    url.pathname.endsWith('/icon-192.png') ||
    url.pathname.endsWith('/icon-512.png') ||
    url.pathname.endsWith('/icon-maskable-512.png') ||
    url.pathname.endsWith('/apple-touch-icon.png');

  if (!isAdminDoc && !isPwaAsset) return;

  // Network-first for admin.html so updates deploy immediately, with offline cache fallback
  if (isAdminDoc) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./admin.html', copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => caches.match('./admin.html'))
    );
    return;
  }

  // Cache-first with background refresh for PWA icons & manifest
  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => cached);
      return cached || networkFetch;
    })
  );
});
