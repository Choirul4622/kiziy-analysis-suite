/**
 * KIZIY Analysis Suite — IndexedDB Schema Definition
 * ===================================================
 * Versi DB saat ini: 1
 *
 * Object Stores:
 *  - projects      : Proyek/folder utama analisis
 *  - analyses      : Record analisis (Pareto, ABC, dll.)
 *  - media         : Metadata gambar/file yang diupload
 *  - reports       : Metadata laporan PDF yang digenerate
 *  - sync_queue    : Antrean operasi CRUD yang belum tersinkronisasi ke GAS
 *  - app_config    : Konfigurasi aplikasi (GAS URL, user info, dll.)
 */

export const DB_NAME = 'kiziy_suite_db';
export const DB_VERSION = 1;

/**
 * Definisi skema lengkap untuk IndexedDB.
 * Setiap entri berisi nama store, keyPath, autoIncrement, dan indexes.
 */
export const SCHEMA = [
  // ─── Projects ────────────────────────────────────────────────────────────
  {
    name: 'projects',
    options: { keyPath: 'localId', autoIncrement: true },
    indexes: [
      { name: 'remoteId',   keyPath: 'remoteId',   options: { unique: false } },
      { name: 'name',       keyPath: 'name',        options: { unique: false } },
      { name: 'status',     keyPath: 'status',      options: { unique: false } },
      { name: 'createdAt',  keyPath: 'createdAt',   options: { unique: false } },
    ],
  },

  // ─── Analyses ────────────────────────────────────────────────────────────
  {
    name: 'analyses',
    options: { keyPath: 'localId', autoIncrement: true },
    indexes: [
      { name: 'remoteId',     keyPath: 'remoteId',     options: { unique: false } },
      { name: 'projectId',    keyPath: 'projectId',    options: { unique: false } },
      { name: 'toolType',     keyPath: 'toolType',     options: { unique: false } },
      { name: 'status',       keyPath: 'status',       options: { unique: false } },
      { name: 'createdAt',    keyPath: 'createdAt',    options: { unique: false } },
      { name: 'updatedAt',    keyPath: 'updatedAt',    options: { unique: false } },
    ],
  },

  // ─── Media ───────────────────────────────────────────────────────────────
  {
    name: 'media',
    options: { keyPath: 'localId', autoIncrement: true },
    indexes: [
      { name: 'remoteId',    keyPath: 'remoteId',    options: { unique: false } },
      { name: 'analysisId',  keyPath: 'analysisId',  options: { unique: false } },
      { name: 'driveUrl',    keyPath: 'driveUrl',    options: { unique: false } },
      { name: 'status',      keyPath: 'status',      options: { unique: false } },
    ],
  },

  // ─── Reports ─────────────────────────────────────────────────────────────
  {
    name: 'reports',
    options: { keyPath: 'localId', autoIncrement: true },
    indexes: [
      { name: 'remoteId',    keyPath: 'remoteId',    options: { unique: false } },
      { name: 'projectId',   keyPath: 'projectId',   options: { unique: false } },
      { name: 'pdfUrl',      keyPath: 'pdfUrl',      options: { unique: false } },
      { name: 'createdAt',   keyPath: 'createdAt',   options: { unique: false } },
    ],
  },

  // ─── Sync Queue ──────────────────────────────────────────────────────────
  {
    name: 'sync_queue',
    options: { keyPath: 'queueId', autoIncrement: true },
    indexes: [
      { name: 'status',      keyPath: 'status',      options: { unique: false } },
      { name: 'entity',      keyPath: 'entity',      options: { unique: false } },
      { name: 'operation',   keyPath: 'operation',   options: { unique: false } },
      { name: 'createdAt',   keyPath: 'createdAt',   options: { unique: false } },
      { name: 'attempts',    keyPath: 'attempts',    options: { unique: false } },
    ],
  },

  // ─── App Config ──────────────────────────────────────────────────────────
  {
    name: 'app_config',
    options: { keyPath: 'key' },
    indexes: [],
  },
];

/**
 * Template data untuk setiap jenis tool analisis.
 * Digunakan saat membuat analisis baru agar payload JSON sudah terstruktur.
 */
export const TOOL_TEMPLATES = {
  /**
   * Pareto Analysis
   * Setiap item memiliki nama dan frekuensi kejadian.
   * Hasil: 20% penyebab → 80% masalah.
   */
  pareto: {
    toolType: 'pareto',
    title: '',
    description: '',
    items: [
      // { id, name, frequency, percentage?, cumulativePercentage? }
    ],
    metadata: {
      totalItems: 0,
      totalFrequency: 0,
      threshold: 80, // % default Pareto 80/20
    },
  },

  /**
   * ABC Analysis (Inventory/Customer Segmentation)
   * Klasifikasi item berdasarkan nilai kontribusi:
   * A = 70-80%, B = 15-25%, C = 5-10%
   */
  abc: {
    toolType: 'abc',
    title: '',
    description: '',
    items: [
      // { id, name, value, percentage?, cumulativePercentage?, category? }
    ],
    metadata: {
      totalValue: 0,
      thresholds: { A: 80, B: 95, C: 100 }, // cumulative %
      counts: { A: 0, B: 0, C: 0 },
    },
  },

  /**
   * Fishbone / Ishikawa Diagram
   * Kategori utama: Man, Machine, Method, Material, Measurement, Environment (6M)
   */
  fishbone: {
    toolType: 'fishbone',
    title: '',
    description: '',
    problem: '',  // "Kepala ikan" — pernyataan masalah utama
    categories: {
      man:         { label: 'Man / Manusia',       causes: [] },
      machine:     { label: 'Machine / Mesin',     causes: [] },
      method:      { label: 'Method / Metode',     causes: [] },
      material:    { label: 'Material / Bahan',    causes: [] },
      measurement: { label: 'Measurement / Ukuran', causes: [] },
      environment: { label: 'Environment / Lingkungan', causes: [] },
    },
    // cause: { id, description, subCauses: [] }
    metadata: {
      totalCauses: 0,
    },
  },

  /**
   * Eisenhower Matrix (Urgent-Important Matrix)
   * 4 Kuadran:
   * Q1 (Do First): Urgent + Important
   * Q2 (Schedule): Not Urgent + Important
   * Q3 (Delegate): Urgent + Not Important
   * Q4 (Eliminate): Not Urgent + Not Important
   */
  eisenhower: {
    toolType: 'eisenhower',
    title: '',
    description: '',
    tasks: {
      q1: [], // { id, title, notes, deadline, priority }
      q2: [],
      q3: [],
      q4: [],
    },
    metadata: {
      counts: { q1: 0, q2: 0, q3: 0, q4: 0 },
    },
  },

  /**
   * Kano Model
   * Klasifikasi fitur produk berdasarkan kepuasan pelanggan:
   * - Must-be (Basic): fitur wajib ada
   * - Performance (Linear): makin baik makin puas
   * - Attractive (Delighter): fitur kejutan/pembeda
   * - Indifferent: tidak mempengaruhi kepuasan
   * - Reverse: tidak diinginkan
   */
  kano: {
    toolType: 'kano',
    title: '',
    description: '',
    features: [
      // { id, name, description, functionalQuestion, dysfunctionalQuestion,
      //   responses: [], category?, satisfactionScore?, dissatisfactionScore? }
    ],
    metadata: {
      totalRespondents: 0,
      categoryCounts: {
        mustBe: 0,
        performance: 0,
        attractive: 0,
        indifferent: 0,
        reverse: 0,
        questionable: 0,
      },
    },
  },
};
