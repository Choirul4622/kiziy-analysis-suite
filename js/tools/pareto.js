/**
 * KIZIY Analysis Suite — Pareto Analysis Tool (pareto.js)
 * =========================================================
 * Implementasi Pareto (80/20 Rule) dengan visualisasi Chart.js.
 * Prinsip: 20% penyebab menghasilkan 80% dampak/masalah.
 *
 * Alur Data:
 *  1. User input item + frekuensi
 *  2. Kalkulasi % dan kumulatif % di browser (lokal)
 *  3. Simpan ke IndexedDB + enqueue ke SyncQueue
 *  4. Render chart Pareto (bar + line)
 */

import { DB } from '../db/idb.js';
import { SyncQueue } from '../sync/queue.js';
import { TOOL_TEMPLATES } from '../db/schema.js';
import { showToast, showModal, confirm, formatPercent } from '../utils/ui.js';

// ─── Render Dashboard (Home) ──────────────────────────────────────────────────

export async function renderDashboard() {
  const analyses = await DB.getAll('analyses');
  const projects = await DB.getAll('projects');
  const pending = await SyncQueue.getPendingCount();

  const toolCards = [
    { id: 'pareto',     icon: '📊', name: 'Pareto Analysis',    desc: 'Identifikasi 20% masalah utama yang menyebabkan 80% dampak', route: '/tools/pareto' },
    { id: 'abc',        icon: '🅰', name: 'ABC Analysis',        desc: 'Klasifikasi item berdasarkan nilai kontribusi (A/B/C)',       route: '/tools/abc' },
    { id: 'fishbone',   icon: '🐟', name: 'Fishbone Diagram',    desc: 'Temukan akar penyebab masalah dengan 6M Analysis',           route: '/tools/fishbone' },
    { id: 'eisenhower', icon: '⏩', name: 'Eisenhower Matrix',   desc: 'Prioritaskan tugas berdasarkan urgensi dan pentingnya',      route: '/tools/eisenhower' },
    { id: 'kano',       icon: '⭐', name: 'Kano Model',          desc: 'Klasifikasikan fitur produk berdasarkan kepuasan pelanggan', route: '/tools/kano' },
  ];

  return `
    <section class="view-container dashboard-view">
      <!-- Hero Stats -->
      <div class="dashboard-hero">
        <div class="hero-text">
          <h1 class="hero-title">KIZIY Analysis Suite</h1>
          <p class="hero-subtitle">Platform analisis bisnis komprehensif dengan kemampuan offline-first</p>
        </div>
        <div class="hero-stats">
          <div class="stat-card">
            <span class="stat-number">${projects.length}</span>
            <span class="stat-label">Proyek</span>
          </div>
          <div class="stat-card">
            <span class="stat-number">${analyses.length}</span>
            <span class="stat-label">Analisis</span>
          </div>
          <div class="stat-card ${pending > 0 ? 'stat-pending' : ''}">
            <span class="stat-number">${pending}</span>
            <span class="stat-label">Pending Sync</span>
          </div>
        </div>
      </div>

      <!-- Tool Cards -->
      <div class="section-header">
        <h2 class="section-title">Tools Analisis</h2>
      </div>
      <div class="tools-grid">
        ${toolCards.map((t) => `
          <a href="#${t.route}" class="tool-card" id="tool-card-${t.id}">
            <div class="tool-icon">${t.icon}</div>
            <div class="tool-info">
              <h3 class="tool-name">${t.name}</h3>
              <p class="tool-desc">${t.desc}</p>
            </div>
            <div class="tool-arrow">→</div>
          </a>
        `).join('')}
      </div>

      <!-- Recent Analyses -->
      ${analyses.length > 0 ? `
        <div class="section-header">
          <h2 class="section-title">Analisis Terakhir</h2>
        </div>
        <div class="recent-list">
          ${analyses.slice(-5).reverse().map((a) => `
            <div class="recent-item">
              <span class="recent-type badge badge-${a.toolType}">${a.toolType.toUpperCase()}</span>
              <span class="recent-title">${a.title || 'Tanpa judul'}</span>
              <span class="recent-date">${new Date(a.createdAt).toLocaleDateString('id-ID')}</span>
              <span class="recent-status badge badge-${a.status}">${a.status}</span>
            </div>
          `).join('')}
        </div>
      ` : ''}
    </section>
  `;
}

