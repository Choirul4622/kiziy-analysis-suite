/**
 * KIZIY Analysis Suite — Sync Queue Manager (queue.js)
 * =====================================================
 * Mengelola antrean sinkronisasi antara IndexedDB (lokal) dan GAS (backend).
 *
 * Alur Kerja:
 *  1. Setiap operasi CRUD memanggil SyncQueue.enqueue() → data masuk sync_queue
 *  2. Saat online, SyncQueue.flush() memproses antrean FIFO
 *  3. Item sukses dihapus dari queue; item gagal di-increment attempts
 *  4. Setelah MAX_ATTEMPTS kali gagal, item ditandai 'failed'
 *
 * Trigger:
 *  - Event 'online' pada window
 *  - Background Sync API via Service Worker (tag: 'kiziy-sync')
 *  - Manual: SyncQueue.flush()
 */

import { DB } from '../db/idb.js';
import { GasAPI } from './api.js';

const MAX_ATTEMPTS = 3;         // Maks percobaan sebelum item ditandai 'failed'
const RETRY_DELAY_MS = 2000;    // Jeda antar item saat flush (ms)

/**
 * @typedef {Object} QueueItem
 * @property {number}  queueId    - Auto-increment primary key
 * @property {string}  entity     - 'projects' | 'analyses' | 'media' | 'reports'
 * @property {string}  operation  - 'CREATE' | 'UPDATE' | 'DELETE' | 'UPLOAD_MEDIA' | 'GENERATE_PDF'
 * @property {Object}  payload    - Data yang dikirim ke GAS
 * @property {string}  status     - 'pending' | 'processing' | 'done' | 'failed'
 * @property {number}  attempts   - Jumlah percobaan yang sudah dilakukan
 * @property {string}  createdAt  - Timestamp ISO
 * @property {string}  [error]    - Pesan error terakhir (jika ada)
 */

// ─── Flag untuk mencegah flush berjalan ganda ─────────────────────────────────
let _isFlushing = false;

// ─── Callback notifikasi (opsional, untuk update UI) ─────────────────────────
let _onQueueChange = null;

/**
 * Mendaftarkan callback yang dipanggil setiap queue berubah.
 * @param {Function} callback
 */
function onQueueChange(callback) {
  _onQueueChange = callback;
}

/**
 * Memanggil callback notifikasi jika sudah terdaftar.
 */
async function _notifyChange() {
  if (_onQueueChange) {
    const pending = await getPendingCount();
    _onQueueChange({ pendingCount: pending });
  }
}

// ─── Core Operations ──────────────────────────────────────────────────────────

/**
 * Menambahkan operasi ke dalam sync_queue di IndexedDB.
 *
 * @param {string} entity - Nama resource ('projects', 'analyses', dll.)
 * @param {string} operation - Jenis operasi ('CREATE', 'UPDATE', 'DELETE', dll.)
 * @param {Object} payload - Data yang akan dikirim ke GAS backend
 * @returns {Promise<number>} queueId dari item yang ditambahkan
 *
 * @example
 * await SyncQueue.enqueue('analyses', 'CREATE', {
 *   toolType: 'pareto',
 *   title: 'Analisis Q1 2025',
 *   items: [...],
 * });
 */
async function enqueue(entity, operation, payload) {
  const item = {
    entity,
    operation,
    payload,
    status: 'pending',
    attempts: 0,
    createdAt: new Date().toISOString(),
    error: null,
  };

  const queueId = await DB.add('sync_queue', item);
  console.log(`[SyncQueue] Enqueued → ${operation} ${entity} (queueId: ${queueId})`);

  await _notifyChange();

  // Coba trigger sync segera jika sedang online
  if (navigator.onLine && !_isFlushing) {
    // Delay kecil agar caller bisa selesai dulu
    setTimeout(() => flush(), 100);
  } else if ('serviceWorker' in navigator && 'SyncManager' in window) {
    // Daftarkan Background Sync jika SW tersedia
    try {
      const reg = await navigator.serviceWorker.ready;
      await reg.sync.register('kiziy-sync');
      console.log('[SyncQueue] Background Sync terdaftar.');
    } catch (e) {
      console.warn('[SyncQueue] Background Sync tidak didukung:', e.message);
    }
  }

  return queueId;
}

