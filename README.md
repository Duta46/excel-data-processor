# 🧠 SAPA AI - Smart Analytics Platform

Platform web terintegrasi AI untuk processing data Excel, analisis cerdas, dan manajemen dokumen.

## ✨ Fitur Utama

- **📊 Excel Processing** - Upload & proses file Excel format keuangan
- **🤖 AI Analysis** - Analisis cerdas dengan Google Gemini
- **📈 Dashboard** - Visualisasi data interaktif dengan grafik
- **👥 User Management** - Autentikasi JWT dengan role-based access
- **📁 Activity Management** - Tracking Outstanding & Komitmen
- **🔔 WhatsApp Notifications** - Integrasi dengan Fonnte API
- **📄 PDF Export** - Generate laporan PDF

---

## 🚀 Quick Start (Development)

### Prerequisites
- Node.js v18+
- PostgreSQL Server

### 1. Clone & Install
```bash
git clone https://github.com/azisfata/excel-data-processor.git
cd excel-data-processor
npm install
```

`npm run dev` membutuhkan `devDependencies` seperti `cross-env` dan `concurrently`, jadi jangan install dengan mode production-only (`npm install --omit=dev` / `NODE_ENV=production`).

### 2. Setup Environment
```bash
cp .env.example .env.development
# Edit .env.development dengan konfigurasi Anda
```

Script development lokal membaca `.env.development`. File `.env` dapat dipakai untuk kebutuhan lain, tetapi tidak dipakai oleh `npm run dev`.

**Konfigurasi wajib di `.env.development`:**
```env
DATABASE_URL=postgresql://sapa_user:password@SERVER_IP:5432/sapa_ai
GEMINI_API_KEY=your-gemini-api-key
JWT_SECRET=your-secret-key
```

### 3. Run Development
```bash
npm run dev
```

**Akses:**
| Service | URL |
|---------|-----|
| Frontend | `http://localhost:5173` |
| Auth API | `http://localhost:${AUTH_SERVER_PORT}` |
| Upload API | `http://localhost:${ACTIVITY_SERVER_PORT}` |
| Data API | `http://localhost:${DATA_SERVER_PORT}` |

Contoh jika memakai `.env.development` saat ini di repo:

| Service | URL |
|---------|-----|
| Frontend | http://localhost:5173 |
| Auth API | http://localhost:4002 |
| Upload API | http://localhost:4001 |
| Data API | http://localhost:4004 |

---

## ✅ Quality Guardrails

Gunakan perintah berikut sebelum merge/release:

```bash
npm run verify:all
```

Perintah ini menjalankan:
- `npm run verify:perf`:
  - Build production
  - Cek chunk lazy-load agar tidak masuk initial preload
  - Cek budget ukuran chunk penting
- `npm run check:year-guards`:
  - Cek aturan tahun (hindari fallback lintas tahun saat year dipilih)
  - Cek tab Program/Data Analitik tetap bisa tampil saat data anggaran tahun terpilih belum ada

CI GitHub Actions (`.github/workflows/quality-guards.yml`) menjalankan guardrail yang sama untuk push/PR.

---

## ⚡ Shortcut Update Production

Jika Anda melakukan perubahan langsung di server production:

```bash
npm run deploy:web
```

Untuk perubahan yang juga menyentuh backend (perlu restart PM2):

```bash
npm run deploy:prod
```

Mode cepat build + restart PM2 tanpa guardrail (darurat saja):

```bash
npm run deploy:quick
```

Shortcut paling singkat (otomatis `git pull` dulu):

```bash
npm run ship
```

Untuk update yang juga restart backend:

```bash
npm run ship:prod
```

---

## 🗄️ Database Setup (PostgreSQL)

### Server Ubuntu
```bash
# 1. Jalankan script setup
chmod +x scripts/setup-postgres.sh
sudo ./scripts/setup-postgres.sh

# 2. Jalankan schema migration
psql -h localhost -U sapa_user -d sapa_ai -f scripts/init-postgres.sql
```

### Database Access
| Tool | URL |
|------|-----|
| pgweb | http://192.168.10.149:8081/ |
| Direct | `192.168.10.149:5432` (sapa_ai / sapa_user) |

---

## 🚀 Production Deployment

### 1. Build Frontend
```bash
npm run build
```

### 2. Setup Environment Production
```bash
cp .env.example .env.production
# Edit dengan production values:
# NODE_ENV=production
# COOKIE_SECURE=true
# CORS_ORIGIN=https://yourdomain.com
```

### 3. Deploy dengan PM2
```bash
./deploy-production.sh
```

### 4. Monitor
```bash
npm run pm2:status
npm run pm2:logs
```

---

## 📁 Project Structure

```
├── docs/                 # Documentation and operational notes
├── src/                  # Frontend React
├── server/               # Backend Express.js
│   ├── auth-server.js
│   ├── activity-upload-server.js
│   ├── data-server.js
│   ├── webhook-server.js
│   └── db-postgres.js
├── scripts/              # Utility scripts
│   ├── setup-postgres.sh
│   └── init-postgres.sql
└── .env.example          # Environment template
```

---

## 📝 Documentation

- [CHANGELOG.md](CHANGELOG.md) - Release notes
- [docs/README.md](docs/README.md) - Indeks dokumentasi internal
- [docs/project-journal.md](docs/project-journal.md) - Catatan sesi kerja
- [docs/ops/nginx-fix-instructions.md](docs/ops/nginx-fix-instructions.md) - Catatan operasional Nginx

---

## 📄 License

MIT License
