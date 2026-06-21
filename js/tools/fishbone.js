/**
 * KIZIY Analysis Suite — Fishbone / Ishikawa Diagram Tool (fishbone.js)
 * =======================================================================
 * Visual diagram akar penyebab masalah menggunakan 6M analysis.
 */

import { DB } from '../db/idb.js';
import { SyncQueue } from '../sync/queue.js';
import { TOOL_TEMPLATES } from '../db/schema.js';
import { showToast } from '../utils/ui.js';

const CATEGORIES_6M = ['man', 'machine', 'method', 'material', 'measurement', 'environment'];

export function render() {
  return `
    <section class="view-container" id="fishbone-view">
      <div class="view-header">
        <div>
          <h1 class="view-title">🐟 Fishbone Diagram</h1>
          <p class="view-subtitle">Analisis akar penyebab masalah (6M Ishikawa)</p>
        </div>
        <div class="view-actions">
          <button id="btn-save-fishbone" class="btn btn-primary">💾 Simpan</button>
          <button id="btn-render-fishbone-svg" class="btn btn-ghost">🎨 Generate Diagram</button>
        </div>
      </div>

      <!-- Problem Statement -->
      <div class="card">
        <div class="form-row">
          <div class="form-group flex-1">
            <label for="fishbone-title">Judul Analisis</label>
            <input type="text" id="fishbone-title" class="form-input" placeholder="Misal: Analisis Penyebab Keterlambatan Produksi" />
          </div>
        </div>
        <div class="form-group">
          <label for="fishbone-problem">Pernyataan Masalah (Kepala Ikan)</label>
          <input type="text" id="fishbone-problem" class="form-input"
            placeholder="Misal: Tingkat penolakan produk meningkat 15% di bulan Juni" />
        </div>
      </div>

      <!-- 6M Category Cards -->
      <div class="fishbone-categories-grid" id="fishbone-categories-grid">
        ${CATEGORIES_6M.map(cat => `
          <div class="card fishbone-category-card" id="fishbone-cat-${cat}">
            <h4 class="fishbone-cat-title fishbone-cat-${cat}">${_getCatLabel(cat)}</h4>
            <div class="causes-list" id="causes-${cat}">
              <!-- Dipopulasi oleh JS -->
            </div>
            <div class="cause-input-row">
              <input type="text" class="form-input form-input-sm fishbone-cause-input"
                id="cause-input-${cat}" placeholder="Tambah penyebab..." />
              <button class="btn btn-sm btn-primary btn-add-cause" data-cat="${cat}">+</button>
            </div>
          </div>
        `).join('')}
      </div>

      <!-- Visual Diagram Preview -->
      <div class="card hidden" id="fishbone-diagram-card">
        <h3 class="card-title">Diagram Visual</h3>
        <div id="fishbone-svg-container" class="fishbone-svg-container"></div>
      </div>
    </section>
  `;
}

export function init() {
  const state = { ...TOOL_TEMPLATES.fishbone };

  CATEGORIES_6M.forEach(cat => {
    _renderCauses(cat, state.categories[cat].causes);

    document.querySelector(`.btn-add-cause[data-cat="${cat}"]`)?.addEventListener('click', () => {
      const input = document.getElementById(`cause-input-${cat}`);
      const text = input.value.trim();
      if (!text) return;
      state.categories[cat].causes.push({ id: Date.now(), description: text, subCauses: [] });
      _renderCauses(cat, state.categories[cat].causes);
      input.value = '';
    });

    document.getElementById(`cause-input-${cat}`)?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.querySelector(`.btn-add-cause[data-cat="${cat}"]`).click();
    });
  });

  document.getElementById('btn-save-fishbone')?.addEventListener('click', async () => {
    const title = document.getElementById('fishbone-title').value.trim();
    const problem = document.getElementById('fishbone-problem').value.trim();
    if (!title || !problem) { showToast('Lengkapi judul dan pernyataan masalah.', 'warning'); return; }
    const data = { ...state, title, problem };
    const localId = await DB.add('analyses', data);
    await SyncQueue.enqueue('analyses', 'CREATE', { localId, ...data });
    showToast('Fishbone Analysis tersimpan!', 'success');
  });

  document.getElementById('btn-render-fishbone-svg')?.addEventListener('click', () => {
    const problem = document.getElementById('fishbone-problem').value.trim() || 'Masalah Utama';
    _generateSVGDiagram(state, problem);
    document.getElementById('fishbone-diagram-card')?.classList.remove('hidden');
  });
}

