# Panduan Integrasi SSO Kemenko PMK

Dokumen ini adalah satu-satunya acuan di folder `docs/SSO`. Isinya merangkum kontrak SSO yang sudah terbukti dari integrasi SAPA AI, plus template konfigurasi dan contoh implementasi minimal untuk aplikasi lain.

## 1. Prasyarat Dari Admin SSO

Sebelum mulai integrasi, pastikan Anda sudah punya:

- `SSO_CLIENT_KEY`
- `SSO_CLIENT_SECRET`
- `redirect_uri` aplikasi Anda yang sudah di-whitelist
- konfirmasi domain `origin` aplikasi Anda
- akun uji yang valid

Kalau `client_key`, `client_secret`, atau whitelist `redirect_uri` belum ada, integrasi belum siap diuji end-to-end.

## 2. Endpoint dan Host Yang Sudah Tervalidasi

- public host SSO: `https://sso.kemenkopmk.go.id`
- internal host yang dipakai SAPA AI untuk request server-to-server: `https://192.168.10.211`
- generate request id: `POST /api/generate`
- login page: `GET /login?requestId=...`
- verify token: `POST /api/verify`

Catatan:

- query login yang benar adalah `requestId`, bukan `request_id`
- endpoint `/api/user` tidak diperlukan untuk integrasi SAPA AI karena pada pengujian nyata tidak memberi payload yang berguna

## 3. Payload Nyata Yang Sudah Terbukti

Response nyata dari `POST /api/verify` untuk login sukses:

```json
{
  "valid": true,
  "username": "azis.fata",
  "userid": 0,
  "pegawai_id": 233
}
```

Field yang saat ini aman diandalkan:

- `valid`
- `username`
- `pegawai_id`

Field yang jangan diasumsikan tersedia:

- `email`
- `unit`
- `department`
- `position`

## 4. Konfigurasi Environment

Template `.env` minimal:

```env
SSO_URL=https://sso.kemenkopmk.go.id
SSO_INTERNAL_BASE_URL=https://192.168.10.211
SSO_LOGIN_URL=/login?requestId=
SSO_REDIRECT_URI=https://aplikasi-anda.example.go.id/api/auth/sso/callback
SSO_CLIENT_KEY=your_client_key_here
SSO_CLIENT_SECRET=your_client_secret_here
SSO_TIMEOUT_MS=15000
MYSQL_UNIT_SOURCE_HOST=192.168.10.201
MYSQL_UNIT_SOURCE_PORT=3306
MYSQL_UNIT_SOURCE_USER=your_mysql_user_here
MYSQL_UNIT_SOURCE_PASSWORD=your_mysql_password_here
MYSQL_UNIT_SOURCE_DATABASE=kemenkopmk_db
MYSQL_UNIT_SYNC_INTERVAL_MS=86400000
```

Catatan:

- `SSO_REDIRECT_URI` harus sama persis dengan yang di-whitelist
- `origin` yang dikirim ke SSO diambil dari origin `SSO_REDIRECT_URI`
- jangan simpan kredensial nyata di repository
- `MYSQL_UNIT_SYNC_INTERVAL_MS=86400000` berarti sinkronisasi unit 1x sehari

## 5. Alur Integrasi Aplikasi Baru

### Langkah 1

Aplikasi membuat bearer token client dengan format:

```text
base64(client_key:timestamp_ms:hmac_sha256)
```

### Langkah 2

Aplikasi memanggil:

```http
POST https://sso.kemenkopmk.go.id/api/generate
Authorization: Bearer {token}
Content-Type: application/json
```

Body:

```json
{
  "client_id": "SSO_CLIENT_KEY",
  "origin": "https://aplikasi-anda.example.go.id",
  "redirect_uri": "https://aplikasi-anda.example.go.id/api/auth/sso/callback"
}
```

Jika sukses:

```json
{
  "request_id": "uuid"
}
```

### Langkah 3

Redirect browser user ke:

```text
https://sso.kemenkopmk.go.id/login?requestId={request_id}
```

### Langkah 4

Setelah user login di SSO, aplikasi Anda harus menerima callback dengan `token`.

Jika callback hanya membawa `code` dan bukan `token`, biasanya masalahnya ada di:

- whitelist `redirect_uri`
- kontrak callback yang belum cocok di sisi client SSO

### Langkah 5

Verifikasi token ke:

