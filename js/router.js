/**
 * KIZIY Analysis Suite — Client-Side Router (router.js)
 * ======================================================
 * Hash-based router (#/dashboard, #/tools/pareto, dll.)
 * Cocok untuk GitHub Pages (tidak perlu server-side routing).
 */

import { renderDashboard } from './tools/pareto.js'; // placeholder, tiap tool punya render

const ROUTES = {
  '/'             : () => renderView('dashboard'),
  '/dashboard'    : () => renderView('dashboard'),
  '/tools/pareto' : () => renderView('pareto'),
  '/tools/abc'    : () => renderView('abc'),
  '/tools/fishbone': () => renderView('fishbone'),
  '/tools/eisenhower': () => renderView('eisenhower'),
  '/tools/kano'   : () => renderView('kano'),
  '/settings'     : () => renderView('settings'),
  '/reports'      : () => renderView('reports'),
  '/sync-monitor' : () => renderView('sync-monitor'),
};

async function renderView(viewName) {
  const root = document.getElementById('app-root');
  if (!root) return;

  root.innerHTML = `<div class="view-loading"><div class="spinner"></div></div>`;

  try {
    // Lazy load modul tool yang relevan
    let module;
    switch (viewName) {
      case 'dashboard':
        module = await import('./tools/pareto.js');
        root.innerHTML = await module.renderDashboard?.() || '<p>Dashboard</p>';
        break;
      case 'pareto':
        module = await import('./tools/pareto.js');
        root.innerHTML = await module.render?.() || '<p>Pareto</p>';
        module.init?.();
        break;
      case 'abc':
        module = await import('./tools/abc.js');
        root.innerHTML = await module.render?.() || '<p>ABC</p>';
        module.init?.();
        break;
      case 'fishbone':
        module = await import('./tools/fishbone.js');
        root.innerHTML = await module.render?.() || '<p>Fishbone</p>';
        module.init?.();
        break;
      case 'eisenhower':
        module = await import('./tools/eisenhower.js');
        root.innerHTML = await module.render?.() || '<p>Eisenhower</p>';
        module.init?.();
        break;
      case 'kano':
        module = await import('./tools/kano.js');
        root.innerHTML = await module.render?.() || '<p>Kano</p>';
        module.init?.();
        break;
      case 'settings':
        root.innerHTML = await renderSettingsView();
        initSettingsView();
        break;
      case 'reports':
        root.innerHTML = await renderReportsView();
        initReportsView();
        break;
      case 'sync-monitor':
        root.innerHTML = await renderSyncMonitorView();
        initSyncMonitorView();
        break;
      default:
        root.innerHTML = '<div class="not-found"><h2>404 — Halaman tidak ditemukan</h2></div>';
    }
  } catch (err) {
    console.error('[Router] Gagal merender view:', err);
    root.innerHTML = `<div class="error-state"><h2>Terjadi kesalahan</h2><p>${err.message}</p></div>`;
  }
}

// ─── Settings View ────────────────────────────────────────────────────────────

async function renderSettingsView() {
  const { DB } = await import('./db/idb.js');
  const gasUrl = (await DB.getConfig('gasUrl')) || '';
  const userName = (await DB.getConfig('userName')) || '';
  const driveFolderId = (await DB.getConfig('driveFolderId')) || '';

  return `
    <section class="view-container" id="settings-view">
      <div class="view-header">
        <h1 class="view-title">Pengaturan</h1>
        <p class="view-subtitle">Konfigurasi koneksi backend dan preferensi aplikasi</p>
      </div>

      <div class="settings-grid">
        <div class="card settings-card">
          <h3 class="card-title">🔗 Backend GAS</h3>
          <div class="form-group">
            <label for="setting-gas-url">URL Web App GAS</label>
            <input
              type="url"
              id="setting-gas-url"
              class="form-input"
              placeholder="https://script.google.com/macros/s/XXXXXXXXX/exec"
              value="${gasUrl}"
            />
            <small class="form-hint">Dapatkan URL ini setelah men-deploy Code.gs sebagai Web App.</small>
          </div>
          <div class="form-group">
            <label for="setting-drive-folder">ID Folder Google Drive</label>
            <input
              type="text"
              id="setting-drive-folder"
              class="form-input"
              placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms"
              value="${driveFolderId}"
            />
            <small class="form-hint">ID folder Drive untuk menyimpan media dan PDF.</small>
          </div>
        </div>

        <div class="card settings-card">
          <h3 class="card-title">👤 Profil Pengguna</h3>
          <div class="form-group">
            <label for="setting-user-name">Nama</label>
            <input
              type="text"
              id="setting-user-name"
              class="form-input"
              placeholder="Nama Anda"
              value="${userName}"
            />
          </div>
        </div>

        <div class="card settings-card settings-actions">
          <button id="btn-save-settings" class="btn btn-primary btn-lg">
            💾 Simpan Pengaturan
          </button>
          <button id="btn-test-connection" class="btn btn-ghost">
            🔌 Uji Koneksi ke GAS
          </button>
          <button id="btn-clear-db" class="btn btn-danger">
            🗑 Reset Database Lokal
          </button>
        </div>
      </div>
    </section>
  `;
}

