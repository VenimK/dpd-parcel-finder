// Pakketzoeker service worker: app-shell offline + cache-first voor CDN-scripts
// en OCR-modellen. De app zelf cachet modellen al in 'ocr-models-v1'; deze SW
// vangt die fetches ook af zodat alles overleeft op een verse device.
const CACHE = 'pakketzoeker-v4';
const KEEP_CACHES = [CACHE, 'ocr-models-v1']; // OCR-modellencache apart: SW-activate mag hem niet wissen
const PRE = ['./', './manifest.json', './icon-192.png', './icon-512.png'];
// App-pagina: deploy heet ze index.html óf parcel-finder.html — adden wat er staat,
// een 404 mag de install niet laten falen (anders werkt offline-cache nooit).
const PAGES = ['./index.html', './parcel-finder.html'];
const CDN_HOSTS = /(^|\.)(jsdelivr\.net|unpkg\.com|paddle-model-ecology\.bj\.bcebos\.com|huggingface\.co|cdn\.jsdelivr\.net)$/;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE).then(async (c) => {
      await c.addAll(PRE);
      for (const p of PAGES) { try { await c.add(p); } catch (e) {} }
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP_CACHES.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const cdn = CDN_HOSTS.test(url.hostname);
  if (!sameOrigin && !cdn) return; // camera, dpdgroup, etc. nooit cacheën

  // App-shell (navigatie): NETWORK-FIRST, cache als offline-fallback.
  // Cache-first zou een oude index.html serveren totdat sw.js zelf verandert.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          return res;
        })
        .catch(async () => {
          const hit = await caches.match(req, { ignoreSearch: true });
          if (hit) return hit;
          for (const p of PAGES) {
            const page = await caches.match(p);
            if (page) return page;
          }
        })
    );
    return;
  }

  e.respondWith(
    caches.match(req, { ignoreSearch: sameOrigin }).then((hit) => {
      if (hit) return hit;
      return fetch(req)
        .then((res) => {
          // alleen geslaagde responses cacheën; opaque CDN-antwoorden mag ook
          if (res && (res.ok || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => {})
    })
  );
});