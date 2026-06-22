#!/bin/bash

# ==============================================================================
# Script Backup Database PostgreSQL ke Google Drive
# ==============================================================================

# Konfigurasi Database (Diambil dari .env)
DB_USER="sapa_user"
DB_NAME="sapa_ai"
DB_PASS="SapaAI2025Secure!"

# Konfigurasi Backup
DATE=$(TZ='Asia/Jakarta' date +%Y-%m-%d_%H-%M-%S)
BACKUP_DIR="/home/fata/db_backups"
FILE_NAME="sapa_db_$DATE.sql.gz"

# Konfigurasi rclone (Nama remote Google Drive yang dibuat di rclone config)
GDRIVE_REMOTE="fatapmk:Backup_Database_SAPA" 

# Buat folder backup lokal jika belum ada
mkdir -p "$BACKUP_DIR"

echo "============================================="
echo "Memulai proses backup: $DATE"
echo "============================================="

# 1. Dump database dan kompres ke .gz
echo "[1/4] Mengekstrak data dari database PostgreSQL..."
export PGPASSWORD="$DB_PASS"
pg_dump -h localhost -U "$DB_USER" "$DB_NAME" | gzip > "$BACKUP_DIR/$FILE_NAME"

# Cek apakah file hasil dump memiliki ukuran (tidak kosong)
if [ ${PIPESTATUS[0]} -eq 0 ] && [ -s "$BACKUP_DIR/$FILE_NAME" ]; then
    echo "      Berhasil membuat file backup: $FILE_NAME"
else
    echo "      GAGAL! Database dump bermasalah. Cek password atau koneksi database."
    rm -f "$BACKUP_DIR/$FILE_NAME" # Hapus file kosong jika ada
    exit 1
fi
unset PGPASSWORD

# 2. Upload dump database ke Google Drive
echo "[2/5] Mengunggah dump database ke Google Drive..."
rclone copy "$BACKUP_DIR/$FILE_NAME" "$GDRIVE_REMOTE/$DATE"

# 3. Backup folder activity_uploads (Kompres ke tar.gz agar aman dari penghapusan otomatis)
echo "[3/5] Mengompres dan mengunggah folder activity_uploads..."
UPLOADS_DIR="/home/fata/projects/excel-data-processor/activity_uploads"
UPLOADS_ARCHIVE="uploads_$DATE.tar.gz"

# Kompres folder uploads
tar -czf "$BACKUP_DIR/$UPLOADS_ARCHIVE" -C "$UPLOADS_DIR" .

# Upload file kompresi uploads ke Google Drive
rclone copy "$BACKUP_DIR/$UPLOADS_ARCHIVE" "$GDRIVE_REMOTE/$DATE" --progress

if [ $? -eq 0 ]; then
    echo "      Berhasil mengunggah arsip uploads ke folder $DATE."
else
    echo "      Gagal mengunggah arsip uploads!"
fi

# 4. Bersihkan file dump lokal (Hanya simpan 10 backup terbaru)
echo "[4/5] Membersihkan file backup lokal lama (Meninggalkan 10 terbaru)..."
ls -1t "$BACKUP_DIR"/sapa_db_*.sql.gz 2>/dev/null | tail -n +11 | xargs -r rm -f
ls -1t "$BACKUP_DIR"/uploads_*.tar.gz 2>/dev/null | tail -n +11 | xargs -r rm -f

# 5. Bersihkan folder backup di Google Drive (Hanya simpan 10 backup terbaru)
echo "[5/5] Membersihkan folder backup lama di Google Drive (Meninggalkan 10 terbaru)..."
rclone lsf --dirs-only "$GDRIVE_REMOTE" | sort -r | tail -n +11 | while read -r dir; do
    echo "      Menghapus backup lama di GDrive: $dir"
    rclone purge "$GDRIVE_REMOTE/$dir"
done


echo "============================================="
echo "Backup dan pembersihan selesai!"
echo "============================================="
