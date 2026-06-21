/**
 * KIZIY Analysis Suite — PDF Utility (pdf.js)
 * ============================================
 * Menangani permintaan generate PDF ke GAS dan membuka/download hasilnya.
 */

import { DB } from '../db/idb.js';
import { SyncQueue } from '../sync/queue.js';
import { showToast, showLoader, hideLoader } from './ui.js';

/**
 * Meminta backend GAS untuk men-generate PDF rekap analisis.
 * Jika offline, operasi di-queue. Jika online, langsung request.
 *
 * @param {Object} options
 * @param {number} [options.projectLocalId]  - localId proyek (IndexedDB)
 * @param {string} [options.projectRemoteId] - remoteId proyek (GAS/Sheets)
 * @param {number} [options.analysisLocalId] - localId analisis (IndexedDB)
 * @param {string} [options.analysisRemoteId] - remoteId analisis (GAS/Sheets)
 * @param {string} options.reportType - 'project' | 'analysis' | 'summary'
 * @param {string} [options.title]    - Judul laporan untuk nama file PDF
 * @returns {Promise<{pdfUrl: string|null, queued: boolean}>}
 */
export async function requestPDFGeneration(options) {
  const {
    projectLocalId,
    projectRemoteId,
    analysisLocalId,
    analysisRemoteId,
    reportType = 'analysis',
    title = 'Laporan KIZIY',
  } = options;

  // Buat record laporan lokal terlebih dahulu
  const reportRecord = {
    projectId: projectLocalId || null,
    analysisId: analysisLocalId || null,
    reportType,
    title,
    pdfUrl: null,
    status: 'pending',
    createdAt: new Date().toISOString(),
  };

  const reportLocalId = await DB.add('reports', reportRecord);

  const payload = {
    localId: reportLocalId,
    projectId: projectRemoteId || null,
    analysisId: analysisRemoteId || null,
    reportType,
    title,
    requestedAt: new Date().toISOString(),
  };

  if (!navigator.onLine) {
    // ── Offline: masukkan ke queue ────────────────────────────────────────
    await SyncQueue.enqueue('reports', 'GENERATE_PDF', payload);
    showToast(
      'Permintaan PDF akan diproses saat koneksi tersedia.',
      'info'
    );
    return { pdfUrl: null, queued: true };
  }

  // ── Online: request langsung ke GAS ──────────────────────────────────────
  showLoader('Membuat laporan PDF...');

  try {
    await SyncQueue.enqueue('reports', 'GENERATE_PDF', payload);
    // flush() sudah dipanggil otomatis oleh enqueue() saat online

    // Poll record lokal sampai pdfUrl terisi (maks 60 detik)
    const pdfUrl = await _waitForPdfUrl(reportLocalId, 60000);
    hideLoader();

    if (pdfUrl) {
      showToast('Laporan PDF berhasil dibuat!', 'success');
      return { pdfUrl, queued: false };
    } else {
      showToast('Laporan sedang diproses, silakan cek nanti.', 'info');
      return { pdfUrl: null, queued: true };
    }
  } catch (err) {
    hideLoader();
    showToast(`Gagal membuat PDF: ${err.message}`, 'error');
    return { pdfUrl: null, queued: false };
  }
}

/**
 * Membuka URL PDF di tab baru.
 * @param {string} url - URL Google Drive yang bisa dibuka publik
 */
export function openPDF(url) {
  if (!url) {
    showToast('URL PDF tidak tersedia.', 'error');
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/**
 * Trigger download PDF dari URL.
 * @param {string} url
 * @param {string} [filename]
 */
export function downloadPDF(url, filename = 'laporan-kiziy.pdf') {
  if (!url) {
    showToast('URL PDF tidak tersedia.', 'error');
    return;
  }
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.target = '_blank';
  link.click();
}

/**
 * Polling lokal: tunggu sampai record laporan memiliki pdfUrl.
 * @param {number} localId
 * @param {number} timeoutMs
 * @returns {Promise<string|null>}
 */
function _waitForPdfUrl(localId, timeoutMs) {
  return new Promise((resolve) => {
    const start = Date.now();
    const interval = setInterval(async () => {
      const record = await DB.get('reports', localId);
      if (record?.pdfUrl) {
        clearInterval(interval);
        resolve(record.pdfUrl);
      } else if (Date.now() - start >= timeoutMs) {
        clearInterval(interval);
        resolve(null);
      }
    }, 2000); // cek setiap 2 detik
  });
}
