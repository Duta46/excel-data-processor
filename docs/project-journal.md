# Project Journal - Excel Data Processor

## 2024-12-04

### Fitur Baru: Filter Unit di Rekapitulasi per Akun (Admin Only)

**Perubahan:**
1. **AccountSummaryPanel (`src/components/dashboard/AccountSummaryPanel.tsx`)**:
   - Menambahkan dropdown "Filter Unit" untuk admin
   - Memfilter akun berdasarkan `allowed_patterns` unit yang dipilih
   - Menampilkan nama unit yang dipilih di header panel

2. **BudgetSection (`src/components/dashboard/BudgetSection.tsx`)**:
   - Menambahkan props `unitOptions`, `selectedAccountFilterUnit`, `onAccountFilterUnitChange`
   - Meneruskan props ke AccountSummaryPanel

3. **DashboardPage (`src/pages/DashboardPage.tsx`)**:
   - Menambahkan state `unitOptions` dan `selectedAccountFilterUnit`
   - Fetch daftar units saat admin login
   - Pass data ke BudgetSection

---

### Fitur Baru: Panel Rekapitulasi per Unit Kerja (Admin Only)

**Perubahan:**
1. **Backend (`server/data-server.js`)**:
   - Menambahkan endpoint baru `/api/processed-results/unit-summaries`
   - Endpoint ini hanya dapat diakses oleh admin
   - Mengambil data dari upload admin dan memfilter berdasarkan `allowed_patterns` tiap unit

2. **API Service (`src/services/apiService.ts`)**:
   - Menambahkan interface `UnitSummary`
   - Menambahkan fungsi `getUnitSummaries()`

3. **Komponen Baru (`src/components/dashboard/UnitSummaryPanel.tsx`)**:
   - Panel baru yang menampilkan ringkasan anggaran per unit kerja
   - Tampilan dalam bentuk kartu dengan warna berdasarkan persentase capaian
   - Menampilkan Total Pagu, Realisasi, dan Sisa per unit
   - Progress bar untuk visualisasi persentase

4. **BudgetSection (`src/components/dashboard/BudgetSection.tsx`)**:
   - Menambahkan props `isAdmin`, `unitSummaries`, dan `isLoadingUnitSummaries`
   - Panel Unit Summary ditampilkan di atas Rekapitulasi per Akun (hanya untuk admin)

5. **DashboardPage (`src/pages/DashboardPage.tsx`)**:
   - Menambahkan state untuk unit summaries
   - Fetch unit summaries saat user adalah admin
   - Pass data ke BudgetSection

---

### Fix: Filter Grafik Analitik berdasarkan Data Unit/Instansi

**Perubahan:**
1. **MonthlyAnalyticsPanel** - Grafik "Penyerapan Anggaran per Uraian" dan "Komposisi Realisasi Anggaran" sekarang menggunakan `currentResult` dari dashboard context
2. **TrendAnalyticsPanel** - Grafik "Tren Realisasi Bulanan" dan "Komposisi Belanja Bulanan" sekarang menggunakan data yang sesuai dengan filter Data Instansi/Data Unit
3. **AnalyticsSection** - Meneruskan props `currentResult` dan `isAdminUpload` ke kedua panel

---

## Catatan Teknis

### Struktur Data Unit
- Setiap user memiliki `unit_id` yang merujuk ke tabel `units`
- Tabel `units` memiliki kolom `allowed_patterns` yang berisi kode-kode akun yang boleh diakses unit tersebut
- Processed results disimpan dengan `unit_id` uploader
- Admin dapat melihat ringkasan semua unit dan memfilter berdasarkan unit

### Alur Filter Data
1. User memilih "Data Instansi" atau "Data Unit" dari dropdown
2. `result` di-update dengan data yang sesuai
3. `result` di-pass ke semua komponen analitik melalui `currentResult` prop
4. Komponen menampilkan data berdasarkan `currentResult`
5. Untuk admin, dapat memfilter "Rekapitulasi per Akun" berdasarkan unit


## 2024-12-08

