/* PMHNP Board Prep service worker */
const VERSION = "20261229004635";
const CACHE = `pmhnp-${VERSION}`;
const PRECACHE = [
  "./",
  "./index.html",
  "./manifest.json",
  "./version.txt",
  "./app-COLJ2A2M.js",
  "./app-PVDBSRZQ.css",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-192.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k.startsWith("pmhnp-") && k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

function isChunkOrJson(url) {
  const path = url.pathname;
  return path.includes("/chunks/") || path.endsWith(".json");
}

async function isValidJsonResponse(res) {
  try {
    const text = await res.clone().text();
    if (!text) return false;
    const parsed = JSON.parse(text);
    return parsed !== null && typeof parsed === "object";
  } catch (_) {
    return false;
  }
}

self.addEventListener("message", (event) => {
  const data = event.data;
  if (!data || data.type !== "CACHE_URLS" || !Array.isArray(data.urls)) return;
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      for (const u of data.urls) {
        try {
          const urlObj = new URL(u, self.location.href);
          const hit = await cache.match(u);
          if (hit) {
            if (!isChunkOrJson(urlObj) || (await isValidJsonResponse(hit))) continue;
            await cache.delete(u);
          }
          const res = await fetch(u);
          if (!res.ok) continue;
          if (isChunkOrJson(urlObj) && !(await isValidJsonResponse(res))) continue;
          await cache.put(u, res);
        } catch (_) {}
      }
    })
  );
});

function isNavOrVersion(request, url) {
  if (request.mode === "navigate") return true;
  const path = url.pathname;
  return (
    path.endsWith("/") ||
    path.endsWith("/index.html") ||
    path.endsWith("/sw.js") ||
    path.endsWith("/version.txt")
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (isNavOrVersion(req, url)) {
    // Network-first for HTML navigation, sw.js, and version.txt so updates show on next online open
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (!res.ok) throw new Error("HTTP " + res.status);
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || caches.match("./index.html")))
    );
    return;
  }

  // Cache-first for content-hashed JS/CSS, per-day JSON chunks, icons, and static assets
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const hit = await cache.match(req);
      if (hit) {
        if (!isChunkOrJson(url)) return hit;
        if (await isValidJsonResponse(hit)) return hit;
        await cache.delete(req);
      }
      const res = await fetch(req);
      if (res.ok) {
        const copy = res.clone();
        const putPromise = isChunkOrJson(url)
          ? isValidJsonResponse(copy).then((valid) => (valid ? cache.put(req, copy) : undefined))
          : cache.put(req, copy);
        event.waitUntil(putPromise.catch(() => {}));
      }
      return res;
    })()
  );
});
