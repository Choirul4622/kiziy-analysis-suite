/**
 * KIZIY Analysis Suite — IndexedDB Wrapper (idb.js)
 * ==================================================
 * Menyediakan abstraksi Promise-based untuk semua operasi IndexedDB.
 *
 * Penggunaan:
 *   import { DB } from './idb.js';
 *   await DB.open();
 *   const projects = await DB.getAll('projects');
 *   const id = await DB.add('projects', { name: 'Project A', ... });
 */

import { DB_NAME, DB_VERSION, SCHEMA } from './schema.js';

// Singleton instance koneksi DB
let _db = null;

/**
 * Membuka koneksi ke IndexedDB.
 * Jika sudah terbuka, mengembalikan instance yang ada.
 * @returns {Promise<IDBDatabase>}
 */
function open() {
  return new Promise((resolve, reject) => {
    if (_db) return resolve(_db);

    const request = indexedDB.open(DB_NAME, DB_VERSION);

    // ── onupgradeneeded: Dipanggil saat DB baru pertama kali dibuat
    //    atau saat DB_VERSION diupgrade. Di sinilah schema dibuat.
    request.onupgradeneeded = (event) => {
      const db = event.target.result;
      const oldVersion = event.oldVersion;
      console.log(`[IDB] Upgrade dari versi ${oldVersion} → ${DB_VERSION}`);

      SCHEMA.forEach((store) => {
        // Buat object store jika belum ada
        if (!db.objectStoreNames.contains(store.name)) {
          const objectStore = db.createObjectStore(store.name, store.options);

          // Buat semua index untuk store ini
          store.indexes.forEach((idx) => {
            objectStore.createIndex(idx.name, idx.keyPath, idx.options);
          });

          console.log(`[IDB] Object store "${store.name}" dibuat.`);
        }
      });
    };

    request.onsuccess = (event) => {
      _db = event.target.result;
      console.log(`[IDB] Database "${DB_NAME}" v${DB_VERSION} terbuka.`);

      // Tangani error async pada koneksi
      _db.onerror = (e) => console.error('[IDB] Database error:', e.target.error);

      resolve(_db);
    };

    request.onerror = (event) => {
      console.error('[IDB] Gagal membuka database:', event.target.error);
      reject(event.target.error);
    };

    request.onblocked = () => {
      console.warn('[IDB] Database diblokir — tutup tab lain yang menggunakan app ini.');
    };
  });
}

/**
 * Menutup koneksi database.
 */
function close() {
  if (_db) {
    _db.close();
    _db = null;
    console.log('[IDB] Database ditutup.');
  }
}

/**
 * Menjalankan transaksi dan mengembalikan Promise.
 * @param {string|string[]} storeNames - Nama store yang terlibat
 * @param {string} mode - 'readonly' | 'readwrite'
 * @param {Function} callback - (transaction) => IDBRequest
 * @returns {Promise<any>}
 */
function transaction(storeNames, mode, callback) {
  return new Promise(async (resolve, reject) => {
    const db = await open();
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    const tx = db.transaction(names, mode);
    const result = callback(tx);

    // Tangani request yang dikembalikan dari callback
    if (result && typeof result.onsuccess !== 'undefined') {
      result.onsuccess = (e) => resolve(e.target.result);
      result.onerror = (e) => reject(e.target.error);
    } else {
      tx.oncomplete = () => resolve(result);
    }

    tx.onerror = (e) => reject(e.target.error);
    tx.onabort = (e) => reject(new Error('Transaction aborted'));
  });
}

// ─── CRUD Operations ─────────────────────────────────────────────────────────

/**
 * Menambahkan record baru ke object store.
 * Secara otomatis menambahkan timestamp createdAt dan updatedAt.
 * @param {string} storeName
 * @param {Object} data
 * @returns {Promise<IDBValidKey>} - key dari record yang ditambahkan
 */
