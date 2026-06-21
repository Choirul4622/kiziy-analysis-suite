/**
 * KIZIY Analysis Suite — Eisenhower Matrix Tool (eisenhower.js)
 * ==============================================================
 * Prioritasi tugas berdasarkan 4 kuadran Urgent × Important.
 */

import { DB } from '../db/idb.js';
import { SyncQueue } from '../sync/queue.js';
import { TOOL_TEMPLATES } from '../db/schema.js';
import { showToast } from '../utils/ui.js';

const QUADRANTS = [
  { key: 'q1', label: 'Q1 — Lakukan Segera',  desc: 'Urgent + Penting',        color: '#ef4444', icon: '🔥' },
  { key: 'q2', label: 'Q2 — Jadwalkan',        desc: 'Tidak Urgent + Penting',  color: '#6c63ff', icon: '📅' },
  { key: 'q3', label: 'Q3 — Delegasikan',      desc: 'Urgent + Tidak Penting',  color: '#f59e0b', icon: '🤝' },
  { key: 'q4', label: 'Q4 — Eliminasi',        desc: 'Tidak Urgent + Tidak Penting', color: '#6b7280', icon: '🗑' },
];

export function render() {
  return `
    <section class="view-container" id="eisenhower-view">
      <div class="view-header">
        <div>
          <h1 class="view-title">⏩ Eisenhower Matrix</h1>
          <p class="view-subtitle">Prioritaskan tugas berdasarkan urgensi dan kepentingan</p>
        </div>
        <div class="view-actions">
          <button id="btn-add-task-modal" class="btn btn-primary">+ Tambah Tugas</button>
          <button id="btn-save-eisenhower" class="btn btn-ghost">💾 Simpan</button>
        </div>
      </div>

      <!-- Title -->
      <div class="card compact-card">
        <input type="text" id="eisenhower-title" class="form-input"
          placeholder="Judul analisis (misal: Prioritas Tim Ops — Q3 2025)" />
      </div>

      <!-- 4 Quadrant Grid -->
      <div class="eisenhower-grid">
        ${QUADRANTS.map(q => `
          <div class="eisenhower-quadrant quadrant-${q.key}" id="quadrant-${q.key}"
            style="--q-color:${q.color}"
            ondragover="event.preventDefault()" ondrop="window.__kiziyEisDrop('${q.key}', event)">
            <div class="quadrant-header">
              <span class="quadrant-icon">${q.icon}</span>
              <div>
                <h3 class="quadrant-title">${q.label}</h3>
                <p class="quadrant-desc">${q.desc}</p>
              </div>
              <span class="quadrant-count" id="eis-count-${q.key}">0</span>
            </div>
            <div class="quadrant-tasks" id="tasks-${q.key}">
              <!-- Tasks rendered here -->
            </div>
          </div>
        `).join('')}
      </div>

      <!-- Add Task Modal Template -->
      <template id="add-task-template">
        <div class="form-group">
          <label for="task-title-input">Judul Tugas</label>
          <input type="text" id="task-title-input" class="form-input" placeholder="Nama tugas" />
        </div>
        <div class="form-group">
          <label for="task-notes-input">Catatan</label>
          <textarea id="task-notes-input" class="form-input" rows="2" placeholder="Deskripsi singkat"></textarea>
        </div>
        <div class="form-row">
          <div class="form-group flex-1">
            <label for="task-quadrant-select">Kuadran</label>
            <select id="task-quadrant-select" class="form-input">
              ${QUADRANTS.map(q => `<option value="${q.key}">${q.label}</option>`).join('')}
            </select>
          </div>
          <div class="form-group flex-1">
            <label for="task-deadline-input">Deadline</label>
            <input type="date" id="task-deadline-input" class="form-input" />
          </div>
        </div>
      </template>
    </section>
  `;
}

export function init() {
  const state = JSON.parse(JSON.stringify(TOOL_TEMPLATES.eisenhower));
  _renderAllQuadrants(state);

  document.getElementById('btn-add-task-modal')?.addEventListener('click', () => {
    const tmpl = document.getElementById('add-task-template');
    const content = document.importNode(tmpl.content, true);
    const wrapper = document.createElement('div');
    wrapper.appendChild(content);

    const { showModal } = import('../utils/ui.js');
    // Use dynamic import for modal
    import('../utils/ui.js').then(({ showModal }) => {
      showModal({
        title: '+ Tambah Tugas',
        content: wrapper,
        size: 'md',
        buttons: [
          { label: 'Batal', type: 'ghost', action: ({ close }) => close() },
          {
            label: 'Tambahkan',
            type: 'primary',
            action: ({ close }) => {
              const title = document.getElementById('task-title-input')?.value.trim();
              const notes = document.getElementById('task-notes-input')?.value.trim();
              const quadrant = document.getElementById('task-quadrant-select')?.value;
              const deadline = document.getElementById('task-deadline-input')?.value;

              if (!title) { showToast('Judul tugas wajib diisi.', 'warning'); return; }

              const task = { id: Date.now(), title, notes, deadline, priority: 'normal' };
              state.tasks[quadrant].push(task);
              state.metadata.counts[quadrant]++;
              _renderAllQuadrants(state);
              close();
            },
          },
        ],
      });
    });
  });

  document.getElementById('btn-save-eisenhower')?.addEventListener('click', async () => {
    const title = document.getElementById('eisenhower-title')?.value.trim();
    if (!title) { showToast('Masukkan judul analisis.', 'warning'); return; }
    const data = { ...state, title };
    const localId = await DB.add('analyses', data);
    await SyncQueue.enqueue('analyses', 'CREATE', { localId, ...data });
    showToast('Eisenhower Matrix tersimpan!', 'success');
  });

  // Drag & Drop global handler
  window.__kiziyEisDrop = (targetQuadrant, event) => {
    const taskData = JSON.parse(event.dataTransfer.getData('application/json') || '{}');
    const { taskId, fromQuadrant } = taskData;
    if (!taskId || !fromQuadrant || fromQuadrant === targetQuadrant) return;

    const taskIdx = state.tasks[fromQuadrant].findIndex(t => t.id === taskId);
    if (taskIdx === -1) return;

    const [task] = state.tasks[fromQuadrant].splice(taskIdx, 1);
    state.tasks[targetQuadrant].push(task);
    _renderAllQuadrants(state);
  };
}

function _renderAllQuadrants(state) {
  QUADRANTS.forEach(q => {
    _renderQuadrant(q.key, state.tasks[q.key]);
    const countEl = document.getElementById(`eis-count-${q.key}`);
    if (countEl) countEl.textContent = state.tasks[q.key].length;
  });
}

function _renderQuadrant(quadrantKey, tasks) {
  const container = document.getElementById(`tasks-${quadrantKey}`);
  if (!container) return;

  container.innerHTML = tasks.length === 0
    ? '<p class="quadrant-empty">Seret tugas ke sini atau klik "+ Tambah Tugas"</p>'
    : tasks.map(task => `
        <div class="task-card" draggable="true" data-task-id="${task.id}" data-quadrant="${quadrantKey}">
          <p class="task-title">${task.title}</p>
          ${task.notes ? `<p class="task-notes">${task.notes}</p>` : ''}
          ${task.deadline ? `<span class="task-deadline">📅 ${new Date(task.deadline).toLocaleDateString('id-ID')}</span>` : ''}
        </div>
      `).join('');

  // Pasang drag start events
  container.querySelectorAll('.task-card').forEach(card => {
    card.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData('application/json', JSON.stringify({
        taskId: Number(card.dataset.taskId),
        fromQuadrant: card.dataset.quadrant,
      }));
    });
  });
}
