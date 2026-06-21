/**
 * ═══════════════════════════════════════════════════════════════════════════════
 *  KIZIY Analysis Suite — Google Apps Script Backend (Code.gs)
 * ═══════════════════════════════════════════════════════════════════════════════
 *
 *  Deploy sebagai: Web App
 *  Execute as    : Me (akun Google yang memiliki Sheets & Drive)
 *  Who has access: Anyone (agar Frontend bisa mengaksesnya tanpa login)
 *
 *  SETUP WAJIB:
 *  1. Buat Google Spreadsheet baru, copy Spreadsheet ID ke konstanta SPREADSHEET_ID
 *  2. Buat folder di Google Drive, copy Folder ID ke DRIVE_FOLDER_ID
 *  3. Deploy → New Deployment → Web App
 *  4. Salin URL deployment ke Pengaturan aplikasi frontend
 *
 *  STRUKTUR SHEET (Tab):
 *  - projects    : id, name, description, status, createdAt, updatedAt
 *  - analyses    : id, projectId, toolType, title, description, data (JSON),
 *                  status, createdAt, updatedAt
 *  - media       : id, analysisId, fileName, mimeType, driveUrl, driveFileId,
 *                  sizeBytes, createdAt
 *  - reports     : id, projectId, analysisId, reportType, title, pdfUrl,
 *                  driveFileId, createdAt
 *
 * ═══════════════════════════════════════════════════════════════════════════════
 */

// ─── Konfigurasi ──────────────────────────────────────────────────────────────

/** @const {string} ID Google Spreadsheet yang digunakan sebagai database */
var SPREADSHEET_ID = '1fTY4IoX-CxsKoatjlnvbAkUSmXxro7IDOgGyrOFfE44';

/** @const {string} ID folder Google Drive untuk media & laporan PDF */
var DRIVE_FOLDER_ID = '1BWZPL9J_qQvNX0i_XEvWeoXivJJ7jAvn';

/** @const {string} Versi backend (dikembalikan saat PING) */
var BACKEND_VERSION = '1.0.0';

/** @const {number} Timeout LockService dalam milidetik */
var LOCK_TIMEOUT_MS = 15000;

/** @const {number} Batas maksimum request body (30MB) */
var MAX_PAYLOAD_BYTES = 30 * 1024 * 1024;


// ═══════════════════════════════════════════════════════════════════════════════
//  ENTRY POINTS: doGet & doPost
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Menangani GET request dari Frontend.
 * Digunakan untuk:
 * - PING (health check)
 * - GET_ALL (mengambil semua record suatu entitas)
 *
 * @param {GoogleAppsScript.Events.DoGet} e - Event object dari GAS
 * @returns {GoogleAppsScript.Content.TextOutput} JSON response
 */
function doGet(e) {
  try {
    var params = e.parameter || {};
    var action = params.action || 'PING';

    Logger.log('[GET] Action: ' + action + ', Params: ' + JSON.stringify(params));

    var result;
    switch (action) {

      case 'PING':
        result = { success: true, version: BACKEND_VERSION, timestamp: new Date().toISOString() };
        break;

      case 'GET_ALL':
        // Validasi entitas yang diizinkan
        var allowed = ['projects', 'analyses', 'media', 'reports'];
        if (!params.entity || allowed.indexOf(params.entity) === -1) {
          throw new Error('Entitas tidak valid: ' + params.entity);
        }
        var rows = _getAllRows(params.entity);

        // Filter opsional berdasarkan projectId atau analysisId
        if (params.projectId) {
          rows = rows.filter(function (r) { return r.projectId === params.projectId; });
        }
        if (params.analysisId) {
          rows = rows.filter(function (r) { return r.analysisId === params.analysisId; });
        }

        result = { success: true, data: rows, count: rows.length };
        break;

      default:
        result = { success: false, message: 'Action tidak dikenal: ' + action };
    }

    return _jsonResponse(result);

  } catch (err) {
    Logger.log('[GET ERROR] ' + err.toString());
    return _jsonResponse({ success: false, message: err.message });
  }
}

