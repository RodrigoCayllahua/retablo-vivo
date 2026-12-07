// Service worker: guarda la app y los recursos para abrir rápido (la API siempre va a la red).
const CACHE = 'retablo-vivo-v13';
const BASE = [
  '/', '/entrar', '/ar', '/escena', '/holograma', '/mapa', '/demo',
  '/css/app.css', '/js/comun.js', '/js/escena2d.js',
  '/vendor/mindar-image-aframe.prod.js', '/vendor/jsQR.js', '/vendor/jspdf.umd.min.js',
  '/assets/targets.mind', '/assets/backdrop.jpg', '/manifest.webmanifest',
  '/assets/ui/nac_cerrado.png', '/assets/ui/nac_abierto.png',
  '/assets/ui/tij_cerrado.png', '/assets/ui/tij_abierto.png'
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api') || url.pathname.startsWith('/r/') || e.request.headers.has('range')) return;
  e.respondWith(
    fetch(e.request)
      .then((r) => {
        if (r.ok && (url.origin === location.origin || url.hostname.endsWith('cdnjs.cloudflare.com') || url.hostname === 'cdn.jsdelivr.net')) {
          const copia = r.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copia));
        }
        return r;
      })
      .catch(() => caches.match(e.request))
  );
});
