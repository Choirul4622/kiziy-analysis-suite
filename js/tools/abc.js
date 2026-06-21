/**
 * KIZIY Analysis Suite — ABC Analysis Tool (abc.js)
 * ==================================================
 * Klasifikasi ABC berdasarkan kontribusi nilai kumulatif.
 * A = 0-80%, B = 80-95%, C = 95-100%
 */

import { DB } from '../db/idb.js';
import { SyncQueue } from '../sync/queue.js';
import { TOOL_TEMPLATES } from '../db/schema.js';
import { showToast, formatPercent, formatRupiah } from '../utils/ui.js';

export function render() {
  return `
    <section class="view-container" id="abc-view">
      <div class="view-header">
        <div>
          <h1 class="view-title">🅰 ABC Analysis</h1>
          <p class="view-subtitle">Klasifikasi item berdasarkan kontribusi nilai</p>
        </div>
        <div class="view-actions">
          <button id="btn-calculate-abc" class="btn btn-primary">Analisis</button>
          <button id="btn-save-abc" class="btn btn-ghost">💾 Simpan</button>
        </div>
      </div>

      <div class="card">
        <div class="form-row">
          <div class="form-group flex-1">
            <label for="abc-title">Judul Analisis</label>
            <input type="text" id="abc-title" class="form-input" placeholder="Misal: Analisis Inventori Gudang A" />
          </div>
          <div class="form-group">
            <label>Threshold</label>
            <div class="threshold-inputs">
              <input type="number" id="abc-threshold-a" class="form-input" value="80" min="1" max="99" style="width:70px" title="A (%)" />
              <input type="number" id="abc-threshold-b" class="form-input" value="95" min="1" max="100" style="width:70px" title="B (%)" />
            </div>
          </div>
        </div>

        <div class="input-table-wrapper">
          <table class="input-table" id="abc-input-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Nama Item / SKU</th>
                <th>Nilai (Unit / Rupiah)</th>
                <th></th>
              </tr>
            </thead>
            <tbody id="abc-items-body"></tbody>
          </table>
        </div>
        <div class="form-actions">
          <button id="btn-add-abc-row" class="btn btn-ghost btn-sm">+ Tambah Baris</button>
        </div>
      </div>

      <!-- Hasil -->
      <div class="hidden" id="abc-results-section">
        <!-- Summary Cards -->
        <div class="abc-summary-grid">
          <div class="abc-summary-card category-a">
            <span class="abc-cat-label">Kategori A</span>
            <span class="abc-cat-count" id="abc-count-a">0 item</span>
            <span class="abc-cat-pct" id="abc-pct-a">0%</span>
            <p class="abc-cat-desc">Prioritas Tinggi — Perhatian Penuh</p>
          </div>
          <div class="abc-summary-card category-b">
            <span class="abc-cat-label">Kategori B</span>
            <span class="abc-cat-count" id="abc-count-b">0 item</span>
            <span class="abc-cat-pct" id="abc-pct-b">0%</span>
            <p class="abc-cat-desc">Prioritas Menengah — Monitor Berkala</p>
          </div>
          <div class="abc-summary-card category-c">
            <span class="abc-cat-label">Kategori C</span>
            <span class="abc-cat-count" id="abc-count-c">0 item</span>
            <span class="abc-cat-pct" id="abc-pct-c">0%</span>
            <p class="abc-cat-desc">Prioritas Rendah — Kontrol Minimal</p>
          </div>
        </div>

        <div class="card">
          <h3 class="card-title">Tabel Hasil ABC</h3>
          <table class="kiziy-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Item</th>
                <th>Nilai</th>
                <th>%</th>
                <th>Kumulatif %</th>
                <th>Kategori</th>
              </tr>
            </thead>
            <tbody id="abc-result-body"></tbody>
          </table>
        </div>
      </div>
    </section>
  `;
}