/**
 * Menangani POST request dari Frontend (semua operasi CRUD + media + PDF).
 *
 * Format request body (JSON string):
 * {
 *   "action":  "CREATE" | "UPDATE" | "DELETE" | "UPLOAD_MEDIA" | "GENERATE_PDF",
 *   "entity":  "projects" | "analyses" | "media" | "reports",
 *   "data":    { ... }
 * }
 *
 * @param {GoogleAppsScript.Events.DoPost} e - Event object dari GAS
 * @returns {GoogleAppsScript.Content.TextOutput} JSON response
 */
function doPost(e) {
  try {
    // ── Parse payload ─────────────────────────────────────────────────────
    var postData = e.postData && e.postData.contents;
    if (!postData) {
      throw new Error('Request body kosong.');
    }

    var body = JSON.parse(postData);
    var action = body.action;
    var entity = body.entity;
    var data   = body.data || {};

    Logger.log('[POST] Action: ' + action + ', Entity: ' + entity);

    // ── Route ke handler yang sesuai ─────────────────────────────────────
    var result;
    switch (action) {

      case 'CREATE':
        result = handleCreate(entity, data);
        break;

      case 'UPDATE':
        result = handleUpdate(entity, data);
        break;

      case 'DELETE':
        result = handleDelete(entity, data.remoteId);
        break;

      case 'UPLOAD_MEDIA':
        result = handleMediaUpload(data);
        break;

      case 'GENERATE_PDF':
        result = handleGeneratePDF(data);
        break;

      default:
        result = { success: false, message: 'Action tidak dikenal: ' + action };
    }

    return _jsonResponse(result);

  } catch (err) {
    Logger.log('[POST ERROR] ' + err.toString() + '\n' + err.stack);
    return _jsonResponse({ success: false, message: err.message });
  }
}


// ═══════════════════════════════════════════════════════════════════════════════
//  CRUD HANDLERS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Membuat record baru di sheet yang sesuai.
 *
 * Mekanisme LockService:
 * - Menggunakan ScriptLock (satu lock per seluruh script) untuk mencegah
 *   race condition saat Frontend mengirim banyak item sekaligus dari sync queue.
 * - waitLock(LOCK_TIMEOUT_MS) memblokir thread hingga lock bisa diperoleh.
 * - Lock dilepas di blok finally agar selalu terjadi meski ada error.
 *
 * @param {string} entity - Nama entitas (nama tab sheet)
 * @param {Object} data   - Data yang akan disimpan
 * @returns {{success: boolean, remoteId: string, message?: string}}
 */
function handleCreate(entity, data) {
  // ── Dapatkan Lock ──────────────────────────────────────────────────────────
  // ScriptLock memastikan hanya satu eksekusi yang bisa masuk ke section
  // kritis ini pada satu waktu. Ini penting saat sync queue mengirim
  // banyak CREATE beruntun (concurrent requests dari Background Sync).
  var lock = LockService.getScriptLock();

  try {
    // Tunggu maksimal LOCK_TIMEOUT_MS untuk mendapatkan lock.
    // Jika tidak berhasil, LockService melempar exception.
    lock.waitLock(LOCK_TIMEOUT_MS);

    // ── Section Kritis: Tulis ke Sheets ───────────────────────────────────
    var sheet = _getSheet(entity);
    var remoteId = _generateId(entity);
    var now = new Date().toISOString();

    var row = _buildRow(entity, remoteId, data, now);
    sheet.appendRow(row);

    Logger.log('[CREATE] ' + entity + ' ID=' + remoteId);
    return { success: true, remoteId: remoteId };

  } catch (err) {
    Logger.log('[CREATE ERROR] ' + err.toString());
    if (err.message && err.message.indexOf('Could not obtain lock') !== -1) {
      return { success: false, message: 'Server sedang sibuk (lock timeout). Silakan coba lagi.' };
    }
    return { success: false, message: err.message };
  } finally {
    // ── Lepaskan Lock ──────────────────────────────────────────────────────
    // Selalu lepaskan lock di finally block, bahkan jika ada error,
    // agar eksekusi lain tidak tertahan selamanya.
    lock.releaseLock();
  }
}

/**
 * Memperbarui record yang sudah ada berdasarkan remoteId.
 *
 * @param {string} entity   - Nama entitas
 * @param {Object} data     - Data update, HARUS menyertakan remoteId
 * @returns {{success: boolean, message?: string}}
 */
