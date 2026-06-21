/**
 * KIZIY Analysis Suite — Media Utility (media.js)
 * ================================================
 * Menangani konversi file gambar ke Base64 dan sebaliknya,
 * serta preview thumbnail untuk UI.
 */

/**
 * Mengkonversi File object dari <input type="file"> menjadi string Base64.
 * Digunakan sebelum memasukkan gambar ke sync_queue payload.
 *
 * @param {File} file - File object dari input element
 * @returns {Promise<{base64Data: string, mimeType: string, fileName: string, sizeBytes: number}>}
 */
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    // Validasi tipe file
    if (!file.type.startsWith('image/')) {
      reject(new Error(`Tipe file tidak didukung: ${file.type}. Hanya gambar yang diizinkan.`));
      return;
    }

    // Validasi ukuran (maks 5MB agar Base64 tidak terlalu besar untuk GAS)
    const MAX_SIZE_MB = 5;
    if (file.size > MAX_SIZE_MB * 1024 * 1024) {
      reject(new Error(`Ukuran file terlalu besar (maks ${MAX_SIZE_MB}MB). Ukuran saat ini: ${(file.size / 1024 / 1024).toFixed(2)}MB`));
      return;
    }

    const reader = new FileReader();

    reader.onload = (e) => {
      // e.target.result = "data:image/jpeg;base64,/9j/4AAQSkZJRgAB..."
      const fullDataUrl = e.target.result;

      // Pisahkan header dari data Base64 murni
      const [header, base64Data] = fullDataUrl.split(',');
      const mimeType = header.match(/data:([^;]+);/)[1];

      resolve({
        base64Data,         // String Base64 murni (tanpa prefix data:...)
        mimeType,           // e.g., 'image/jpeg', 'image/png'
        fileName: file.name,
        sizeBytes: file.size,
        fullDataUrl,        // Untuk preview lokal
      });
    };

    reader.onerror = () => reject(new Error('Gagal membaca file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Membuat URL preview sementara dari File object (tidak perlu konversi Base64).
 * Lebih cepat dari readAsDataURL, cocok untuk preview instan.
 *
 * @param {File} file
 * @returns {string} Object URL (ingat: revoke setelah tidak dipakai)
 */
export function createPreviewUrl(file) {
  return URL.createObjectURL(file);
}

/**
 * Membersihkan Object URL yang dibuat oleh createPreviewUrl.
 * Harus dipanggil saat komponen unmount atau gambar berganti.
 *
 * @param {string} objectUrl
 */
export function revokePreviewUrl(objectUrl) {
  URL.revokeObjectURL(objectUrl);
}

/**
 * Mengompresi gambar sebelum dikonversi ke Base64.
 * Menggunakan Canvas API untuk resize dan re-encode.
 *
 * @param {File} file
 * @param {Object} options
 * @param {number} options.maxWidth  - Lebar maks (default: 1200)
 * @param {number} options.maxHeight - Tinggi maks (default: 1200)
 * @param {number} options.quality   - Kualitas JPEG 0-1 (default: 0.8)
 * @returns {Promise<Blob>} Gambar yang sudah dikompres
 */
export function compressImage(file, options = {}) {
  const { maxWidth = 1200, maxHeight = 1200, quality = 0.8 } = options;

  return new Promise((resolve, reject) => {
    const img = new Image();
    const objectUrl = URL.createObjectURL(file);

    img.onload = () => {
      URL.revokeObjectURL(objectUrl);

      // Hitung dimensi baru dengan mempertahankan aspect ratio
      let { width, height } = img;
      if (width > maxWidth || height > maxHeight) {
        const ratio = Math.min(maxWidth / width, maxHeight / height);
        width  = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }

      const canvas = document.createElement('canvas');
      canvas.width  = width;
      canvas.height = height;

      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);

      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error('Gagal mengkompresi gambar.'));
        },
        'image/jpeg',
        quality
      );
    };

    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Gagal memuat gambar untuk kompresi.'));
    };

    img.src = objectUrl;
  });
}

/**
 * Pipeline lengkap: File → Compress → Base64
 * Ini adalah fungsi utama yang dipakai oleh komponen UI.
 *
 * @param {File} file
 * @param {Object} compressOptions - Opsi kompresi (lihat compressImage)
 * @returns {Promise<Object>} Sama seperti return fileToBase64
 */
export async function processImageForUpload(file, compressOptions = {}) {
  let processedFile = file;

  // Kompresi jika file > 1MB
  if (file.size > 1 * 1024 * 1024) {
    const compressedBlob = await compressImage(file, compressOptions);
    processedFile = new File([compressedBlob], file.name, { type: 'image/jpeg' });
  }

  return fileToBase64(processedFile);
}