/**
 * Memproses semua item 'pending' di sync_queue secara berurutan (FIFO).
 * Dipanggil saat online, baik dari event listener maupun Service Worker.
 *
 * @returns {Promise<void>}
 */
async function flush() {
  if (_isFlushing) {
    console.log('[SyncQueue] Flush sudah berjalan, skip.');
    return;
  }

  if (!navigator.onLine) {
    console.log('[SyncQueue] Offline, flush ditunda.');
    return;
  }

  _isFlushing = true;
  console.log('[SyncQueue] Memulai flush...');

  try {
    // Ambil semua item berstatus 'pending' dengan attempts < MAX_ATTEMPTS
    const allItems = await DB.getAllByIndex('sync_queue', 'status', 'pending');
    const items = allItems
      .filter((i) => i.attempts < MAX_ATTEMPTS)
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt)); // FIFO

    if (items.length === 0) {
      console.log('[SyncQueue] Tidak ada item pending.');
      return;
    }

    console.log(`[SyncQueue] Memproses ${items.length} item...`);

    for (const item of items) {
      await _processItem(item);

      // Delay kecil antar item untuk mengurangi beban server
      if (items.indexOf(item) < items.length - 1) {
        await _sleep(RETRY_DELAY_MS);
      }
    }

    console.log('[SyncQueue] Flush selesai.');
  } catch (err) {
    console.error('[SyncQueue] Flush error:', err);
  } finally {
    _isFlushing = false;
    await _notifyChange();
  }
}

/**
 * Memproses satu item dari antrean.
 * @param {QueueItem} item
 */
async function _processItem(item) {
  console.log(`[SyncQueue] Memproses queueId=${item.queueId}: ${item.operation} ${item.entity}`);

  // Update status → processing
  await DB.update('sync_queue', {
    ...item,
    status: 'processing',
    attempts: item.attempts + 1,
  });

  try {
    // ── Kirim ke GAS berdasarkan operasi ─────────────────────────────────
    let response;

    switch (item.operation) {
      case 'CREATE':
        response = await GasAPI.create(item.entity, item.payload);
        break;
      case 'UPDATE':
        response = await GasAPI.update(item.entity, item.payload);
        break;
      case 'DELETE':
        response = await GasAPI.delete(item.entity, item.payload.remoteId);
        break;
      case 'UPLOAD_MEDIA':
        response = await GasAPI.uploadMedia(item.payload);
        break;
      case 'GENERATE_PDF':
        response = await GasAPI.generatePDF(item.payload);
        break;
      default:
        throw new Error(`Operasi tidak dikenal: ${item.operation}`);
    }

    // ── Berhasil: update record lokal dengan remoteId dari GAS ───────────
    if (response && response.success) {
      await _onSyncSuccess(item, response);

      // Hapus dari queue
      await DB.remove('sync_queue', item.queueId);
      console.log(`[SyncQueue] ✓ Berhasil (queueId: ${item.queueId})`);
    } else {
      throw new Error(response?.message || 'Response GAS tidak valid');
    }
  } catch (err) {
    console.error(`[SyncQueue] ✗ Gagal (queueId: ${item.queueId}):`, err.message);
    await _onSyncFailure(item, err.message);
  }
}

/**
 * Dipanggil setelah sinkronisasi berhasil.
 * Memperbarui record lokal dengan remoteId yang diterima dari GAS.
 * @param {QueueItem} item
 * @param {Object} response - Response sukses dari GAS { success, remoteId, data }
 */
