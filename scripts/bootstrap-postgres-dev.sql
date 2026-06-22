ALTER ROLE CURRENT_USER SET timezone TO 'Asia/Jakarta';

BEGIN;

CREATE TABLE IF NOT EXISTS units (
    id SERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT,
    unit_type TEXT,
    parent_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
    sort_order INTEGER,
    mysql_unit_kerja_id INTEGER,
    sync_source TEXT DEFAULT 'local',
    last_synced_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS master_options (
    id TEXT PRIMARY KEY,
    type TEXT,
    label TEXT,
    value TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    email TEXT UNIQUE,
    password_hash TEXT,
    name TEXT NOT NULL,
    unit TEXT,
    unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
    role TEXT NOT NULL DEFAULT 'user',
    is_approved BOOLEAN NOT NULL DEFAULT FALSE,
    phone_number TEXT UNIQUE,
    sso_username TEXT,
    sso_pegawai_id TEXT,
    auth_source TEXT DEFAULT 'local',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS user_settings (
    id SERIAL PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (user_id, key)
);

CREATE TABLE IF NOT EXISTS processed_results (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
    file_name TEXT NOT NULL,
    processed_data JSONB NOT NULL,
    totals JSONB,
    account_name_map JSONB,
    report_type TEXT,
    report_date DATE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS activities (
    id UUID PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    nama TEXT NOT NULL,
    lokasi TEXT,
    penyelenggara TEXT,
    agenda_mulai TIMESTAMP WITH TIME ZONE,
    agenda_akhir TIMESTAMP WITH TIME ZONE,
    keterangan TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS rkb_lkkb (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
    nama_kegiatan TEXT NOT NULL,
    penyelenggara TEXT,
    kl_unit_terkait TEXT,
    layanan TEXT,
    komponen_kegiatan TEXT,
    rb TEXT,
    kesesuaian_pk TEXT,
    tanggal_rencana TEXT,
    tanggal_realisasi TEXT,
    tujuan_kegiatan TEXT,
    capaian TEXT,
    pending_issue TEXT,
    rtl_items TEXT,
    alokasi_anggaran BIGINT,
    realisasi_anggaran BIGINT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS allocations (
    id SERIAL PRIMARY KEY,
    activity_id TEXT NOT NULL,
    kode TEXT,
    uraian TEXT,
    jumlah NUMERIC,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS activity_attachments (
    attachment_id TEXT PRIMARY KEY,
    activity_id TEXT NOT NULL,
    file_name TEXT NOT NULL,
    stored_file_name TEXT NOT NULL,
    file_path TEXT NOT NULL,
    uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_units_parent_id ON units(parent_id);
CREATE INDEX IF NOT EXISTS idx_users_unit_id ON users(unit_id);
CREATE INDEX IF NOT EXISTS idx_processed_results_user_id ON processed_results(user_id);
CREATE INDEX IF NOT EXISTS idx_processed_results_unit_id ON processed_results(unit_id);
CREATE INDEX IF NOT EXISTS idx_processed_results_report_date ON processed_results(report_date);
CREATE INDEX IF NOT EXISTS idx_activities_user_id ON activities(user_id);
CREATE INDEX IF NOT EXISTS idx_rkb_lkkb_user_id ON rkb_lkkb(user_id);
CREATE INDEX IF NOT EXISTS idx_activity_attachments_activity_id ON activity_attachments(activity_id);
CREATE INDEX IF NOT EXISTS idx_allocations_activity_id ON allocations(activity_id);

COMMIT;
