// Hord service worker. Keeps the app's shell so pages already read open without a signal:
// the page itself goes network first (a new release always wins when online); hashed assets and fonts
// are kept after their first load; icons answer from the cache and refresh behind it, because their
// files can change under the same name (HORD-42: the Light symbols added to them were never fetched). API calls are never cached here; the app keeps
// recently read pages itself (lib/api.ts).
const SHELL = "hord-shell-v2"; // v2 drops v1, whose icons lacked the Light (#t) symbol
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== SHELL) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener("fetch", (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;
  if (req.mode === "navigate") {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) (await caches.open(SHELL)).put("/index.html", res.clone());
        return res;
      } catch {
        return (await caches.match("/index.html")) ?? Response.error();
      }
    })());
    return;
  }
  if (/^\/icons\//.test(url.pathname)) {
    e.respondWith((async () => {
      const hit = await caches.match(req);
      const fresh = fetch(req).then(async (res) => { if (res.ok) await (await caches.open(SHELL)).put(req, res.clone()); return res; });
      if (hit) { e.waitUntil(fresh.catch(() => {})); return hit; }
      return fresh;
    })());
    return;
  }
  if (/^\/(assets|fonts)\//.test(url.pathname)) {
    e.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) (await caches.open(SHELL)).put(req, res.clone());
      return res;
    })());
  }
});
