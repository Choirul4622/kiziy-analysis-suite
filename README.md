# KIZIY Analysis Suite

<p align="center">
  <strong>Platform analisis bisnis komprehensif dengan arsitektur offline-first</strong><br/>
  Pareto • ABC • Fishbone • Eisenhower • Kano Model
</p>

---

## Arsitektur Sistem

```
┌─────────────────────────────────────────────────────────────────────┐
│                    KIZIY Analysis Suite                              │
├─────────────────────────────────────────────────────────────────────┤
│  Frontend (GitHub Pages)                                             │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────────────────┐  │
│  │ Service     │  │  IndexedDB   │  │   Sync Queue (FIFO)       │  │
│  │ Worker      │  │  (offline    │  │   ┌─────────────────────┐ │  │
│  │ Cache-First │  │   store)     │  │   │ pending → process → │ │  │
│  │ + BG Sync   │  │              │  │   │ done / retry        │ │  │
│  └─────────────┘  └──────────────┘  └──────────────────────────┘  │
├─────────────────────────────────────────────────────────────────────┤
│           ↕ HTTPS (text/plain JSON)  |  Online only                 │
├─────────────────────────────────────────────────────────────────────┤
│  Backend (Google Apps Script Web App)                                │
│  ┌─────────────┐  ┌──────────────┐  ┌──────────────────────────┐  │
│  │  doPost()   │  │ LockService  │  │  Google Drive            │  │
│  │  doGet()    │→ │ ScriptLock   │→ │  ┌──────┐ ┌──────────┐  │  │
│  │  Router     │  │ (15s timeout)│  │  │media/│ │reports/  │  │  │
│  └─────────────┘  └──────────────┘  │  └──────┘ └──────────┘  │  │
│                    ┌──────────────┐  └──────────────────────────┘  │
│                    │ Google Sheets│                                  │
│                    │ (Database)   │                                  │
│                    └──────────────┘                                  │
└─────────────────────────────────────────────────────────────────────┘
```

## Struktur Direktori

```
kiziy-analysis-suite/
├── index.html              # PWA Shell — App layout & routing
├── manifest.json           # PWA Manifest
├── sw.js                   # Service Worker (cache + background sync)
│
├── css/
│   ├── main.css            # Design System (tokens, base, layout)
│   ├── components.css      # UI komponen per tool
│   └── tools.css           # Overrides spesifik tool
│
├── js/
│   ├── app.js              # Entry point — init DB, SW, Router
│   ├── router.js           # Hash-based client routing
│   │
│   ├── db/
│   │   ├── idb.js          # IndexedDB Promise wrapper
│   │   └── schema.js       # Schema & template data per tool
│   │
│   ├── sync/
│   │   ├── queue.js        # Sync Queue Manager (FIFO, retry 3x)
│   │   └── api.js          # GAS API Client (fetch + timeout)
│   │
│   ├── tools/
│   │   ├── pareto.js       # Pareto Analysis (Diagram + Tabel)
│   │   ├── abc.js          # ABC Analysis
│   │   ├── fishbone.js     # Fishbone Diagram (SVG)
│   │   ├── eisenhower.js   # Eisenhower Matrix (Drag & Drop)
│   │   └── kano.js         # Kano Model (Survey + Scoring)
│   │
│   └── utils/
│       ├── media.js        # File → Base64 + compress
│       ├── pdf.js          # PDF request + polling
│       └── ui.js           # Toast, Modal, Loader, Format helpers
│
└── gas/
    └── Code.gs             # GAS Backend lengkap
```

## Fitur Utama

| Fitur | Deskripsi |
|-------|-----------|
| **Offline-First** | Semua data disimpan ke IndexedDB. App berfungsi penuh tanpa internet |
| **Sync Queue** | Operasi CRUD saat offline diqueue dan disinkronkan otomatis saat online |
| **Background Sync** | Service Worker + Web Background Sync API untuk sync otomatis di background |
| **LockService** | Mencegah race condition di GAS saat sync queue mengirim data beruntun |
| **Media Upload** | Gambar → Base64 → GAS → Google Drive, URL tersimpan di Sheets |
| **PDF Reports** | GAS generate PDF dari data Sheets → simpan di Drive → return URL |
| **PWA** | Installable, cache-first, works offline, push notification ready |

## Setup & Deployment

### 1. Backend: Google Apps Script

1. Buka [script.google.com](https://script.google.com) → New Project
2. Copy paste isi `gas/Code.gs` ke editor
3. Edit konstanta di baris atas:
   ```javascript
   var SPREADSHEET_ID = 'ID_SPREADSHEET_ANDA';
   var DRIVE_FOLDER_ID = 'ID_FOLDER_DRIVE_ANDA';
   ```
4. **Deploy** → New Deployment → **Web App**
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Copy URL deployment

### 2. Frontend: Konfigurasi URL GAS

1. Buka aplikasi → Pengaturan
2. Paste URL GAS Web App
3. Klik "Uji Koneksi" untuk memverifikasi
4. Klik "Simpan Pengaturan"

### 3. GitHub Pages

1. Push semua file ke repository GitHub
2. Settings → Pages → Source: `main` branch, folder `/` (root)
3. Akses di `https://username.github.io/nama-repo`

> **Catatan**: Service Worker & Background Sync hanya berfungsi di HTTPS (GitHub Pages sudah HTTPS).

## Alur Sinkronisasi

```
[User buat analisis]
        │
        ▼
[IndexedDB.add()]     ← Data langsung tersimpan lokal
        │
        ▼
[SyncQueue.enqueue()]  ← Tambahkan ke sync_queue
        │
        ├─── Online? → [flush() segera]
        │
        └─── Offline? → [SW register 'kiziy-sync']
                               │
                               ▼
                        [Koneksi pulih]
                               │
                               ▼
                      [SW 'sync' event fired]
                               │
                               ▼
                      [Notify halaman → flush()]
                               │
                               ▼
                    [Proses queue FIFO, satu per satu]
                               │
                        ┌──────┴──────┐
                        ▼             ▼
                    [Sukses]       [Gagal]
                   Remove dari   increment attempts
                     queue       (max 3x → 'failed')
                        │
                        ▼
                  [Update remoteId
                   di IndexedDB]
```

## Teknologi

- **Frontend**: Vanilla HTML/CSS/JS dengan ES Modules — tanpa build tools
- **PWA**: Service Worker + Web App Manifest + IndexedDB + Background Sync API
- **Backend**: Google Apps Script (V8 runtime)
- **Database**: Google Sheets via SpreadsheetApp
- **Storage**: Google Drive via DriveApp
- **Charts**: Chart.js (lazy loaded via CDN)
