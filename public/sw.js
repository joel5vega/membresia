/* =========================================================
   Service Worker — Membresía
   - SPA: network-first con fallback a cache (evita HTML viejo)
   - Assets con hash: cache-first (son inmutables)
   - Firebase/API: network-first sin cachear respuestas opacas
   - Limpia caches viejos en activate
   - No intercepta el propio sw.js ni rutas de Vite
   ========================================================= */

const CACHE_NAME = 'membresia-v4';           // 👈 SÚBELO en cada release
const CACHE_ALLOWLIST = [
  self.registration.scope,                   // /membresia/
  `${self.registration.scope}index.html`,
];

/* ---------------- install ---------------- */
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      // Cachea el shell; si falla una, no rompe la instalación
      Promise.allSettled(CACHE_ALLOWLIST.map((u) => cache.add(u)))
    ).then(() => self.skipWaiting())          // activa el nuevo SW de inmediato
  );
});

/* ---------------- activate ---------------- */
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== CACHE_NAME)
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())       // toma control de las pestañas abiertas
  );
});

/* ---------------- helpers ---------------- */
function isViteInternal(url) {
  return (
    url.pathname.includes('/@vite') ||
    url.pathname.includes('/__vite') ||
    url.pathname.includes('/@fs/') ||
    url.pathname.includes('/@react-refresh') ||
    url.pathname.includes('/node_modules/vite/') ||
    url.pathname.includes('/src/') ||          // en prod no existe, pero por si acaso
    url.searchParams.has('token')
  );
}

function isFirebaseOrApi(url) {
  return (
    url.pathname.includes('/api/') ||
    url.hostname.includes('firebaseio.com') ||
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('firestore.googleapis.com') ||
    url.hostname.includes('identitytoolkit.googleapis.com') ||
    url.hostname.includes('securetoken.googleapis.com')
  );
}

function isHashedAsset(url) {
  // Vite genera /assets/index-<hash>.js|css
  return /\/assets\/.+-[A-Za-z0-9_-]{6,}\.(js|css|woff2?|png|jpe?g|svg|webp)$/.test(url.pathname);
}

/* ---------------- fetch ---------------- */
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Solo http(s) y GET
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;
  if (request.method !== 'GET') return;

  // Nunca interceptar el propio SW ni internals de Vite
  if (url.pathname.endsWith('/sw.js')) return;
  if (isViteInternal(url)) return;

  // ---------- Navegación (HTML / SPA) → network-first ----------
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          // Guarda copia fresca del shell
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(() =>
          caches.match(request).then(
            (cached) => cached || caches.match(self.registration.scope)
          )
        )
    );
    return;
  }

  // ---------- Firebase / API → network-first, sin cachear opacas ----------
  if (isFirebaseOrApi(url)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then(
            (cached) =>
              cached ||
              new Response(JSON.stringify({ error: 'Offline' }), {
                status: 503,
                headers: { 'Content-Type': 'application/json' },
              })
          )
        )
    );
    return;
  }

  // ---------- Assets con hash → cache-first ----------
  if (isHashedAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          // Solo cachear respuestas válidas y no opacas
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        });
      })
    );
    return;
  }

  // ---------- Resto (fuentes, imágenes públicas, etc.) → stale-while-revalidate ----------
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached || new Response('Offline', { status: 503 }));
      return cached || network;
    })
  );
});