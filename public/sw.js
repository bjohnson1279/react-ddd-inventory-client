// Bump the version to discard everything cached by earlier service workers.
const CACHE_NAME = 'inventory-pwa-cache-v2';
const ASSETS_TO_CACHE = [
  '/',
  '/manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      // 'reload' skips the browser's HTTP cache, so an old page is never stored.
      cache.addAll(ASSETS_TO_CACHE.map((url) => new Request(url, { cache: 'reload' })))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((names) => Promise.all(
        names.filter((name) => name !== CACHE_NAME).map((name) => caches.delete(name))
      ))
      .then(() => self.clients.claim())
  );
});

async function store(request, response) {
  const cache = await caches.open(CACHE_NAME);
  await cache.put(request, response);
}

// Build output under /assets/ has a content hash in its name, so a cached copy never goes stale.
async function cacheFirst(event) {
  const cached = await caches.match(event.request);
  if (cached) return cached;

  const response = await fetch(event.request);
  // nginx answers unknown paths with index.html; never store that under an asset's name.
  const isPage = (response.headers.get('content-type') || '').includes('text/html');
  if (response.ok && !isPage) {
    event.waitUntil(store(event.request, response.clone()));
  }
  return response;
}

// Everything else, including the page itself, comes from the network so new versions show up.
// The cached copy is only for when the network is unavailable.
async function networkFirst(event) {
  const isNavigation = event.request.mode === 'navigate';
  try {
    const response = await fetch(event.request);
    if (response.ok) {
      // Every route serves the same page, so keep one copy of it.
      event.waitUntil(store(isNavigation ? '/' : event.request, response.clone()));
    }
    return response;
  } catch (error) {
    const cached = await caches.match(isNavigation ? '/' : event.request);
    if (cached) return cached;
    throw error;
  }
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/graphql')
  ) {
    return;
  }

  event.respondWith(url.pathname.startsWith('/assets/') ? cacheFirst(event) : networkFirst(event));
});
