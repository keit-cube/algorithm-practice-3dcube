const CACHE_NAME = "cube-practice-3dcube-offline-v3-help1";
// Keep this value synchronized with the ?v=3-help1 query on index.html's module script
// and the static imports at the top of cube-app.js.
const ASSET_VERSION = "3-help1";
const OWNED_CACHE_PATTERNS = [
  // Cache names used by earlier Cube Practice releases.
  /^cube-practice-offline-(?:dev-)?v\d+$/,
  // Cache names used by this release series.
  /^cube-practice-3dcube-offline-v\d+(?:-[a-z0-9]+)*$/
];

function isCubePracticeCacheName(cacheName) {
  return OWNED_CACHE_PATTERNS.some((pattern) => pattern.test(cacheName));
}

self.addEventListener("install", (event) => {
  const base = self.registration.scope;
  const requiredFiles = [
    "",
    "index.html",
    `cube-app.js?v=${ASSET_VERSION}`,
    `cube-engine.js?v=${ASSET_VERSION}`,
    `fto-engine.js?v=${ASSET_VERSION}`,
    `algorithm-catalog.js?v=${ASSET_VERSION}`,
    `fto-combos.js?v=${ASSET_VERSION}`,
    `practice-setup.js?v=${ASSET_VERSION}`,
    `algorithm-notation.js?v=${ASSET_VERSION}`,
    "manifest.webmanifest"
  ];
  const optionalFiles = ["algorithm_import_template.csv", "default_algorithms.csv"];

  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(async (cache) => {
        // Bypass the browser HTTP cache while populating the new app cache.
        // Versioned JavaScript URLs also ensure old module responses cannot match.
        const requiredRequests = requiredFiles.map((file) =>
          new Request(new URL(file, base), { cache: "reload" })
        );
        await cache.addAll(requiredRequests);

        // Optional files are cached with a fresh request when present in the published repository.
        await Promise.all(optionalFiles.map((file) =>
          cache.add(new Request(new URL(file, base), { cache: "reload" })).catch(() => null)
        ));
      })
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && isCubePracticeCacheName(key))
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const scopeUrl = new URL(self.registration.scope);

  // Only handle requests belonging to this GitHub Pages app's path.
  // Other applications on the same origin are left untouched.
  if (url.origin !== scopeUrl.origin || !url.pathname.startsWith(scopeUrl.pathname)) return;

  const isDefaultCatalog = url.pathname.endsWith("/default_algorithms.csv");
  if (isDefaultCatalog) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        try {
          const response = await fetch(url.href, { cache: "no-store" });
          if (response.ok) await cache.put(request, response.clone());
          return response;
        } catch {
          return (await cache.match(request)) || new Response("default_algorithms.csv is not cached", { status: 503 });
        }
      })()
    );
    return;
  }

  if (request.mode === "navigate") {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE_NAME);
        const indexUrl = new URL("index.html", self.registration.scope).href;
        try {
          // Revalidate the document so a stale HTTP-cached index.html cannot
          // keep referring to an older JavaScript asset version.
          const response = await fetch(request, { cache: "no-cache" });
          if (response.ok) await cache.put(indexUrl, response.clone());
          return response;
        } catch {
          return (await cache.match(request)) || (await cache.match(indexUrl));
        }
      })()
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request);
      if (cached) return cached;

      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    })()
  );
});
