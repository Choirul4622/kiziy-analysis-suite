/**
 * KIZIY Analysis Suite — Service Worker (sw.js)
 * ==============================================
 * Menangani:
 * 1. Cache Strategy: Cache-First untuk aset statis, Network-First untuk API
 * 2. Background Sync: Memproses sync_queue saat koneksi pulih
 * 3. Push Notifications (dasar, bisa dikembangkan)
 *
 * Cache Strategy:
 * - STATIC_CACHE  : App shell (HTML, CSS, JS, icons) — Cache-First
 * - DYNAMIC_CACHE : Data dinamis — Network-First dengan fallback
 *
 * Background Sync:
 * - Tag: 'kiziy-sync'
 * - Dipicu oleh SyncManager.register() dari queue.js
 * - Saat sync event diterima, SW memberi tahu halaman untuk menjalankan flush()
 */

const APP_VERSION = 'v1.0.0';
const STATIC_CACHE  = `kiziy-static-${APP_VERSION}`;
const DYNAMIC_CACHE = `kiziy-dynamic-${APP_VERSION}`;

// ─── Aset yang di-cache saat install ─────────────────────────────────────────
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/css/main.css',
  '/css/components.css',
  '/css/tools.css',
  '/js/app.js',
  '/js/router.js',
  '/js/db/idb.js',
  '/js/db/schema.js',
  '/js/sync/queue.js',
  '/js/sync/api.js',
  '/js/utils/media.js',
  '/js/utils/pdf.js',
  '/js/utils/ui.js',
  '/js/tools/pareto.js',
  '/js/tools/abc.js',
  '/js/tools/fishbone.js',
  '/js/tools/eisenhower.js',
  '/js/tools/kano.js',
  '/assets/icons/icon-192.png',
  '/assets/icons/icon-512.png',
];

// ─── Install Event ────────────────────────────────────────────────────────────
// Dipanggil saat SW baru pertama kali diinstall.
// Cache semua static assets agar app bisa berjalan offline.
self.addEventListener('install', (event) => {
  console.log('[SW] Install — versi:', APP_VERSION);

  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => {
      console.log('[SW] Pre-caching static assets...');
      return cache.addAll(STATIC_ASSETS);
    }).then(() => {
      // Paksa SW baru langsung aktif tanpa menunggu tab lama ditutup
      return self.skipWaiting();
    })
  );
});

// ─── Activate Event ───────────────────────────────────────────────────────────
// Bersihkan cache lama dari versi sebelumnya.
self.addEventListener('activate', (event) => {
  console.log('[SW] Activate — versi:', APP_VERSION);

  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames
          .filter((name) => name !== STATIC_CACHE && name !== DYNAMIC_CACHE)
          .map((name) => {
            console.log('[SW] Menghapus cache lama:', name);
            return caches.delete(name);
          })
      );
    }).then(() => {
      // Ambil alih semua tab yang sudah terbuka
      return self.clients.claim();
    })
  );
});

// ─── Fetch Event ─────────────────────────────────────────────────────────────
// Intersep semua network request dan terapkan caching strategy.
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // Skip non-GET requests (POST ke GAS tidak di-cache)
  if (request.method !== 'GET') return;

  // Skip cross-origin requests (kecuali fonts Google)
  const isGoogleFont = url.hostname === 'fonts.googleapis.com'
    || url.hostname === 'fonts.gstatic.com';

  if (url.origin !== self.location.origin && !isGoogleFont) return;

  // ── Static Assets: Cache-First ─────────────────────────────────────────
  // Jika request ke static asset, utamakan dari cache.
  const isStaticAsset = STATIC_ASSETS.some(
    (asset) => url.pathname === asset || url.pathname === asset + '/'
  ) || isGoogleFont;

  if (isStaticAsset) {
    event.respondWith(cacheFirst(request));
    return;
  }

  // ── Dynamic Content: Network-First ─────────────────────────────────────
  // Untuk konten dinamis, utamakan network; fallback ke cache.
  event.respondWith(networkFirst(request));
});

/**
 * Cache-First Strategy:
 * 1. Cek cache → jika ada, kembalikan dari cache
 * 2. Jika tidak ada, fetch dari network dan simpan ke cache
 */
async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;

  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      const cache = await caches.open(STATIC_CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    // Fallback untuk navigasi: kembalikan index.html
    if (request.destination === 'document') {
      return caches.match('/index.html');
    }
    return new Response('Aset tidak tersedia offline.', { status: 503 });
  }
}

/**
 * Network-First Strategy:
 * 1. Coba fetch dari network
 * 2. Jika berhasil, simpan ke dynamic cache
 * 3. Jika gagal (offline), ambil dari cache
 */
async function networkFirst(request) {
  try {
    const response = await fetch(request);
    if (response && response.status === 200) {
      const cache = await caches.open(DYNAMIC_CACHE);
      cache.put(request, response.clone());
    }
    return response;
  } catch {
    const cached = await caches.match(request);
    if (cached) return cached;

    if (request.destination === 'document') {
      return caches.match('/index.html');
    }
    return new Response(
      JSON.stringify({ error: 'Tidak ada koneksi internet.' }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

// ─── Background Sync Event ────────────────────────────────────────────────────
/**
 * Dipanggil oleh browser saat koneksi pulih dan ada sync tag terdaftar.
 * SW tidak bisa mengakses IndexedDB dari SyncQueue langsung karena
 * SyncQueue menggunakan import ES Module. Sebagai gantinya, SW memberi tahu
 * semua halaman aktif untuk menjalankan flush.
 *
 * Tag yang didukung: 'kiziy-sync'
 */
self.addEventListener('sync', (event) => {
  console.log('[SW] Background Sync event diterima, tag:', event.tag);

  if (event.tag === 'kiziy-sync') {
    event.waitUntil(
      // Kirim pesan ke semua tab/window yang aktif
      self.clients.matchAll({ type: 'window' }).then((clients) => {
        if (clients.length === 0) {
          console.log('[SW] Tidak ada halaman aktif untuk di-notify.');
          return;
        }

        clients.forEach((client) => {
          client.postMessage({
            type: 'BACKGROUND_SYNC',
            tag: 'kiziy-sync',
          });
          console.log('[SW] Notifikasi BACKGROUND_SYNC dikirim ke halaman.');
        });
      })
    );
  }
});

// ─── Message Handler ──────────────────────────────────────────────────────────
/**
 * Menerima pesan dari halaman utama.
 * Digunakan untuk komunikasi dua arah antara halaman dan SW.
 */
self.addEventListener('message', (event) => {
  const { type, data } = event.data || {};

  switch (type) {
    case 'SKIP_WAITING':
      // Dipanggil saat ada update SW baru — aktifkan segera
      self.skipWaiting();
      break;

    case 'CACHE_URLS':
      // Halaman meminta SW untuk meng-cache URL tertentu
      if (Array.isArray(data?.urls)) {
        caches.open(DYNAMIC_CACHE).then((cache) => cache.addAll(data.urls));
      }
      break;

    default:
      break;
  }
});