async function initSettingsView() {
  const { DB } = await import('./db/idb.js');
  const { GasAPI } = await import('./sync/api.js');
  const { showToast, confirm } = await import('./utils/ui.js');

  document.getElementById('btn-save-settings')?.addEventListener('click', async () => {
    const gasUrl = document.getElementById('setting-gas-url').value.trim();
    const driveFolderId = document.getElementById('setting-drive-folder').value.trim();
    const userName = document.getElementById('setting-user-name').value.trim();

    await DB.setConfig('gasUrl', gasUrl);
    await DB.setConfig('driveFolderId', driveFolderId);
    await DB.setConfig('userName', userName);

    GasAPI.invalidateUrlCache();
    showToast('Pengaturan berhasil disimpan!', 'success');
  });

  document.getElementById('btn-test-connection')?.addEventListener('click', async () => {
    try {
      const result = await GasAPI.ping();
      if (result.success) {
        showToast(`Koneksi berhasil! Versi GAS: ${result.version}`, 'success');
      } else {
        showToast('GAS merespons tapi ada error: ' + result.message, 'warning');
      }
    } catch (err) {
      showToast('Koneksi gagal: ' + err.message, 'error');
    }
  });

  document.getElementById('btn-clear-db')?.addEventListener('click', async () => {
    const ok = await confirm(
      'Semua data lokal akan dihapus permanen. Data yang sudah tersinkron ke GAS tetap aman. Lanjutkan?',
      'Ya, Hapus',
      'Batal'
    );
    if (ok) {
      indexedDB.deleteDatabase('kiziy_suite_db');
      showToast('Database lokal dihapus. Halaman akan dimuat ulang.', 'info');
      setTimeout(() => location.reload(), 2000);
    }
  });
}

// ─── Reports View ─────────────────────────────────────────────────────────────

async function renderReportsView() {
  const { DB } = await import('./db/idb.js');
  const reports = await DB.getAll('reports');

  const reportRows = reports.length === 0
    ? '<tr><td colspan="5" class="table-empty">Belum ada laporan.</td></tr>'
    : reports.map((r) => `
        <tr>
          <td>${r.title || '-'}</td>
          <td>${r.reportType}</td>
          <td><span class="badge badge-${r.status}">${r.status}</span></td>
          <td>${r.createdAt ? new Date(r.createdAt).toLocaleDateString('id-ID') : '-'}</td>
          <td>
            ${r.pdfUrl
              ? `<a href="${r.pdfUrl}" target="_blank" class="btn btn-sm btn-primary">Buka PDF</a>`
              : '<span class="text-muted">Menunggu...</span>'
            }
          </td>
        </tr>
      `).join('');

  return `
    <section class="view-container" id="reports-view">
      <div class="view-header">
        <h1 class="view-title">Laporan PDF</h1>
        <p class="view-subtitle">Riwayat laporan yang digenerate</p>
      </div>
      <div class="card">
        <table class="kiziy-table">
          <thead>
            <tr>
              <th>Judul</th>
              <th>Tipe</th>
              <th>Status</th>
              <th>Dibuat</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>${reportRows}</tbody>
        </table>
      </div>
    </section>
  `;
}

function initReportsView() { /* event listeners laporan jika perlu */ }

// ─── Sync Monitor View ────────────────────────────────────────────────────────

async function renderSyncMonitorView() {
  const { SyncQueue } = await import('./sync/queue.js');
  const items = await SyncQueue.getAllItems();

  const rows = items.length === 0
    ? '<tr><td colspan="6" class="table-empty">Queue kosong — semua data tersinkron.</td></tr>'
    : items.map((item) => `
        <tr>
          <td>${item.queueId}</td>
          <td>${item.operation}</td>
          <td>${item.entity}</td>
          <td><span class="badge badge-${item.status}">${item.status}</span></td>
          <td>${item.attempts} / 3</td>
          <td>${item.error || '-'}</td>
        </tr>
      `).join('');

  return `
    <section class="view-container" id="sync-monitor-view">
      <div class="view-header">
        <h1 class="view-title">Monitor Sinkronisasi</h1>
        <div class="view-actions">
          <button id="btn-flush-now" class="btn btn-primary">▶ Sync Sekarang</button>
          <button id="btn-retry-failed" class="btn btn-ghost">↻ Retry Gagal</button>
          <button id="btn-refresh-monitor" class="btn btn-ghost">⟳ Refresh</button>
        </div>
      </div>
      <div class="card">
        <table class="kiziy-table" id="sync-queue-table">
          <thead>
            <tr>
              <th>ID</th>
              <th>Operasi</th>
              <th>Entitas</th>
              <th>Status</th>
              <th>Percobaan</th>
              <th>Error</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>
  `;
}

async function initSyncMonitorView() {
  const { SyncQueue } = await import('./sync/queue.js');
  const { showToast } = await import('./utils/ui.js');

  document.getElementById('btn-flush-now')?.addEventListener('click', async () => {
    await SyncQueue.flush();
    showToast('Sync selesai. Refresh untuk melihat status terbaru.', 'info');
  });

  document.getElementById('btn-retry-failed')?.addEventListener('click', async () => {
    await SyncQueue.retryFailed();
    showToast('Item gagal direset untuk retry.', 'info');
  });

  document.getElementById('btn-refresh-monitor')?.addEventListener('click', () => {
    renderView('sync-monitor');
  });
}

// ─── Router Init ──────────────────────────────────────────────────────────────

function init() {
  // Baca hash saat pertama load
  const navigate = () => {
    const hash = window.location.hash.replace('#', '') || '/';
    const handler = ROUTES[hash];
    if (handler) {
      handler();
    } else {
      renderView('404');
    }
  };

  // Dengarkan perubahan hash
  window.addEventListener('hashchange', navigate);
  navigate();
}

/**
 * Navigasi programatik ke rute tertentu.
 * @param {string} path - Contoh: '/tools/pareto'
 */
function navigateTo(path) {
  window.location.hash = path;
}

export const Router = { init, navigateTo };
