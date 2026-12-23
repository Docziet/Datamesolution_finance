/* Datamesolution Finance service worker — makes the app installable and usable fully offline.
 * - Navigations: network-first, falling back to the cached app shell (so /transactions etc. load offline).
 * - Same-origin static assets (hashed JS/CSS/icons): stale-while-revalidate.
 * - Google Fonts: cache-first (the UI falls back to system fonts if never cached).
 * - API calls (cross-origin) are never cached: the app reads/writes IndexedDB and syncs in the background. */
const VERSION = "dmfinance-v5"; // bumped for updated original logo PWA icons & refreshed design system
const SHELL = ["/", "/index.html", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/icon-maskable-512.png", "/apple-touch-icon.png", "/favicon.svg", "/brand/datame-logo.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (
    url.origin === location.origin &&
    (url.pathname === "/sw.js" ||
      url.pathname.startsWith("/api/") ||
      url.pathname === "/health" ||
      url.pathname.startsWith("/ai/") ||
      url.pathname.startsWith("/reports/weekly"))
  ) {
    return;
  }

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req).then((res) => { const copy = res.clone(); caches.open(VERSION).then((c) => c.put("/index.html", copy)); return res; })
        .catch(() => caches.match("/index.html").then((r) => r || caches.match("/")))
    );
    return;
  }

  if (url.origin === location.origin) {
    e.respondWith(
      caches.open(VERSION).then(async (cache) => {
        const cached = await cache.match(req);
        const network = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; }).catch(() => cached);
        return cached || network;
      })
    );
    return;
  }

  if (url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com") {
    e.respondWith(
      caches.open(VERSION).then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        try { const res = await fetch(req); cache.put(req, res.clone()); return res; } catch { return Response.error(); }
      })
    );
  }
});