```http
POST https://sso.kemenkopmk.go.id/api/verify
Content-Type: application/json
```

Body:

```json
{
  "token": "token_dari_sso"
}
```

### Langkah 6

Normalisasi payload SSO di aplikasi Anda menjadi bentuk internal sederhana:

```json
{
  "username": "azis.fata",
  "pegawaiId": "233",
  "name": "azis.fata"
}
```

## 6. Contoh Implementasi Minimal Node.js

### Helper

```js
import https from 'https';
import { createHmac } from 'crypto';

function createSsoClientToken(clientKey, clientSecret) {
  const timestampMs = Date.now().toString();
  const payload = `${clientKey}:${timestampMs}`;
  const signature = createHmac('sha256', clientSecret).update(payload).digest('hex');
  return Buffer.from(`${payload}:${signature}`).toString('base64');
}

function callSsoJson({ baseUrl, publicHost, path, method = 'POST', body = null, headers = {} }) {
  return new Promise((resolve, reject) => {
    const url = new URL(baseUrl);
    const requestBody = body ? JSON.stringify(body) : null;

    const req = https.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || 443,
        path,
        method,
        servername: publicHost,
        rejectUnauthorized: false,
        headers: {
          Host: publicHost,
          Accept: 'application/json',
          ...(requestBody
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(requestBody)
              }
            : {}),
          ...headers
        }
      },
      (res) => {
        let raw = '';
        res.on('data', chunk => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            resolve({
              statusCode: res.statusCode || 500,
              body: raw ? JSON.parse(raw) : null,
              rawBody: raw
            });
          } catch {
            resolve({
              statusCode: res.statusCode || 500,
              body: null,
              rawBody: raw
            });
          }
        });
      }
    );

    req.on('error', reject);
    if (requestBody) req.write(requestBody);
    req.end();
  });
}
```

### Route mulai login

```js
app.get('/api/auth/sso/login', async (req, res) => {
  const bearer = createSsoClientToken(
    process.env.SSO_CLIENT_KEY,
    process.env.SSO_CLIENT_SECRET
  );

  const response = await callSsoJson({
    baseUrl: process.env.SSO_INTERNAL_BASE_URL,
    publicHost: new URL(process.env.SSO_URL).hostname,
    path: '/api/generate',
    headers: {
      Authorization: `Bearer ${bearer}`
    },
    body: {
      client_id: process.env.SSO_CLIENT_KEY,
      origin: new URL(process.env.SSO_REDIRECT_URI).origin,
      redirect_uri: process.env.SSO_REDIRECT_URI
    }
  });

  if (!response.body?.request_id) {
    return res.status(500).send('Gagal membuat request_id');
  }

  const redirectUrl =
    `${process.env.SSO_URL}${process.env.SSO_LOGIN_URL}${encodeURIComponent(response.body.request_id)}`;

  res.redirect(redirectUrl);
});
```

### Route callback

```js
app.get('/api/auth/sso/callback', async (req, res) => {
  const token = typeof req.query.token === 'string' ? req.query.token : null;

  if (!token) {
    return res.status(400).send('Token SSO tidak ditemukan');
  }

  const verifyResponse = await callSsoJson({
    baseUrl: process.env.SSO_INTERNAL_BASE_URL,
    publicHost: new URL(process.env.SSO_URL).hostname,
    path: '/api/verify',
    body: { token }
  });

  const payload = verifyResponse.body;
  if (!payload?.valid || !payload?.username) {
    return res.status(401).send('Token SSO tidak valid');
  }

  const profile = {
    username: String(payload.username),
    pegawaiId: payload.pegawai_id ? String(payload.pegawai_id) : null,
    name: String(payload.username)
  };

  // Cari atau buat user lokal di sini.
  // Simpan minimal: auth_source, sso_username, sso_pegawai_id.

  res.redirect('/');
});
```

## 7. Model User Lokal Yang Direkomendasikan

Jika Anda ingin meniru pendekatan SAPA AI, simpan field berikut di tabel user lokal:

- `auth_source`
- `sso_username`
- `sso_pegawai_id`

SQL minimal:

```sql
ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_source TEXT DEFAULT 'local';
ALTER TABLE users ADD COLUMN IF NOT EXISTS sso_username TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS sso_pegawai_id TEXT;
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
```

Index yang disarankan:

