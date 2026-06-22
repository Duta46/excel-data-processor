# Laporan Pembuatan Halaman RKB dan LKKB

Tanggal: 13 Maret 2026

## Ringkasan

Pekerjaan ini menambahkan halaman kerja RKB dan LKKB di dalam modul Kegiatan. Tujuan utamanya adalah memberi pengguna area khusus untuk:

- memilih kegiatan yang akan dimasukkan ke dokumen RKB atau LKKB,
- melihat preview tabel dokumen langsung di aplikasi,
- mengedit isi tabel preview secara terkontrol per kolom sebelum dokumen PDF dibuat,
- menyimpan hasil edit preview ke database aplikasi,
- menghasilkan PDF dari tabel yang sudah disesuaikan.

## Latar Belakang

Sebelumnya proses pembuatan RKB dan LKKB masih berpusat pada tombol ekspor dari daftar kegiatan. Pengguna belum memiliki halaman khusus untuk mengelola isi dokumen secara terpisah antara RKB dan LKKB. Selain itu, isi tabel hanya dihasilkan otomatis dari data kegiatan tanpa ruang edit langsung pada preview.

Kondisi tersebut menimbulkan beberapa keterbatasan:

- pemilihan kegiatan untuk RKB dan LKKB belum dipisahkan sebagai workspace tersendiri,
- preview dokumen belum tersedia sebagai tampilan kerja utama,
- isi tabel belum bisa disesuaikan langsung oleh pengguna sebelum ekspor PDF,
- belum ada mekanisme penyimpanan hasil penyesuaian tabel agar bisa digunakan kembali.

## Ruang Lingkup Implementasi

Implementasi yang telah dilakukan mencakup:

1. Penambahan sub-tab `RKB` dan `LKKB` di dalam tab Kegiatan.
2. Pemisahan daftar kegiatan terpilih untuk RKB dan LKKB.
3. Penyimpanan pilihan kegiatan per dokumen agar tidak tercampur.
4. Penambahan panel preview tabel yang mengikuti struktur tabel PDF.
5. Penambahan mode edit berbasis klik pada sel tabel preview.
6. Penambahan editor sesuai tipe data kolom, seperti dropdown, checkbox, dan free text.
7. Sinkronisasi hasil edit preview ke proses generate PDF.
8. Penyimpanan hasil edit preview ke database aplikasi melalui mekanisme settings.
9. Penyesuaian layout agar panel pilih kegiatan tidak langsung tampil dan preview tabel bisa menggunakan lebar halaman penuh.

## Detail Perubahan

### 1. Struktur UI

Pada modul Kegiatan ditambahkan tab baru:

- Daftar Kegiatan
- RKB
- LKKB
- Kalender

Tab `RKB` dan `LKKB` berfungsi sebagai workspace dokumen. Pengguna tidak lagi hanya mengandalkan modal ekspor dari daftar kegiatan, tetapi dapat masuk ke tab dokumen yang relevan untuk melihat dan mengelola isi dokumen secara langsung.

### 2. Pemilihan Kegiatan

Setiap dokumen memiliki daftar kegiatan terpilih masing-masing:

- kegiatan yang dipilih untuk RKB tidak otomatis masuk ke LKKB,
- kegiatan yang dipilih untuk LKKB tidak mengubah daftar RKB.

Panel pemilihan kegiatan dibuat dapat dibuka dan ditutup agar area preview tetap menjadi fokus utama layar.

### 3. Preview Tabel Dokumen

Preview tabel di halaman RKB dan LKKB disusun mengikuti struktur tabel PDF, termasuk:

- header kolom,
- pengelompokan berdasarkan layanan,
- urutan baris kegiatan,
- isi kolom yang relevan untuk RKB atau LKKB.

Dengan pendekatan ini, pengguna dapat meninjau isi dokumen sebelum file PDF dibuka.

### 4. Edit Isi Tabel

Fitur edit pada tabel preview tidak lagi langsung membuka input pada seluruh sel. Interaksi diubah menjadi berbasis klik:

- sel preview tetap tampil sebagai tabel biasa,
- pengguna harus mengklik sel tertentu terlebih dahulu untuk masuk ke mode edit,
- tipe editor menyesuaikan jenis field yang sedang diubah.

Rincian editor yang digunakan:

- `Komponen Kegiatan` ditampilkan kembali sebagai dropdown,
- `RB` ditampilkan kembali sebagai dropdown,
- `PK` ditampilkan sebagai daftar checkbox,
- kolom naratif atau deskriptif tetap menggunakan input teks bebas.