// ─── Render Tool View ─────────────────────────────────────────────────────────

export function render() {
  return `
    <section class="view-container" id="pareto-view">
      <div class="view-header">
        <div>
          <h1 class="view-title">📊 Pareto Analysis</h1>
          <p class="view-subtitle">Prinsip 80/20 — identifikasi faktor terpenting</p>
        </div>
        <div class="view-actions">
          <button id="btn-new-pareto" class="btn btn-primary">+ Analisis Baru</button>
          <button id="btn-load-pareto" class="btn btn-ghost">📂 Muat Tersimpan</button>
        </div>
      </div>

      <!-- Form Input -->
      <div class="card" id="pareto-form-card">
        <h3 class="card-title">Data Input</h3>
        <div class="form-row">
          <div class="form-group flex-1">
            <label for="pareto-title">Judul Analisis</label>
            <input type="text" id="pareto-title" class="form-input" placeholder="Misal: Penyebab Keluhan Pelanggan Q1 2025" />
          </div>
          <div class="form-group">
            <label for="pareto-threshold">Threshold (%)</label>
            <input type="number" id="pareto-threshold" class="form-input" value="80" min="50" max="99" style="width:100px" />
          </div>
        </div>
        <div class="form-group">
          <label for="pareto-description">Deskripsi</label>
          <textarea id="pareto-description" class="form-input" rows="2"
            placeholder="Konteks atau tujuan analisis ini..."></textarea>
        </div>

        <!-- Item Input Table -->
        <div class="input-table-wrapper">
          <table class="input-table" id="pareto-input-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Faktor / Penyebab</th>
                <th>Frekuensi</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="pareto-items-body">
              <!-- Diisi JS -->
            </tbody>
          </table>
        </div>

        <div class="form-actions">
          <button id="btn-add-pareto-row" class="btn btn-ghost btn-sm">+ Tambah Baris</button>
          <button id="btn-calculate-pareto" class="btn btn-primary">Hitung & Analisis</button>
        </div>
      </div>

      <!-- Media Upload -->
      <div class="card" id="pareto-media-card">
        <h3 class="card-title">Lampiran Gambar (Opsional)</h3>
        <div class="media-upload-zone" id="pareto-drop-zone">
          <input type="file" id="pareto-file-input" accept="image/*" multiple hidden />
          <div class="upload-prompt">
            <span class="upload-icon">🖼</span>
            <p>Seret & lepas gambar di sini, atau <label for="pareto-file-input" class="upload-link">pilih file</label></p>
            <small>Maks 5MB per gambar (JPG, PNG, WebP)</small>
          </div>
          <div id="pareto-preview-grid" class="preview-grid"></div>
        </div>
      </div>

      <!-- Hasil Analisis -->
      <div class="card hidden" id="pareto-results-card">
        <div class="results-header">
          <h3 class="card-title">Hasil Analisis</h3>
          <div class="results-actions">
            <button id="btn-save-pareto" class="btn btn-primary">💾 Simpan</button>
            <button id="btn-export-pareto-pdf" class="btn btn-ghost">📄 Export PDF</button>
          </div>
        </div>

        <!-- Chart -->
        <div class="chart-wrapper">
          <canvas id="pareto-chart" height="300"></canvas>
        </div>

        <!-- Tabel Hasil -->
        <div class="results-table-wrapper">
          <table class="kiziy-table" id="pareto-result-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Faktor</th>
                <th>Frekuensi</th>
                <th>%</th>
                <th>Kumulatif %</th>
                <th>Kategori</th>
              </tr>
            </thead>
            <tbody id="pareto-result-body"></tbody>
          </table>
        </div>

        <!-- Kesimpulan -->
        <div class="conclusion-box" id="pareto-conclusion"></div>
      </div>

      <!-- Daftar Analisis Tersimpan -->
      <div class="card hidden" id="pareto-saved-card">
        <h3 class="card-title">Analisis Tersimpan</h3>
        <div id="pareto-saved-list"></div>
      </div>
    </section>
  `;
}

// ─── Init Logic ───────────────────────────────────────────────────────────────

