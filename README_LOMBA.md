# 🧠 SAPA AI - Smart Analytics Platform
> **Asisten Cerdas Terintegrasi AI untuk Transformasi Pengolahan Data Anggaran (Excel), Pelaporan Kerja (RKB & LKKB), dan Conversational BI**

---

## 🌟 Tentang SAPA AI

**SAPA AI (Smart Analytics Platform)** adalah sebuah inovasi platform digital berbasis web yang memanfaatkan teknologi *Artificial Intelligence* (AI) untuk menyederhanakan birokrasi, mengotomatisasi pengolahan data keuangan (Excel RKAKL), serta menyusun dokumen rencana kerja secara interaktif. 

Dengan ditenagai oleh **Google Gemini** (dan LLM modern lainnya), platform ini mendemokrasikan data yang awalnya kaku di dalam *spreadsheet* menjadi asisten obrolan interaktif (**Conversational Business Intelligence**). Pengguna dapat langsung bertanya, menganalisis tren realisasi, dan menyusun dokumen kerja dalam satu ekosistem yang terintegrasi.

---

## 🚀 Fitur Inovatif Utama

### 1. 🤖 Conversational Business Intelligence (Chat AI Berbasis Data)
- **Akses Data Real-time**: AI Agent tidak sekadar menjawab teks umum, melainkan memiliki kemampuan berinteraksi langsung dengan basis data PostgreSQL menggunakan **Function Calling (AI Tools)**.
- **Kueri Data Bahasa Alami**: Staf non-teknis dapat mengajukan pertanyaan seperti:
  > *"Berapa sisa anggaran untuk unit Kepegawaian di tahun 2024?"*
  > *"Tampilkan rincian kegiatan terkait program stunting beserta biayanya!"*
- **Sistem Cadangan Mandiri (Failover Orchestrator)**: Jika API utama mengalami limitasi kuota, sistem secara otomatis mengalihkan permintaan ke provider cadangan (Groq, OpenRouter, atau LLM lokal Ollama) tanpa menghentikan layanan.

### 2. 📊 Pemrosesan Excel RKAKL Cerdas
- **Dynamic Schema-on-Read**: Menggunakan tipe data `JSONB` pada PostgreSQL untuk mengimpor dan memetakan struktur file Excel RKAKL yang kompleks tanpa memerlukan restrukturisasi database berulang kali.
- **Visualisasi Dashboard Interaktif**: Grafik penyerapan anggaran, pagu, realisasi, dan sisa per unit kerja yang ter-update secara otomatis begitu dokumen diunggah.

### 3. 📁 Workspace Dokumen Kerja RKB & LKKB Interaktif
- **Click-to-Edit Live Preview**: Pengguna dapat melihat pratinjau tabel RKB (Rencana Kerja Bulanan) dan LKKB (Laporan Kegiatan Kerja Bulanan) yang sama persis dengan format PDF resmi.
- **Editor Khusus Sel**: Pengguna dapat langsung mengeklik sel untuk memunculkan dropdown komponen, checkbox Perjanjian Kinerja (PK), atau editor tanggal khusus.
- **Integrasi Ekspor PDF**: Data yang diubah pada pratinjau otomatis tersinkronisasi dan di-generate menjadi file PDF resmi yang siap cetak.

### 4. 🔔 Notifikasi & Alerting Otomatis
- **WhatsApp Gateway**: Integrasi Fonnte API untuk mengirimkan pesan pengingat tenggat waktu pengisian, notifikasi komitmen outstanding, atau alur verifikasi langsung ke nomor WhatsApp staf.

---

## 🏗️ Arsitektur Teknis & Alur Data

SAPA AI dibangun menggunakan arsitektur modern berkinerja tinggi yang memisahkan tanggung jawab front-end, back-end, database, dan layanan kecerdasan buatan:

```mermaid
graph TD
    Client[React SPA - TS & Tailwind] -->|API Requests & JWT| Gateway[Express.js Backend Server]
    Gateway -->|Authentication / Management| DB[(PostgreSQL Database)]
    Gateway -->|AI Chat Service| AIService[AI Router & Fallback Handler]
    AIService -->|Function Calling| Gemini[Google Gemini API]
    AIService -->|Fallback API| Groq[Groq / OpenRouter / Ollama]
    Gemini -->|Panggil Database Tool| AIService
    AIService -->|Eksekusi SQL Query| DB
    Gateway -->|Integrasi Eksternal| Fonnte[WhatsApp Fonnte API]
    Gateway -->|Export PDF| PDFGen[PDF Generator Engine]
```

- **Frontend**: React, Vite, TypeScript, Tailwind CSS, Recharts.
- **Backend**: Node.js, Express.js (Modular Services).
- **Database**: PostgreSQL (dengan pengindeksan `JSONB` untuk penelusuran data Excel dinamis).
- **Standardisasi**: Sistem menggunakan pengaturan waktu Jakarta (`Asia/Jakarta`, UTC+7) secara penuh untuk mencegah inkonsistensi pelaporan keuangan bulanan.

---

## 💻 Panduan Menjalankan Sistem (Untuk Dewan Juri)

### 1. Prasyarat Sistem
- **Node.js** v18 atau lebih baru
- **PostgreSQL Server**

### 2. Kloning dan Instalasi
```bash
# Kloning repositori
git clone https://github.com/azisfata/excel-data-processor.git
cd excel-data-processor

# Instalasi dependensi
npm install
```

### 3. Konfigurasi Environment
Salin berkas template lingkungan kerja dan sesuaikan variabelnya:
```bash
cp .env.example .env.development
```
Isi variabel wajib di `.env.development`:
```env
DATABASE_URL=postgresql://sapa_user:password@localhost:5432/sapa_ai
GEMINI_API_KEY=api-key-gemini-anda
JWT_SECRET=rahasia-jwt-anda
```

### 4. Setup Database
Eksekusi skrip inisialisasi tabel basis data:
```bash
psql -U sapa_user -d sapa_ai -f scripts/init-postgres.sql
```

### 5. Jalankan Aplikasi
```bash
npm run dev
```
Aplikasi frontend dapat diakses melalui: `http://localhost:5173`

---

## 🏆 Mengapa Aplikasi Ini Layak Menjadi Pemenang?

1. **Menyelesaikan Masalah Riil**: Mengatasi hambatan administratif birokrasi dengan memanfaatkan AI untuk penghematan waktu hingga 80% dalam menyusun laporan RKB/LKKB bulanan.
2. **Implementasi AI Berbasis Data (Grounding)**: AI tidak berhalusinasi karena jawabannya bersumber langsung dari database organisasi (*Retrieval-Augmented Generation / Tool Calling*).
3. **Keamanan & Skalabilitas Tinggi**: Dilengkapi role-based access control (RBAC), pembatasan akses data per unit kerja, serta sistem failover AI yang menjamin keandalan platform.
4. **Desain Modern & Siap Produksi**: Dilengkapi dengan CI/CD guardrail (`npm run verify:all`) untuk menguji kesiapan build sebelum naik ke server produksi.