### Menjalankan Aplikasi

- Memperbaiki masalah dependency `pg` yang hilang dengan menjalankan `npm install`.
- Aplikasi berhasil dijalankan menggunakan `npm run dev`.
- Mengkonfigurasi ulang `.env` untuk menghubungkan ke database PostgreSQL di `192.168.10.149:5432` dan menghapus `.env.loc`.
- Mengupdate `package.json` untuk menggunakan `.env` secara langsung.
- Membersihkan file-file terkait SQLite (`database.sqlite`, `server/db.js`, `scripts/test-sqlite.js`, dll) dan menghapus dependency `sqlite3`.
- Mengarahkan `create-admin.js` dan `reset-password.js` ke `server/db-postgres.js`.
- Aplikasi berjalan di `http://localhost:5173/`.

### Konfigurasi & Perbaikan Kredensial Database
- Merapikan struktur file `.env` dan `.env.example` (dikelompokkan berdasarkan kategori).
- Mengupdate kredensial database di `.env` untuk menggunakan user `sapa_user` dan database `sapa_ai` yang terhubung ke server `192.168.10.149`.
- Mengaktifkan kembali akses dari IP lokal development ke server PostgreSQL (dilakukan manual oleh user via `pg_hba.conf`).
- Mengembalikan CDN Tailwind CSS di `index.html` untuk memulihkan tampilan UI yang sempat rusak.

### Fix: PostgreSQL JSONB Parsing Error (500 Internal Server Error)

**Masalah:**
API endpoint `/api/processed-results` mengembalikan error 500 Internal Server Error dengan pesan `"Failed to fetch processed results"`.

**Penyebab:**
PostgreSQL dengan tipe kolom `JSONB` mengembalikan data yang sudah di-parse sebagai objek JavaScript, bukan string JSON. Kode di `data-server.js` memanggil `JSON.parse()` pada data yang sudah menjadi objek, menyebabkan error seperti:
```
Unexpected token 'C', "CL.6338.AB"... is not valid JSON
```

**Solusi:**
1. Menambahkan helper function `parseJsonbField()` di `server/data-server.js`:
   - Memeriksa apakah data null/undefined → return defaultValue
   - Jika data sudah berupa object (PostgreSQL JSONB) → return as-is
   - Jika data berupa string → JSON.parse() untuk backward compatibility

2. Mengganti semua `JSON.parse()` calls pada kolom JSONB (`processed_data`, `totals`, `account_name_map`) dengan `parseJsonbField()`:
   - Line 111-113 di `/api/processed-results`
   - Line 149-151 di `/api/processed-results/latest`
   - Line 322-327 di `/api/processed-results/unit-summaries`
   - Line 440-458 di `/api/processed-results/:id`
   - Line 516 di response builder

**Endpoint yang diperbaiki:**
- `GET /api/processed-results`
- `GET /api/processed-results/latest`
- `GET /api/processed-results/latest-by-date`
- `GET /api/processed-results/unit-summaries`
- `GET /api/processed-results/:id`

### Fix: Timezone Issue pada Rekapitulasi per Unit Kerja

**Masalah:**
Panel "Rekapitulasi per Unit Kerja" menampilkan "Belum ada data unit" meskipun unit sudah didefinisikan dengan benar dan data ada di database.

**Penyebab:**
1. Frontend mengirim `reportDate` dalam format ISO UTC (e.g. `2025-11-26T17:00:00.000Z`)
2. Tanggal UTC berbeda dengan tanggal lokal Indonesia (UTC+7)
3. Contoh: `2025-11-26T17:00:00.000Z` (UTC) = `2025-11-27 00:00 WIB` (Indonesia)
4. Query database tidak menemukan data karena tanggal tidak cocok

**Solusi:**
1. **Frontend (`DashboardPage.tsx`)**:
   - Mengkonversi ISO timestamp ke format tanggal lokal (YYYY-MM-DD) sebelum dikirim ke API
   - Menggunakan `new Date().getFullYear/Month/Date()` untuk mendapatkan tanggal lokal

