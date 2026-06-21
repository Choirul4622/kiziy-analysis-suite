/**
 * KIZIY Analysis Suite — UI Helpers (ui.js)
 * ==========================================
 * Komponen UI reusable: Toast, Modal, Loader, Confirm Dialog.
 */

// ─── Toast Notifications ──────────────────────────────────────────────────────

let _toastContainer = null;

function _getToastContainer() {
  if (!_toastContainer) {
    _toastContainer = document.createElement('div');
    _toastContainer.id = 'kiziy-toast-container';
    _toastContainer.setAttribute('aria-live', 'polite');
    document.body.appendChild(_toastContainer);
  }
  return _toastContainer;
}

/**
 * Menampilkan notifikasi toast.
 * @param {string} message
 * @param {'success'|'error'|'info'|'warning'} type
 * @param {number} [duration=3500] - Durasi tampil dalam ms (0 = permanen)
 */
export function showToast(message, type = 'info', duration = 3500) {
  const container = _getToastContainer();
  const toast = document.createElement('div');
  toast.className = `kiziy-toast toast-${type}`;

  const icons = {
    success: '✓',
    error: '✕',
    info: 'ℹ',
    warning: '⚠',
  };

  toast.innerHTML = `
    <span class="toast-icon">${icons[type] || 'ℹ'}</span>
    <span class="toast-message">${message}</span>
    <button class="toast-close" aria-label="Tutup">×</button>
  `;

  const closeBtn = toast.querySelector('.toast-close');
  const dismiss = () => {
    toast.classList.add('toast-hiding');
    toast.addEventListener('animationend', () => toast.remove(), { once: true });
  };

  closeBtn.addEventListener('click', dismiss);
  container.appendChild(toast);

  // Trigger enter animation
  requestAnimationFrame(() => toast.classList.add('toast-visible'));

  if (duration > 0) {
    setTimeout(dismiss, duration);
  }

  return { dismiss };
}

// ─── Global Loader ────────────────────────────────────────────────────────────

let _loaderEl = null;

function _getLoader() {
  if (!_loaderEl) {
    _loaderEl = document.createElement('div');
    _loaderEl.id = 'kiziy-loader';
    _loaderEl.className = 'kiziy-loader-overlay hidden';
    _loaderEl.innerHTML = `
      <div class="loader-content">
        <div class="loader-spinner"></div>
        <p class="loader-text" id="loader-text">Memuat...</p>
      </div>
    `;
    document.body.appendChild(_loaderEl);
  }
  return _loaderEl;
}

/**
 * Menampilkan overlay loading.
 * @param {string} [message='Memuat...']
 */
export function showLoader(message = 'Memuat...') {
  const loader = _getLoader();
  document.getElementById('loader-text').textContent = message;
  loader.classList.remove('hidden');
}

/**
 * Menyembunyikan overlay loading.
 */
export function hideLoader() {
  const loader = _getLoader();
  loader.classList.add('hidden');
}

// ─── Modal ────────────────────────────────────────────────────────────────────

/**
 * Membuat dan menampilkan modal dialog.
 * @param {Object} options
 * @param {string} options.title
 * @param {string|HTMLElement} options.content
 * @param {Array<{label: string, type: string, action: Function}>} [options.buttons]
 * @param {string} [options.size] - 'sm' | 'md' | 'lg' | 'xl'
 * @returns {{ close: Function, element: HTMLElement }}
 */