function _renderCauses(cat, causes) {
  const list = document.getElementById(`causes-${cat}`);
  if (!list) return;
  list.innerHTML = causes.map(c => `
    <div class="cause-item">
      <span class="cause-bullet">▸</span>
      <span class="cause-text">${c.description}</span>
      <button class="btn-remove-cause" data-cat="${cat}" data-id="${c.id}">✕</button>
    </div>
  `).join('') || '<p class="text-muted-sm">Belum ada penyebab.</p>';

  list.querySelectorAll('.btn-remove-cause').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const { cat, id } = e.currentTarget.dataset;
      // Remove handled by parent init closure — simplified for boilerplate
      e.currentTarget.closest('.cause-item').remove();
    });
  });
}

function _generateSVGDiagram(state, problem) {
  const container = document.getElementById('fishbone-svg-container');
  if (!container) return;

  const W = 900, H = 500;
  const cats = CATEGORIES_6M;
  const topCats = cats.slice(0, 3);
  const bottomCats = cats.slice(3);

  const lines = [
    // Tulang punggung utama
    `<line x1="50" y1="${H/2}" x2="${W-100}" y2="${H/2}" stroke="#6c63ff" stroke-width="3"/>`,
    // Kepala ikan
    `<polygon points="${W-100},${H/2-30} ${W},${H/2} ${W-100},${H/2+30}" fill="#6c63ff"/>`,
    `<text x="${W-50}" y="${H/2+5}" text-anchor="middle" font-size="11" fill="white">MASALAH</text>`,
    // Label masalah
    `<rect x="${W-230}" y="${H/2-25}" width="120" height="50" rx="8" fill="#2d2b55"/>`,
    `<text x="${W-170}" y="${H/2+5}" text-anchor="middle" font-size="10" fill="#ccc">${problem.substring(0,20)}...</text>`,
  ];

  // Tulang atas (3 kategori)
  topCats.forEach((cat, i) => {
    const x = 150 + i * 220;
    const causes = state.categories[cat].causes.slice(0, 3);
    lines.push(`<line x1="${x}" y1="${H/2}" x2="${x+80}" y2="${H/2 - 120}" stroke="#4cc9f0" stroke-width="2"/>`);
    lines.push(`<text x="${x+85}" y="${H/2-125}" font-size="12" fill="#4cc9f0" font-weight="bold">${_getCatLabel(cat).split('/')[0]}</text>`);
    causes.forEach((c, ci) => {
      lines.push(`<text x="${x+90+ci*5}" y="${H/2-95+ci*20}" font-size="10" fill="#a0a0c0">• ${c.description.substring(0,18)}</text>`);
    });
  });

  // Tulang bawah (3 kategori)
  bottomCats.forEach((cat, i) => {
    const x = 150 + i * 220;
    const causes = state.categories[cat].causes.slice(0, 3);
    lines.push(`<line x1="${x}" y1="${H/2}" x2="${x+80}" y2="${H/2 + 120}" stroke="#f72585" stroke-width="2"/>`);
    lines.push(`<text x="${x+85}" y="${H/2+135}" font-size="12" fill="#f72585" font-weight="bold">${_getCatLabel(cat).split('/')[0]}</text>`);
    causes.forEach((c, ci) => {
      lines.push(`<text x="${x+90+ci*5}" y="${H/2+100-ci*20}" font-size="10" fill="#a0a0c0">• ${c.description.substring(0,18)}</text>`);
    });
  });

  container.innerHTML = `
    <svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"
      style="background:#1a1a2e; border-radius:12px; width:100%">
      ${lines.join('\n')}
    </svg>`;
}

function _getCatLabel(cat) {
  const labels = {
    man: 'Man / Manusia', machine: 'Machine / Mesin', method: 'Method / Metode',
    material: 'Material / Bahan', measurement: 'Measurement / Ukuran',
    environment: 'Environment / Lingkungan',
  };
  return labels[cat] || cat;
}