export function init() {
  let items = [];
  _addRow(items); _addRow(items); _addRow(items);
  _render(items);

  document.getElementById('btn-add-abc-row')?.addEventListener('click', () => {
    _addRow(items);
    _render(items);
  });

  document.getElementById('btn-calculate-abc')?.addEventListener('click', () => {
    const data = _collect();
    if (data.length < 2) { showToast('Minimal 2 item.', 'warning'); return; }
    const thresholdA = parseFloat(document.getElementById('abc-threshold-a').value) || 80;
    const thresholdB = parseFloat(document.getElementById('abc-threshold-b').value) || 95;
    const result = calculateABC(data, thresholdA, thresholdB);
    _renderResults(result, thresholdA, thresholdB);
    document.getElementById('abc-results-section')?.classList.remove('hidden');
  });

  document.getElementById('btn-save-abc')?.addEventListener('click', async () => {
    const title = document.getElementById('abc-title').value.trim();
    if (!title) { showToast('Masukkan judul analisis.', 'warning'); return; }
    const items = _collect();
    const localId = await DB.add('analyses', { ...TOOL_TEMPLATES.abc, title, items });
    await SyncQueue.enqueue('analyses', 'CREATE', { localId, toolType: 'abc', title, items });
    showToast('ABC Analysis tersimpan!', 'success');
  });
}

export function calculateABC(items, thresholdA = 80, thresholdB = 95) {
  const total = items.reduce((s, i) => s + Number(i.value), 0);
  const sorted = [...items].sort((a, b) => Number(b.value) - Number(a.value));
  let cumulative = 0;
  return sorted.map((item) => {
    const pct = (Number(item.value) / total) * 100;
    cumulative += pct;
    const cat = cumulative <= thresholdA ? 'A' : cumulative <= thresholdB ? 'B' : 'C';
    return { ...item, percentage: pct, cumulativePercentage: cumulative, category: cat };
  });
}

function _addRow(items) {
  items.push({ id: Date.now() + Math.random(), name: '', value: 0 });
}

function _render(items) {
  const tbody = document.getElementById('abc-items-body');
  if (!tbody) return;
  tbody.innerHTML = items.map((item, i) => `
    <tr data-id="${item.id}">
      <td>${i + 1}</td>
      <td><input type="text" class="form-input form-input-sm abc-item-name" placeholder="Nama item" value="${item.name}" /></td>
      <td><input type="number" class="form-input form-input-sm abc-item-value" placeholder="0" min="0" value="${item.value}" /></td>
      <td><button class="btn btn-icon btn-danger-ghost abc-remove" data-id="${item.id}">✕</button></td>
    </tr>
  `).join('');
  tbody.querySelectorAll('.abc-remove').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      const id = Number(e.currentTarget.dataset.id);
      items.splice(items.findIndex(i => i.id === id), 1);
      _render(items);
    });
  });
}

function _collect() {
  return [...document.querySelectorAll('#abc-items-body tr')].map((row) => ({
    id: Date.now() + Math.random(),
    name: row.querySelector('.abc-item-name')?.value.trim(),
    value: parseFloat(row.querySelector('.abc-item-value')?.value) || 0,
  })).filter(i => i.name);
}

function _renderResults(result, tA, tB) {
  const counts = { A: 0, B: 0, C: 0 };
  result.forEach(i => counts[i.category]++);

  ['A', 'B', 'C'].forEach(cat => {
    document.getElementById(`abc-count-${cat.toLowerCase()}`).textContent = `${counts[cat]} item`;
    document.getElementById(`abc-pct-${cat.toLowerCase()}`).textContent =
      `${((counts[cat] / result.length) * 100).toFixed(1)}% item`;
  });

  const tbody = document.getElementById('abc-result-body');
  if (tbody) {
    tbody.innerHTML = result.map((item, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${item.name}</td>
        <td>${formatRupiah(item.value)}</td>
        <td>${formatPercent(item.percentage)}</td>
        <td>${formatPercent(item.cumulativePercentage)}</td>
        <td><span class="badge badge-abc-${item.category.toLowerCase()}">${item.category}</span></td>
      </tr>
    `).join('');
  }
}
