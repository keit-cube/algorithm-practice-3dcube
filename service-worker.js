const CACHE_NAME = "cube-practice-offline-cubingjs-v5";
const CDN_ORIGIN = "https://cdn.cubing.net";

self.addEventListener("install", (event) => {
  const base = self.registration.scope;
  const files = ["", "index.html", "cube-app.js", "manifest.webmanifest", "algorithm_import_template.csv"]
    .map((file) => new URL(file, base).href);
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    // 1件のキャッシュ失敗でSW全体のインストールが失敗しないようにする。
    await Promise.allSettled(files.map(async (file) => {
      const url = new URL(file, base).href;
      const response = await fetch(url, { cache: "reload" });
      if (!response.ok) throw new Error(`Precache failed: ${response.status} ${url}`);
      await cache.put(url, response);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  // Keep the official cubing.js ES modules and their lazy-loaded dependencies
  // available for later offline visits. Module requests use CORS, so the cached
  // responses retain the headers required by the browser's module loader.
  if (url.origin === CDN_ORIGIN) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE_NAME);
      try {
        const response = await fetch(request);
        if (response && response.ok) {
          try {
            await cache.put(request, response.clone());
          } catch (cacheError) {
            // A cache write failure must not prevent the online library from loading.
            console.warn("Could not cache cubing.js resource:", request.url, cacheError);
          }
        }
        return response;
      } catch (error) {
        const cached = await cache.match(request);
        if (cached) return cached;
        throw error;
      }
    })());
    return;
  }

  if (url.origin !== self.location.origin) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(new URL("index.html", self.registration.scope).href, copy));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match(request)) || (await cache.match(new URL("index.html", self.registration.scope).href));
        })
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
