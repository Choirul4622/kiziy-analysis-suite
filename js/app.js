/**
 * KIZIY Analysis Suite — App Entry Point (app.js)
 * =================================================
 * Menginisialisasi semua subsistem: DB, SyncQueue, SW, Router.
 * Di-load sebagai module ES oleh index.html.
 */

import { DB } from './db/idb.js';
import { SyncQueue } from './sync/queue.js';
import { GasAPI } from './sync/api.js';
import { Router } from './router.js';
import {
  initConnectivityIndicator,
  updateSyncBadge,
  showToast,
} from './utils/ui.js';

// ─── Konfigurasi Default ──────────────────────────────────────────────────────
// URL GAS Web App yang sudah di-deploy. Disimpan ke IndexedDB saat pertama kali
// app dibuka. User bisa mengubahnya di halaman Pengaturan jika perlu.
const DEFAULT_GAS_URL = 'https://script.google.com/macros/s/AKfycbwMkDWdN34m2bD2k5jWvDD607weCveNiSb3loSnkZGToU3Zfxhd6M95WA2r-0W7mSeD/exec';
const DEFAULT_DRIVE_FOLDER_ID = '1BWZPL9J_qQvNX0i_XEvWeoXivJJ7jAvn';


// ─── Inisialisasi Aplikasi ────────────────────────────────────────────────────

async function init() {
  console.log('🚀 KIZIY Analysis Suite — Inisialisasi...');

  try {
    // 1. Buka koneksi IndexedDB
    await DB.open();
    console.log('✓ IndexedDB terbuka');

    // 2. Registrasi Service Worker
    await registerServiceWorker();

    // 3. Inisialisasi indikator koneksi di UI
    initConnectivityIndicator();

    // 4. Setup sync queue listener untuk update badge
    SyncQueue.onQueueChange(({ pendingCount }) => {
      updateSyncBadge({ pendingCount });
    });

    // 5. Dengarkan pesan dari Service Worker (Background Sync)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (event) => {
        const { type } = event.data || {};
        if (type === 'BACKGROUND_SYNC') {
          console.log('[App] Background Sync dipicu oleh SW...');
          SyncQueue.flush();
        }
      });
    }

    // 6. Inisialisasi Router
    Router.init();

    // 7. Flush queue jika sedang online saat pertama buka
    if (navigator.onLine) {
      const pendingCount = await SyncQueue.getPendingCount();
      if (pendingCount > 0) {
        console.log(`[App] Ada ${pendingCount} item pending, memulai sync...`);
        SyncQueue.flush();
      }
    }

    // 8. Set default GAS URL jika belum pernah dikonfigurasi
    const gasUrl = await DB.getConfig('gasUrl');
    if (!gasUrl) {
      // Simpan URL default ke IndexedDB agar langsung bisa dipakai
      await DB.setConfig('gasUrl', DEFAULT_GAS_URL);
      await DB.setConfig('driveFolderId', DEFAULT_DRIVE_FOLDER_ID);
      console.log('✓ Konfigurasi default GAS URL tersimpan.');
    }

    console.log('✓ KIZIY Analysis Suite siap!');
  } catch (err) {
    console.error('✗ Gagal menginisialisasi app:', err);
    document.getElementById('app-root').innerHTML = `
      <div class="error-state">
        <h2>Gagal memuat aplikasi</h2>
        <p>${err.message}</p>
        <button onclick="location.reload()">Coba Lagi</button>
      </div>
    `;
  }
}

// ─── Service Worker Registration ─────────────────────────────────────────────

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    console.warn('[SW] Service Worker tidak didukung di browser ini.');
    return;
  }

  try {
    const registration = await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
    });

    console.log('[SW] Service Worker terdaftar, scope:', registration.scope);

    // Deteksi SW baru yang menunggu aktivasi
    registration.addEventListener('updatefound', () => {
      const newWorker = registration.installing;
      if (!newWorker) return;

      newWorker.addEventListener('statechange', () => {
        if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
          // Ada update baru tersedia
          showToast(
            'Update tersedia! Muat ulang untuk mendapatkan versi terbaru.',
            'info',
            0
          );
        }
      });
    });
  } catch (err) {
    console.warn('[SW] Gagal mendaftarkan Service Worker:', err.message);
  }
}

// ─── Bootstrap ────────────────────────────────────────────────────────────────

// Tunggu DOM siap sebelum inisialisasi
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}

// Expose ke global untuk debugging di console browser
window.__KIZIY__ = { DB, SyncQueue, GasAPI };
