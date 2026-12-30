const CACHE = 'kgd-v386';
const VERSION = '386';
// The bundled snapshot is seven megabytes: precaching it in install made the whole
// install flaky, and a failed install leaves the site with no offline shell at all.
// It is cached on its first successful fetch instead, which is every page load.
const ASSETS = ['./', './index.html', './irregular.html', './app.js', './manifest.webmanifest', './new/', './new/index.html', './new/app.js', './new/style.css', './qr-kids.png', './qr-big.png', './icon-192.png', './icon-512.png', './maskable-512.png'];

self.addEventListener('install', (event) => {
  // One asset that fails must not take the whole shell with it: cache what can be
  // cached, then activate. addAll was all-or-nothing and left the site with no
  // offline copy at all when a single request misbehaved.
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.all(ASSETS.map((u) => c.add(u).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k.indexOf('kgd-pack-') !== 0).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // the page owns the data pack in its own cache: never keep a second copy here
  if (url.pathname.indexOf('/pack/') >= 0) return;
  if (url.pathname.endsWith('/data.js')) {
    event.respondWith(caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => null);
        }
        return res;
      });
    }));
    return;
  }
  const fresh = /\.(js|css|html|webmanifest)$/.test(url.pathname) || url.pathname.endsWith('/');
  if (fresh) {
    event.respondWith(
      fetch(req, { cache: 'reload' }).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }
  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      }).catch(() => caches.match('./index.html'));
    })
  );
});

self.addEventListener('message', (event) => {
  try {
    if (event.data && event.data.warm) {
      const url = event.data.warm;
      event.waitUntil(
        caches.open(CACHE).then((c) => c.match(url).then((hit) => {
          if (hit) return null;
          return fetch(url, { cache: 'no-store' }).then((res) => {
            if (res && res.status === 200) return c.put(url, res);
            return null;
          });
        })).catch(() => null)
      );
    }
    if (event.data && event.data.ping && event.ports && event.ports[0]) {
      event.ports[0].postMessage({ v: VERSION });
    }
  } catch (e) {}
});