```sql
CREATE UNIQUE INDEX IF NOT EXISTS users_sso_username_unique_idx
ON users (LOWER(sso_username))
WHERE sso_username IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS users_sso_pegawai_id_unique_idx
ON users (sso_pegawai_id)
WHERE sso_pegawai_id IS NOT NULL;
```

## 8. JIT Provisioning Yang Disarankan

Saat user login via SSO:

1. cari user lokal berdasarkan `sso_username`
2. jika tidak ketemu, fallback ke `sso_pegawai_id`
3. jika tetap tidak ketemu, buat user lokal baru
4. jika `pegawai_id` tersedia, lookup `pegawai.unit_kerja_id` dari SMART PMK
5. cocokkan ke tabel `units` lokal yang sudah disinkronkan dari SMART PMK
6. isi `users.unit_id` dari hasil mapping tersebut

Default yang dipakai SAPA AI:

- `role = 'user'`
- `is_approved = true`
- `phone_number = null`
- `email = null`
- `password_hash = null`

## 9. Resolusi Unit Dari SMART PMK

Untuk SAPA AI, payload SSO tidak mengirim unit user. Unit user ditentukan dari `pegawai_id` dengan alur berikut:

1. SSO mengirim `pegawai_id`
2. aplikasi query data pegawai dari SMART PMK
3. aplikasi ambil `unit_kerja_id`
4. tabel `units` lokal disinkronkan dari data unit kerja SMART PMK
5. aplikasi cari `units.mysql_unit_kerja_id = pegawai.unit_kerja_id`
6. hasilnya dipakai sebagai `users.unit_id`

Arsitektur yang dipakai SAPA AI adalah:

- SMART PMK sebagai sumber data utama unit kerja
- tabel `units` lokal sebagai salinan sinkron
- sinkronisasi hybrid: otomatis 1x sehari + bisa dipicu manual oleh admin

Ini dipilih karena:

- struktur unit resmi dikelola di SMART PMK
- aplikasi sudah banyak bergantung pada tabel `units` lokal
- refactor penuh untuk membuang `units` lokal tidak diperlukan

## 10. Hal Yang Harus Diputuskan Oleh Aplikasi Anda

SSO hanya mengurus autentikasi. Aplikasi Anda tetap harus memutuskan:

- role user
- approval user
- unit akses lokal
- permission menu/fitur

Untuk SAPA AI terbaru, user SSO normalnya langsung mendapat `unit_id` dari SMART PMK jika `pegawai_id` valid dan data `pegawai` tersedia.

## 11. Checklist Integrasi Aplikasi Baru

1. dapatkan `client_key`, `client_secret`, dan whitelist `redirect_uri`
2. simpan konfigurasi di environment aplikasi
3. buat route `GET /auth/sso/login`
4. buat route `GET /auth/sso/callback`
5. implementasikan `POST /api/generate`
6. implementasikan `POST /api/verify`
7. simpan `sso_username` dan `sso_pegawai_id`
8. jika butuh unit user, sambungkan `pegawai_id` ke sumber data pegawai resmi
9. jika aplikasi sudah punya tabel `units` lokal, sinkronkan dari SMART PMK
10. tentukan gate otorisasi lokal setelah login sukses

## 12. Troubleshooting

### `Invalid redirect URI`

Kemungkinan terbesar:

- `redirect_uri` belum di-whitelist di admin SSO
- `redirect_uri` yang dikirim aplikasi tidak persis sama dengan yang didaftarkan

### Callback hanya membawa `code`

Kemungkinan terbesar:

- kontrak callback client belum sesuai
- whitelist redirect belum benar

### User berhasil login tetapi data profil minim

Itu normal untuk kondisi SSO yang sudah diuji sekarang. Yang benar-benar tersedia hanya `username` dan `pegawai_id`.

### User berhasil login tetapi tidak bisa masuk aplikasi

Itu masalah aplikasi lokal, bukan autentikasi SSO. Biasanya karena:

- role belum diset
- lookup `pegawai_id -> unit_kerja_id` dari SMART PMK gagal
- tabel `units` lokal belum sinkron dengan data SMART PMK
- approval lokal belum terpenuhi

## 13. Yang Jangan Diasumsikan

Jangan membangun integrasi dengan asumsi bahwa SSO pasti mengirim:

- email
- unit
- department
- position
- endpoint `/api/user` yang usable

Kalau aplikasi Anda butuh data itu, konfirmasi dulu ke admin SSO bahwa kontraknya memang tersedia untuk client Anda.
