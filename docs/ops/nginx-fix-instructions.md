# Perbaikan Konfigurasi Nginx (SAPA AI)

Ya, Nginx **SANGAT PERLU**.
Masalahnya adalah konfigurasi Nginx Anda saat ini "pilih kasih". Dia tahu cara mengarahkan `/api/activities` dan `/api/auth`, tapi dia **TIDAK TAHU** kemana harus mengarahkan `/api/available-years` (data tahun) dan `/api/user/mapping-status`.

Karena tidak tahu, Nginx malah memberikan halaman depan (`index.html`) ke sistem. Sistem yang mengharapkan data JSON (daftar tahun) jadi error karena dikasih HTML, akhirnya sistem menampilkan tahun default (2026, 2027).

**Solusi:**
Anda perlu menambahkan "Aturan Penampung" (Catch-All) agar semua request `/api/...` yang belum didefinisikan otomatis lari ke Data Server (Port 3004). Selain itu, sangat disarankan untuk mengaktifkan kompresi Gzip dan Caching aset statis untuk meningkatkan performa.

### Langkah-langkah Penerapan:

1. **Buka file konfigurasi Nginx:**
   ```bash
   sudo nano /etc/nginx/sites-enabled/sapa.conf
   ```

2. **Gunakan Konfigurasi Teroptimasi:**
   Salin dan tempel konfigurasi berikut. Bagian yang baru ditambahkan adalah blok `Gzip` dan `location /assets/`.

```nginx
server {
    listen 80;
    server_name sapa.kemenkopmk.go.id 192.168.10.149;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name sapa.kemenkopmk.go.id 192.168.10.149;

    ssl_certificate /etc/ssl/sapa/fullchain.pem;
    ssl_certificate_key /etc/ssl/sapa/private.key;
    ssl_trusted_certificate /etc/ssl/sapa/cabundle.crt;

    ssl_session_timeout 1d;
    ssl_session_cache shared:SSL:10m;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_ciphers HIGH:!aNULL:!MD5;

    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;

    # --- OPTIMISASI PERFORMA ---
    # 1. Aktifkan Kompresi Gzip di Level Server
    gzip on;
    gzip_vary on;
    gzip_min_length 1024;
    gzip_proxied any;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml application/xml+rss text/javascript;

    root /home/fata/projects/excel-data-processor/dist;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    # 2. Caching Aset Statis Vite (Hash-based) Secara Agresif
    location /assets/ {
        expires 1y;
        add_header Cache-Control "public, max-age=31536000, immutable";
        access_log off;
    }

    # Auth Server (Port 3002)
    location /api/auth/ {
        proxy_pass http://127.0.0.1:3002;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # PK endpoints harus diletakkan sebelum /api/units agar tidak tertangkap auth-server
    location ~ ^/api/units/[^/]+/pks {
        proxy_pass http://127.0.0.1:3004;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location ~ ^/api/units/[^/]+/pk-sasaran {
        proxy_pass http://127.0.0.1:3004;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    location /api/units {
        proxy_pass http://127.0.0.1:3002;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Activity Upload Server (Port 3001) - Special routes for attachments
    location ~ ^/api/activities/[^/]+/attachments? {
        proxy_pass http://127.0.0.1:3001;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 15m;
    }

    location /api/activities/attachments {
        proxy_pass http://127.0.0.1:3001;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 15m;
    }

    location /activity-uploads/ {
        proxy_pass http://127.0.0.1:3001;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # WhatsApp Server (Port 3003)
    location /api/wa/ {
        proxy_pass http://127.0.0.1:3003;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    # Data Server (Port 3004) - CATCH ALL DATA ROUTES
    location /api/ {
        proxy_pass http://127.0.0.1:3004;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

3. **Uji konfigurasi & reload Nginx:**
   ```bash
   sudo nginx -t
   sudo systemctl reload nginx
   ```