export function init() {
  // State analisis saat ini
  let currentItems = [];
  let currentMediaFiles = [];

  // Render baris awal
  _renderInputRows(currentItems);

  // ── Event: Tambah Baris ─────────────────────────────────────────────────
  document.getElementById('btn-add-pareto-row')?.addEventListener('click', () => {
    currentItems.push({ id: Date.now(), name: '', frequency: 0 });
    _renderInputRows(currentItems);
  });

  // ── Event: Hitung ───────────────────────────────────────────────────────
  document.getElementById('btn-calculate-pareto')?.addEventListener('click', () => {
    const items = _collectInputItems();
    if (items.length < 2) {
      showToast('Masukkan minimal 2 faktor untuk analisis Pareto.', 'warning');
      return;
    }
    const threshold = parseFloat(document.getElementById('pareto-threshold').value) || 80;
    const result = calculatePareto(items, threshold);
    _renderResults(result, threshold);
    document.getElementById('pareto-results-card')?.classList.remove('hidden');
  });

  // ── Event: Simpan ───────────────────────────────────────────────────────
  document.getElementById('btn-save-pareto')?.addEventListener('click', async () => {
    await _saveCurrentAnalysis();
  });

  // ── Event: Export PDF ───────────────────────────────────────────────────
  document.getElementById('btn-export-pareto-pdf')?.addEventListener('click', async () => {
    await _exportPDF();
  });

  // ── Event: Muat Tersimpan ───────────────────────────────────────────────
  document.getElementById('btn-load-pareto')?.addEventListener('click', async () => {
    await _showSavedAnalyses();
  });

  // ── Event: New Analysis ─────────────────────────────────────────────────
  document.getElementById('btn-new-pareto')?.addEventListener('click', () => {
    document.getElementById('pareto-title').value = '';
    document.getElementById('pareto-description').value = '';
    currentItems = [];
    _renderInputRows(currentItems);
    document.getElementById('pareto-results-card')?.classList.add('hidden');
  });

  // ── Media Upload Setup ──────────────────────────────────────────────────
  _initMediaUpload(currentMediaFiles);
}

// ─── Kalkulasi Pareto ─────────────────────────────────────────────────────────

/**
 * Menghitung Pareto dari array items.
 * @param {{id, name, frequency}[]} items
 * @param {number} threshold - % kumulatif untuk pemisah vital few/trivial many
 * @returns {{items: Array, totalFrequency: number}}
 */
export function calculatePareto(items, threshold = 80) {
  const totalFrequency = items.reduce((sum, i) => sum + Number(i.frequency), 0);

  // Urutkan dari frekuensi tertinggi
  const sorted = [...items]
    .sort((a, b) => Number(b.frequency) - Number(a.frequency))
    .map((item, index) => {
      const pct = (Number(item.frequency) / totalFrequency) * 100;
      return { ...item, percentage: pct };
    });

  // Hitung kumulatif
  let cumulative = 0;
  const result = sorted.map((item) => {
    cumulative += item.percentage;
    return {
      ...item,
      cumulativePercentage: cumulative,
      category: cumulative <= threshold ? 'vital-few' : 'trivial-many',
    };
  });

  return { items: result, totalFrequency, threshold };
}

// ─── Private UI Functions ─────────────────────────────────────────────────────

function _renderInputRows(items) {
  const tbody = document.getElementById('pareto-items-body');
  if (!tbody) return;

  if (items.length === 0) {
    // Tambahkan 3 baris default
    for (let i = 0; i < 3; i++) {
      items.push({ id: Date.now() + i, name: '', frequency: 0 });
    }
  }

  tbody.innerHTML = items.map((item, idx) => `
    <tr data-id="${item.id}">
      <td class="row-num">${idx + 1}</td>
      <td>
        <input type="text" class="form-input form-input-sm pareto-item-name"
          placeholder="Nama faktor" value="${item.name || ''}" />
      </td>
      <td>
        <input type="number" class="form-input form-input-sm pareto-item-freq"
          placeholder="0" min="0" value="${item.frequency || 0}" style="width:90px" />
      </td>
      <td>
        <button class="btn btn-icon btn-danger-ghost btn-remove-row" data-id="${item.id}"
          title="Hapus baris">✕</button>
      </td>
    </tr>
  `).join('');

  // Pasang event delete pada setiap baris
  tbody.querySelectorAll('.btn-remove-row').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const id = Number(e.currentTarget.dataset.id);
      const idx = items.findIndex((i) => i.id === id);
      if (idx !== -1) items.splice(idx, 1);
      _renderInputRows(items);
    });
  });
}