async function add(storeName, data) {
  const now = new Date().toISOString();
  const record = {
    ...data,
    remoteId: data.remoteId || null,    // Belum tersinkron → null
    status: data.status || 'pending',    // pending | synced | error
    createdAt: data.createdAt || now,
    updatedAt: data.updatedAt || now,
  };

  return transaction(storeName, 'readwrite', (tx) =>
    tx.objectStore(storeName).add(record)
  );
}

/**
 * Mengambil satu record berdasarkan primary key.
 * @param {string} storeName
 * @param {IDBValidKey} key
 * @returns {Promise<Object|undefined>}
 */
async function get(storeName, key) {
  return transaction(storeName, 'readonly', (tx) =>
    tx.objectStore(storeName).get(key)
  );
}

/**
 * Mengambil semua record dari sebuah object store.
 * @param {string} storeName
 * @returns {Promise<Object[]>}
 */
function getAll(storeName) {
  return new Promise(async (resolve, reject) => {
    const db = await open();
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const request = store.getAll();

    request.onsuccess = (e) => resolve(e.target.result);
    request.onerror = (e) => reject(e.target.error);
  });
}

/**
 * Mengambil semua record berdasarkan nilai index.
 * @param {string} storeName
 * @param {string} indexName
 * @param {IDBValidKey} value
 * @returns {Promise<Object[]>}
 */
function getAllByIndex(storeName, indexName, value) {
  return new Promise(async (resolve, reject) => {
    const db = await open();
    const tx = db.transaction(storeName, 'readonly');
    const index = tx.objectStore(storeName).index(indexName);
    const request = index.getAll(value);

    request.onsuccess = (e) => resolve(e.target.result);
    request.onerror = (e) => reject(e.target.error);
  });
}

/**
 * Memperbarui record yang ada. Gunakan untuk update parsial maupun penuh.
 * Secara otomatis memperbarui updatedAt.
 * @param {string} storeName
 * @param {Object} data - Harus menyertakan keyPath (localId)
 * @returns {Promise<IDBValidKey>}
 */
async function update(storeName, data) {
  const existing = await get(storeName, data.localId);
  if (!existing) throw new Error(`Record tidak ditemukan di "${storeName}" (localId: ${data.localId})`);

  const updated = {
    ...existing,
    ...data,
    updatedAt: new Date().toISOString(),
  };

  return transaction(storeName, 'readwrite', (tx) =>
    tx.objectStore(storeName).put(updated)
  );
}

/**
 * Menghapus record berdasarkan primary key.
 * @param {string} storeName
 * @param {IDBValidKey} key
 * @returns {Promise<void>}
 */
function remove(storeName, key) {
  return transaction(storeName, 'readwrite', (tx) =>
    tx.objectStore(storeName).delete(key)
  );
}

/**
 * Menghapus semua record dari sebuah store.
 * @param {string} storeName
 * @returns {Promise<void>}
 */
function clearStore(storeName) {
  return transaction(storeName, 'readwrite', (tx) =>
    tx.objectStore(storeName).clear()
  );
}

/**
 * Menghitung jumlah record di sebuah store.
 * @param {string} storeName
 * @returns {Promise<number>}
 */
function count(storeName) {
  return transaction(storeName, 'readonly', (tx) =>
    tx.objectStore(storeName).count()
  );
}

/**
 * Helper: simpan atau update konfigurasi aplikasi (key-value store).
 * @param {string} key
 * @param {*} value
 */
async function setConfig(key, value) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('app_config', 'readwrite');
    const req = tx.objectStore('app_config').put({ key, value });
    req.onsuccess = () => resolve();
    req.onerror = (e) => reject(e.target.error);
  });
}

/**
 * Helper: ambil konfigurasi aplikasi berdasarkan key.
 * @param {string} key
 * @returns {Promise<*>}
 */
async function getConfig(key) {
  const record = await get('app_config', key);
  return record ? record.value : null;
}

// ─── Export Public API ────────────────────────────────────────────────────────
export const DB = {
  open,
  close,
  add,
  get,
  getAll,
  getAllByIndex,
  update,
  remove,
  clearStore,
  count,
  setConfig,
  getConfig,
};
