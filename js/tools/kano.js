/**
 * KIZIY Analysis Suite — Kano Model Tool (kano.js)
 * =================================================
 * Klasifikasi fitur produk berdasarkan survei kepuasan pelanggan.
 * Kano Matrix: Functional × Dysfunctional response.
 */

import { DB } from '../db/idb.js';
import { SyncQueue } from '../sync/queue.js';
import { TOOL_TEMPLATES } from '../db/schema.js';
import { showToast } from '../utils/ui.js';

// Tabel evaluasi Kano (Functional × Dysfunctional)
const KANO_EVAL = {
  like:     { like:'Q',  must:'A',  neutral:'A',  live:'O',  dislike:'O' },
  must:     { like:'A',  must:'I',  neutral:'I',  live:'I',  dislike:'M' },
  neutral:  { like:'A',  must:'I',  neutral:'I',  live:'I',  dislike:'M' },
  live:     { like:'O',  must:'I',  neutral:'I',  live:'I',  dislike:'M' },
  dislike:  { like:'R',  must:'R',  neutral:'R',  live:'R',  dislike:'Q' },
};

const RESPONSE_OPTIONS = ['like', 'must', 'neutral', 'live', 'dislike'];
const RESPONSE_LABELS  = { like:'Suka', must:'Sudah Seharusnya', neutral:'Netral', live:'Bisa Diterima', dislike:'Tidak Suka' };
const CATEGORY_LABELS  = { A:'Attractive', M:'Must-be', O:'Performance', I:'Indifferent', R:'Reverse', Q:'Questionable' };
const CATEGORY_COLORS  = { A:'#6c63ff', M:'#ef4444', O:'#22c55e', I:'#6b7280', R:'#f59e0b', Q:'#8b5cf6' };

export function render() {
  return `
    <section class="view-container" id="kano-view">
      <div class="view-header">
        <div>
          <h1 class="view-title">⭐ Kano Model</h1>
          <p class="view-subtitle">Klasifikasikan fitur produk berdasarkan kepuasan pelanggan</p>
        </div>
        <div class="view-actions">
          <button id="btn-add-kano-feature" class="btn btn-primary">+ Tambah Fitur</button>
          <button id="btn-add-kano-respondent" class="btn btn-ghost">+ Responden</button>
          <button id="btn-calculate-kano" class="btn btn-primary">📊 Analisis</button>
          <button id="btn-save-kano" class="btn btn-ghost">💾 Simpan</button>
        </div>
      </div>

      <div class="form-group card compact-card">
        <input type="text" id="kano-title" class="form-input"
          placeholder="Judul Survei Kano (misal: Feature Validation — App v2.0)" />
      </div>

      <!-- Survey Table -->
      <div class="card">
        <h3 class="card-title">Tabel Survei Kano</h3>
        <p class="text-muted">Untuk setiap fitur, isi respons Functional (jika ada) dan Dysfunctional (jika tidak ada).</p>
        <div class="kano-table-wrapper">
          <table class="kiziy-table kano-survey-table" id="kano-survey-table">
            <thead>
              <tr>
                <th rowspan="2">Fitur</th>
                <th colspan="5" class="kano-header-functional">Functional (Jika Fitur Ada)</th>
                <th colspan="5" class="kano-header-dysfunctional">Dysfunctional (Jika Fitur Tidak Ada)</th>
              </tr>
              <tr>
                ${RESPONSE_OPTIONS.map(o => `<th class="kano-resp">${RESPONSE_LABELS[o]}</th>`).join('')}
                ${RESPONSE_OPTIONS.map(o => `<th class="kano-resp">${RESPONSE_LABELS[o]}</th>`).join('')}
              </tr>
            </thead>
            <tbody id="kano-survey-body">
              <tr><td colspan="11" class="table-empty">Tambahkan fitur untuk memulai survei.</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- Hasil Kano -->
      <div class="hidden card" id="kano-results-card">
        <h3 class="card-title">Hasil Klasifikasi Kano</h3>

        <!-- Category Summary -->
        <div class="kano-summary-grid" id="kano-summary-grid"></div>

        <!-- Result Table -->
        <table class="kiziy-table" id="kano-result-table">
          <thead>
            <tr>
              <th>Fitur</th>
              <th>Kategori</th>
              <th>Satisfaction Score</th>
              <th>Dissatisfaction Score</th>
              <th>Rekomendasi</th>
            </tr>
          </thead>
          <tbody id="kano-result-body"></tbody>
        </table>
      </div>
    </section>
  `;
}

