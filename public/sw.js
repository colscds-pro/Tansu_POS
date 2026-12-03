const STATIC_CACHE = 'tansu-pos-static-v5';
const DYNAMIC_CACHE = 'tansu-pos-dynamic-v5';

const PRECACHE_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon-192.png',
  '/icon-512.png',
  '/icon.svg'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(STATIC_CACHE).then(async (cache) => {
      await Promise.allSettled(
        PRECACHE_ASSETS.map((url) =>
          fetch(url, { cache: 'reload' })
            .then((res) => {
              if (res && res.ok) return cache.put(url, res);
            })
            .catch(() => {})
        )
      );
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE && key !== DYNAMIC_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

const isStaticAsset = (url) => {
  if (url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com') {
    return true;
  }
  if (url.origin === self.location.origin) {
    return /\.(png|jpg|jpeg|svg|gif|webp|ico|woff|woff2|ttf)$/i.test(url.pathname) ||
      url.pathname === '/manifest.json';
  }
  return false;
};

const isViteDevRequest = (url) => {
  if (url.origin !== self.location.origin) return false;
  return (
    url.pathname.startsWith('/@vite') ||
    url.pathname.startsWith('/@react-refresh') ||
    url.pathname.startsWith('/src/') ||
    url.pathname.endsWith('.tsx') ||
    url.pathname.endsWith('.ts') ||
    url.searchParams.has('t')
  );
};

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (isViteDevRequest(url)) return;

  // 1. Cache-First for static assets (icons, fonts, manifest)
  if (isStaticAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((networkRes) => {
            if (networkRes && (networkRes.status === 200 || networkRes.type === 'opaque')) {
              const clone = networkRes.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(request, clone).catch(() => {}));
            }
            return networkRes;
          })
          .catch(() => Response.error());
      })
    );
    return;
  }

  // 2. Cross-origin API (e.g. Supabase): Network-First without caching sensitive/stale API mutations
  if (url.origin !== self.location.origin) {
    event.respondWith(fetch(request));
    return;
  }

  // 3. Network-First for HTML navigations, JS bundles, CSS, and same-origin requests
  event.respondWith(
    fetch(request)
      .then((networkRes) => {
        if (networkRes && networkRes.status === 200 && networkRes.type === 'basic') {
          const clone = networkRes.clone();
          caches.open(DYNAMIC_CACHE).then((cache) => cache.put(request, clone).catch(() => {}));
        }
        return networkRes;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          const fallbackShell = await caches.match('/index.html');
          if (fallbackShell) return fallbackShell;
        }
        return Response.error();
      })
  );
});
