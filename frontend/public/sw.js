// Service worker: the app opens offline and the 18 MB of pose model files are downloaded only once.
// Personal data is never cached: requests to /api are not touched at all, so workouts always come from the server.
const SHELL = "shell-v1";    // index.html, icons and hashed /assets files
const HEAVY = "pose-v1";     // model and WASM runtime; their URLs carry a content hash (?v=...)
const MAX_ASSETS = 80;       // old builds' files are dropped beyond this

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(["/", "/favicon.svg", "/manifest.webmanifest"])).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const name of await caches.keys()) if (name !== SHELL && name !== HEAVY) await caches.delete(name);
    await self.clients.claim();
  })());
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.status !== 200 || (res.headers.get("content-type") || "").includes("text/html")) return res;
  const copy = res.clone();
  // not awaited: the page can already read the answer (and show progress) while it is being stored
  cache.put(request, copy).then(() => tidy(cache, request, cacheName)).catch(() => undefined);
  return res;
}

async function tidy(cache, request, cacheName) {
  const keys = await cache.keys();
  if (cacheName === HEAVY) {   // drop other versions of the same file
    const path = new URL(request.url).pathname;
    for (const k of keys) if (new URL(k.url).pathname === path && k.url !== request.url) await cache.delete(k);
  } else {
    const assets = keys.filter((k) => new URL(k.url).pathname.startsWith("/assets/"));
    for (const k of assets.slice(0, Math.max(0, assets.length - MAX_ASSETS))) await cache.delete(k);
  }
}

async function openPage(request) {
  const cache = await caches.open(SHELL);
  try {
    const res = await fetch(request);
    if (res.ok) await cache.put("/", res.clone());   // every address serves the same index.html
    return res;
  } catch (err) {
    const saved = await cache.match("/");
    if (saved) return saved;
    throw err;
  }
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api")) return;
  if (e.request.mode === "navigate") e.respondWith(openPage(e.request));
  else if (url.pathname.startsWith("/assets/")) e.respondWith(cacheFirst(e.request, SHELL));
  else if (url.searchParams.has("v") && /^\/(models|mediapipe)\//.test(url.pathname)) e.respondWith(cacheFirst(e.request, HEAVY));
});