async function _onSyncSuccess(item, response) {
  // Jika GAS mengembalikan remoteId baru (untuk CREATE), update record lokal
  if (response.remoteId && item.payload.localId) {
    try {
      await DB.update(item.entity, {
        localId: item.payload.localId,
        remoteId: response.remoteId,
        status: 'synced',
      });
    } catch (e) {
      // Record lokal mungkin sudah dihapus, abaikan
      console.warn('[SyncQueue] Gagal update remoteId lokal:', e.message);
    }
  }

  // Untuk UPLOAD_MEDIA: simpan driveUrl ke record media lokal
  if (item.operation === 'UPLOAD_MEDIA' && response.driveUrl && item.payload.localId) {
    await DB.update('media', {
      localId: item.payload.localId,
      driveUrl: response.driveUrl,
      status: 'synced',
    });
  }

  // Untuk GENERATE_PDF: simpan pdfUrl ke record laporan lokal
  if (item.operation === 'GENERATE_PDF' && response.pdfUrl && item.payload.localId) {
    await DB.update('reports', {
      localId: item.payload.localId,
      pdfUrl: response.pdfUrl,
      status: 'synced',
    });
  }
}

/**
 * Dipanggil setelah sinkronisasi gagal.
 * Menandai item dengan status 'failed' jika sudah melebihi MAX_ATTEMPTS.
 * @param {QueueItem} item
 * @param {string} errorMessage
 */
async function _onSyncFailure(item, errorMessage) {
  const currentAttempts = item.attempts; // sudah di-increment sebelum proses
  const newStatus = currentAttempts >= MAX_ATTEMPTS ? 'failed' : 'pending';

  await DB.update('sync_queue', {
    ...item,
    status: newStatus,
    error: errorMessage,
  });

  if (newStatus === 'failed') {
    console.error(`[SyncQueue] Item ${item.queueId} ditandai 'failed' setelah ${MAX_ATTEMPTS}x percobaan.`);
  }
}

// ─── Utility ──────────────────────────────────────────────────────────────────

/**
 * Menghitung jumlah item 'pending' di queue.
 * @returns {Promise<number>}
 */
async function getPendingCount() {
  const items = await DB.getAllByIndex('sync_queue', 'status', 'pending');
  return items.length;
}

/**
 * Menghitung jumlah item 'failed' di queue.
 * @returns {Promise<number>}
 */
async function getFailedCount() {
  const items = await DB.getAllByIndex('sync_queue', 'status', 'failed');
  return items.length;
}

/**
 * Mengambil semua item dari queue (untuk UI debug/monitoring).
 * @returns {Promise<QueueItem[]>}
 */
async function getAllItems() {
  return DB.getAll('sync_queue');
}

/**
 * Retry semua item yang berstatus 'failed'.
 * Reset attempts dan status ke 'pending', lalu trigger flush.
 * @returns {Promise<void>}
 */
async function retryFailed() {
  const failedItems = await DB.getAllByIndex('sync_queue', 'status', 'failed');
  for (const item of failedItems) {
    await DB.update('sync_queue', {
      ...item,
      status: 'pending',
      attempts: 0,
      error: null,
    });
  }
  console.log(`[SyncQueue] ${failedItems.length} item direset untuk retry.`);
  await flush();
}

/**
 * Menghapus semua item yang sudah selesai ('done') dari queue.
 * @returns {Promise<void>}
 */
async function clearCompleted() {
  const doneItems = await DB.getAllByIndex('sync_queue', 'status', 'done');
  for (const item of doneItems) {
    await DB.remove('sync_queue', item.queueId);
  }
}

/**
 * Utility: sleep async
 * @param {number} ms
 */
function _sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ─── Online Event Listener ────────────────────────────────────────────────────
// Saat browser mendeteksi koneksi kembali, otomatis trigger flush.
window.addEventListener('online', () => {
  console.log('[SyncQueue] Koneksi kembali online. Memulai sync...');
  flush();
});

window.addEventListener('offline', () => {
  console.log('[SyncQueue] Koneksi terputus. Operasi akan di-queue.');
});

// ─── Export Public API ────────────────────────────────────────────────────────
export const SyncQueue = {
  enqueue,
  flush,
  getPendingCount,
  getFailedCount,
  getAllItems,
  retryFailed,
  clearCompleted,
  onQueueChange,
};
