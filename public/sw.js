const CACHE_PREFIX = 'dataoer-nav-';
const CACHE_VERSION = 'dataoer-nav-v3';
// 单个缓存最多保留的条目数，避免历史哈希资源无限累积占用用户空间。
const MAX_ASSET_ENTRIES = 80;
const MAX_RUNTIME_ENTRIES = 60;
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const ASSET_CACHE = `${CACHE_VERSION}-assets`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;
const CURRENT_CACHES = new Set([SHELL_CACHE, ASSET_CACHE, RUNTIME_CACHE]);
const SHELL_FILES = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_FILES))
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(CACHE_PREFIX) && !CURRENT_CACHES.has(key))
          .map((key) => caches.delete(key))
      ))
      .catch(() => undefined)
      .then(() => self.clients.claim())
  );
});

const isCacheableResponse = (response) => (
  Boolean(response)
  && response.ok
  && response.type === 'basic'
);

async function openCache(name) {
  return caches.open(name).catch(() => null);
}

async function readCache(cache, key) {
  return cache?.match(key).catch(() => undefined);
}

async function storeResponse(cache, key, response, maxEntries) {
  if (!cache || !isCacheableResponse(response)) return;
  try {
    await cache.put(key, response.clone());
    if (maxEntries) await trimCache(cache, maxEntries);
  } catch {
    // Cache storage is optional when the network is available.
  }
}

async function networkFirstNavigation(request) {
  const cache = await openCache(SHELL_CACHE);
  try {
    const response = await fetch(request);
    await storeResponse(cache, '/index.html', response);
    return response;
  } catch (error) {
    return (await readCache(cache, '/index.html')) || (await readCache(cache, '/')) || Response.error();
  }
}

async function trimCache(cache, maxEntries) {
  const keys = await cache.keys();
  const excess = keys.length - maxEntries;
  if (excess <= 0) return;
  await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
}

async function cacheFirstAsset(request) {
  const cache = await openCache(ASSET_CACHE);
  const cached = await readCache(cache, request);
  if (cached) return cached;
  const response = await fetch(request);
  await storeResponse(cache, request, response, MAX_ASSET_ENTRIES);
  return response;
}

async function staleWhileRevalidate(request) {
  const cache = await openCache(RUNTIME_CACHE);
  const cached = await readCache(cache, request);
  const network = fetch(request)
    .then(async (response) => {
      await storeResponse(cache, request, response, MAX_RUNTIME_ENTRIES);
      return response;
    })
    .catch(() => null);
  if (cached) return cached;
  return (await network) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/favicon/')) return;
  if (request.headers.has('range')) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(cacheFirstAsset(request));
    return;
  }

  if (
    url.pathname === '/manifest.webmanifest'
    || url.pathname === '/sw.js'
    || url.pathname.startsWith('/icon')
    || /\.(?:png|svg|ico|webp|woff2?)$/i.test(url.pathname)
  ) {
    event.respondWith(staleWhileRevalidate(request));
  }
});