function _collectInputItems() {
  const rows = document.querySelectorAll('#pareto-items-body tr');
  const items = [];
  rows.forEach((row) => {
    const name = row.querySelector('.pareto-item-name')?.value.trim();
    const frequency = parseFloat(row.querySelector('.pareto-item-freq')?.value) || 0;
    if (name) items.push({ id: Date.now() + Math.random(), name, frequency });
  });
  return items;
}

function _renderResults(result, threshold) {
  const tbody = document.getElementById('pareto-result-body');
  if (!tbody) return;

  tbody.innerHTML = result.items.map((item, idx) => `
    <tr class="result-row ${item.category}">
      <td>${idx + 1}</td>
      <td>${item.name}</td>
      <td>${item.frequency}</td>
      <td>${formatPercent(item.percentage)}</td>
      <td>${formatPercent(item.cumulativePercentage)}</td>
      <td><span class="badge badge-${item.category === 'vital-few' ? 'danger' : 'info'}">
        ${item.category === 'vital-few' ? 'Vital Few' : 'Trivial Many'}
      </span></td>
    </tr>
  `).join('');

  // Render kesimpulan
  const vitalFew = result.items.filter((i) => i.category === 'vital-few');
  const conclusion = document.getElementById('pareto-conclusion');
  if (conclusion) {
    conclusion.innerHTML = `
      <h4>💡 Kesimpulan</h4>
      <p><strong>${vitalFew.length} faktor</strong> dari total ${result.items.length} faktor
      menyebabkan ${threshold}% dari seluruh masalah:</p>
      <ul>${vitalFew.map((i) => `<li><strong>${i.name}</strong> — ${formatPercent(i.percentage)}</li>`).join('')}</ul>
      <p class="conclusion-recommend">Fokuskan sumber daya pada faktor-faktor "Vital Few" di atas untuk dampak terbesar.</p>
    `;
  }

  // Render Chart (lazy load Chart.js via CDN jika belum ada)
  _renderParetoChart(result.items, threshold);
}

function _renderParetoChart(items, threshold) {
  const canvas = document.getElementById('pareto-chart');
  if (!canvas) return;

  const labels = items.map((i) => i.name);
  const freqs   = items.map((i) => i.frequency);
  const cumPcts = items.map((i) => i.cumulativePercentage);

  // Destroy chart lama jika ada
  if (window.__kiziyParetoChart) {
    window.__kiziyParetoChart.destroy();
  }

  if (typeof Chart === 'undefined') {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js';
    script.onload = () => _drawChart(canvas, labels, freqs, cumPcts, threshold);
    document.head.appendChild(script);
  } else {
    _drawChart(canvas, labels, freqs, cumPcts, threshold);
  }
}

function _drawChart(canvas, labels, freqs, cumPcts, threshold) {
  window.__kiziyParetoChart = new Chart(canvas, {
    data: {
      labels,
      datasets: [
        {
          type: 'bar',
          label: 'Frekuensi',
          data: freqs,
          backgroundColor: labels.map((_, i) => cumPcts[i] <= threshold
            ? 'rgba(108, 99, 255, 0.8)'
            : 'rgba(108, 99, 255, 0.3)'
          ),
          borderColor: 'rgba(108, 99, 255, 1)',
          borderWidth: 1,
          yAxisID: 'y',
        },
        {
          type: 'line',
          label: 'Kumulatif %',
          data: cumPcts,
          borderColor: '#f72585',
          backgroundColor: 'rgba(247, 37, 133, 0.1)',
          borderWidth: 2,
          pointRadius: 4,
          fill: false,
          yAxisID: 'y2',
        },
      ],
    },
    options: {
      responsive: true,
      plugins: {
        legend: { position: 'top', labels: { color: '#e0e0e0' } },
        annotation: {
          annotations: [{
            type: 'line',
            yMin: threshold,
            yMax: threshold,
            yScaleID: 'y2',
            borderColor: '#ff6b6b',
            borderDash: [6, 3],
            label: { content: `${threshold}%`, display: true, color: '#ff6b6b' },
          }],
        },
      },
      scales: {
        x: { ticks: { color: '#a0a0b0' }, grid: { color: 'rgba(255,255,255,0.05)' } },
        y: {
          position: 'left',
          title: { display: true, text: 'Frekuensi', color: '#a0a0b0' },
          ticks: { color: '#a0a0b0' },
          grid: { color: 'rgba(255,255,255,0.05)' },
        },
        y2: {
          position: 'right',
          title: { display: true, text: 'Kumulatif %', color: '#a0a0b0' },
          ticks: { color: '#a0a0b0', callback: (v) => v + '%' },
          grid: { display: false },
          min: 0,
          max: 100,
        },
      },
    },
  });
}

