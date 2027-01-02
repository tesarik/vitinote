// Offline cache: odpovídá z cache, na pozadí stahuje novou verzi (stale-while-revalidate).
const CACHE = 'vitinote-v36';
const ASSETS = ['./', './index.html', './style.css', './manifest.webmanifest', './icon.svg',
  './js/actions.js', './js/data.js', './js/dialog.js', './js/forms/activity.js', './js/forms/machine.js', './js/forms/product.js', './js/forms/purchase.js', './js/forms/quick-work.js', './js/forms/vineyard.js', './js/forms/work.js', './js/forms/worker.js', './js/harvest-declaration.js', './js/import-registr-vinic.js', './js/main.js', './js/print-card.js', './js/por-limits.js', './js/progress.js', './js/registry-por.js', './js/statistics.js', './js/storage.js', './js/util.js', './js/view-state.js', './js/views.js',
  './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  // Data (api/) jdou vždy přímo na server, nikdy z cache.
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/') || /\/log(in|out)$/.test(url.pathname)) return;
  e.respondWith(
    caches.open(CACHE).then(async cache => {
      const cached = await cache.match(req, { ignoreSearch: true });
      const network = fetch(req)
        .then(res => { if (res.ok) cache.put(req, res.clone()); return res; })
        .catch(() => cached);
      return cached || network;
    })
  );
});
