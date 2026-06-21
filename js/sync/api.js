/**
 * KIZIY Analysis Suite — GAS API Client (api.js)
 * ===============================================
 * Mengelola semua komunikasi HTTP ke Google Apps Script Web App.
 *
 * Catatan Penting:
 * - GAS Web App hanya mendukung POST untuk data (doPost) dan GET untuk query (doGet).
 * - Semua request menggunakan Content-Type: text/plain karena GAS memiliki
 *   batasan CORS yang ketat saat menggunakan 'application/json'.
 * - Timeout diimplementasikan manual menggunakan AbortController.
 * - GAS_BASE_URL diambil dari IndexedDB (config: 'gasUrl') agar bisa dikonfigurasi user.
 */

import { DB } from '../db/idb.js';

const DEFAULT_TIMEOUT_MS = 30000; // 30 detik (GAS bisa lambat saat cold start)

// Cache URL agar tidak perlu query DB setiap request
let _gasUrl = null;

/**
 * Mendapatkan URL GAS dari konfigurasi lokal.
 * @returns {Promise<string>}
 */
async function _getGasUrl() {
  if (_gasUrl) return _gasUrl;
  _gasUrl = await DB.getConfig('gasUrl');
  if (!_gasUrl) {
    throw new Error(
      'GAS URL belum dikonfigurasi. Silakan atur URL di Pengaturan aplikasi.'
    );
  }
  return _gasUrl;
}

/**
 * Menginvalidasi cache URL (dipanggil saat user mengubah GAS URL di Settings).
 */
function invalidateUrlCache() {
  _gasUrl = null;
}

/**
 * Mengirim request POST ke GAS dengan timeout.
 * @param {Object} body - Payload yang akan di-stringify
 * @returns {Promise<Object>} - Parsed JSON response dari GAS
 */
async function _post(body) {
  const url = await _getGasUrl();
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: 'POST',
      // GAS mengharuskan Content-Type: text/plain agar tidak kena CORS preflight
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const data = await response.json();
    return data;
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error('Request timeout — GAS tidak merespons dalam 30 detik.');
    }
    throw err;
  }
}

/**
 * Mengirim request GET ke GAS.
 * @param {Object} params - Query parameters
 * @returns {Promise<Object>}
 */
async function _get(params = {}) {
  const baseUrl = await _getGasUrl();
  const url = new URL(baseUrl);

  Object.entries(params).forEach(([key, val]) => {
    url.searchParams.append(key, val);
  });

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS);

  try {
    const response = await fetch(url.toString(), {
      method: 'GET',
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    return await response.json();
  } catch (err) {
    clearTimeout(timeoutId);
    if (err.name === 'AbortError') {
      throw new Error('Request timeout.');
    }
    throw err;
  }
}

// ─── CRUD API Methods ─────────────────────────────────────────────────────────

/**
 * Membuat record baru di GAS/Sheets.
 * @param {string} entity - 'projects' | 'analyses' | dll.
 * @param {Object} data - Data record tanpa localId
 * @returns {Promise<{success: boolean, remoteId: string, message?: string}>}
 */
function create(entity, data) {
  return _post({
    action: 'CREATE',
    entity,
    data,
  });
}

/**
 * Memperbarui record yang sudah ada di GAS/Sheets.
 * @param {string} entity
 * @param {Object} data - Harus menyertakan remoteId
 * @returns {Promise<{success: boolean, message?: string}>}
 */
function update(entity, data) {
  return _post({
    action: 'UPDATE',
    entity,
    data,
  });
}

/**
 * Menghapus record dari GAS/Sheets.
 * @param {string} entity
 * @param {string} remoteId - ID record di Sheets
 * @returns {Promise<{success: boolean, message?: string}>}
 */
function deleteRecord(entity, remoteId) {
  return _post({
    action: 'DELETE',
    entity,
    data: { remoteId },
  });
}

/**
 * Mengunggah media dalam format Base64 ke Google Drive melalui GAS.
 * @param {Object} payload
 * @param {string} payload.base64Data - Data gambar dalam format Base64
 * @param {string} payload.mimeType - MIME type gambar (e.g., 'image/jpeg')
 * @param {string} payload.fileName - Nama file
 * @param {string} payload.analysisId - remoteId analisis terkait (opsional)
 * @returns {Promise<{success: boolean, driveUrl: string, remoteId: string}>}
 */
function uploadMedia(payload) {
  return _post({
    action: 'UPLOAD_MEDIA',
    entity: 'media',
    data: payload,
  });
}

/**
 * Meminta GAS men-generate PDF rekap untuk sebuah proyek atau analisis.
 * @param {Object} payload
 * @param {string} payload.projectId - remoteId proyek (opsional)
 * @param {string} payload.analysisId - remoteId analisis (opsional)
 * @param {string} payload.reportType - 'project' | 'analysis' | 'summary'
 * @returns {Promise<{success: boolean, pdfUrl: string, remoteId: string}>}
 */
function generatePDF(payload) {
  return _post({
    action: 'GENERATE_PDF',
    entity: 'reports',
    data: payload,
  });
}

/**
 * Mengambil data terbaru dari GAS (untuk inisialisasi / full sync).
 * @param {string} entity
 * @param {Object} filters - Filter opsional (e.g., { projectId: 'abc' })
 * @returns {Promise<{success: boolean, data: Object[]}>}
 */
function fetchAll(entity, filters = {}) {
  return _get({
    action: 'GET_ALL',
    entity,
    ...filters,
  });
}

/**
 * Health check ke GAS — memastikan endpoint bisa dijangkau.
 * @returns {Promise<{success: boolean, version: string}>}
 */
function ping() {
  return _get({ action: 'PING' });
}

// ─── Export Public API ────────────────────────────────────────────────────────
export const GasAPI = {
  create,
  update,
  delete: deleteRecord,
  uploadMedia,
  generatePDF,
  fetchAll,
  ping,
  invalidateUrlCache,
};