async function _saveCurrentAnalysis() {
  const title = document.getElementById('pareto-title')?.value.trim();
  const description = document.getElementById('pareto-description')?.value.trim();
  const threshold = parseFloat(document.getElementById('pareto-threshold')?.value) || 80;

  if (!title) {
    showToast('Masukkan judul analisis sebelum menyimpan.', 'warning');
    return;
  }

  const items = _collectInputItems();
  if (items.length < 2) {
    showToast('Minimal 2 item diperlukan.', 'warning');
    return;
  }

  const result = calculatePareto(items, threshold);
  const template = { ...TOOL_TEMPLATES.pareto };
  const data = {
    ...template,
    title,
    description,
    items: result.items,
    metadata: { totalItems: items.length, totalFrequency: result.totalFrequency, threshold },
  };

  const localId = await DB.add('analyses', data);
  await SyncQueue.enqueue('analyses', 'CREATE', { localId, ...data });

  showToast('Analisis berhasil disimpan!', 'success');
}

async function _exportPDF() {
  const { requestPDFGeneration, openPDF } = await import('../utils/pdf.js');
  const title = document.getElementById('pareto-title')?.value.trim() || 'Pareto Analysis';
  const { pdfUrl, queued } = await requestPDFGeneration({
    reportType: 'analysis',
    title,
  });
  if (pdfUrl) openPDF(pdfUrl);
}

async function _showSavedAnalyses() {
  const analyses = await DB.getAllByIndex('analyses', 'toolType', 'pareto');
  const savedCard = document.getElementById('pareto-saved-card');
  const list = document.getElementById('pareto-saved-list');
  if (!savedCard || !list) return;

  savedCard.classList.remove('hidden');
  list.innerHTML = analyses.length === 0
    ? '<p class="text-muted">Belum ada analisis tersimpan.</p>'
    : analyses.map((a) => `
        <div class="saved-item">
          <div class="saved-info">
            <strong>${a.title}</strong>
            <small>${a.metadata?.totalItems || 0} item — ${new Date(a.createdAt).toLocaleDateString('id-ID')}</small>
          </div>
          <div class="saved-actions">
            <span class="badge badge-${a.status}">${a.status}</span>
          </div>
        </div>
      `).join('');
}

function _initMediaUpload(mediaFilesRef) {
  const fileInput = document.getElementById('pareto-file-input');
  const dropZone = document.getElementById('pareto-drop-zone');
  const previewGrid = document.getElementById('pareto-preview-grid');
  if (!fileInput || !dropZone) return;

  const handleFiles = async (files) => {
    const { processImageForUpload } = await import('../utils/media.js');
    for (const file of files) {
      try {
        const processed = await processImageForUpload(file);
        mediaFilesRef.push(processed);

        const preview = document.createElement('div');
        preview.className = 'preview-item';
        preview.innerHTML = `
          <img src="${processed.fullDataUrl}" alt="${processed.fileName}" />
          <span class="preview-name">${processed.fileName}</span>
        `;
        previewGrid?.appendChild(preview);
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  };

  fileInput.addEventListener('change', (e) => handleFiles([...e.target.files]));

  dropZone.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropZone.classList.add('drag-over');
  });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    handleFiles([...e.dataTransfer.files]);
  });
}
