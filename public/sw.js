// Service worker: guarda la app y los recursos para abrir rápido (la API siempre va a la red).
const CACHE = 'retablo-vivo-v3';
const BASE = ['/', '/entrar', '/ar', '/escena', '/holograma', '/mapa', '/css/app.css', '/js/comun.js', '/js/escena2d.js',
  '/vendor/mindar-image-aframe.prod.js', '/assets/targets.mind', '/assets/retablo.png', '/manifest.webmanifest'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE)).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api') || url.pathname.startsWith('/r/') || e.request.headers.has('range')) return;
  // Red primero, caché como respaldo sin conexión
  e.respondWith(fetch(e.request).then((r) => { if (r.ok && (url.origin === location.origin || url.hostname.endsWith('cdnjs.cloudflare.com') || url.hostname === 'cdn.jsdelivr.net')) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); } return r; })
    .catch(() => caches.match(e.request)));
});