2. **Backend (`data-server.js`)**:
   - Menambahkan normalisasi reportDate untuk mengekstrak bagian tanggal saja
   - Menggunakan `::date` cast untuk perbandingan di PostgreSQL

### Standarisasi Timezone ke Jakarta (Asia/Jakarta, UTC+7)

**Perubahan:**
1. **Utility Functions (`src/utils/formatUtils.ts`)**:
   - Menambahkan konstanta `JAKARTA_TIMEZONE = 'Asia/Jakarta'`
   - Fungsi baru:
     - `toJakartaDate()` - Konversi date ke timezone Jakarta
     - `nowJakarta()` - Mendapatkan waktu sekarang di Jakarta
     - `toLocalDateString()` - Format date ke YYYY-MM-DD lokal
     - `formatDateIndonesian()` - Format tanggal Indonesia (e.g. "27 November 2025")
     - `formatDateTimeIndonesian()` - Format tanggal+waktu Indonesia
     - `getMonthNameIndonesian()` - Nama bulan dalam bahasa Indonesia
     - `getYearJakarta()` - Tahun dalam timezone Jakarta
     - `getMonthJakarta()` - Bulan (0-11) dalam timezone Jakarta
     - `parseDbDate()` - Parse tanggal dari database
     - `compareDates()` - Bandingkan dua tanggal

2. **File yang diupdate untuk menggunakan utility timezone:**
   - `DashboardPage.tsx` - Import dan gunakan utility functions
   - `apiService.ts` - Tambahkan `JAKARTA_TIMEZONE` ke format opsi
   - `historicalDataService.ts` - Gunakan `getYearJakarta`, `getMonthJakarta`, `compareDates`
   - `activityQueryService.ts` - Tambahkan timezone ke format tanggal kegiatan

**Catatan:**
- Semua tampilan tanggal sekarang konsisten menggunakan timezone Jakarta
- Database PostgreSQL menyimpan `report_date` sebagai type `DATE` (tanpa timezone)
- Frontend mengkonversi ISO timestamps ke format lokal sebelum mengirim ke API

### Refaktor User Unit Management (Penghapusan Kolom Unit)

**Tujuan:**
Menghilangkan redudansi kolom `unit` (teks) pada tabel `users` dan bergantung sepenuhnya pada `unit_id` (foreign key) untuk normalisasi database.

**Perubahan:**
1.  **Database (`users` table)**:
    -   Menghapus kolom `unit` dari skema database (`scripts/init-postgres.sql`).
    -   Membuat skema migrasi untuk menghapus kolom `unit` dari table yang sudah ada (`scripts/migrate-remove-unit-column.js`).
    -   Menjalankan migrasi untuk drop kolom `unit`.

2.  **Backend (`server/auth-server.js`)**:
    -   **DELETE/INSERT/UPDATE**: Menghapus penggunaan kolom `unit` dari query SQL pada endpoint signup, login, dan user management.
    -   **SELECT**: Mengganti select kolom `unit` dengan `unit_id` dan melakukan `LEFT JOIN` ke tabel `units` untuk mendapatkan `name` sebagai `unit_name`.
    -   User object yang dikembalikan API sekarang memiliki properti `unit_name` (derived) dan `unit_id`, tanpa properti `unit`.

3.  **Frontend (React)**:
    -   **Context (`AuthContext.tsx`)**: Update interface `User` (remove `unit`, add `unit_name`) dan `SignupPayload`.
    -   **Page (`SignupPage.tsx`)**: Update payload signup untuk hanya mengirim `unitId`.
    -   **Page (`UserManagementPage.tsx`)**: Refaktor tampilan tabel dan form untuk menggunakan `unit_name` dan `unit_id`.
    -   **Page (`AccountSettingsPage.tsx`)**: Update tampilan profil untuk menggunakan `unit_name`.

**Hasil:**
-   Sistem sekarang lebih bersih dan ternormalisasi.
-   Perubahan nama unit di tabel master `units` akan otomatis ter-refleksi di data user (karena sekarang di-join, bukan hardcoded text).
