// Modo sin conexión: guarda la app en el teléfono para que abra aunque no haya internet.
// Con internet siempre pide los archivos frescos (sin usar la caché de 10 minutos de GitHub Pages);
// si no hay internet o tarda más de 4 segundos, usa la copia guardada.
// Sube el número de VERSION cuando agregues o quites archivos de la lista.
const VERSION = 'odie-gastos-v62';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/billing.js', 'js/categories.js', 'js/category-icons.js', 'js/icons.js', 'js/ledger.js', 'js/spending.js', 'js/balance.js', 'js/swipe.js', 'js/lock.js', 'js/native.js', 'js/recurring.js', 'js/store.js', 'js/wallet-import.js',
  'img/odie.png', 'img/icon-192.png', 'img/icon-512.png', 'img/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  // cache: 'reload' = ir a internet, sin tomar copias viejas del navegador
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const fresh = fetch(new Request(e.request.url, { cache: 'no-cache' })).then(async (res) => {
      if (res.ok) await cache.put(e.request, res.clone());
      return res;
    });
    e.waitUntil(fresh.catch(() => {}));
    try {
      return await Promise.race([fresh, new Promise((_, reject) => setTimeout(reject, 4000))]);
    } catch {
      return (await cache.match(e.request, { ignoreSearch: true })) || fresh.catch(() => Response.error());
    }
  })());
});