export function showModal({ title, content, buttons = [], size = 'md' }) {
  const overlay = document.createElement('div');
  overlay.className = 'kiziy-modal-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'modal-title');

  const buttonsHtml = buttons.map((btn, i) =>
    `<button class="btn btn-${btn.type || 'ghost'}" id="modal-btn-${i}">${btn.label}</button>`
  ).join('');

  overlay.innerHTML = `
    <div class="kiziy-modal modal-${size}">
      <div class="modal-header">
        <h2 class="modal-title" id="modal-title">${title}</h2>
        <button class="modal-close-btn" aria-label="Tutup modal">×</button>
      </div>
      <div class="modal-body"></div>
      ${buttons.length > 0 ? `<div class="modal-footer">${buttonsHtml}</div>` : ''}
    </div>
  `;

  // Inject content
  const body = overlay.querySelector('.modal-body');
  if (typeof content === 'string') {
    body.innerHTML = content;
  } else {
    body.appendChild(content);
  }

  const close = () => {
    overlay.classList.add('modal-closing');
    overlay.addEventListener('animationend', () => overlay.remove(), { once: true });
  };

  // Pasang event ke tombol
  buttons.forEach((btn, i) => {
    overlay.querySelector(`#modal-btn-${i}`).addEventListener('click', () => {
      btn.action?.({ close });
    });
  });

  overlay.querySelector('.modal-close-btn').addEventListener('click', close);

  // Klik overlay untuk tutup
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  // Keyboard: Escape untuk tutup
  const handleKey = (e) => {
    if (e.key === 'Escape') {
      close();
      document.removeEventListener('keydown', handleKey);
    }
  };
  document.addEventListener('keydown', handleKey);

  document.body.appendChild(overlay);
  requestAnimationFrame(() => overlay.classList.add('modal-visible'));

  return { close, element: overlay };
}

/**
 * Dialog konfirmasi sederhana.
 * @param {string} message
 * @param {string} [confirmLabel='Ya']
 * @param {string} [cancelLabel='Batal']
 * @returns {Promise<boolean>}
 */
export function confirm(message, confirmLabel = 'Ya', cancelLabel = 'Batal') {
  return new Promise((resolve) => {
    const { close } = showModal({
      title: 'Konfirmasi',
      content: `<p>${message}</p>`,
      size: 'sm',
      buttons: [
        {
          label: cancelLabel,
          type: 'ghost',
          action: ({ close }) => { close(); resolve(false); },
        },
        {
          label: confirmLabel,
          type: 'primary',
          action: ({ close }) => { close(); resolve(true); },
        },
      ],
    });
  });
}

// ─── Sync Status Badge ────────────────────────────────────────────────────────

let _syncBadge = null;

/**
 * Memperbarui badge status sinkronisasi di header.
 * @param {Object} status
 * @param {number} status.pendingCount
 * @param {boolean} [status.isSyncing]
 */
export function updateSyncBadge({ pendingCount = 0, isSyncing = false }) {
  _syncBadge = _syncBadge || document.getElementById('sync-badge');
  if (!_syncBadge) return;

  if (isSyncing) {
    _syncBadge.textContent = '↻ Menyinkronkan...';
    _syncBadge.className = 'sync-badge syncing';
  } else if (pendingCount > 0) {
    _syncBadge.textContent = `${pendingCount} pending`;
    _syncBadge.className = 'sync-badge pending';
  } else {
    _syncBadge.textContent = '✓ Tersinkron';
    _syncBadge.className = 'sync-badge synced';
  }
}

// ─── Connectivity Indicator ───────────────────────────────────────────────────

/**
 * Inisialisasi indikator online/offline di header.
 * Dipanggil sekali saat app.js diinit.
 */
export function initConnectivityIndicator() {
  const indicator = document.getElementById('connectivity-indicator');
  if (!indicator) return;

  const update = () => {
    if (navigator.onLine) {
      indicator.textContent = '● Online';
      indicator.className = 'connectivity online';
    } else {
      indicator.textContent = '● Offline';
      indicator.className = 'connectivity offline';
    }
  };

  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update(); // state awal
}

// ─── Format Helpers ───────────────────────────────────────────────────────────

/**
 * Format angka sebagai persentase dengan 2 desimal.
 * @param {number} value
 * @returns {string}
 */
export function formatPercent(value) {
  return `${Number(value).toFixed(2)}%`;
}

/**
 * Format angka sebagai mata uang Rupiah.
 * @param {number} value
 * @returns {string}
 */
export function formatRupiah(value) {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  }).format(value);
}

/**
 * Format tanggal ke string lokal Indonesia.
 * @param {string|Date} date
 * @returns {string}
 */
export function formatDate(date) {
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(date));
}
