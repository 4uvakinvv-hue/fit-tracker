const CACHE = 'forma-web-v24';
const ROOT = self.registration.scope;
const APP_SHELL = [
  ROOT,
  new URL('manifest.webmanifest', ROOT).href,
  ...['forma-32.png','forma-180.png','forma-192.png','forma-512.png','forma-maskable-512.png'].map(file=>new URL('icons/'+file,ROOT).href),
  new URL('splash-v1.8.jpg', ROOT).href,
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(APP_SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys
      .filter(key => key === 'forma-v21' || (key.startsWith('forma-web-') && key !== CACHE))
      .map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(ROOT) || request.headers.has('authorization')) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const response = await fetch(request);
      if (response.ok && response.type === 'basic') {
        event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
      }
      return response;
    } catch (error) {
      const cached = await cache.match(request);
      if (cached) return cached;
      if (request.mode === 'navigate') {
        const shell = await cache.match(ROOT);
        if (shell) return shell;
      }
      throw error;
    }
  })());
});