Dengan skema ini, pengguna tetap melihat preview sebagai dokumen, bukan sebagai form penuh, tetapi tetap dapat mengubah isi kolom tertentu bila diperlukan.

Kolom yang dapat disesuaikan mencakup antara lain:

- komponen kegiatan,
- judul kegiatan,
- K/L atau unit terkait,
- tujuan,
- RB,
- PK,
- tanggal pelaksanaan,
- nilai anggaran,
- capaian,
- pending issue,
- rencana tindak lanjut.

Baris header grup layanan tetap non-editable agar struktur dokumen tetap stabil.

### 5. Sinkronisasi ke PDF

Logika pembentukan tabel untuk preview dan PDF telah diselaraskan. Selain itu, hasil edit pada preview dikirim ke generator PDF sebagai override tabel, sehingga isi PDF mengikuti hasil akhir yang dilihat dan diedit pengguna di halaman.

### 6. Penyimpanan ke Database

Hasil edit preview tidak hanya berlaku sementara di memori halaman. Implementasi terbaru menambahkan penyimpanan hasil edit ke database aplikasi melalui tabel settings yang sudah tersedia.

Mekanisme ini memungkinkan:

- hasil edit tabel RKB dan LKKB disimpan terpisah,
- data edit dipisahkan berdasarkan scope unit dan tahun,
- hasil edit dapat dimuat kembali ketika pengguna membuka workspace dokumen yang sama.

Pendekatan ini dipilih agar tidak perlu mengubah struktur data kegiatan mentah, namun tetap menyediakan persistence untuk hasil penyesuaian dokumen.

## Komponen dan File yang Terdampak

Perubahan utama dilakukan pada area berikut:

- `src/components/dashboard/ActivitiesSection.tsx`
- `src/components/dashboard/ActivityDocumentTab.tsx`
- `src/components/dashboard/ActivityDocumentWorkspace.tsx`
- `src/hooks/usePdfExport.ts`
- `src/utils/activityDocumentTables.ts`
- `src/utils/rkbGenerator.ts`
- `src/utils/lkkbGenerator.ts`

## Kendala yang Ditemui

Beberapa kendala yang muncul selama implementasi:

1. Error inisialisasi state karena `documentSelections` sempat dipakai sebelum nilai dari hook tersedia.
2. Layout awal menampilkan panel pilih kegiatan secara langsung sehingga area preview tidak optimal.
3. Preview awal hanya bersifat tampilan dan belum terhubung dengan proses ekspor PDF.
4. Ukuran chunk frontend sempat mendekati guardrail, sehingga panel dokumen dipisah ke komponen lazy-load.
5. Kebutuhan editor per tipe field menuntut pemisahan perilaku antara sel teks, dropdown, dan checkbox.
6. Persistence hasil edit perlu dibuat tanpa mengubah struktur dasar data kegiatan yang sudah ada.

Semua kendala tersebut sudah ditangani dalam iterasi implementasi berikutnya.

## Hasil Akhir

Setelah implementasi, pengguna memiliki alur kerja yang lebih jelas:

1. Masuk ke tab `RKB` atau `LKKB`.
2. Membuka panel pilih kegiatan bila diperlukan.
3. Memilih kegiatan untuk dokumen terkait.
4. Meninjau preview tabel dokumen.
5. Mengklik sel tertentu bila ingin mengubah isi kolom.
6. Memilih atau mengisi nilai baru sesuai jenis editor kolom.
7. Menyimpan hasil edit ke database aplikasi.
8. Membuka PDF dengan isi yang mengikuti hasil edit terbaru.

## Verifikasi

Verifikasi yang sudah dilakukan:

- build frontend berhasil dijalankan dengan `npm run build`,
- error runtime terkait inisialisasi `documentSelections` telah diperbaiki,
- layout preview telah diubah agar lebih dominan daripada panel pemilih kegiatan,
- mode edit berbasis klik telah diterapkan pada preview tabel,
- hasil edit tabel telah dihubungkan ke proses simpan dan generate PDF.

## Catatan Lanjutan

Beberapa pengembangan lanjutan yang bisa dipertimbangkan:

1. Menambahkan tombol reset untuk mengembalikan isi tabel ke hasil generate otomatis.
2. Menambahkan indikator visual untuk menandai sel yang sudah diedit manual.
3. Menyediakan mode edit yang lebih terstruktur untuk field numerik dan tanggal.
4. Menambahkan autosave agar perubahan tersimpan tanpa tombol simpan manual.