function handleUpdate(entity, data) {
  var lock = LockService.getScriptLock();

  try {
    lock.waitLock(LOCK_TIMEOUT_MS);

    if (!data.remoteId) {
      return { success: false, message: 'remoteId wajib disertakan untuk UPDATE.' };
    }

    var sheet = _getSheet(entity);
    var rowIndex = _findRowById(sheet, data.remoteId);

    if (rowIndex === -1) {
      return { success: false, message: 'Record dengan ID "' + data.remoteId + '" tidak ditemukan.' };
    }

    // Ambil data existing terlebih dahulu
    var existingRow = sheet.getRange(rowIndex, 1, 1, sheet.getLastColumn()).getValues()[0];
    var headers = _getHeaders(entity);

    // Update kolom yang relevan
    var updatedRow = _mergeRowUpdate(headers, existingRow, data);
    // Selalu update timestamp updatedAt
    var updatedAtIndex = headers.indexOf('updatedAt');
    if (updatedAtIndex !== -1) {
      updatedRow[updatedAtIndex] = new Date().toISOString();
    }

    sheet.getRange(rowIndex, 1, 1, updatedRow.length).setValues([updatedRow]);

    Logger.log('[UPDATE] ' + entity + ' ID=' + data.remoteId);
    return { success: true };

  } catch (err) {
    Logger.log('[UPDATE ERROR] ' + err.toString());
    if (err.message && err.message.indexOf('Could not obtain lock') !== -1) {
      return { success: false, message: 'Server sedang sibuk (lock timeout).' };
    }
    return { success: false, message: err.message };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Menghapus record berdasarkan remoteId.
 * Menggunakan soft delete (mengubah status menjadi 'deleted') agar
 * data tetap terlacak dan tidak merusak relasi antar tabel.
 *
 * @param {string} entity   - Nama entitas
 * @param {string} remoteId - ID record yang akan dihapus
 * @returns {{success: boolean, message?: string}}
 */
function handleDelete(entity, remoteId) {
  var lock = LockService.getScriptLock();

  try {
    lock.waitLock(LOCK_TIMEOUT_MS);

    if (!remoteId) {
      return { success: false, message: 'remoteId wajib disertakan untuk DELETE.' };
    }

    var sheet = _getSheet(entity);
    var rowIndex = _findRowById(sheet, remoteId);

    if (rowIndex === -1) {
      // Jika record tidak ada, anggap berhasil (idempotent delete)
      Logger.log('[DELETE] Record tidak ditemukan (anggap berhasil): ' + remoteId);
      return { success: true };
    }

    // Soft delete: ubah status menjadi 'deleted' + catat waktu
    var headers = _getHeaders(entity);
    var statusIndex = headers.indexOf('status');
    var updatedAtIndex = headers.indexOf('updatedAt');

    if (statusIndex !== -1) {
      sheet.getRange(rowIndex, statusIndex + 1).setValue('deleted');
    }
    if (updatedAtIndex !== -1) {
      sheet.getRange(rowIndex, updatedAtIndex + 1).setValue(new Date().toISOString());
    }

    Logger.log('[DELETE] ' + entity + ' ID=' + remoteId + ' (soft deleted)');
    return { success: true };

  } catch (err) {
    Logger.log('[DELETE ERROR] ' + err.toString());
    if (err.message && err.message.indexOf('Could not obtain lock') !== -1) {
      return { success: false, message: 'Server sedang sibuk (lock timeout).' };
    }
    return { success: false, message: err.message };
  } finally {
    lock.releaseLock();
  }
}


// ═══════════════════════════════════════════════════════════════════════════════
//  MEDIA HANDLER
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Menerima gambar dalam format Base64, menyimpannya ke Google Drive,
 * dan menyimpan metadata-nya ke sheet 'media'.
 *
 * Alur:
 *  1. Decode Base64 string → Utilities.newBlob()
 *  2. Simpan ke folder Drive spesifik → DriveApp.getFolderById()
 *  3. Set permission publik agar URL bisa diakses Frontend
 *  4. Simpan metadata ke sheet 'media' dengan LockService
 *  5. Return {success, driveUrl, remoteId}
 *
 * @param {Object} data
 * @param {string} data.base64Data    - String Base64 murni (tanpa prefix)
 * @param {string} data.mimeType      - MIME type (e.g., 'image/jpeg')
 * @param {string} data.fileName      - Nama file asli
 * @param {string} [data.analysisId]  - remoteId analisis terkait
 * @returns {{success: boolean, driveUrl: string, remoteId: string}}
 */
function handleMediaUpload(data) {
  var lock = LockService.getScriptLock();

  try {
    lock.waitLock(LOCK_TIMEOUT_MS);

    // ── Validasi ──────────────────────────────────────────────────────────
    if (!data.base64Data) throw new Error('base64Data tidak boleh kosong.');
    if (!data.mimeType)   throw new Error('mimeType tidak boleh kosong.');

    var fileName = data.fileName || ('upload_' + Date.now() + '.jpg');
    var analysisId = data.analysisId || '';

    // ── Decode Base64 → Blob ──────────────────────────────────────────────
    // Utilities.newBlob() menerima array byte atau string.
    // Base64 harus di-decode terlebih dahulu menggunakan Utilities.base64Decode().
    var decoded = Utilities.base64Decode(data.base64Data);
    var blob = Utilities.newBlob(decoded, data.mimeType, fileName);

    // ── Simpan ke Google Drive ────────────────────────────────────────────
    var folder;
    try {
      folder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
    } catch (folderErr) {
      // Fallback: simpan ke root Drive jika folder tidak ditemukan
      Logger.log('[MEDIA] Folder tidak ditemukan, simpan ke root: ' + folderErr.message);
      folder = DriveApp.getRootFolder();
    }

    // Buat subfolder 'media' di dalam folder utama (jika belum ada)
    var mediaSubfolder = _getOrCreateSubfolder(folder, 'media');
    var driveFile = mediaSubfolder.createFile(blob);

    // Set file agar bisa diakses publik (link sharing)
    driveFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    var driveFileId = driveFile.getId();
    var driveUrl = 'https://drive.google.com/uc?export=view&id=' + driveFileId;

    Logger.log('[MEDIA] File disimpan: ' + driveUrl);

    // ── Simpan metadata ke sheet 'media' ──────────────────────────────────
    var remoteId = _generateId('media');
    var now = new Date().toISOString();
    var sheet = _getSheet('media');

    sheet.appendRow([
      remoteId,
      analysisId,
      fileName,
      data.mimeType,
      driveUrl,
      driveFileId,
      data.sizeBytes || 0,
      now,
    ]);

    return { success: true, remoteId: remoteId, driveUrl: driveUrl };

  } catch (err) {
    Logger.log('[MEDIA ERROR] ' + err.toString());
    if (err.message && err.message.indexOf('Could not obtain lock') !== -1) {
      return { success: false, message: 'Server sedang sibuk (lock timeout).' };
    }
    return { success: false, message: err.message };
  } finally {
    lock.releaseLock();
  }
}


// ═══════════════════════════════════════════════════════════════════════════════
//  PDF GENERATOR
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Men-generate laporan PDF dari data di Google Sheets.
 *
 * Alur:
 *  1. Ambil data analisis dari sheet berdasarkan analysisId/projectId
 *  2. Buat Google Doc sementara dengan data tersebut
 *  3. Export Doc sebagai PDF menggunakan URL export trick
 *  4. Simpan PDF ke Google Drive folder 'reports'
 *  5. Set sharing publik, return URL
 *  6. Simpan metadata ke sheet 'reports'
 *
 * @param {Object} data
 * @param {string} [data.projectId]   - remoteId proyek
 * @param {string} [data.analysisId]  - remoteId analisis
 * @param {string} data.reportType    - 'project' | 'analysis' | 'summary'
 * @param {string} [data.title]       - Judul laporan
 * @returns {{success: boolean, pdfUrl: string, remoteId: string}}
 */
function handleGeneratePDF(data) {
  try {
    var reportTitle = data.title || ('Laporan KIZIY — ' + new Date().toLocaleDateString('id-ID'));
    var reportType  = data.reportType || 'analysis';

    // ── Ambil Data dari Sheets ────────────────────────────────────────────
    var analysesData = [];
    if (data.analysisId) {
      var sheet = _getSheet('analyses');
      var allAnalyses = _getAllRows('analyses');
      analysesData = allAnalyses.filter(function (a) {
        return a.id === data.analysisId && a.status !== 'deleted';
      });
    } else if (data.projectId) {
      var allAnalyses = _getAllRows('analyses');
      analysesData = allAnalyses.filter(function (a) {
        return a.projectId === data.projectId && a.status !== 'deleted';
      });
    }

    // ── Buat Google Doc Sementara ─────────────────────────────────────────
    var doc = DocumentApp.create('[KIZIY-TEMP] ' + reportTitle);
    var body = doc.getBody();

    // Header laporan
    body.appendParagraph(reportTitle)
        .setHeading(DocumentApp.ParagraphHeading.HEADING1)
        .setAlignment(DocumentApp.HorizontalAlignment.CENTER);

    body.appendParagraph(
      'Dibuat oleh KIZIY Analysis Suite | ' +
      new Date().toLocaleDateString('id-ID', { weekday:'long', year:'numeric', month:'long', day:'numeric' })
    ).setAlignment(DocumentApp.HorizontalAlignment.CENTER);

    body.appendHorizontalRule();

    // ── Konten per Analisis ───────────────────────────────────────────────
    if (analysesData.length === 0) {
      body.appendParagraph('Tidak ada data analisis yang ditemukan.');
    } else {
      analysesData.forEach(function (analysis, idx) {
        // Judul analisis
        body.appendParagraph((idx + 1) + '. ' + (analysis.title || 'Analisis ' + analysis.toolType))
            .setHeading(DocumentApp.ParagraphHeading.HEADING2);

        body.appendParagraph('Tipe: ' + analysis.toolType.toUpperCase());
        body.appendParagraph('Dibuat: ' + new Date(analysis.createdAt).toLocaleDateString('id-ID'));

        if (analysis.description) {
          body.appendParagraph('Deskripsi: ' + analysis.description);
        }

        // Parse data JSON dan buat tabel hasil
        try {
          var analysisData = JSON.parse(analysis.data || '{}');
          _appendAnalysisContent(body, analysis.toolType, analysisData);
        } catch (parseErr) {
          body.appendParagraph('[Data tidak bisa dibaca: ' + parseErr.message + ']');
        }

        if (idx < analysesData.length - 1) {
          body.appendHorizontalRule();
        }
      });
    }

    // Footer
    body.appendParagraph('\n\nDibuat otomatis oleh KIZIY Analysis Suite')
        .setAlignment(DocumentApp.HorizontalAlignment.RIGHT);

    doc.saveAndClose();

    // ── Export Doc sebagai PDF ─────────────────────────────────────────────
    // Gunakan URL export trick: ambil blob dari URL export Google Doc
    var docId = doc.getId();
    var exportUrl = 'https://docs.google.com/document/d/' + docId + '/export?format=pdf';

    var options = {
      headers: { 'Authorization': 'Bearer ' + ScriptApp.getOAuthToken() },
      muteHttpExceptions: true,
    };

    var response = UrlFetchApp.fetch(exportUrl, options);
    var pdfBlob = response.getBlob().setName(reportTitle + '.pdf');

    // ── Simpan PDF ke Drive ───────────────────────────────────────────────
    var folder = DriveApp.getFolderById(DRIVE_FOLDER_ID);
    var reportsSubfolder = _getOrCreateSubfolder(folder, 'reports');
    var pdfFile = reportsSubfolder.createFile(pdfBlob);
    pdfFile.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

    var pdfFileId = pdfFile.getId();
    var pdfUrl = 'https://drive.google.com/file/d/' + pdfFileId + '/view?usp=sharing';

    Logger.log('[PDF] Laporan disimpan: ' + pdfUrl);

    // ── Hapus Doc sementara ───────────────────────────────────────────────
    DriveApp.getFileById(docId).setTrashed(true);

    // ── Simpan metadata ke sheet 'reports' ────────────────────────────────
    var lock = LockService.getScriptLock();
    try {
      lock.waitLock(LOCK_TIMEOUT_MS);
      var remoteId = _generateId('reports');
      var now = new Date().toISOString();
      _getSheet('reports').appendRow([
        remoteId,
        data.projectId  || '',
        data.analysisId || '',
        reportType,
        reportTitle,
        pdfUrl,
        pdfFileId,
        now,
      ]);
    } finally {
      lock.releaseLock();
    }

    return { success: true, remoteId: remoteId, pdfUrl: pdfUrl };

  } catch (err) {
    Logger.log('[PDF ERROR] ' + err.toString() + '\n' + err.stack);
    return { success: false, message: err.message };
  }
}

/**
 * Helper: Tambahkan konten analisis ke dalam body Google Doc.
 * @param {GoogleAppsScript.Document.Body} body
 * @param {string} toolType
 * @param {Object} analysisData
 */
function _appendAnalysisContent(body, toolType, analysisData) {
  switch (toolType) {

    case 'pareto':
      if (analysisData.items && analysisData.items.length > 0) {
        body.appendParagraph('Threshold Pareto: ' + (analysisData.metadata && analysisData.metadata.threshold || 80) + '%');
        var table = body.appendTable();
        var headerRow = table.appendTableRow();
        ['Rank', 'Faktor', 'Frekuensi', '%', 'Kumulatif %', 'Kategori'].forEach(function (h) {
          headerRow.appendTableCell(h);
        });
        analysisData.items.forEach(function (item, i) {
          var row = table.appendTableRow();
          [i + 1, item.name, item.frequency, (item.percentage || 0).toFixed(2) + '%',
           (item.cumulativePercentage || 0).toFixed(2) + '%', item.category || '-']
          .forEach(function (v) { row.appendTableCell(String(v)); });
        });
      }
      break;

    case 'abc':
      if (analysisData.items && analysisData.items.length > 0) {
        var table = body.appendTable();
        var headerRow = table.appendTableRow();
        ['Rank', 'Item', 'Nilai', '%', 'Kumulatif %', 'Kategori'].forEach(function (h) {
          headerRow.appendTableCell(h);
        });
        analysisData.items.forEach(function (item, i) {
          var row = table.appendTableRow();
          [i + 1, item.name, item.value, (item.percentage || 0).toFixed(2) + '%',
           (item.cumulativePercentage || 0).toFixed(2) + '%', item.category || '-']
          .forEach(function (v) { row.appendTableCell(String(v)); });
        });
      }
      break;

    case 'fishbone':
      body.appendParagraph('Masalah: ' + (analysisData.problem || '-'));
      var categories = analysisData.categories || {};
      Object.keys(categories).forEach(function (cat) {
        var causes = categories[cat].causes || [];
        if (causes.length > 0) {
          body.appendParagraph(categories[cat].label + ':')
              .setHeading(DocumentApp.ParagraphHeading.HEADING3);
          causes.forEach(function (c) {
            body.appendListItem('• ' + c.description);
          });
        }
      });
      break;

    case 'eisenhower':
      var quadrantLabels = {
        q1: 'Q1 — Lakukan Segera (Urgent + Penting)',
        q2: 'Q2 — Jadwalkan (Tidak Urgent + Penting)',
        q3: 'Q3 — Delegasikan (Urgent + Tidak Penting)',
        q4: 'Q4 — Eliminasi (Tidak Urgent + Tidak Penting)',
      };
      var tasks = analysisData.tasks || {};
      Object.keys(quadrantLabels).forEach(function (q) {
        var qTasks = tasks[q] || [];
        body.appendParagraph(quadrantLabels[q])
            .setHeading(DocumentApp.ParagraphHeading.HEADING3);
        if (qTasks.length === 0) {
          body.appendParagraph('(Tidak ada tugas)');
        } else {
          qTasks.forEach(function (t) {
            body.appendListItem(t.title + (t.deadline ? ' [' + t.deadline + ']' : ''));
          });
        }
      });
      break;

    case 'kano':
      if (analysisData.features && analysisData.features.length > 0) {
        var table = body.appendTable();
        var headerRow = table.appendTableRow();
        ['Fitur', 'Kategori Kano', 'Satisfaction Score', 'Rekomendasi'].forEach(function (h) {
          headerRow.appendTableCell(h);
        });
        var CATEGORY_LABELS = { A:'Attractive', M:'Must-be', O:'Performance', I:'Indifferent', R:'Reverse', Q:'Questionable' };
        var RECOMMENDATIONS = { A:'Investasikan', M:'Wajib ada', O:'Optimalkan', I:'Pertimbangkan ulang', R:'Hilangkan', Q:'Perjelas survei' };
        analysisData.features.forEach(function (f) {
          var row = table.appendTableRow();
          [f.name, CATEGORY_LABELS[f.category] || '-', f.satisfactionScore || '-', RECOMMENDATIONS[f.category] || '-']
          .forEach(function (v) { row.appendTableCell(String(v)); });
        });
      }
      break;

    default:
      body.appendParagraph('[Konten tipe "' + toolType + '" belum tersedia di template PDF]');
  }
}


// ═══════════════════════════════════════════════════════════════════════════════
//  HELPER FUNCTIONS
// ═══════════════════════════════════════════════════════════════════════════════

/**
 * Mendapatkan atau membuat Sheet dengan nama tertentu.
 * Jika sheet belum ada, otomatis dibuat dengan header kolom sesuai schema.
 *
 * @param {string} sheetName - Nama tab di Spreadsheet
 * @returns {GoogleAppsScript.Spreadsheet.Sheet}
 */
function _getSheet(sheetName) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(sheetName);

  if (!sheet) {
    // Buat sheet baru dengan header
    sheet = ss.insertSheet(sheetName);
    var headers = _getHeaders(sheetName);
    if (headers.length > 0) {
      sheet.getRange(1, 1, 1, headers.length)
           .setValues([headers])
           .setFontWeight('bold')
           .setBackground('#1a1a2e')
           .setFontColor('#ffffff');
      sheet.setFrozenRows(1);
    }
    Logger.log('[SHEET] Sheet baru dibuat: ' + sheetName);
  }

  return sheet;
}

/**
 * Mendapatkan definisi header kolom untuk setiap entitas.
 * Urutan ini HARUS konsisten dengan _buildRow().
 *
 * @param {string} entity
 * @returns {string[]}
 */
function _getHeaders(entity) {
  var headers = {
    projects: ['id', 'name', 'description', 'status', 'createdAt', 'updatedAt'],
    analyses: ['id', 'projectId', 'toolType', 'title', 'description', 'data', 'status', 'createdAt', 'updatedAt'],
    media:    ['id', 'analysisId', 'fileName', 'mimeType', 'driveUrl', 'driveFileId', 'sizeBytes', 'createdAt'],
    reports:  ['id', 'projectId', 'analysisId', 'reportType', 'title', 'pdfUrl', 'driveFileId', 'createdAt'],
  };
  return headers[entity] || [];
}

/**
 * Membangun array row sesuai schema entitas.
 * Field 'data' untuk analyses di-serialize ke JSON string.
 *
 * @param {string} entity
 * @param {string} remoteId - ID unik yang sudah digenerate
 * @param {Object} data     - Data dari payload Frontend
 * @param {string} now      - Timestamp ISO
 * @returns {Array}
 */
function _buildRow(entity, remoteId, data, now) {
  switch (entity) {

    case 'projects':
      return [
        remoteId,
        data.name        || '',
        data.description || '',
        data.status      || 'active',
        data.createdAt   || now,
        now, // updatedAt
      ];

    case 'analyses':
      // Field 'data' berisi seluruh payload JSON tool (items, categories, dll.)
      // Di-stringify agar bisa disimpan dalam satu sel
      var analysisPayload = {
        toolType:    data.toolType,
        title:       data.title,
        description: data.description,
        items:       data.items,
        categories:  data.categories,
        tasks:       data.tasks,
        features:    data.features,
        metadata:    data.metadata,
        problem:     data.problem,
      };
      return [
        remoteId,
        data.projectId   || '',
        data.toolType    || '',
        data.title       || '',
        data.description || '',
        JSON.stringify(analysisPayload),
        data.status      || 'active',
        data.createdAt   || now,
        now,
      ];

    case 'media':
      return [
        remoteId,
        data.analysisId  || '',
        data.fileName    || '',
        data.mimeType    || '',
        data.driveUrl    || '',
        data.driveFileId || '',
        data.sizeBytes   || 0,
        now,
      ];

    case 'reports':
      return [
        remoteId,
        data.projectId  || '',
        data.analysisId || '',
        data.reportType || 'analysis',
        data.title      || '',
        data.pdfUrl     || '',
        data.driveFileId || '',
        now,
      ];

    default:
      throw new Error('Entitas tidak dikenal: ' + entity);
  }
}

/**
 * Mengambil semua baris dari sheet dan mengkonversinya ke array of objects.
 * Baris pertama dianggap sebagai header.
 *
 * @param {string} entity
 * @returns {Object[]}
 */
function _getAllRows(entity) {
  var sheet = _getSheet(entity);
  var lastRow = sheet.getLastRow();

  if (lastRow < 2) return [];

  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var dataRows = sheet.getRange(2, 1, lastRow - 1, sheet.getLastColumn()).getValues();

  return dataRows
    .filter(function (row) { return row[0] !== ''; }) // skip baris kosong
    .map(function (row) {
      var obj = {};
      headers.forEach(function (header, i) {
        var val = row[i];
        // Parse kembali field 'data' JSON untuk analyses
        if (header === 'data' && typeof val === 'string' && val.startsWith('{')) {
          try { val = JSON.parse(val); } catch (e) { /* biarkan sebagai string */ }
        }
        obj[header] = val;
      });
      return obj;
    });
}

/**
 * Mencari index baris berdasarkan ID di kolom pertama.
 *
 * @param {GoogleAppsScript.Spreadsheet.Sheet} sheet
 * @param {string} id - ID yang dicari
 * @returns {number} Row index (1-based), atau -1 jika tidak ditemukan
 */
function _findRowById(sheet, id) {
  var lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;

  var idColumn = sheet.getRange(2, 1, lastRow - 1, 1).getValues();

  for (var i = 0; i < idColumn.length; i++) {
    if (idColumn[i][0] === id) {
      return i + 2; // +2 karena index 0-based + header row
    }
  }

  return -1;
}

/**
 * Merge data update ke dalam row yang sudah ada.
 * Hanya memperbarui kolom yang ada di data update.
 *
 * @param {string[]} headers
 * @param {Array}    existingRow
 * @param {Object}   updateData
 * @returns {Array}
 */
function _mergeRowUpdate(headers, existingRow, updateData) {
  return headers.map(function (header, i) {
    if (header === 'id') return existingRow[i]; // ID tidak boleh diubah
    if (updateData.hasOwnProperty(header)) {
      var val = updateData[header];
      // Serialize kembali jika object
      return (typeof val === 'object' && val !== null) ? JSON.stringify(val) : val;
    }
    return existingRow[i];
  });
}

/**
 * Menghasilkan ID unik berbasis timestamp + random.
 * Format: {entity_prefix}_{timestamp}_{random4digit}
 *
 * @param {string} entity
 * @returns {string}
 */
function _generateId(entity) {
  var prefix = {
    projects: 'PRJ',
    analyses: 'ANL',
    media:    'MED',
    reports:  'RPT',
  }[entity] || 'REC';

  return prefix + '_' + Date.now() + '_' + Math.floor(Math.random() * 9000 + 1000);
}

/**
 * Mendapatkan atau membuat subfolder di dalam folder parent.
 *
 * @param {GoogleAppsScript.Drive.Folder} parentFolder
 * @param {string} subfolderName
 * @returns {GoogleAppsScript.Drive.Folder}
 */
function _getOrCreateSubfolder(parentFolder, subfolderName) {
  var iter = parentFolder.getFoldersByName(subfolderName);
  if (iter.hasNext()) {
    return iter.next();
  }
  return parentFolder.createFolder(subfolderName);
}

/**
 * Membuat respons JSON dengan header CORS yang benar.
 * GAS memerlukan MIME type text/plain untuk menghindari preflight CORS.
 *
 * @param {Object} data - Object yang akan di-serialize
 * @returns {GoogleAppsScript.Content.TextOutput}
 */
function _jsonResponse(data) {
  return ContentService
    .createTextOutput(JSON.stringify(data))
    .setMimeType(ContentService.MimeType.JSON);
}
