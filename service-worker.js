const CACHE_NAME = "cube-practice-offline-v20-history-scroll-left-hedge";

self.addEventListener("install", (event) => {
  const base = self.registration.scope;
  const requiredFiles = ["", "index.html", "cube-app.js", "manifest.webmanifest"];
  const optionalFiles = ["algorithm_import_template.csv", "default_algorithms.csv"];
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        await cache.addAll(requiredFiles.map((file) => new URL(file, base).href));
        // The CSV is optional in the starter package, but is cached whenever it exists.
        await Promise.all(optionalFiles.map((file) => cache.add(new URL(file, base).href).catch(() => null)));
      })
      .then(() => self.skipWaiting())
  );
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
  if (url.origin !== self.location.origin) return;

  const isDefaultCatalog = url.pathname.endsWith("/default_algorithms.csv");
  if (isDefaultCatalog) {
    // Always prefer the latest GitHub CSV while online; use the cached copy offline.
    event.respondWith(
      fetch(url.href, { cache: "no-store" })
        .then(async (response) => {
          if (response.ok) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(request, response.clone());
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          return (await cache.match(request)) || new Response("default_algorithms.csv is not cached", { status: 503 });
        })
    );
    return;
  }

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