export function init() {
  const state = JSON.parse(JSON.stringify(TOOL_TEMPLATES.kano));

  document.getElementById('btn-add-kano-feature')?.addEventListener('click', () => {
    import('../utils/ui.js').then(({ showModal }) => {
      const content = `
        <div class="form-group">
          <label for="kano-feature-name">Nama Fitur</label>
          <input type="text" id="kano-feature-name" class="form-input" placeholder="Misal: Dark Mode" />
        </div>
        <div class="form-group">
          <label for="kano-feature-desc">Deskripsi</label>
          <textarea id="kano-feature-desc" class="form-input" rows="2"
            placeholder="Deskripsi singkat fitur"></textarea>
        </div>
      `;
      showModal({
        title: '+ Tambah Fitur',
        content,
        size: 'sm',
        buttons: [
          { label: 'Batal', type: 'ghost', action: ({ close }) => close() },
          {
            label: 'Tambah',
            type: 'primary',
            action: ({ close }) => {
              const name = document.getElementById('kano-feature-name')?.value.trim();
              if (!name) { showToast('Nama fitur wajib diisi.', 'warning'); return; }
              state.features.push({
                id: Date.now(),
                name,
                description: document.getElementById('kano-feature-desc')?.value.trim(),
                responses: [],
                category: null,
              });
              _renderSurveyTable(state);
              close();
            },
          },
        ],
      });
    });
  });

  document.getElementById('btn-add-kano-respondent')?.addEventListener('click', () => {
    if (state.features.length === 0) {
      showToast('Tambahkan fitur terlebih dahulu.', 'warning');
      return;
    }
    const respondentId = `R${Date.now()}`;
    state.features.forEach(f => {
      f.responses.push({ respondentId, functional: 'neutral', dysfunctional: 'neutral' });
    });
    state.metadata.totalRespondents++;
    _renderSurveyTable(state);
    showToast('Responden ditambahkan.', 'success');
  });

  document.getElementById('btn-calculate-kano')?.addEventListener('click', () => {
    const result = calculateKano(state.features);
    _renderResults(result);
    document.getElementById('kano-results-card')?.classList.remove('hidden');
  });

  document.getElementById('btn-save-kano')?.addEventListener('click', async () => {
    const title = document.getElementById('kano-title')?.value.trim();
    if (!title) { showToast('Masukkan judul survei.', 'warning'); return; }
    const data = { ...state, title };
    const localId = await DB.add('analyses', data);
    await SyncQueue.enqueue('analyses', 'CREATE', { localId, ...data });
    showToast('Kano Model tersimpan!', 'success');
  });

  _renderSurveyTable(state);
}

/**
 * Hitung kategori Kano untuk setiap fitur berdasarkan semua responden.
 * @param {Array} features
 * @returns {Array} fitur dengan kategori dan skor
 */
export function calculateKano(features) {
  return features.map(feature => {
    const categoryCounts = { A: 0, M: 0, O: 0, I: 0, R: 0, Q: 0 };

    feature.responses.forEach(resp => {
      const cat = KANO_EVAL[resp.functional]?.[resp.dysfunctional] || 'Q';
      categoryCounts[cat]++;
    });

    // Tentukan kategori dominan
    const dominant = Object.entries(categoryCounts)
      .sort((a, b) => b[1] - a[1])[0][0];

    const n = feature.responses.length || 1;
    const satisfactionScore = ((categoryCounts.A + categoryCounts.O) / n).toFixed(2);
    const dissatisfactionScore = (((categoryCounts.O + categoryCounts.M) / n) * -1).toFixed(2);

    return { ...feature, category: dominant, categoryCounts, satisfactionScore, dissatisfactionScore };
  });
}

function _renderSurveyTable(state) {
  const tbody = document.getElementById('kano-survey-body');
  if (!tbody) return;

  if (state.features.length === 0) {
    tbody.innerHTML = '<tr><td colspan="11" class="table-empty">Tambahkan fitur untuk memulai survei.</td></tr>';
    return;
  }

  tbody.innerHTML = state.features.map(f => `
    <tr>
      <td><strong>${f.name}</strong><br><small class="text-muted">${f.description || ''}</small></td>
      ${f.responses.length > 0
        ? `
          ${RESPONSE_OPTIONS.map(opt => `
            <td class="kano-resp-cell">
              <input type="radio" name="f-${f.id}-func" value="${opt}"
                ${f.responses[0]?.functional === opt ? 'checked' : ''} />
            </td>`).join('')}
          ${RESPONSE_OPTIONS.map(opt => `
            <td class="kano-resp-cell">
              <input type="radio" name="f-${f.id}-dysfunc" value="${opt}"
                ${f.responses[0]?.dysfunctional === opt ? 'checked' : ''} />
            </td>`).join('')}
        `
        : `<td colspan="10" class="text-muted text-center">Tambah responden untuk mengisi survei</td>`
      }
    </tr>
  `).join('');
}

function _renderResults(features) {
  const summaryGrid = document.getElementById('kano-summary-grid');
  const tbody = document.getElementById('kano-result-body');
  if (!summaryGrid || !tbody) return;

  const counts = { A: 0, M: 0, O: 0, I: 0, R: 0, Q: 0 };
  features.forEach(f => { if (f.category) counts[f.category]++; });

  summaryGrid.innerHTML = Object.entries(CATEGORY_LABELS).map(([cat, label]) => `
    <div class="kano-summary-card" style="--cat-color:${CATEGORY_COLORS[cat]}">
      <span class="kano-cat-code">${cat}</span>
      <span class="kano-cat-name">${label}</span>
      <span class="kano-cat-count">${counts[cat]}</span>
    </div>
  `).join('');

  const RECOMMENDATIONS = {
    A: 'Investasikan — menjadi pembeda kompetitif',
    M: 'Wajib ada — jangan sampai absen',
    O: 'Optimalkan — langsung pengaruhi kepuasan',
    I: 'Pertimbangkan ulang — tidak signifikan',
    R: 'Hilangkan atau ubah arah',
    Q: 'Pertanyaan survei perlu diperjelas',
  };

  tbody.innerHTML = features.map(f => `
    <tr>
      <td><strong>${f.name}</strong></td>
      <td><span class="badge" style="background:${CATEGORY_COLORS[f.category] || '#666'}">${CATEGORY_LABELS[f.category] || f.category}</span></td>
      <td>${f.satisfactionScore}</td>
      <td>${f.dissatisfactionScore}</td>
      <td class="text-muted">${RECOMMENDATIONS[f.category] || '-'}</td>
    </tr>
  `).join('');
}
