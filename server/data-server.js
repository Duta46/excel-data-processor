import express from 'express';
import cors from 'cors';
import db from './db-postgres.js';
import { randomUUID } from 'crypto';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs/promises';
import fsSync from 'fs';
import './load-env.js';
import { createCorsOriginValidator, getAllowedCorsOrigins } from './cors-origins.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.DATA_SERVER_PORT || 3004;
const articleUploadsDir = path.resolve(__dirname, '../article_uploads');

const articleImageUpload = multer({
  storage: multer.diskStorage({
    destination: async (_req, _file, cb) => {
      try {
        if (!fsSync.existsSync(articleUploadsDir)) {
          await fs.mkdir(articleUploadsDir, { recursive: true });
        }
        cb(null, articleUploadsDir);
      } catch (error) {
        cb(error, articleUploadsDir);
      }
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      const safeExt = ext && ext.length <= 10 ? ext : '.png';
      cb(null, `${Date.now()}-${randomUUID()}${safeExt}`);
    },
  }),
  fileFilter: (_req, file, cb) => {
    if (String(file.mimetype || '').startsWith('image/')) {
      cb(null, true);
      return;
    }
    cb(new Error('Only image uploads are allowed'));
  },
  limits: {
    fileSize: 5 * 1024 * 1024,
  },
});

// Middleware
app.use(express.json({ limit: '50mb' }));
app.use(
  cors({
    origin: createCorsOriginValidator(getAllowedCorsOrigins()),
    credentials: true,
  })
);
app.use('/article-uploads', express.static(articleUploadsDir));
app.use('/api/admin/article-uploads', express.static(articleUploadsDir));

// ── Article image cleanup helpers ──────────────────────────────────────
// Extract all article-upload filenames referenced in HTML/markdown content
const extractArticleImageFilenames = (content) => {
  if (!content) return [];
  const pattern = /article-uploads\/([\w.-]+)/g;
  const filenames = new Set();
  let match;
  while ((match = pattern.exec(content)) !== null) {
    filenames.add(match[1]);
  }
  return [...filenames];
};

// Delete files from article_uploads that are no longer referenced by ANY article
const cleanupOrphanedArticleImages = async (filenamesToCheck) => {
  if (!filenamesToCheck || filenamesToCheck.length === 0) return;
  try {
    // Get all content from all articles to see what's still in use
    const allArticles = await dbAll('SELECT content FROM articles');
    const allUsedFilenames = new Set();
    for (const article of allArticles) {
      for (const fn of extractArticleImageFilenames(article.content)) {
        allUsedFilenames.add(fn);
      }
    }
    // Delete only the files that are truly orphaned
    for (const filename of filenamesToCheck) {
      if (!allUsedFilenames.has(filename)) {
        const filePath = path.join(articleUploadsDir, filename);
        try {
          await fs.access(filePath);
          await fs.unlink(filePath);
        } catch (_) {
          // File doesn't exist, ignore
        }
      }
    }
  } catch (err) {
    console.error('Error cleaning up orphaned article images:', err);
  }
};

// Helper functions for database operations
const dbRun = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve({ lastID: this.lastID, changes: this.changes });
    });
  });
};

const dbGet = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
};

const dbAll = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
};

const isLocalOllamaBaseUrl = baseUrl => {
  const normalized = String(baseUrl || '')
    .trim()
    .toLowerCase();
  return (
    normalized.includes('localhost') ||
    normalized.includes('127.0.0.1') ||
    normalized.includes('0.0.0.0')
  );
};

const isApiKeyRequired = (providerType, baseUrl) => {
  if (providerType === 'ollama') return false;
  return true;
};

// Helper to safely parse JSONB fields
// PostgreSQL returns JSONB as already-parsed objects, not strings
const parseJsonbField = (value, defaultValue = null) => {
  if (value === null || value === undefined) {
    return defaultValue;
  }
  // If it's already an object/array (PostgreSQL JSONB), return as-is
  if (typeof value === 'object') {
    return value;
  }
  // If it's a string, parse it (for backward compatibility)
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch (e) {
      console.error('Error parsing JSONB field:', e.message);
      return defaultValue;
    }
  }
  return defaultValue;
};

const normalizeScheduleValue = value => String(value || '').trim();

const parseTimestamp = (dateStr, timeStr) => {
  if (!dateStr || String(dateStr).trim() === '') return null;
  const cleanDate = String(dateStr).trim();
  if (cleanDate.includes('T') || cleanDate.includes(' ')) return cleanDate;

  let cleanTime = String(timeStr || '').trim();
  if (!cleanTime) {
    cleanTime = '00:00:00';
  } else {
    if (/^\d{2}:\d{2}$/.test(cleanTime)) {
      cleanTime = `${cleanTime}:00`;
    }
  }
  return `${cleanDate} ${cleanTime}+07:00`;
};

const parseStoredPlannedSchedule = value => {
  const rawValue = normalizeScheduleValue(value);
  if (!rawValue) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(rawValue)) {
    return {
      tanggal_mulai: rawValue,
      tanggal_akhir: rawValue,
    };
  }

  try {
    const parsed = JSON.parse(rawValue);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }

    return {
      tanggal_mulai: normalizeScheduleValue(parsed.tanggal_mulai),
      tanggal_akhir: normalizeScheduleValue(parsed.tanggal_akhir),
    };
  } catch {
    return null;
  }
};

const parseStoredRealizedSchedule = value => {
  const rawValue = normalizeScheduleValue(value);
  if (!rawValue) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(rawValue)) {
    return {
      tanggal_mulai: rawValue,
      tanggal_akhir: rawValue,
    };
  }

  try {
    const parsed = JSON.parse(rawValue);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }

    return {
      tanggal_mulai: normalizeScheduleValue(parsed.tanggal_mulai),
      tanggal_akhir: normalizeScheduleValue(parsed.tanggal_akhir),
    };
  } catch {
    return null;
  }
};

const buildStoredPlannedSchedule = (activity = {}) => {
  const parsedSchedule = parseStoredPlannedSchedule(activity.tanggal_rencana);
  const tanggalMulai =
    normalizeScheduleValue(activity.tanggal_mulai) ||
    normalizeScheduleValue(parsedSchedule?.tanggal_mulai);
  const tanggalAkhir =
    normalizeScheduleValue(activity.tanggal_akhir) ||
    normalizeScheduleValue(parsedSchedule?.tanggal_akhir) ||
    tanggalMulai;

  if (!tanggalMulai && !tanggalAkhir) {
    return null;
  }

  return JSON.stringify({
    tanggal_mulai: tanggalMulai,
    tanggal_akhir: tanggalAkhir,
  });
};

const buildStoredRealizedSchedule = (activity = {}) => {
  const parsedSchedule = parseStoredRealizedSchedule(activity.tanggal_realisasi);
  const tanggalMulai = normalizeScheduleValue(parsedSchedule?.tanggal_mulai);
  const tanggalAkhir = normalizeScheduleValue(parsedSchedule?.tanggal_akhir) || tanggalMulai;

  if (!tanggalMulai && !tanggalAkhir) {
    return null;
  }

  return JSON.stringify({
    tanggal_mulai: tanggalMulai,
    tanggal_akhir: tanggalAkhir,
  });
};

const getScopedSettingUser = async userId => {
  if (!userId) return null;
  return dbGet('SELECT id, unit_id, role FROM users WHERE id = ?', [userId]);
};

const resolveSettingUnitId = (user, requestedUnitId) => {
  if (!user) return null;

  const parsedRequestedUnitId =
    requestedUnitId !== undefined && requestedUnitId !== null && requestedUnitId !== ''
      ? parseInt(requestedUnitId, 10)
      : null;

  if (!parsedRequestedUnitId) {
    return user.unit_id ?? null;
  }

  if (user.role === 'admin' || Number(user.unit_id) === parsedRequestedUnitId) {
    return parsedRequestedUnitId;
  }

  const error = new Error('No permission to access settings for this unit');
  error.statusCode = 403;
  throw error;
};

const getLatestLegacyUnitSetting = async (unitId, key) => {
  if (!unitId || !key) return null;

  return dbGet(
    `SELECT us.value
         FROM user_settings us
         INNER JOIN users u ON u.id = us.user_id
         WHERE u.unit_id = ? AND us.key = ?
         ORDER BY us.updated_at DESC NULLS LAST, us.user_id DESC
         LIMIT 1`,
    [unitId, key]
  );
};

const getSettingValueByScope = async ({ key, userId, scope = 'user', unitId: requestedUnitId }) => {
  if (scope !== 'unit') {
    return dbGet('SELECT value FROM user_settings WHERE key = ? AND user_id = ?', [key, userId]);
  }

  const user = await getScopedSettingUser(userId);
  const unitId = resolveSettingUnitId(user, requestedUnitId);

  if (!unitId) {
    return dbGet('SELECT value FROM user_settings WHERE key = ? AND user_id = ?', [key, userId]);
  }

  const unitSetting = await dbGet('SELECT value FROM unit_settings WHERE key = ? AND unit_id = ?', [
    key,
    unitId,
  ]);

  if (unitSetting) {
    return unitSetting;
  }

  const legacyUnitSetting = await getLatestLegacyUnitSetting(unitId, key);
  if (!legacyUnitSetting) {
    return null;
  }

  await dbRun(
    `INSERT INTO unit_settings (unit_id, key, value, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(unit_id, key) DO UPDATE
         SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
    [unitId, key, legacyUnitSetting.value]
  );

  return legacyUnitSetting;
};

const saveSettingValueByScope = async ({ key, userId, value, scope = 'user', unitId: requestedUnitId }) => {
  if (scope !== 'unit') {
    await dbRun(
      `INSERT INTO user_settings (user_id, key, value, updated_at) 
             VALUES (?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(user_id, key) DO UPDATE
             SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
      [userId, key, value]
    );
    return;
  }

  const user = await getScopedSettingUser(userId);
  const unitId = resolveSettingUnitId(user, requestedUnitId);

  if (!unitId) {
    await dbRun(
      `INSERT INTO user_settings (user_id, key, value, updated_at) 
             VALUES (?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(user_id, key) DO UPDATE
             SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
      [userId, key, value]
    );
    return;
  }

  await dbRun(
    `INSERT INTO unit_settings (unit_id, key, value, updated_at)
         VALUES (?, ?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT(unit_id, key) DO UPDATE
         SET value = EXCLUDED.value, updated_at = CURRENT_TIMESTAMP`,
    [unitId, key, value]
  );
};

// Initialize unit_pks table
const initDb = async () => {
  try {
    await dbRun(`
            CREATE TABLE IF NOT EXISTS unit_settings (
                unit_id INTEGER NOT NULL,
                key TEXT NOT NULL,
                value TEXT,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (unit_id, key),
                FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE
            )
        `);
    await dbRun(`
            CREATE TABLE IF NOT EXISTS unit_pks (
                id TEXT PRIMARY KEY,
                unit_id INTEGER NOT NULL,
                narrative TEXT NOT NULL,
                sasaran_strategis TEXT,
                indikator_kinerja TEXT,
                target TEXT,
                indikator_order INTEGER,
                indikator_code TEXT,
                year INTEGER,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE
            )
        `);
    await dbRun(`
            CREATE TABLE IF NOT EXISTS unit_pk_sasaran (
                id TEXT PRIMARY KEY,
                unit_id INTEGER NOT NULL,
                sasaran_strategis TEXT NOT NULL,
                sort_order INTEGER,
                year INTEGER,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE,
                UNIQUE (unit_id, year, sasaran_strategis)
            )
        `);
    await dbRun('ALTER TABLE unit_pks ADD COLUMN IF NOT EXISTS sasaran_strategis TEXT');
    await dbRun('ALTER TABLE unit_pks ADD COLUMN IF NOT EXISTS indikator_kinerja TEXT');
    await dbRun('ALTER TABLE unit_pks ADD COLUMN IF NOT EXISTS target TEXT');
    await dbRun('ALTER TABLE unit_pks ADD COLUMN IF NOT EXISTS indikator_order INTEGER');
    await dbRun('ALTER TABLE unit_pks ADD COLUMN IF NOT EXISTS indikator_code TEXT');
    await dbRun('ALTER TABLE unit_pk_sasaran ADD COLUMN IF NOT EXISTS sort_order INTEGER');
    await dbRun(`
            DO $$
            BEGIN
                IF EXISTS (
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = 'activities'
                      AND column_name = 'tanggal_rencana'
                      AND data_type = 'date'
                ) THEN
                    ALTER TABLE activities
                    ALTER COLUMN tanggal_rencana TYPE TEXT
                    USING CASE
                        WHEN tanggal_rencana IS NULL THEN NULL
                        ELSE TO_CHAR(tanggal_rencana, 'YYYY-MM-DD')
                    END;
                END IF;
            END $$;
        `);
    await dbRun(`
            DO $$
            BEGIN
                IF EXISTS (
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = 'activities'
                      AND column_name = 'tanggal_realisasi'
                      AND data_type = 'date'
                ) THEN
                    ALTER TABLE activities
                    ALTER COLUMN tanggal_realisasi TYPE TEXT
                    USING CASE
                        WHEN tanggal_realisasi IS NULL THEN NULL
                        ELSE TO_CHAR(tanggal_realisasi, 'YYYY-MM-DD')
                    END;
                END IF;

                IF EXISTS (
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = 'activities'
                      AND column_name = 'tanggal_tindak_lanjut'
                      AND data_type = 'date'
                ) THEN
                    ALTER TABLE activities
                    ALTER COLUMN tanggal_tindak_lanjut TYPE TEXT
                    USING CASE
                        WHEN tanggal_tindak_lanjut IS NULL THEN NULL
                        ELSE TO_CHAR(tanggal_tindak_lanjut, 'YYYY-MM-DD')
                    END;
                END IF;
            END $$;
        `);

    // Legacy databases may still have foreign keys from text/varchar activity_id
    // columns to activities.id. Drop them before the UUID migration below.
    await dbRun('ALTER TABLE allocations DROP CONSTRAINT IF EXISTS allocations_activity_id_fkey');
    await dbRun(
      'ALTER TABLE activity_attachments DROP CONSTRAINT IF EXISTS activity_attachments_activity_id_fkey'
    );

    await dbRun(`
            DO $$
            BEGIN
                -- 0.0. Rename document_activities to rkb_lkkb if it exists and the target does not
                IF EXISTS (
                    SELECT 1 
                    FROM information_schema.tables 
                    WHERE table_schema = 'public' 
                      AND table_name = 'document_activities'
                ) AND NOT EXISTS (
                    SELECT 1 
                    FROM information_schema.tables 
                    WHERE table_schema = 'public' 
                      AND table_name = 'rkb_lkkb'
                ) THEN
                    ALTER TABLE document_activities RENAME TO rkb_lkkb;
                    ALTER INDEX IF EXISTS idx_document_activities_user_id RENAME TO idx_rkb_lkkb_user_id;
                END IF;

                -- 0. Rename waktu_mulai and waktu_akhir to agenda_mulai and agenda_akhir if they exist and target names do not exist
                IF EXISTS (
                    SELECT 1 
                    FROM information_schema.columns 
                    WHERE table_schema = 'public' 
                      AND table_name = 'activities' 
                      AND column_name = 'waktu_mulai'
                ) AND NOT EXISTS (
                    SELECT 1 
                    FROM information_schema.columns 
                    WHERE table_schema = 'public' 
                      AND table_name = 'activities' 
                      AND column_name = 'agenda_mulai'
                ) THEN
                    ALTER TABLE activities RENAME COLUMN waktu_mulai TO agenda_mulai;
                END IF;

                IF EXISTS (
                    SELECT 1 
                    FROM information_schema.columns 
                    WHERE table_schema = 'public' 
                      AND table_name = 'activities' 
                      AND column_name = 'waktu_akhir'
                ) AND NOT EXISTS (
                    SELECT 1 
                    FROM information_schema.columns 
                    WHERE table_schema = 'public' 
                      AND table_name = 'activities' 
                      AND column_name = 'agenda_akhir'
                ) THEN
                    ALTER TABLE activities RENAME COLUMN waktu_akhir TO agenda_akhir;
                END IF;

                -- 1. Migrate activities schedule columns to TIMESTAMP WITH TIME ZONE if tanggal_mulai exists and agenda_mulai does not exist
                IF EXISTS (
                    SELECT 1 
                    FROM information_schema.columns 
                    WHERE table_schema = 'public' 
                      AND table_name = 'activities' 
                      AND column_name = 'tanggal_mulai'
                      AND data_type IN ('text', 'character varying')
                ) AND NOT EXISTS (
                    SELECT 1 
                    FROM information_schema.columns 
                    WHERE table_schema = 'public' 
                      AND table_name = 'activities' 
                      AND column_name = 'agenda_mulai'
                ) THEN
                    IF EXISTS (
                        SELECT 1 
                        FROM information_schema.columns 
                        WHERE table_schema = 'public' 
                          AND table_name = 'activities' 
                          AND column_name = 'waktu_mulai'
                          AND data_type IN ('text', 'character varying')
                    ) THEN
                        -- Add temporary timestamptz columns
                        ALTER TABLE activities ADD COLUMN IF NOT EXISTS temp_waktu_mulai TIMESTAMP WITH TIME ZONE;
                        ALTER TABLE activities ADD COLUMN IF NOT EXISTS temp_waktu_akhir TIMESTAMP WITH TIME ZONE;
                        
                        -- Migrate data: parse and combine tanggal + waktu into timestamptz using dynamic SQL
                        EXECUTE $query$
                            UPDATE activities 
                            SET temp_waktu_mulai = CASE 
                                  WHEN NULLIF(TRIM(tanggal_mulai), '') IS NOT NULL THEN 
                                    (TRIM(tanggal_mulai) || ' ' || COALESCE(NULLIF(TRIM(waktu_mulai), ''), '00:00:00') || '+07:00')::timestamp with time zone
                                  ELSE NULL 
                                END,
                                temp_waktu_akhir = CASE 
                                  WHEN NULLIF(TRIM(tanggal_akhir), '') IS NOT NULL THEN 
                                    (TRIM(tanggal_akhir) || ' ' || COALESCE(NULLIF(TRIM(waktu_akhir), ''), '23:59:59') || '+07:00')::timestamp with time zone
                                  WHEN NULLIF(TRIM(tanggal_mulai), '') IS NOT NULL THEN
                                    (TRIM(tanggal_mulai) || ' ' || COALESCE(NULLIF(TRIM(waktu_akhir), ''), '23:59:59') || '+07:00')::timestamp with time zone
                                  ELSE NULL 
                                END;
                        $query$;

                        -- Drop old text columns
                        ALTER TABLE activities DROP COLUMN IF EXISTS tanggal_mulai;
                        ALTER TABLE activities DROP COLUMN IF EXISTS tanggal_akhir;
                        ALTER TABLE activities DROP COLUMN IF EXISTS waktu_mulai;
                        ALTER TABLE activities DROP COLUMN IF EXISTS waktu_akhir;
                        
                        -- Rename temporary columns to final names
                        ALTER TABLE activities RENAME COLUMN temp_waktu_mulai TO agenda_mulai;
                        ALTER TABLE activities RENAME COLUMN temp_waktu_akhir TO agenda_akhir;

                        -- Set timezone flag
                        INSERT INTO master_options (id, type, label, value) 
                        VALUES ('activities_tz_migrated', 'system', 'Activities Timezone Migrated', 'true')
                        ON CONFLICT (id) DO NOTHING;
                    ELSE
                        -- waktu_mulai is already timestamptz, just drop the old text columns
                        ALTER TABLE activities DROP COLUMN IF EXISTS tanggal_mulai;
                        ALTER TABLE activities DROP COLUMN IF EXISTS tanggal_akhir;
                    END IF;
                END IF;

                -- 2. Convert activities ID to UUID type if it is currently text or character varying
                IF EXISTS (
                    SELECT 1 
                    FROM information_schema.columns 
                    WHERE table_schema = 'public' 
                      AND table_name = 'activities' 
                      AND column_name = 'id' 
                      AND data_type IN ('text', 'character varying')
                ) THEN
                    ALTER TABLE activities ALTER COLUMN id TYPE UUID USING id::uuid;
                END IF;

                -- 3. Make activities created_at and updated_at NOT NULL and ensure TIMESTAMPTZ type
                IF EXISTS (
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = 'activities'
                      AND column_name = 'created_at'
                ) THEN
                    UPDATE activities SET created_at = CURRENT_TIMESTAMP WHERE created_at IS NULL;
                    ALTER TABLE activities
                    ALTER COLUMN created_at TYPE TIMESTAMP WITH TIME ZONE
                    USING created_at::timestamp with time zone;
                    ALTER TABLE activities ALTER COLUMN created_at SET NOT NULL;
                END IF;

                IF EXISTS (
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = 'activities'
                      AND column_name = 'updated_at'
                ) THEN
                    UPDATE activities SET updated_at = CURRENT_TIMESTAMP WHERE updated_at IS NULL;
                    ALTER TABLE activities
                    ALTER COLUMN updated_at TYPE TIMESTAMP WITH TIME ZONE
                    USING updated_at::timestamp with time zone;
                    ALTER TABLE activities ALTER COLUMN updated_at SET NOT NULL;
                END IF;

                -- 3.5. Make activities unit_id NOT NULL and ON DELETE CASCADE
                UPDATE activities a
                SET unit_id = u.unit_id
                FROM users u
                WHERE a.user_id = u.id AND a.unit_id IS NULL AND u.unit_id IS NOT NULL;

                UPDATE activities SET unit_id = (SELECT MIN(id) FROM units) WHERE unit_id IS NULL;

                IF EXISTS (
                    SELECT 1 
                    FROM information_schema.columns 
                    WHERE table_schema = 'public' 
                      AND table_name = 'activities' 
                      AND column_name = 'unit_id'
                ) THEN
                    IF EXISTS (
                        SELECT 1 
                        FROM information_schema.columns 
                        WHERE table_schema = 'public' 
                          AND table_name = 'activities' 
                          AND column_name = 'unit_id' 
                          AND is_nullable = 'YES'
                    ) THEN
                        ALTER TABLE activities ALTER COLUMN unit_id SET NOT NULL;
                    END IF;
                    
                    ALTER TABLE activities DROP CONSTRAINT IF EXISTS activities_unit_id_fkey;
                    ALTER TABLE activities ADD CONSTRAINT activities_unit_id_fkey FOREIGN KEY (unit_id) REFERENCES units(id) ON DELETE CASCADE;
                END IF;

                -- 3.6. Shift existing UTC timestamps to Jakarta (+07) timezone if not done yet
                IF NOT EXISTS (
                    SELECT 1 FROM master_options WHERE id = 'activities_tz_migrated'
                ) THEN
                    UPDATE activities
                    SET agenda_mulai = agenda_mulai - INTERVAL '7 hours'
                    WHERE agenda_mulai IS NOT NULL;

                    UPDATE activities
                    SET agenda_akhir = agenda_akhir - INTERVAL '7 hours'
                    WHERE agenda_akhir IS NOT NULL;

                    INSERT INTO master_options (id, type, label, value) 
                    VALUES ('activities_tz_migrated', 'system', 'Activities Timezone Migrated', 'true')
                    ON CONFLICT (id) DO NOTHING;
                END IF;

                -- 4. Convert rkb_lkkb schedule columns to TEXT if they were somehow created as date/time
                IF EXISTS (
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = 'rkb_lkkb'
                      AND column_name = 'tanggal_mulai'
                      AND data_type = 'date'
                ) THEN
                    ALTER TABLE rkb_lkkb
                    ALTER COLUMN tanggal_mulai TYPE TEXT
                    USING CASE
                        WHEN tanggal_mulai IS NULL THEN NULL
                        ELSE TO_CHAR(tanggal_mulai, 'YYYY-MM-DD')
                    END;
                END IF;

                IF EXISTS (
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = 'rkb_lkkb'
                      AND column_name = 'tanggal_akhir'
                      AND data_type = 'date'
                ) THEN
                    ALTER TABLE rkb_lkkb
                    ALTER COLUMN tanggal_akhir TYPE TEXT
                    USING CASE
                        WHEN tanggal_akhir IS NULL THEN NULL
                        ELSE TO_CHAR(tanggal_akhir, 'YYYY-MM-DD')
                    END;
                END IF;

                IF EXISTS (
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = 'rkb_lkkb'
                      AND column_name = 'waktu_mulai'
                      AND data_type LIKE 'time%'
                ) THEN
                    ALTER TABLE rkb_lkkb
                    ALTER COLUMN waktu_mulai TYPE TEXT
                    USING CASE
                        WHEN waktu_mulai IS NULL THEN NULL
                        ELSE TO_CHAR(waktu_mulai, 'HH24:MI:SS')
                    END;
                END IF;

                IF EXISTS (
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = 'rkb_lkkb'
                      AND column_name = 'waktu_akhir'
                      AND data_type LIKE 'time%'
                ) THEN
                    ALTER TABLE rkb_lkkb
                    ALTER COLUMN waktu_akhir TYPE TEXT
                    USING CASE
                        WHEN waktu_akhir IS NULL THEN NULL
                        ELSE TO_CHAR(waktu_akhir, 'HH24:MI:SS')
                    END;
                END IF;
            END $$;
        `);

    // Fetch existing columns in the activities table dynamically
    let columnsInfo = await dbAll(`
        SELECT column_name, data_type 
        FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'activities'
        ORDER BY ordinal_position
    `);
    let existingCols = columnsInfo.map(c => c.column_name);

    // Dynamic renaming of target_unit_id to unit_id in activities
    if (existingCols.includes('target_unit_id')) {
        if (existingCols.includes('unit_id')) {
            console.log('[Data Server] Merging target_unit_id into existing unit_id in activities table...');
            await dbRun(`
                UPDATE activities
                SET unit_id = target_unit_id
                WHERE unit_id IS NULL AND target_unit_id IS NOT NULL
            `);
            await dbRun('ALTER TABLE activities DROP COLUMN target_unit_id');
            existingCols = existingCols.filter(col => col !== 'target_unit_id');
            columnsInfo = columnsInfo.filter(col => col.column_name !== 'target_unit_id');
        } else {
            console.log('[Data Server] Renaming target_unit_id to unit_id in activities table...');
            await dbRun('ALTER TABLE activities RENAME COLUMN target_unit_id TO unit_id');
            const idx = existingCols.indexOf('target_unit_id');
            if (idx !== -1) existingCols[idx] = 'unit_id';
            const columnInfo = columnsInfo.find(col => col.column_name === 'target_unit_id');
            if (columnInfo) columnInfo.column_name = 'unit_id';
        }
    }

    // 1. Reorder columns of activities table dynamically if needed
    const desiredOrder = [
        'id', 'user_id', 'unit_id', 'nama', 'lokasi', 'penyelenggara',
        'agenda_mulai', 'agenda_akhir',
        'keterangan', 'created_at', 'updated_at'
    ];
    const legacyDocumentActivityColumns = [
        'category', 'status', 'tanggal_rencana', 'tanggal_mulai', 'tanggal_akhir',
        'waktu_mulai', 'waktu_akhir', 'tanggal_realisasi', 'tujuan_kegiatan',
        'kl_unit_terkait', 'penanggung_jawab', 'capaian', 'pending_issue',
        'rencana_tindak_lanjut', 'tanggal_tindak_lanjut', 'rtl_items',
        'layanan', 'komponen_kegiatan', 'rb', 'kesesuaian_pk',
        'alokasi_anggaran', 'realisasi_anggaran', 'terlaksana'
    ];

    // Check if reordering is needed (either missing/extra cols, or wrong order)
    const activityColsForOrderCheck = existingCols.filter(
        col => !legacyDocumentActivityColumns.includes(col)
    );
    const hasLegacyDocumentActivityColumns = existingCols.some(
        col => legacyDocumentActivityColumns.includes(col)
    );
    const needsReordering = !hasLegacyDocumentActivityColumns &&
        (activityColsForOrderCheck.length !== desiredOrder.length ||
            desiredOrder.some((col, idx) => activityColsForOrderCheck[idx] !== col));

    if (needsReordering && existingCols.length > 0) {
        console.log('[Data Server] Reordering columns of activities table to desired order...');
        
        try {
            // Rename existing table
            await dbRun('ALTER TABLE activities RENAME TO activities_old');
            
            // Build column types map
            const colTypes = {};
            for (const col of columnsInfo) {
                colTypes[col.column_name] = col.data_type;
            }
            
            // Construct definitions
            const colDefs = desiredOrder.map(col => {
                let type = colTypes[col] || 'TEXT';
                if (col === 'alokasi_anggaran' || col === 'realisasi_anggaran') {
                    type = 'BIGINT';
                }
                if (type === 'character varying') type = 'VARCHAR';
                
                let def = `${col} ${type}`;
                if (col === 'id') {
                    def += ' PRIMARY KEY';
                } else if (col === 'category') {
                    def += " DEFAULT 'agenda'";
                } else {
                    if (col === 'nama') {
                        def += ' NOT NULL';
                    }
                    if (col === 'user_id') {
                        def += ' NOT NULL REFERENCES users(id) ON DELETE CASCADE';
                    } else if (col === 'unit_id') {
                        def += ' NOT NULL REFERENCES units(id) ON DELETE CASCADE';
                    }
                    if (col === 'created_at') {
                        def += ' NOT NULL DEFAULT CURRENT_TIMESTAMP';
                    } else if (col === 'updated_at') {
                        def += ' NOT NULL DEFAULT CURRENT_TIMESTAMP';
                    }
                }
                return def;
            });
            
            const createSQL = `CREATE TABLE activities (\n  ${colDefs.join(',\n  ')}\n)`;
            await dbRun(createSQL);
            
            // Copy data for columns that exist in the old table
            const commonCols = desiredOrder.filter(col => colTypes[col]);
            const selectColsStr = commonCols.join(', ');
            await dbRun(`INSERT INTO activities (${selectColsStr}) SELECT ${selectColsStr} FROM activities_old`);
            
            // Drop old table
            await dbRun('DROP TABLE activities_old');
            
            // Re-create index
            await dbRun('CREATE INDEX IF NOT EXISTS idx_activities_user_id ON activities(user_id)');
            console.log('[Data Server] Columns of activities table reordered successfully.');
            
            // Refresh columnsInfo and existingCols
            columnsInfo = await dbAll(`
                SELECT column_name, data_type 
                FROM information_schema.columns 
                WHERE table_schema = 'public' AND table_name = 'activities'
                ORDER BY ordinal_position
            `);
            existingCols = columnsInfo.map(c => c.column_name);
        } catch (reorderError) {
            console.error('[Data Server] Failed to reorder activities table columns:', reorderError);
            // Attempt to restore if old table exists
            try {
                const checkOld = await dbGet("SELECT 1 FROM information_schema.tables WHERE table_name = 'activities_old'");
                if (checkOld) {
                    await dbRun('DROP TABLE IF EXISTS activities');
                    await dbRun('ALTER TABLE activities_old RENAME TO activities');
                }
            } catch (restoreError) {
                console.error('[Data Server] Failed to restore activities table:', restoreError);
            }
        }
    }

    // Ensure basic activities columns exist before we run migration/drop
    if (!existingCols.includes('unit_id')) {
        await dbRun('ALTER TABLE activities ADD COLUMN unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL');
        existingCols.push('unit_id');
    }
    if (!existingCols.includes('updated_at')) {
        await dbRun('ALTER TABLE activities ADD COLUMN updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP');
    }

    // 1. Create rkb_lkkb table (using unit_id)
    await dbRun(`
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
            included_in_rkb BOOLEAN NOT NULL DEFAULT TRUE,
            included_in_lkbb BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
        )
    `);
    await dbRun('CREATE INDEX IF NOT EXISTS idx_rkb_lkkb_user_id ON rkb_lkkb(user_id)');
    const existingInclusionColumns = await dbAll(`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'rkb_lkkb'
          AND column_name IN ('included_in_rkb', 'included_in_lkbb')
    `);
    const hadIncludedInRkbColumn = existingInclusionColumns.some(
        column => column.column_name === 'included_in_rkb'
    );
    const hadIncludedInLkbbColumn = existingInclusionColumns.some(
        column => column.column_name === 'included_in_lkbb'
    );
    await dbRun('ALTER TABLE rkb_lkkb ADD COLUMN IF NOT EXISTS included_in_rkb BOOLEAN NOT NULL DEFAULT TRUE');
    await dbRun('ALTER TABLE rkb_lkkb ADD COLUMN IF NOT EXISTS included_in_lkbb BOOLEAN NOT NULL DEFAULT TRUE');
    await dbRun('CREATE INDEX IF NOT EXISTS idx_rkb_lkkb_unit_id ON rkb_lkkb(unit_id)');
    await dbRun('CREATE INDEX IF NOT EXISTS idx_rkb_lkkb_included_rkb ON rkb_lkkb(included_in_rkb)');
    await dbRun('CREATE INDEX IF NOT EXISTS idx_rkb_lkkb_included_lkbb ON rkb_lkkb(included_in_lkbb)');
    if (!hadIncludedInRkbColumn) {
        await dbRun(`
            UPDATE rkb_lkkb
            SET included_in_rkb = TRUE
        `);
    }
    if (!hadIncludedInLkbbColumn) {
        await dbRun(`
            UPDATE rkb_lkkb
            SET included_in_lkbb = TRUE
            WHERE
              tanggal_realisasi ~ '^\\d{4}-\\d{2}-\\d{2}$' OR
              tanggal_realisasi ~ '"tanggal_mulai"\\s*:\\s*"\\d{4}-\\d{2}-\\d{2}"' OR
              NULLIF(TRIM(COALESCE(capaian, '')), '') IS NOT NULL OR
              NULLIF(TRIM(COALESCE(pending_issue, '')), '') IS NOT NULL OR
              (
                NULLIF(TRIM(COALESCE(rtl_items, '')), '') IS NOT NULL AND
                TRIM(rtl_items) NOT IN ('[]', '{}')
              ) OR
              realisasi_anggaran IS NOT NULL
        `);
    }
    if (!hadIncludedInRkbColumn || !hadIncludedInLkbbColumn) {
        const legacySelectionRows = await dbAll(`
            SELECT value FROM unit_settings WHERE key = 'activityDocumentSelectionsByScope'
            UNION ALL
            SELECT value FROM user_settings WHERE key = 'activityDocumentSelectionsByScope'
        `);
        const legacyRkbIds = new Set();
        const legacyLkbbIds = new Set();

        legacySelectionRows.forEach(row => {
            try {
                const selectionsByScope = JSON.parse(row.value || '{}');
                Object.values(selectionsByScope).forEach(selection => {
                    (selection?.rkb || []).forEach(activityId => legacyRkbIds.add(activityId));
                    (selection?.lkbb || []).forEach(activityId => legacyLkbbIds.add(activityId));
                });
            } catch (_error) {
                // Ignore malformed legacy settings; document details remain the fallback.
            }
        });

        if (!hadIncludedInLkbbColumn) {
            for (const activityId of legacyLkbbIds) {
                await dbRun(
                    `UPDATE rkb_lkkb
                     SET included_in_lkbb = TRUE
                     WHERE id = ?`,
                    [activityId]
                );
            }
        }

    }
    await dbRun("DELETE FROM unit_settings WHERE key = 'activityDocumentSelectionsByScope'");
    await dbRun("DELETE FROM user_settings WHERE key = 'activityDocumentSelectionsByScope'");
    await dbRun('ALTER TABLE rkb_lkkb DROP COLUMN IF EXISTS rencana_tindak_lanjut');
    await dbRun('ALTER TABLE rkb_lkkb DROP COLUMN IF EXISTS tanggal_tindak_lanjut');

    const desiredRkbLkkbOrder = [
        'id', 'user_id', 'unit_id', 'nama_kegiatan', 'penyelenggara',
        'kl_unit_terkait', 'layanan', 'komponen_kegiatan', 'rb', 'kesesuaian_pk',
        'tanggal_rencana', 'tanggal_realisasi', 'tujuan_kegiatan', 'capaian',
        'pending_issue', 'rtl_items', 'alokasi_anggaran', 'realisasi_anggaran',
        'included_in_rkb', 'included_in_lkbb',
        'created_at', 'updated_at'
    ];
    const rkbLkkbColumns = await dbAll(`
        SELECT column_name
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'rkb_lkkb'
        ORDER BY ordinal_position
    `);
    const currentRkbLkkbOrder = rkbLkkbColumns.map(col => col.column_name);
    const needsRkbLkkbReorder =
        currentRkbLkkbOrder.length === desiredRkbLkkbOrder.length &&
        desiredRkbLkkbOrder.some((col, idx) => currentRkbLkkbOrder[idx] !== col);

    if (needsRkbLkkbReorder) {
        console.log('[Data Server] Reordering columns of rkb_lkkb table to desired order...');
        await dbRun('ALTER TABLE rkb_lkkb RENAME TO rkb_lkkb_old');
        await dbRun(`
            CREATE TABLE rkb_lkkb (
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
                included_in_rkb BOOLEAN NOT NULL DEFAULT TRUE,
                included_in_lkbb BOOLEAN NOT NULL DEFAULT TRUE,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            )
        `);
        await dbRun(`
            INSERT INTO rkb_lkkb (${desiredRkbLkkbOrder.join(', ')})
            SELECT ${desiredRkbLkkbOrder.join(', ')}
            FROM rkb_lkkb_old
        `);
        await dbRun('DROP TABLE rkb_lkkb_old');
        await dbRun('CREATE INDEX IF NOT EXISTS idx_rkb_lkkb_user_id ON rkb_lkkb(user_id)');
        console.log('[Data Server] Columns of rkb_lkkb table reordered successfully.');
    }
    await dbRun('CREATE INDEX IF NOT EXISTS idx_rkb_lkkb_user_id ON rkb_lkkb(user_id)');
    await dbRun('CREATE INDEX IF NOT EXISTS idx_rkb_lkkb_unit_id ON rkb_lkkb(unit_id)');
    await dbRun('CREATE INDEX IF NOT EXISTS idx_rkb_lkkb_included_rkb ON rkb_lkkb(included_in_rkb)');
    await dbRun('CREATE INDEX IF NOT EXISTS idx_rkb_lkkb_included_lkbb ON rkb_lkkb(included_in_lkbb)');
    await dbRun(`
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'rkb_lkkb_pkey1'
            ) AND NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'rkb_lkkb_pkey'
            ) THEN
                ALTER TABLE rkb_lkkb RENAME CONSTRAINT rkb_lkkb_pkey1 TO rkb_lkkb_pkey;
            END IF;

            IF EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'rkb_lkkb_user_id_fkey1'
            ) AND NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'rkb_lkkb_user_id_fkey'
            ) THEN
                ALTER TABLE rkb_lkkb RENAME CONSTRAINT rkb_lkkb_user_id_fkey1 TO rkb_lkkb_user_id_fkey;
            END IF;

            IF EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'rkb_lkkb_unit_id_fkey1'
            ) AND NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'rkb_lkkb_unit_id_fkey'
            ) THEN
                ALTER TABLE rkb_lkkb RENAME CONSTRAINT rkb_lkkb_unit_id_fkey1 TO rkb_lkkb_unit_id_fkey;
            END IF;
        END $$;
    `);

    // 2. Drop constraints to prevent cascade delete during migration
    await dbRun('ALTER TABLE allocations DROP CONSTRAINT IF EXISTS allocations_activity_id_fkey');
    await dbRun('ALTER TABLE activity_attachments DROP CONSTRAINT IF EXISTS activity_attachments_activity_id_fkey');

    // Backfill NULL unit_id rows using the creator user's unit_id
    console.log('[Data Server] Backfilling unit_id from users for activities...');
    await dbRun(`
        UPDATE activities a
        SET unit_id = u.unit_id
        FROM users u
        WHERE a.user_id = u.id AND a.unit_id IS NULL AND u.unit_id IS NOT NULL
    `);
    await dbRun(`
        UPDATE rkb_lkkb a
        SET unit_id = u.unit_id
        FROM users u
        WHERE a.user_id = u.id AND a.unit_id IS NULL AND u.unit_id IS NOT NULL
    `);

    // 3. Migrate existing RKB/LKBB data if the columns still exist in activities
    if (existingCols.includes('layanan')) {
        // Determine how to filter document activities
        let whereClause = 'FALSE';
        if (existingCols.includes('category')) {
            whereClause = "category IN ('rkb', 'lkbb')";
        } else if (existingCols.includes('jenis_kegiatan')) {
            whereClause = "jenis_kegiatan IN ('rkb', 'lkbb')";
        } else {
            whereClause = "layanan IS NOT NULL OR komponen_kegiatan IS NOT NULL OR alokasi_anggaran IS NOT NULL";
        }

        const targetColumns = [
            'id', 'user_id', 'nama', 'category', 'status', 'lokasi', 'penyelenggara', 'keterangan',
            'tanggal_rencana', 'tanggal_mulai', 'tanggal_akhir', 'waktu_mulai', 'waktu_akhir',
            'tanggal_realisasi', 'tujuan_kegiatan', 'kl_unit_terkait', 'penanggung_jawab',
            'capaian', 'pending_issue',
            'rtl_items', 'layanan', 'komponen_kegiatan', 'rb', 'kesesuaian_pk',
            'alokasi_anggaran', 'realisasi_anggaran', 'terlaksana', 'unit_id',
            'created_at', 'updated_at'
        ];

        const projections = targetColumns.map(col => {
            if (col === 'category') {
                if (existingCols.includes('category')) return 'category';
                if (existingCols.includes('jenis_kegiatan')) return 'jenis_kegiatan AS category';
                return "'rkb' AS category";
            }
            if (col === 'updated_at') {
                if (existingCols.includes('updated_at')) return 'updated_at';
                return 'created_at AS updated_at';
            }
            if (existingCols.includes(col)) {
                return col;
            }
            return `NULL AS ${col}`;
        });

        const selectSQL = `SELECT ${projections.join(', ')} FROM activities WHERE ${whereClause}`;
        const migrateSQL = `
            INSERT INTO rkb_lkkb (${targetColumns.join(', ')})
            ${selectSQL}
            ON CONFLICT (id) DO NOTHING
        `;

        console.log('[Data Server] Running RKB/LKBB migration...');
        await dbRun(migrateSQL);
        console.log('[Data Server] Migration copy complete. Cleaning up source table...');
        await dbRun(`DELETE FROM activities WHERE ${whereClause}`);
    }

    // Check columns of rkb_lkkb to see if we need to perform renaming/dropping
    const docColumnsInfo = await dbAll(`
        SELECT column_name 
        FROM information_schema.columns 
        WHERE table_schema = 'public' AND table_name = 'rkb_lkkb'
    `);
    const docExistingCols = docColumnsInfo.map(c => c.column_name);

    if (docExistingCols.includes('target_unit_id')) {
        if (docExistingCols.includes('unit_id')) {
            console.log('[Data Server] Merging target_unit_id into existing unit_id in rkb_lkkb table...');
            await dbRun(`
                UPDATE rkb_lkkb
                SET unit_id = target_unit_id
                WHERE unit_id IS NULL AND target_unit_id IS NOT NULL
            `);
            await dbRun('ALTER TABLE rkb_lkkb DROP COLUMN target_unit_id');
        } else {
            console.log('[Data Server] Renaming target_unit_id to unit_id in rkb_lkkb table...');
            await dbRun('ALTER TABLE rkb_lkkb RENAME COLUMN target_unit_id TO unit_id');
        }
    }

    // Copy missing rkb_lkkb rows to activities before renaming/dropping columns (if 'nama' still exists)
    if (docExistingCols.includes('nama')) {
        console.log('[Data Server] Migrating missing rkb_lkkb rows to activities...');
        await dbRun(`
            INSERT INTO activities (
                id, user_id, unit_id, nama, lokasi, penyelenggara, keterangan,
                agenda_mulai, agenda_akhir, created_at, updated_at
            )
            SELECT 
                r.id::uuid, 
                r.user_id, 
                COALESCE(r.unit_id, (SELECT MIN(id) FROM units)), 
                COALESCE(r.nama, 'Kegiatan Tanpa Nama'), 
                COALESCE(r.lokasi, ''), 
                COALESCE(r.penyelenggara, ''), 
                COALESCE(r.keterangan, ''),
                COALESCE(
                    CASE WHEN r.tanggal_mulai IS NOT NULL AND r.tanggal_mulai <> '' THEN 
                        (r.tanggal_mulai || ' ' || COALESCE(r.waktu_mulai, '00:00:00') || ' Asia/Jakarta')::timestamp with time zone
                    ELSE NULL END,
                    CASE WHEN r.tanggal_rencana IS NOT NULL AND r.tanggal_rencana <> '' AND r.tanggal_rencana LIKE '%tanggal_mulai%' THEN
                        ((r.tanggal_rencana::json->>'tanggal_mulai') || ' 00:00:00 Asia/Jakarta')::timestamp with time zone
                    ELSE NULL END,
                    CASE WHEN r.tanggal_rencana IS NOT NULL AND r.tanggal_rencana <> '' AND r.tanggal_rencana NOT LIKE '%{%' THEN
                        (r.tanggal_rencana || ' 00:00:00 Asia/Jakarta')::timestamp with time zone
                    ELSE NULL END,
                    CURRENT_TIMESTAMP
                ) AS agenda_mulai,
                COALESCE(
                    CASE WHEN r.tanggal_akhir IS NOT NULL AND r.tanggal_akhir <> '' THEN 
                        (r.tanggal_akhir || ' ' || COALESCE(r.waktu_akhir, '23:59:59') || ' Asia/Jakarta')::timestamp with time zone
                    ELSE NULL END,
                    CASE WHEN r.tanggal_rencana IS NOT NULL AND r.tanggal_rencana <> '' AND r.tanggal_rencana LIKE '%tanggal_akhir%' THEN
                        ((r.tanggal_rencana::json->>'tanggal_akhir') || ' 23:59:59 Asia/Jakarta')::timestamp with time zone
                    ELSE NULL END,
                    CURRENT_TIMESTAMP
                ) AS agenda_akhir,
                r.created_at, 
                r.updated_at
            FROM rkb_lkkb r
            WHERE r.id::uuid NOT IN (SELECT id FROM activities)
        `);
        console.log('[Data Server] Rkb_lkkb rows migrated.');

        console.log('[Data Server] Renaming nama to nama_kegiatan in rkb_lkkb...');
        await dbRun('ALTER TABLE rkb_lkkb RENAME COLUMN nama TO nama_kegiatan');
    }

    // Drop dropped columns from rkb_lkkb
    const colsToDrop = [
        'category', 'status', 'lokasi', 'keterangan', 
        'tanggal_mulai', 'tanggal_akhir', 'waktu_mulai', 'waktu_akhir', 
        'penanggung_jawab', 'terlaksana'
    ];
    for (const col of colsToDrop) {
        if (docExistingCols.includes(col)) {
            console.log(`[Data Server] Dropping column ${col} from rkb_lkkb table...`);
            await dbRun(`ALTER TABLE rkb_lkkb DROP COLUMN IF EXISTS ${col}`);
        }
    }

    // 4. Drop fkey constraint for allocations to support both table types
    await dbRun('ALTER TABLE allocations DROP CONSTRAINT IF EXISTS allocations_activity_id_fkey');

    // 5. Trim down the activities table by dropping the RKB/LKBB columns (we keep them now!)
    const columnsToKeep = [
        'id', 'user_id', 'unit_id', 'nama', 'lokasi', 'penyelenggara',
        'agenda_mulai', 'agenda_akhir',
        'keterangan', 'created_at', 'updated_at'
    ];
    for (const col of existingCols) {
        if (!columnsToKeep.includes(col)) {
            console.log(`[Data Server] Dropping column ${col} from activities table...`);
            await dbRun(`ALTER TABLE activities DROP COLUMN IF EXISTS ${col}`);
        }
    }

    // Backfill master sasaran from existing PK rows (idempotent)
    const legacySasaranRows = await dbAll(`
            SELECT DISTINCT unit_id, year, TRIM(sasaran_strategis) AS sasaran_strategis
            FROM unit_pks
            WHERE sasaran_strategis IS NOT NULL AND TRIM(sasaran_strategis) <> ''
        `);
    for (const row of legacySasaranRows) {
      await dbRun(
        `INSERT INTO unit_pk_sasaran (id, unit_id, sasaran_strategis, year, created_at, updated_at)
                 VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
                ON CONFLICT (unit_id, year, sasaran_strategis) DO NOTHING`,
        [randomUUID(), row.unit_id, row.sasaran_strategis, row.year || new Date().getFullYear()]
      );
    }

    // Backfill sort order for sasaran strategis if missing
    await dbRun(`
            WITH ranked AS (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        PARTITION BY unit_id, year
                        ORDER BY created_at ASC, sasaran_strategis ASC, id ASC
                    ) AS rn
                FROM unit_pk_sasaran
            )
            UPDATE unit_pk_sasaran s
            SET sort_order = ranked.rn
            FROM ranked
            WHERE s.id = ranked.id
              AND s.sort_order IS NULL
        `);

    // Backfill indicator order if missing
    await dbRun(`
            WITH ranked AS (
                SELECT
                    id,
                    ROW_NUMBER() OVER (
                        PARTITION BY unit_id, year, sasaran_strategis
                        ORDER BY created_at ASC, id ASC
                    ) AS rn
                FROM unit_pks
            )
            UPDATE unit_pks p
            SET indikator_order = ranked.rn
            FROM ranked
            WHERE p.id = ranked.id
              AND p.indikator_order IS NULL
        `);
    await dbRun(`
            CREATE TABLE IF NOT EXISTS master_options (
                id TEXT PRIMARY KEY,
                type TEXT NOT NULL,
                label TEXT NOT NULL,
                value TEXT NOT NULL,
                description TEXT,
                keterangan TEXT,
                is_active BOOLEAN DEFAULT TRUE,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            )
        `);

    // Add description column if it doesn't exist (for existing tables)
    try {
      await dbRun('ALTER TABLE master_options ADD COLUMN IF NOT EXISTS description TEXT');
    } catch (err) {
      // Ignore error if column already exists or other non-critical error
      console.log('Note: description column check finished');
    }

    // Add keterangan column if it doesn't exist
    try {
      await dbRun('ALTER TABLE master_options ADD COLUMN IF NOT EXISTS keterangan TEXT');
    } catch (err) {
      console.log('Note: keterangan column check finished');
    }

    // Add tag column if it doesn't exist (for tagging purposes)
    try {
      await dbRun('ALTER TABLE master_options ADD COLUMN IF NOT EXISTS tag TEXT');
    } catch (err) {
      console.log('Note: tag column check finished');
    }

    // Articles table for the Informasi tab
    await dbRun(`
            CREATE TABLE IF NOT EXISTS articles (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                content TEXT NOT NULL,
                cover_image TEXT,
                tags TEXT,
                is_published BOOLEAN DEFAULT FALSE,
                author_name TEXT,
                author_id TEXT,
                published_at TIMESTAMP WITH TIME ZONE,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
            )
        `);
    // Backfill any columns that may be missing on existing installations
    const articleColumns = [
      'cover_image TEXT',
      'tags TEXT',
      'author_name TEXT',
      'author_id TEXT',
      'published_at TIMESTAMP WITH TIME ZONE',
    ];
    for (const colDef of articleColumns) {
      try {
        await dbRun(`ALTER TABLE articles ADD COLUMN IF NOT EXISTS ${colDef}`);
      } catch (_) {
        /* column already exists */
      }
    }

    // Document snapshots table for locking RKB/LKKB/etc.
    await dbRun(`
            CREATE TABLE IF NOT EXISTS document_snapshots (
                id SERIAL PRIMARY KEY,
                unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
                document_type TEXT NOT NULL,
                period_type TEXT NOT NULL,
                year INTEGER NOT NULL,
                period_value INTEGER NOT NULL,
                version INTEGER NOT NULL DEFAULT 1,
                signed_by TEXT,
                signed_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                snapshot_data JSONB NOT NULL,
                created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
                UNIQUE (unit_id, document_type, period_type, year, period_value, version)
            )
        `);

    // console.log('✅ master_options table initialized');
  } catch (err) {
    console.error('❌ Error initializing database tables:', err);
  }
};
initDb();

const normalizeSasaranSortOrder = async (unitId, year) => {
  const rows = await dbAll(
    `SELECT id
         FROM unit_pk_sasaran
         WHERE unit_id = ? AND year = ?
         ORDER BY COALESCE(sort_order, 2147483647), created_at ASC, sasaran_strategis ASC, id ASC`,
    [unitId, year]
  );

  for (let i = 0; i < rows.length; i++) {
    await dbRun('UPDATE unit_pk_sasaran SET sort_order = ? WHERE id = ?', [i + 1, rows[i].id]);
  }
};

const getUnitOrderSegments = async unitId => {
  const chain = [];
  let currentId = unitId;

  while (currentId) {
    const current = await dbGet('SELECT id, parent_id, sort_order, name FROM units WHERE id = ?', [
      currentId,
    ]);
    if (!current) break;
    chain.unshift(current);
    currentId = current.parent_id || null;
  }

  const segments = [];
  for (const node of chain) {
    const siblings = await dbAll(
      `SELECT id
             FROM units
             WHERE parent_id IS NOT DISTINCT FROM ?
             ORDER BY COALESCE(sort_order, 2147483647), name ASC, id ASC`,
      [node.parent_id || null]
    );
    const index = siblings.findIndex(s => Number(s.id) === Number(node.id));
    segments.push(index >= 0 ? index + 1 : 1);
  }

  return segments;
};

const buildIndikatorCode = (unitSegments, sasaranOrder, indikatorOrder) => {
  const base = unitSegments.join('.');
  return `${base}.${sasaranOrder}.${indikatorOrder}`;
};

const rebuildIndicatorCodesForSasaran = async (unitId, year, sasaranStrategis) => {
  if (!sasaranStrategis) return;

  const sasaran = await dbGet(
    `SELECT sort_order FROM unit_pk_sasaran
         WHERE unit_id = ? AND year = ? AND LOWER(TRIM(sasaran_strategis)) = LOWER(TRIM(?))`,
    [unitId, year, sasaranStrategis]
  );
  if (!sasaran) return;

  const unitSegments = await getUnitOrderSegments(unitId);
  const rows = await dbAll(
    `SELECT id
         FROM unit_pks
         WHERE unit_id = ? AND year = ? AND LOWER(TRIM(sasaran_strategis)) = LOWER(TRIM(?))
         ORDER BY COALESCE(indikator_order, 2147483647), created_at ASC, id ASC`,
    [unitId, year, sasaranStrategis]
  );

  for (let i = 0; i < rows.length; i++) {
    const indikatorOrder = i + 1;
    const code = buildIndikatorCode(unitSegments, Number(sasaran.sort_order || 1), indikatorOrder);
    await dbRun(
      `UPDATE unit_pks
             SET indikator_order = ?, indikator_code = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
      [indikatorOrder, code, rows[i].id]
    );
  }
};

const rebuildAllIndicatorCodesForUnitYear = async (unitId, year) => {
  await normalizeSasaranSortOrder(unitId, year);
  const sasarans = await dbAll(
    'SELECT sasaran_strategis FROM unit_pk_sasaran WHERE unit_id = ? AND year = ? ORDER BY sort_order ASC',
    [unitId, year]
  );
  for (const s of sasarans) {
    await rebuildIndicatorCodesForSasaran(unitId, year, s.sasaran_strategis);
  }
};

//===========================================
// MASTER OPTIONS ENDPOINTS
//===========================================

// Get active options by type
app.get('/api/master-options/:type', async (req, res) => {
  try {
    const { type } = req.params;
    const options = await dbAll(
      'SELECT * FROM master_options WHERE type = ? AND is_active = TRUE ORDER BY created_at ASC NULLS LAST, label ASC',
      [type]
    );
    res.json(options);
  } catch (error) {
    console.error('Error fetching master options:', error);
    res.status(500).json({ error: 'Failed to fetch options' });
  }
});

// Admin: Get all options
app.get('/api/admin/master-options', async (req, res) => {
  try {
    const options = await dbAll(
      'SELECT * FROM master_options ORDER BY type, created_at ASC NULLS LAST, label ASC'
    );
    res.json(options);
  } catch (error) {
    console.error('Error fetching admin master options:', error);
    res.status(500).json({ error: 'Failed to fetch options' });
  }
});

// Admin: Add new option
app.post('/api/admin/master-options', async (req, res) => {
  try {
    const { type, label, value, description, keterangan, tag } = req.body;
    if (!type || !label || !value) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    const id = randomUUID();
    await dbRun(
      'INSERT INTO master_options (id, type, label, value, description, keterangan, tag) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [id, type, label, value, description || '', keterangan || '', tag || '']
    );
    const newDoc = await dbGet('SELECT * FROM master_options WHERE id = ?', [id]);
    res.status(201).json(newDoc);
  } catch (error) {
    console.error('Error creating master option:', error);
    res.status(500).json({ error: 'Failed to create option' });
  }
});

// Admin: Delete option
app.delete('/api/admin/master-options/:id', async (req, res) => {
  try {
    const { id } = req.params;
    await dbRun('DELETE FROM master_options WHERE id = ?', [id]);
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting master option:', error);
    res.status(500).json({ error: 'Failed to delete option' });
  }
});

// Admin: Update option
app.put('/api/admin/master-options/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { type, label, value, description, keterangan, tag } = req.body;

    if (!type || !label || !value) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    await dbRun(
      'UPDATE master_options SET type = ?, label = ?, value = ?, description = ?, keterangan = ?, tag = ? WHERE id = ?',
      [type, label, value, description || '', keterangan || '', tag || '', id]
    );

    const updatedDoc = await dbGet('SELECT * FROM master_options WHERE id = ?', [id]);
    if (!updatedDoc) {
      return res.status(404).json({ error: 'Option not found' });
    }
    res.json(updatedDoc);
  } catch (error) {
    console.error('Error updating master option:', error);
    res.status(500).json({ error: 'Failed to update option' });
  }
});

//===========================================
// ARTICLES ENDPOINTS
//===========================================

// Public: Get all published articles
app.get('/api/articles', async (req, res) => {
  try {
    const { limit = 20, offset = 0 } = req.query;
    let query = `SELECT id, title, content, cover_image, tags, author_name, published_at, created_at, updated_at
                     FROM articles WHERE is_published = TRUE`;
    const params = [];

    query += ' ORDER BY published_at DESC, created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    const articles = await dbAll(query, params);
    res.json(articles);
  } catch (error) {
    console.error('Error fetching articles:', error);
    res.status(500).json({ error: 'Failed to fetch articles' });
  }
});

// Public: Get single published article by ID
app.get('/api/articles/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const article = await dbGet('SELECT * FROM articles WHERE id = ? AND is_published = TRUE', [
      id,
    ]);
    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }
    res.json(article);
  } catch (error) {
    console.error('Error fetching article:', error);
    res.status(500).json({ error: 'Failed to fetch article' });
  }
});

// Admin: Get all articles (including drafts)
app.get('/api/admin/articles', async (req, res) => {
  try {
    const { limit = 50, offset = 0 } = req.query;
    let query = `SELECT id, title, content, cover_image, tags, author_name, author_id, is_published, published_at, created_at, updated_at
                     FROM articles`;
    const params = [];
    const conditions = [];

    if (conditions.length > 0) {
      query += ' WHERE ' + conditions.join(' AND ');
    }

    query += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(parseInt(limit), parseInt(offset));

    const articles = await dbAll(query, params);
    res.json(articles);
  } catch (error) {
    console.error('Error fetching admin articles:', error);
    res.status(500).json({ error: 'Failed to fetch articles' });
  }
});

// Admin: Upload article image
app.post(
  '/api/admin/articles/upload-image',
  articleImageUpload.single('upload'),
  async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'No image uploaded' });
      }

      res.json({
        url: `/api/admin/article-uploads/${req.file.filename}`,
      });
    } catch (error) {
      console.error('Error uploading article image:', error);
      res.status(500).json({ error: 'Failed to upload image' });
    }
  }
);

// Admin: Get single article by ID (including drafts)
app.get('/api/admin/articles/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const article = await dbGet('SELECT * FROM articles WHERE id = ?', [id]);
    if (!article) {
      return res.status(404).json({ error: 'Article not found' });
    }
    res.json(article);
  } catch (error) {
    console.error('Error fetching admin article:', error);
    res.status(500).json({ error: 'Failed to fetch article' });
  }
});

// Admin: Create new article
app.post('/api/admin/articles', async (req, res) => {
  try {
    const {
      title,
      content,
      tags,
      is_published,
      author_name,
      author_id,
    } = req.body;

    if (!title || !content || !tags) {
      return res.status(400).json({ error: 'Title, content, and judul tab are required' });
    }

    const id = randomUUID();
    const now = new Date().toISOString();
    const publishedAt = is_published ? now : null;

    await dbRun(
      `INSERT INTO articles (id, title, content, cover_image, tags, is_published, author_name, author_id, published_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        title,
        content,
        null,
        tags,
        is_published ? true : false,
        author_name || null,
        author_id || null,
        publishedAt,
        now,
        now,
      ]
    );

    const newArticle = await dbGet('SELECT * FROM articles WHERE id = ?', [id]);
    res.status(201).json(newArticle);
  } catch (error) {
    console.error('Error creating article:', error);
    res.status(500).json({ error: 'Failed to create article' });
  }
});

// Admin: Update article
app.put('/api/admin/articles/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      title,
      content,
      tags,
      is_published,
      author_name,
      author_id,
    } = req.body;

    if (!title || !content || !tags) {
      return res.status(400).json({ error: 'Title, content, and judul tab are required' });
    }

    const existing = await dbGet('SELECT * FROM articles WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Article not found' });
    }

    const now = new Date().toISOString();
    // Set published_at when first publishing, clear when unpublishing
    let publishedAt = existing.published_at;
    if (is_published && !existing.is_published) {
      publishedAt = now;
    } else if (!is_published) {
      publishedAt = null;
    }

    await dbRun(
      `UPDATE articles SET title = ?, content = ?, cover_image = ?, tags = ?, is_published = ?, author_name = ?, author_id = ?, published_at = ?, updated_at = ? WHERE id = ?`,
      [
        title,
        content,
        null,
        tags,
        is_published ? true : false,
        author_name || null,
        author_id || null,
        publishedAt,
        now,
        id,
      ]
    );

    const updated = await dbGet('SELECT * FROM articles WHERE id = ?', [id]);

    // Clean up images that were in the old content but not in the new content
    const oldImages = extractArticleImageFilenames(existing.content);
    const newImages = new Set(extractArticleImageFilenames(content));
    const removedImages = oldImages.filter(fn => !newImages.has(fn));
    if (removedImages.length > 0) {
      cleanupOrphanedArticleImages(removedImages).catch(() => {});
    }

    res.json(updated);
  } catch (error) {
    console.error('Error updating article:', error);
    res.status(500).json({ error: 'Failed to update article' });
  }
});

// Admin: Delete article
app.delete('/api/admin/articles/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await dbGet('SELECT content FROM articles WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Article not found' });
    }
    // Collect image filenames before deleting the article
    const imageFilenames = extractArticleImageFilenames(existing.content);
    await dbRun('DELETE FROM articles WHERE id = ?', [id]);
    // Clean up orphaned images after the article is gone
    if (imageFilenames.length > 0) {
      cleanupOrphanedArticleImages(imageFilenames).catch(() => {});
    }
    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting article:', error);
    res.status(500).json({ error: 'Failed to delete article' });
  }
});

//===========================================
// PK UNIT ENDPOINTS
//===========================================

const handleGetPkSasaranByUnit = async (req, res) => {
  try {
    const { unitId } = req.params;
    const { year } = req.query;

    let query = 'SELECT * FROM unit_pk_sasaran WHERE unit_id = ?';
    const params = [unitId];

    if (year) {
      query += ' AND year = ?';
      params.push(year);
    }

    query += ' ORDER BY COALESCE(sort_order, 2147483647) ASC, sasaran_strategis ASC';
    const sasaranRows = await dbAll(query, params);
    res.json(sasaranRows);
  } catch (error) {
    console.error('Error fetching PK sasaran:', error);
    res.status(500).json({ error: 'Failed to fetch PK sasaran' });
  }
};

const handleAddPkSasaranByUnit = async (req, res) => {
  try {
    const { unitId } = req.params;
    const { sasaran_strategis, year } = req.body;
    const sasaran = (sasaran_strategis || '').trim();
    const finalYear = year || new Date().getFullYear();

    if (!sasaran) {
      return res.status(400).json({ error: 'Sasaran Strategis wajib diisi' });
    }

    const maxSortRow = await dbGet(
      'SELECT COALESCE(MAX(sort_order), 0) AS max_sort FROM unit_pk_sasaran WHERE unit_id = ? AND year = ?',
      [unitId, finalYear]
    );
    const nextSortOrder = (Number(maxSortRow?.max_sort) || 0) + 1;

    const id = randomUUID();
    await dbRun(
      `INSERT INTO unit_pk_sasaran (id, unit_id, sasaran_strategis, sort_order, year, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
             ON CONFLICT (unit_id, year, sasaran_strategis)
             DO UPDATE SET updated_at = CURRENT_TIMESTAMP`,
      [id, unitId, sasaran, nextSortOrder, finalYear]
    );

    const saved = await dbGet(
      `SELECT * FROM unit_pk_sasaran
             WHERE unit_id = ? AND year = ? AND sasaran_strategis = ?`,
      [unitId, finalYear, sasaran]
    );
    res.status(201).json(saved);
  } catch (error) {
    console.error('Error adding PK sasaran:', error);
    res.status(500).json({ error: 'Failed to add PK sasaran' });
  }
};

// Legacy + alias routes so production does not depend on /api/units proxy ordering
app.get('/api/units/:unitId/pk-sasaran', handleGetPkSasaranByUnit);
app.post('/api/units/:unitId/pk-sasaran', handleAddPkSasaranByUnit);
app.get('/api/pk-sasaran/unit/:unitId', handleGetPkSasaranByUnit);
app.post('/api/pk-sasaran/unit/:unitId', handleAddPkSasaranByUnit);

// Update master sasaran strategis
app.put('/api/pk-sasaran/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { sasaran_strategis } = req.body;
    const newSasaran = (sasaran_strategis || '').trim();

    if (!newSasaran) {
      return res.status(400).json({ error: 'Sasaran Strategis wajib diisi' });
    }

    const existing = await dbGet('SELECT * FROM unit_pk_sasaran WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Sasaran Strategis tidak ditemukan' });
    }

    await dbRun(
      `UPDATE unit_pk_sasaran
             SET sasaran_strategis = ?, updated_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
      [newSasaran, id]
    );

    // Sync sasaran text in related PK rows
    await dbRun(
      `UPDATE unit_pks
             SET
                sasaran_strategis = ?,
                narrative = CONCAT_WS(' | ', ?, NULLIF(indikator_kinerja, ''), NULLIF(target, '')),
                updated_at = CURRENT_TIMESTAMP
             WHERE unit_id = ?
               AND year = ?
               AND LOWER(TRIM(sasaran_strategis)) = LOWER(TRIM(?))`,
      [newSasaran, newSasaran, existing.unit_id, existing.year, existing.sasaran_strategis]
    );

    await rebuildAllIndicatorCodesForUnitYear(existing.unit_id, existing.year);

    const updated = await dbGet('SELECT * FROM unit_pk_sasaran WHERE id = ?', [id]);
    res.json(updated);
  } catch (error) {
    console.error('Error updating PK sasaran:', error);
    if (String(error?.message || '').includes('duplicate key')) {
      return res
        .status(400)
        .json({ error: 'Sasaran Strategis yang sama sudah ada untuk unit/tahun ini' });
    }
    res.status(500).json({ error: 'Failed to update PK sasaran' });
  }
});

// Delete master sasaran strategis
app.delete('/api/pk-sasaran/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await dbGet('SELECT * FROM unit_pk_sasaran WHERE id = ?', [id]);
    if (!existing) {
      return res.status(404).json({ error: 'Sasaran Strategis tidak ditemukan' });
    }

    // Delete PK rows bound to this sasaran to keep data consistent
    const deleteResult = await dbRun(
      `DELETE FROM unit_pks
             WHERE unit_id = ?
               AND year = ?
               AND LOWER(TRIM(sasaran_strategis)) = LOWER(TRIM(?))`,
      [existing.unit_id, existing.year, existing.sasaran_strategis]
    );

    await dbRun('DELETE FROM unit_pk_sasaran WHERE id = ?', [id]);
    await rebuildAllIndicatorCodesForUnitYear(existing.unit_id, existing.year);

    res.json({
      success: true,
      message: 'Sasaran Strategis berhasil dihapus',
      deletedPkCount: deleteResult?.changes || 0,
    });
  } catch (error) {
    console.error('Error deleting PK sasaran:', error);
    res.status(500).json({ error: 'Failed to delete PK sasaran' });
  }
});

const handleGetUnitPKs = async (req, res) => {
  try {
    const { unitId } = req.params;
    const { year } = req.query;
    const effectiveYear = year ? parseInt(year, 10) : new Date().getFullYear();

    // Ensure legacy rows also receive generated kode PK.
    await rebuildAllIndicatorCodesForUnitYear(unitId, effectiveYear);

    let query = `
            SELECT
                id,
                unit_id,
                COALESCE(
                    NULLIF(narrative, ''),
                    CONCAT_WS(' | ', NULLIF(sasaran_strategis, ''), NULLIF(indikator_kinerja, ''), NULLIF(target, ''))
                ) AS narrative,
                sasaran_strategis,
                indikator_kinerja,
                target,
                indikator_order,
                indikator_code,
                year,
                created_at,
                updated_at
            FROM unit_pks
            WHERE unit_id = ?
        `;
    let params = [unitId];

    if (year) {
      query += ' AND year = ?';
      params.push(effectiveYear);
    }

    query += `
            ORDER BY
              COALESCE((
                SELECT s.sort_order
                FROM unit_pk_sasaran s
                WHERE s.unit_id = unit_pks.unit_id
                  AND s.year = unit_pks.year
                  AND LOWER(TRIM(s.sasaran_strategis)) = LOWER(TRIM(unit_pks.sasaran_strategis))
                LIMIT 1
              ), 2147483647) ASC,
              COALESCE(indikator_order, 2147483647) ASC,
              created_at ASC
        `;

    const pks = await dbAll(query, params);
    res.json(pks);
  } catch (error) {
    console.error('Error fetching unit PKs:', error);
    res.status(500).json({ error: 'Failed to fetch unit PKs' });
  }
};

const handleAddUnitPK = async (req, res) => {
  try {
    const { unitId } = req.params;
    const { narrative, sasaran_strategis, indikator_kinerja, target, year } = req.body;

    const sasaran = (sasaran_strategis || '').trim();
    const indikator = (indikator_kinerja || '').trim();
    const targetValue = (target || '').trim();
    const legacyNarrative = (narrative || '').trim();
    const composedNarrative = `${sasaran} | ${indikator} | ${targetValue}`.trim();
    const finalNarrative = legacyNarrative || composedNarrative;

    if (!sasaran || !indikator || !targetValue) {
      return res
        .status(400)
        .json({ error: 'Sasaran Strategis, Indikator Kinerja, dan Target wajib diisi' });
    }

    const finalYear = year || new Date().getFullYear();
    const savedSasaran = await dbGet(
      `SELECT id, sort_order FROM unit_pk_sasaran
             WHERE unit_id = ? AND year = ? AND LOWER(TRIM(sasaran_strategis)) = LOWER(TRIM(?))`,
      [unitId, finalYear, sasaran]
    );
    if (!savedSasaran) {
      return res
        .status(400)
        .json({ error: 'Sasaran Strategis belum tersimpan. Simpan sasaran terlebih dahulu.' });
    }

    const maxOrderRow = await dbGet(
      `SELECT COALESCE(MAX(indikator_order), 0) AS max_order
             FROM unit_pks
             WHERE unit_id = ? AND year = ? AND LOWER(TRIM(sasaran_strategis)) = LOWER(TRIM(?))`,
      [unitId, finalYear, sasaran]
    );
    const indikatorOrder = (Number(maxOrderRow?.max_order) || 0) + 1;
    const unitSegments = await getUnitOrderSegments(Number(unitId));
    const indikatorCode = buildIndikatorCode(
      unitSegments,
      Number(savedSasaran.sort_order || 1),
      indikatorOrder
    );

    const id = randomUUID();
    const now = new Date().toISOString();

    await dbRun(
      `INSERT INTO unit_pks (id, unit_id, narrative, sasaran_strategis, indikator_kinerja, target, indikator_order, indikator_code, year, created_at, updated_at) 
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        unitId,
        finalNarrative,
        sasaran,
        indikator,
        targetValue,
        indikatorOrder,
        indikatorCode,
        finalYear,
        now,
        now,
      ]
    );

    const saved = await dbGet('SELECT * FROM unit_pks WHERE id = ?', [id]);
    res.status(201).json(saved);
  } catch (error) {
    console.error('Error adding unit PK:', error);
    res.status(500).json({ error: 'Failed to add unit PK' });
  }
};

// Get PKs for a specific unit
app.get('/api/units/:unitId/pks', handleGetUnitPKs);
app.get('/api/pks/unit/:unitId', handleGetUnitPKs);

// Get PK counts summary per unit
app.get('/api/pks/summary', async (req, res) => {
  try {
    const { year } = req.query;
    let query = 'SELECT unit_id, COUNT(*) as count FROM unit_pks';
    let params = [];

    if (year) {
      query += ' WHERE year = ?';
      params.push(year);
    }

    query += ' GROUP BY unit_id';

    const counts = await dbAll(query, params);

    // Convert array to object map: { [unitId]: count }
    const summary = counts.reduce((acc, curr) => {
      acc[curr.unit_id] = curr.count;
      return acc;
    }, {});

    res.json(summary);
  } catch (error) {
    console.error('Error fetching PK summary:', error);
    res.status(500).json({ error: 'Failed to fetch PK summary' });
  }
});

// Add a new PK for a unit
app.post('/api/units/:unitId/pks', handleAddUnitPK);
app.post('/api/pks/unit/:unitId', handleAddUnitPK);

// Update a PK
app.put('/api/pks/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { narrative, sasaran_strategis, indikator_kinerja, target, year } = req.body;

    const sasaran = (sasaran_strategis || '').trim();
    const indikator = (indikator_kinerja || '').trim();
    const targetValue = (target || '').trim();
    const legacyNarrative = (narrative || '').trim();
    const composedNarrative = `${sasaran} | ${indikator} | ${targetValue}`.trim();
    const finalNarrative = legacyNarrative || composedNarrative;

    if (!sasaran || !indikator || !targetValue) {
      return res
        .status(400)
        .json({ error: 'Sasaran Strategis, Indikator Kinerja, dan Target wajib diisi' });
    }

    const currentPk = await dbGet(
      'SELECT unit_id, year, sasaran_strategis, indikator_order FROM unit_pks WHERE id = ?',
      [id]
    );
    if (!currentPk) {
      return res.status(404).json({ error: 'PK not found' });
    }

    const finalYear = year || currentPk.year || new Date().getFullYear();
    const savedSasaran = await dbGet(
      `SELECT id, sort_order FROM unit_pk_sasaran
             WHERE unit_id = ? AND year = ? AND LOWER(TRIM(sasaran_strategis)) = LOWER(TRIM(?))`,
      [currentPk.unit_id, finalYear, sasaran]
    );
    if (!savedSasaran) {
      return res
        .status(400)
        .json({ error: 'Sasaran Strategis belum tersimpan. Simpan sasaran terlebih dahulu.' });
    }

    const isMovedGroup =
      Number(currentPk.year || 0) !== Number(finalYear || 0) ||
      String((currentPk.sasaran_strategis || '').trim()).toLowerCase() !== sasaran.toLowerCase();

    let indikatorOrder = Number(currentPk.indikator_order || 0);
    if (!indikatorOrder || isMovedGroup) {
      const maxOrderRow = await dbGet(
        `SELECT COALESCE(MAX(indikator_order), 0) AS max_order
                 FROM unit_pks
                 WHERE unit_id = ? AND year = ? AND LOWER(TRIM(sasaran_strategis)) = LOWER(TRIM(?)) AND id <> ?`,
        [currentPk.unit_id, finalYear, sasaran, id]
      );
      indikatorOrder = (Number(maxOrderRow?.max_order) || 0) + 1;
    }

    const unitSegments = await getUnitOrderSegments(Number(currentPk.unit_id));
    const indikatorCode = buildIndikatorCode(
      unitSegments,
      Number(savedSasaran.sort_order || 1),
      indikatorOrder
    );

    const now = new Date().toISOString();

    await dbRun(
      `UPDATE unit_pks 
             SET narrative = ?, sasaran_strategis = ?, indikator_kinerja = ?, target = ?, indikator_order = ?, indikator_code = ?, year = ?, updated_at = ? 
             WHERE id = ?`,
      [
        finalNarrative,
        sasaran,
        indikator,
        targetValue,
        indikatorOrder,
        indikatorCode,
        finalYear,
        now,
        id,
      ]
    );

    if (isMovedGroup) {
      await rebuildIndicatorCodesForSasaran(
        currentPk.unit_id,
        currentPk.year,
        currentPk.sasaran_strategis
      );
      await rebuildIndicatorCodesForSasaran(currentPk.unit_id, finalYear, sasaran);
    }

    const updatedPk = await dbGet(
      `
            SELECT
                id,
                unit_id,
                COALESCE(
                    NULLIF(narrative, ''),
                    CONCAT_WS(' | ', NULLIF(sasaran_strategis, ''), NULLIF(indikator_kinerja, ''), NULLIF(target, ''))
                ) AS narrative,
                sasaran_strategis,
                indikator_kinerja,
                target,
                indikator_order,
                indikator_code,
                year,
                created_at,
                updated_at
            FROM unit_pks
            WHERE id = ?
        `,
      [id]
    );
    if (!updatedPk) {
      return res.status(404).json({ error: 'PK not found' });
    }
    res.json(updatedPk);
  } catch (error) {
    console.error('Error updating PK:', error);
    res.status(500).json({ error: 'Failed to update PK' });
  }
});

// Delete a PK
app.delete('/api/pks/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await dbGet(
      'SELECT unit_id, year, sasaran_strategis FROM unit_pks WHERE id = ?',
      [id]
    );

    await dbRun('DELETE FROM unit_pks WHERE id = ?', [id]);

    if (existing) {
      await rebuildIndicatorCodesForSasaran(
        existing.unit_id,
        existing.year,
        existing.sasaran_strategis
      );
    }

    res.json({ success: true, message: 'PK deleted successfully' });
  } catch (error) {
    console.error('Error deleting PK:', error);
    res.status(500).json({ error: 'Failed to delete PK' });
  }
});

// Get available years based on data
app.get('/api/available-years', async (req, res) => {
  try {
    const currentYear = new Date().getFullYear();

    // Find min year from activities
    const actMin = await dbGet(
      "SELECT MIN(EXTRACT(YEAR FROM agenda_mulai AT TIME ZONE 'Asia/Jakarta')) as min_year FROM activities"
    );

    // Find min year from processed_results
    const procMin = await dbGet(
      'SELECT MIN(EXTRACT(YEAR FROM report_date)) as min_year FROM processed_results'
    );

    // Find min year from unit_pks
    const pkMin = await dbGet('SELECT MIN(year) as min_year FROM unit_pks');

    let minYear = currentYear;

    if (actMin && actMin.min_year) minYear = Math.min(minYear, parseInt(actMin.min_year));
    if (procMin && procMin.min_year) minYear = Math.min(minYear, parseInt(procMin.min_year));
    if (pkMin && pkMin.min_year) minYear = Math.min(minYear, parseInt(pkMin.min_year));

    // Generate range from minYear to currentYear
    const years = [];
    for (let y = minYear; y <= currentYear; y++) {
      years.push(y);
    }

    res.json(years);
  } catch (error) {
    console.error('Error fetching available years:', error);
    // Fallback
    const currentYear = new Date().getFullYear();
    res.json([currentYear]);
  }
});

//===========================================
// PROCESSED RESULTS ENDPOINTS
//===========================================

// Get all processed results for a user (Own uploads + Admin uploads)
app.get('/api/processed-results', async (req, res) => {
  try {
    const userId = req.query.userId;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    // Get user info to check if admin
    const user = await dbGet('SELECT role, unit_id FROM users WHERE id = ?', [userId]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    let query = '';
    let params = [];

    if (user.role === 'admin') {
      // Admin sees all
      query = `
                SELECT pr.*, u.name as uploader_name, u.role as uploader_role 
                FROM processed_results pr
                LEFT JOIN users u ON pr.user_id = u.id
                ORDER BY pr.created_at DESC
            `;
    } else {
      // User sees:
      // 1. Admin uploads (Master Data / Data Instansi)
      // 2. Uploads from their Unit (Data Unit) - Shared within unit

      if (user.unit_id) {
        query = `
                    SELECT pr.*, u.name as uploader_name, u.role as uploader_role 
                    FROM processed_results pr
                    LEFT JOIN users u ON pr.user_id = u.id
                    WHERE (u.unit_id = ? AND u.role != 'admin') OR u.role = 'admin'
                    ORDER BY pr.created_at DESC
                `;
        params = [user.unit_id];
      } else {
        // Fallback if no unit: see own data + admin data
        query = `
                    SELECT pr.*, u.name as uploader_name, u.role as uploader_role 
                    FROM processed_results pr
                    LEFT JOIN users u ON pr.user_id = u.id
                    WHERE pr.user_id = ? OR u.role = 'admin'
                    ORDER BY pr.created_at DESC
                `;
        params = [userId];
      }
    }

    const results = await dbAll(query, params);

    // Fetch yearly access patterns for the unit to filter admin uploads for unit users
    const yearlyAccessMap = new Map();
    if (user.role !== 'admin' && user.unit_id) {
      const yearlyAccess = await dbAll(
        'SELECT year, allowed_patterns FROM unit_yearly_access WHERE unit_id = ?',
        [user.unit_id]
      );
      yearlyAccess.forEach(row => {
        yearlyAccessMap.set(row.year, row.allowed_patterns);
      });
    }

    // Parse JSON fields and apply unit filtering for non-admin users
    const data = results.map(result => {
      const is_admin_upload = result.uploader_role === 'admin';
      let processedData = parseJsonbField(result.processed_data, []);
      let totals = parseJsonbField(result.totals, []);

      if (user.role !== 'admin' && is_admin_upload && user.unit_id) {
        const reportYear = result.report_date
          ? new Date(result.report_date).getFullYear()
          : new Date().getFullYear();
        const allowed_patterns = yearlyAccessMap.get(reportYear);
        const patterns = allowed_patterns
          ? allowed_patterns
              .split(',')
              .map(p => p.trim())
              .filter(Boolean)
          : [];

        if (patterns.length > 0) {
          // Filter rows
          processedData = processedData.filter(row => {
            const code = String(row[0] || '').trim();
            const matchesPattern = patterns.some(pattern => code.startsWith(pattern));
            const isParent = patterns.some(pattern => pattern.startsWith(code));
            const isProgram = /^[A-Z]{2}$/.test(code);
            return matchesPattern || isParent || isProgram;
          });
        } else {
          processedData = [];
        }

        // Recalculate totals based on filtered data
        if (totals.length > 0) {
          const newTotals = new Array(totals.length).fill(0);
          if (processedData.length > 0) {
            processedData.forEach(row => {
              row.forEach((cell, idx) => {
                if (typeof cell === 'number' && idx < newTotals.length) {
                  newTotals[idx] += cell;
                }
              });
            });
          }
          totals = newTotals;
        }
      }

      return {
        ...result,
        processed_data: processedData,
        totals: totals,
        account_name_map: parseJsonbField(result.account_name_map, {}),
        is_admin_upload,
        is_filtered: user.role !== 'admin' && is_admin_upload,
      };
    });

    res.json(data);
  } catch (error) {
    console.error('Error fetching processed results:', error);
    res.status(500).json({ error: 'Failed to fetch processed results' });
  }
});

// Get latest processed result
app.get('/api/processed-results/latest', async (req, res) => {
  try {
    const userId = req.query.userId;
    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const result = await dbGet(
      'SELECT * FROM processed_results WHERE user_id = ? ORDER BY created_at DESC LIMIT 1',
      [userId]
    );

    if (!result) {
      return res.status(404).json({ error: 'No results found' });
    }

    // Check user role
    const user = await dbGet('SELECT role FROM users WHERE id = ?', [userId]);
    const is_admin_upload = user && user.role === 'admin';

    // Parse JSON fields
    const data = {
      ...result,
      processed_data: parseJsonbField(result.processed_data, []),
      totals: parseJsonbField(result.totals, []),
      account_name_map: parseJsonbField(result.account_name_map, {}),
      is_admin_upload,
    };

    res.json(data);
  } catch (error) {
    console.error('Error fetching latest result:', error);
    res.status(500).json({ error: 'Failed to fetch latest result' });
  }
});

// Get latest by report_date (with optional year filter)
app.get('/api/processed-results/latest-by-date', async (req, res) => {
  try {
    const userId = req.query.userId;
    const yearFilter = req.query.year; // Optional: filter by year

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    // Get user info
    const user = await dbGet('SELECT role FROM users WHERE id = ?', [userId]);

    let query = '';
    let params = [];

    // Build year clause if year filter is provided
    const yearClause = yearFilter ? 'AND EXTRACT(YEAR FROM pr.report_date) = ?' : '';

    if (user && user.role === 'admin') {
      query = `SELECT * FROM processed_results pr WHERE user_id = ? AND report_date IS NOT NULL ${yearClause} ORDER BY report_date DESC, CASE WHEN report_type = 'Akrual' THEN 1 ELSE 0 END DESC, created_at DESC LIMIT 1`;
      params = yearFilter ? [userId, parseInt(yearFilter, 10)] : [userId];
    } else {
      // For normal users, prioritize Admin uploads (Master Data / Data Instansi)
      // AND include Unit uploads (Data Unit)

      // Need to fetch user's unit_id first (already fetched 'role', need 'unit_id')
      const userInfo = await dbGet('SELECT role, unit_id FROM users WHERE id = ?', [userId]);

      if (userInfo && userInfo.unit_id) {
        query = `
                    SELECT pr.* 
                    FROM processed_results pr
                    LEFT JOIN users u ON pr.user_id = u.id
                    WHERE ((u.unit_id = ? AND u.role != 'admin') OR u.role = 'admin') AND pr.report_date IS NOT NULL ${yearClause}
                    ORDER BY u.role = 'admin' DESC, pr.report_date DESC, CASE WHEN pr.report_type = 'Akrual' THEN 1 ELSE 0 END DESC, pr.created_at DESC 
                    LIMIT 1
                `;
        params = yearFilter ? [userInfo.unit_id, parseInt(yearFilter, 10)] : [userInfo.unit_id];
      } else {
        // Fallback
        query = `
                    SELECT pr.* 
                    FROM processed_results pr
                    LEFT JOIN users u ON pr.user_id = u.id
                    WHERE (pr.user_id = ? OR u.role = 'admin') AND pr.report_date IS NOT NULL ${yearClause}
                    ORDER BY u.role = 'admin' DESC, pr.report_date DESC, CASE WHEN pr.report_type = 'Akrual' THEN 1 ELSE 0 END DESC, pr.created_at DESC 
                    LIMIT 1
                `;
        params = yearFilter ? [userId, parseInt(yearFilter, 10)] : [userId];
      }
    }

    const result = await dbGet(query, params);

    if (!result) {
      // If a specific year is requested, do not fall back across years.
      if (yearFilter) {
        return res.status(404).json({ error: `No results found for year ${yearFilter}` });
      }

      // Otherwise, keep legacy behavior: fallback to regular latest.
      return res.redirect(`/api/processed-results/latest?userId=${userId}`);
    }

    // We redirect to the specific ID endpoint to handle filtering logic centrally
    const redirectUrl = `/api/processed-results/${result.id}?userId=${userId}${yearFilter ? `&year=${yearFilter}` : ''}`;
    return res.redirect(redirectUrl);
  } catch (error) {
    console.error('Error fetching latest by date:', error);
    res.status(500).json({ error: 'Failed to fetch latest result' });
  }
});

// Check if report already exists (for confirmation dialog)
// Also checks for different dates in the same month for unit users
// IMPORTANT: This must be before /:id route to avoid route collision
app.get('/api/processed-results/check-duplicate', async (req, res) => {
  try {
    const { userId, reportType, reportDate } = req.query;

    if (!userId || !reportType || !reportDate) {
      return res.status(400).json({ error: 'Missing required parameters' });
    }

    // Get user info
    const user = await dbGet('SELECT unit_id, role FROM users WHERE id = ?', [userId]);
    const unitId = user ? user.unit_id : null;
    const isAdmin = user && user.role === 'admin';

    let existingReport = null;
    let monthConflict = null;

    // Extract year-month from reportDate for month comparison
    const reportDateObj = new Date(reportDate);
    const reportYear = reportDateObj.getFullYear();
    const reportMonth = reportDateObj.getMonth() + 1; // 1-12

    if (isAdmin) {
      // For admin: check for existing admin uploads with same date + type
      existingReport = await dbGet(
        `SELECT pr.id, pr.file_name, pr.created_at 
                 FROM processed_results pr
                 JOIN users u ON pr.user_id = u.id
                 WHERE u.role = 'admin' 
                 AND pr.report_date = ? AND pr.report_type = ?`,
        [reportDate, reportType]
      );
    } else if (unitId) {
      // For regular users: check within their unit
      // 1. Check for exact same date + type
      existingReport = await dbGet(
        `SELECT pr.id, pr.file_name, pr.created_at 
                 FROM processed_results pr
                 JOIN users u ON pr.user_id = u.id
                 WHERE u.unit_id = ? AND u.role != 'admin' 
                 AND pr.report_date = ? AND pr.report_type = ?`,
        [unitId, reportDate, reportType]
      );

      // 2. Check for DIFFERENT date in the SAME month (for unit users only)
      // This is the new logic: unit can only have one date per month
      const conflictingReports = await dbAll(
        `SELECT pr.id, pr.file_name, pr.report_date, pr.report_type, pr.created_at 
                 FROM processed_results pr
                 JOIN users u ON pr.user_id = u.id
                 WHERE u.unit_id = ? AND u.role != 'admin' 
                 AND EXTRACT(YEAR FROM pr.report_date) = ?
                 AND EXTRACT(MONTH FROM pr.report_date) = ?
                 AND pr.report_date != ?`,
        [unitId, reportYear, reportMonth, reportDate]
      );

      if (conflictingReports && conflictingReports.length > 0) {
        // Group by date to show what will be replaced
        const conflictDates = [...new Set(conflictingReports.map(r => r.report_date))];
        monthConflict = {
          hasConflict: true,
          existingDate: conflictDates[0], // The existing date in this month
          reports: conflictingReports.map(r => ({
            id: r.id,
            fileName: r.file_name,
            reportType: r.report_type,
            reportDate: r.report_date,
            uploadedAt: r.created_at,
          })),
          message: `Unit Anda sudah memiliki laporan pada tanggal ${new Date(conflictDates[0]).toLocaleDateString('id-ID')} di bulan ini. Upload tanggal baru akan menghapus semua laporan di tanggal tersebut.`,
        };
      }
    }

    const response = {
      exists: !!existingReport,
      fileName: existingReport?.file_name,
      uploadedAt: existingReport?.created_at,
      monthConflict: monthConflict,
    };

    res.json(response);
  } catch (error) {
    console.error('Error checking duplicate:', error);
    res.status(500).json({ error: 'Failed to check duplicate' });
  }
});

// Get unit-wise budget summaries (Admin only)
// Uses admin's uploaded data and filters by each unit's allowed_patterns
// IMPORTANT: This must be BEFORE the /:id route to avoid conflict
app.get('/api/processed-results/unit-summaries', async (req, res) => {
  try {
    const userId = req.query.userId;
    const reportDate = req.query.reportDate; // Optional: filter by specific report date
    const reportType = req.query.reportType; // Optional: filter by report type (SP2D/Akrual)

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    // Check if user is admin
    const user = await dbGet('SELECT role FROM users WHERE id = ?', [userId]);
    if (!user || user.role !== 'admin') {
      return res.status(403).json({ error: 'Admin access required' });
    }

    // Normalize reportDate to YYYY-MM-DD format if provided
    // Frontend may send ISO timestamp like "2025-11-26T17:00:00.000Z"
    let normalizedDate = null;
    if (reportDate) {
      // Extract just the date part (YYYY-MM-DD)
      const dateMatch = reportDate.match(/^(\d{4}-\d{2}-\d{2})/);
      if (dateMatch) {
        normalizedDate = dateMatch[1];
      }
    }

    // Build query conditions
    const conditions = ["u.role = 'admin'", 'pr.report_date IS NOT NULL'];
    const params = [];

    if (normalizedDate) {
      conditions.push('pr.report_date = ?::date');
      params.push(normalizedDate);
    }

    if (reportType) {
      conditions.push('pr.report_type = ?');
      params.push(reportType);
    }

    // Get the latest admin upload (Data Instansi) matching criteria
    const adminResultQuery = `
            SELECT pr.id, pr.processed_data, pr.report_date, pr.report_type
            FROM processed_results pr
            INNER JOIN users u ON pr.user_id = u.id
            WHERE ${conditions.join(' AND ')}
            ORDER BY pr.report_date DESC, pr.created_at DESC
            LIMIT 1
        `;

    const adminResult = await dbGet(adminResultQuery, params);

    if (!adminResult) {
      // console.log('[Unit Summary] No admin result found');
      return res.json([]); // No admin data available
    }

    // console.log('[Unit Summary] Admin result found:', adminResult.id, adminResult.report_date);

    // Parse the admin's processed data
    let processedData = parseJsonbField(adminResult.processed_data, []);
    // console.log('[Unit Summary] Processed data rows:', processedData.length);

    // Determine year from report date
    const targetYear = adminResult.report_date
      ? new Date(adminResult.report_date).getFullYear()
      : new Date().getFullYear();

    // Get all units with their allowed_patterns and parent info
    const units = await dbAll(
      `
            SELECT u.id, u.name, uya.allowed_patterns, u.parent_id, p.name as parent_name
            FROM units u
            LEFT JOIN units p ON u.parent_id = p.id
            LEFT JOIN unit_yearly_access uya ON u.id = uya.unit_id AND uya.year = ?
            ORDER BY u.name ASC
        `,
      [targetYear]
    );
    // console.log('[Unit Summary] Found units:', units.length);

    // Calculate summaries for each unit
    const unitSummaries = units.map(unit => {
      // Parse allowed_patterns
      const patterns = unit.allowed_patterns
        ? unit.allowed_patterns
            .split(',')
            .map(p => p.trim())
            .filter(Boolean)
        : [];

      // console.log(`[Unit Summary] Unit: ${unit.name}, Parent: ${unit.parent_name || 'None'}, Patterns: ${patterns.length > 0 ? patterns.slice(0, 3).join(', ') + '...' : 'NONE'}`);

      if (patterns.length === 0) {
        return {
          unitId: unit.id,
          unitName: unit.name,
          parentId: unit.parent_id || null,
          parentName: unit.parent_name || null,
          resultId: adminResult.id,
          reportDate: adminResult.report_date,
          paguRevisi: 0,
          realisasi: 0,
          sisaAnggaran: 0,
          persentase: 0,
          hasData: false,
          noPatterns: true,
        };
      }

      // Filter rows that match this unit's patterns
      const unitRows = processedData.filter(row => {
        const code = String(row[0] || '');
        return patterns.some(pattern => code.startsWith(pattern));
      });

      // console.log(`[Unit Summary] Unit: ${unit.name}, Matched Rows: ${unitRows.length}`);

      // Calculate totals from filtered rows
      // Column indices based on excelProcessor.ts:
      // 2: Pagu Revisi
      // 6: Realisasi SD Periode
      const paguRevisi = unitRows.reduce((sum, row) => sum + (Number(row[2]) || 0), 0);
      const realisasi = unitRows.reduce((sum, row) => sum + (Number(row[6]) || 0), 0);
      const sisaAnggaran = paguRevisi - realisasi;

      return {
        unitId: unit.id,
        unitName: unit.name,
        parentId: unit.parent_id || null,
        parentName: unit.parent_name || null,
        resultId: adminResult.id,
        reportDate: adminResult.report_date,
        paguRevisi,
        realisasi,
        sisaAnggaran,
        persentase: paguRevisi > 0 ? (realisasi / paguRevisi) * 100 : 0,
        hasData: unitRows.length > 0,
        rowCount: unitRows.length,
      };
    });

    // Filter units with data
    const unitsWithData = unitSummaries.filter(unit => unit.hasData);

    // Build hierarchical structure
    // Step 1: Create a map of ALL units (not just with data) for parent lookup
    const allUnitsMap = new Map();
    unitSummaries.forEach(unit => {
      allUnitsMap.set(unit.unitId, { ...unit, children: [] });
    });

    // Step 2: Build tree structure - add children to parents
    unitSummaries.forEach(unit => {
      if (unit.parentId && allUnitsMap.has(unit.parentId)) {
        allUnitsMap.get(unit.parentId).children.push(allUnitsMap.get(unit.unitId));
      }
    });

    // Step 3: Find units that have data or have children with data (recursively)
    const hasDataRecursive = unit => {
      if (unit.hasData) return true;
      if (unit.children && unit.children.length > 0) {
        return unit.children.some(child => hasDataRecursive(child));
      }
      return false;
    };

    // Step 4: Collect root units (no parent or parent not in list) that have data or children with data
    const rootUnits = [];
    unitSummaries.forEach(unit => {
      const unitWithChildren = allUnitsMap.get(unit.unitId);
      // Only include as root if:
      // 1. Has no parent OR parent is not in our list
      // 2. Has data directly OR has children with data
      if (!unit.parentId || !allUnitsMap.has(unit.parentId)) {
        if (hasDataRecursive(unitWithChildren)) {
          rootUnits.push(unitWithChildren);
        }
      }
    });

    // Step 5: Filter out children without data (clean up the tree)
    const cleanChildren = unit => {
      if (unit.children && unit.children.length > 0) {
        // Keep only children that have data or have descendants with data
        unit.children = unit.children.filter(child => hasDataRecursive(child));
        // Recursively clean children
        unit.children.forEach(child => cleanChildren(child));
      }
    };

    rootUnits.forEach(unit => cleanChildren(unit));

    // Step 6: Calculate aggregated totals for parent units (sum of self + all children)
    const calculateAggregatedTotals = unit => {
      let aggPagu = unit.paguRevisi || 0;
      let aggRealisasi = unit.realisasi || 0;

      if (unit.children && unit.children.length > 0) {
        unit.children.forEach(child => {
          const childTotals = calculateAggregatedTotals(child);
          aggPagu += childTotals.paguRevisi;
          aggRealisasi += childTotals.realisasi;
        });
      }

      unit.aggPaguRevisi = aggPagu;
      unit.aggRealisasi = aggRealisasi;
      unit.aggSisaAnggaran = aggPagu - aggRealisasi;
      unit.aggPersentase = aggPagu > 0 ? (aggRealisasi / aggPagu) * 100 : 0;

      return { paguRevisi: aggPagu, realisasi: aggRealisasi };
    };

    rootUnits.forEach(unit => calculateAggregatedTotals(unit));

    // console.log(`[Unit Summary] Total units processed: ${units.length}, With data: ${unitsWithData.length}, Root units: ${rootUnits.length}`);

    res.json(rootUnits); // Return hierarchical structure
  } catch (error) {
    console.error('Error fetching unit summaries:', error);
    res.status(500).json({ error: 'Failed to fetch unit summaries' });
  }
});

//===========================================
// PUBLIC API ENDPOINTS (External Access)
//===========================================

// Middleware: Validate API Key for public endpoints
const validatePublicApiKey = (req, res, next) => {
  const apiKey = req.headers['x-api-key'];
  const validApiKey = process.env.PUBLIC_API_KEY;

  if (!validApiKey) {
    console.error('[Public API] PUBLIC_API_KEY not configured in environment');
    return res.status(500).json({
      success: false,
      error: 'API not configured',
      message: 'Public API key not configured on server',
    });
  }

  if (!apiKey) {
    return res.status(401).json({
      success: false,
      error: 'Missing API key',
      message: 'Header X-API-Key is required',
    });
  }

  if (apiKey !== validApiKey) {
    return res.status(401).json({
      success: false,
      error: 'Invalid API key',
      message: 'The provided API key is not valid',
    });
  }

  next();
};

// Get available years based on data (processed reports and activities)
app.get('/api/available-years', async (req, res) => {
  try {
    // Query unique years from processed_results
    const processedYears = await dbAll(`
            SELECT DISTINCT EXTRACT(YEAR FROM report_date) as year 
            FROM processed_results 
            WHERE report_date IS NOT NULL
        `);

    // Query unique years from activities
    const activityYears = await dbAll(`
            SELECT DISTINCT EXTRACT(YEAR FROM agenda_mulai AT TIME ZONE 'Asia/Jakarta') as year 
            FROM activities 
            WHERE agenda_mulai IS NOT NULL
        `);

    // Union and unique
    const yearSet = new Set();
    processedYears.forEach(r => {
      if (r.year) yearSet.add(parseInt(r.year));
    });
    activityYears.forEach(r => {
      if (r.year) yearSet.add(parseInt(r.year));
    });

    // Always ensure at least current year is available if DB is empty?
    // User instruction: "jika hanya ada 2025 dan 2026 aja, ya pilihan tahunnya hanya itu"
    // So we strictly follow data. But if empty?
    if (yearSet.size === 0) {
      yearSet.add(new Date().getFullYear());
    }

    // Sort descending
    const sortedYears = Array.from(yearSet).sort((a, b) => b - a);

    res.json(sortedYears);
  } catch (error) {
    console.error('Error fetching available years:', error);
    res.status(500).json({ error: 'Failed to fetch available years' });
  }
});

// Public API: Get Unit Recapitulation (Root Parents Only)
// Returns both SP2D and Akrual data for the latest available date
app.get('/api/public/unit-recap', validatePublicApiKey, async (req, res) => {
  try {
    console.log('[Public API] Unit recap request received');

    // Step 1: Get the latest report date from admin uploads
    const latestDateResult = await dbGet(`
            SELECT MAX(pr.report_date) as latest_date
            FROM processed_results pr
            INNER JOIN users u ON pr.user_id = u.id
            WHERE u.role = 'admin' AND pr.report_date IS NOT NULL
        `);

    if (!latestDateResult || !latestDateResult.latest_date) {
      return res.json({
        success: false,
        error: 'No data available',
        message: 'Belum ada data rekapitulasi yang diupload',
      });
    }

    const latestDate = latestDateResult.latest_date;
    console.log('[Public API] Latest report date:', latestDate);

    // Step 2: Get all root units (units without parent)
    const rootUnits = await dbAll(`
            SELECT id, name
            FROM units
            WHERE parent_id IS NULL
            ORDER BY name ASC
        `);

    if (rootUnits.length === 0) {
      return res.json({
        success: false,
        error: 'No units configured',
        message: 'Belum ada unit yang dikonfigurasi',
      });
    }

    console.log('[Public API] Root units found:', rootUnits.length);

    // Determine year from latest report date
    const targetYear = new Date(latestDate).getFullYear();

    // Step 3: Get all units with their hierarchy for pattern aggregation
    const allUnits = await dbAll(
      `
            SELECT u.id, u.name, uya.allowed_patterns, u.parent_id
            FROM units u
            LEFT JOIN unit_yearly_access uya ON u.id = uya.unit_id AND uya.year = ?
        `,
      [targetYear]
    );

    // Build parent-child relationships
    const unitMap = new Map();
    allUnits.forEach(u => unitMap.set(u.id, { ...u, children: [] }));
    allUnits.forEach(u => {
      if (u.parent_id && unitMap.has(u.parent_id)) {
        unitMap.get(u.parent_id).children.push(unitMap.get(u.id));
      }
    });

    // Function to collect all patterns from a unit and its descendants
    const collectAllPatterns = unitId => {
      const unit = unitMap.get(unitId);
      if (!unit) return [];

      const patterns = unit.allowed_patterns
        ? unit.allowed_patterns
            .split(',')
            .map(p => p.trim())
            .filter(Boolean)
        : [];

      // Recursively collect from children
      unit.children.forEach(child => {
        patterns.push(...collectAllPatterns(child.id));
      });

      return [...new Set(patterns)]; // Remove duplicates
    };

    // Step 4: Fetch SP2D and Akrual data for the latest date
    const fetchReportData = async reportType => {
      const result = await dbGet(
        `
                SELECT pr.processed_data
                FROM processed_results pr
                INNER JOIN users u ON pr.user_id = u.id
                WHERE u.role = 'admin' 
                  AND pr.report_date = ?::date 
                  AND pr.report_type = ?
                ORDER BY pr.created_at DESC
                LIMIT 1
            `,
        [latestDate, reportType]
      );

      return result ? parseJsonbField(result.processed_data, []) : null;
    };

    const sp2dData = await fetchReportData('SP2D');
    const akrualData = await fetchReportData('Akrual');

    console.log('[Public API] SP2D data:', sp2dData ? 'available' : 'not available');
    console.log('[Public API] Akrual data:', akrualData ? 'available' : 'not available');

    // Step 5: Calculate totals for each root unit
    const calculateUnitTotals = (processedData, unitId) => {
      if (!processedData || processedData.length === 0) {
        return { pagu: 0, realisasi: 0, sisa: 0, capaian: 0, hasData: false };
      }

      const patterns = collectAllPatterns(unitId);
      if (patterns.length === 0) {
        return { pagu: 0, realisasi: 0, sisa: 0, capaian: 0, hasData: false };
      }

      // Filter rows matching this unit's patterns
      const unitRows = processedData.filter(row => {
        const code = String(row[0] || '');
        return patterns.some(pattern => code.startsWith(pattern));
      });

      // Column indices: 2 = Pagu Revisi, 6 = Realisasi SD Periode
      const pagu = unitRows.reduce((sum, row) => sum + (Number(row[2]) || 0), 0);
      const realisasi = unitRows.reduce((sum, row) => sum + (Number(row[6]) || 0), 0);
      const sisa = pagu - realisasi;
      const capaian = pagu > 0 ? Number(((realisasi / pagu) * 100).toFixed(2)) : 0;

      return { pagu, realisasi, sisa, capaian, hasData: unitRows.length > 0 };
    };

    // Build response data - units as primary array with nested sp2d/akrual
    const unitsResult = rootUnits.map(unit => ({
      unitId: unit.id,
      unitName: unit.name,
      sp2d: calculateUnitTotals(sp2dData, unit.id),
      akrual: calculateUnitTotals(akrualData, unit.id),
    }));

    // Format date for response
    const formattedDate =
      typeof latestDate === 'string'
        ? latestDate.split('T')[0]
        : new Date(latestDate).toISOString().split('T')[0];

    const response = {
      success: true,
      reportDate: formattedDate,
      generatedAt: new Date().toISOString(),
      dataAvailability: {
        sp2d: sp2dData !== null && sp2dData.length > 0,
        akrual: akrualData !== null && akrualData.length > 0,
      },
      units: unitsResult,
    };

    console.log('[Public API] Response ready with', rootUnits.length, 'root units');
    res.json(response);
  } catch (error) {
    console.error('[Public API] Error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      message: 'Terjadi kesalahan saat memproses permintaan',
    });
  }
});

// Public API: Get Unit Recapitulation (All Levels)
// Uses a compact tabular response: field names are sent once, followed by unit value arrays.
const getAllLevelUnitRecap = async (req, res) => {
  try {
    const { reportDate, reportType } = req.query;

    if (!reportDate || !reportType) {
      return res.status(400).json({
        success: false,
        error: 'Bad Request',
        message:
          'Parameter reportDate dan reportType wajib diisi (misal: ?reportDate=2026-04-21&reportType=SP2D)',
      });
    }

    console.log(
      '[Public API] Unit recap all levels request received for date:',
      reportDate,
      'type:',
      reportType
    );

    // Step 1: Validate date and type format
    const parsedDate = new Date(reportDate);
    if (isNaN(parsedDate.getTime())) {
      return res.status(400).json({
        success: false,
        error: 'Bad Request',
        message: 'Format reportDate tidak valid (gunakan YYYY-MM-DD)',
      });
    }

    const typeLower = reportType.toLowerCase();
    const validTypes = ['sp2d', 'akrual'];
    if (!validTypes.includes(typeLower)) {
      return res.status(400).json({
        success: false,
        error: 'Bad Request',
        message: 'reportType harus berupa SP2D atau Akrual',
      });
    }

    const dbReportType = typeLower === 'sp2d' ? 'SP2D' : 'Akrual';

    // Step 2: Get all units and their hierarchy levels.
    const targetUnits = await dbAll(`
            WITH RECURSIVE UnitLevels AS (
                SELECT id, name, parent_id, sort_order, 1 as level,
                       ARRAY[id] AS path_ids,
                       ARRAY[COALESCE(sort_order, 0), id] AS sort_path
                FROM units
                WHERE parent_id IS NULL
                
                UNION ALL
                
                SELECT u.id, u.name, u.parent_id, u.sort_order, ul.level + 1,
                       ul.path_ids || u.id,
                       ul.sort_path || ARRAY[COALESCE(u.sort_order, 0), u.id]
                FROM units u
                INNER JOIN UnitLevels ul ON u.parent_id = ul.id
                WHERE NOT u.id = ANY(ul.path_ids)
            )
            SELECT id, name, parent_id, level
            FROM UnitLevels ul
            ORDER BY sort_path, name ASC
        `);

    if (targetUnits.length === 0) {
      return res.json({
        success: false,
        error: 'No units found',
        message: 'Belum ada unit yang dikonfigurasi',
      });
    }

    console.log('[Public API] Units across all levels found:', targetUnits.length);

    const targetYear = parsedDate.getFullYear();

    // Step 3: Get all units with their hierarchy for pattern aggregation
    const allUnits = await dbAll(
      `
            SELECT u.id, u.name, uya.allowed_patterns, u.parent_id
            FROM units u
            LEFT JOIN unit_yearly_access uya ON u.id = uya.unit_id AND uya.year = ?
        `,
      [targetYear]
    );

    // Build parent-child relationships
    const unitMap = new Map();
    allUnits.forEach(u => unitMap.set(u.id, { ...u, children: [] }));
    allUnits.forEach(u => {
      if (u.parent_id && unitMap.has(u.parent_id)) {
        unitMap.get(u.parent_id).children.push(unitMap.get(u.id));
      }
    });

    // Function to collect all patterns from a unit and its descendants
    const collectAllPatterns = unitId => {
      const unit = unitMap.get(unitId);
      if (!unit) return [];

      const patterns = unit.allowed_patterns
        ? unit.allowed_patterns
            .split(',')
            .map(p => p.trim())
            .filter(Boolean)
        : [];

      unit.children.forEach(child => {
        patterns.push(...collectAllPatterns(child.id));
      });

      return [...new Set(patterns)];
    };

    // Step 4: Fetch Data for the requested date and type
    const result = await dbGet(
      `
            SELECT pr.processed_data
            FROM processed_results pr
            INNER JOIN users u ON pr.user_id = u.id
            WHERE u.role = 'admin' 
              AND pr.report_date = ?::date 
              AND pr.report_type = ?
            ORDER BY pr.created_at DESC
            LIMIT 1
        `,
      [reportDate, dbReportType]
    );

    const processedData = result ? parseJsonbField(result.processed_data, []) : null;

    console.log(
      `[Public API] ${dbReportType} data for all unit levels:`,
      processedData ? 'available' : 'not available'
    );

    // Step 5: Calculate totals for each unit
    const calculateUnitTotals = (data, unitId) => {
      if (!data || data.length === 0) {
        return { pagu: 0, realisasi: 0, sisa: 0, capaian: 0, hasData: false };
      }

      const patterns = collectAllPatterns(unitId);
      if (patterns.length === 0) {
        return { pagu: 0, realisasi: 0, sisa: 0, capaian: 0, hasData: false };
      }

      const unitRows = data.filter(row => {
        const code = String(row[0] || '');
        return patterns.some(pattern => code.startsWith(pattern));
      });

      const pagu = unitRows.reduce((sum, row) => sum + (Number(row[2]) || 0), 0);
      const realisasi = unitRows.reduce((sum, row) => sum + (Number(row[6]) || 0), 0);
      const sisa = pagu - realisasi;
      const capaian = pagu > 0 ? Number(((realisasi / pagu) * 100).toFixed(2)) : 0;

      return { pagu, realisasi, sisa, capaian, hasData: unitRows.length > 0 };
    };

    // Each row follows unitFields, avoiding repeated JSON property names for every unit.
    const unitFields = [
      'id',
      'name',
      'parentId',
      'level',
      'pagu',
      'realisasi',
      'sisa',
      'capaian',
    ];
    const units = targetUnits
      .map(unit => {
        const totals = calculateUnitTotals(processedData, unit.id);
        return {
          hasData: totals.hasData,
          values: [
            unit.id,
            unit.name,
            unit.parent_id,
            Number(unit.level),
            totals.pagu,
            totals.realisasi,
            totals.sisa,
            totals.capaian,
          ],
        };
      })
      .filter(unit => unit.hasData)
      .map(unit => unit.values);

    const response = {
      success: true,
      reportDate,
      reportType: dbReportType,
      generatedAt: new Date().toISOString(),
      dataAvailable: processedData !== null && processedData.length > 0,
      unitFields,
      units,
    };

    console.log('[Public API] Response ready with', units.length, 'units containing data');
    res.json(response);
  } catch (error) {
    console.error('[Public API] Error:', error);
    res.status(500).json({
      success: false,
      error: 'Internal server error',
      message: 'Terjadi kesalahan saat memproses permintaan',
    });
  }
};

app.get('/api/public/unit-recap-all-levels', validatePublicApiKey, getAllLevelUnitRecap);
// Backward-compatible alias for existing consumers of the former level-3-only endpoint.
app.get('/api/public/unit-recap-level-3', validatePublicApiKey, getAllLevelUnitRecap);

// Get specific result by ID (with Unit Filtering)
app.get('/api/processed-results/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.query.userId;

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    // 1. Fetch Result first (to get Year for patterns)
    const result = await dbGet(
      `
            SELECT pr.*, u.role as uploader_role, u.unit_id as uploader_unit_id 
            FROM processed_results pr
            LEFT JOIN users u ON pr.user_id = u.id
            WHERE pr.id = ?
        `,
      [id]
    );

    if (!result) {
      return res.status(404).json({ error: 'Result not found' });
    }

    const requestedYear = req.query.year ? parseInt(req.query.year, 10) : null;

    // If client requests a specific year, enforce that this result belongs to that year.
    // This prevents cross-year leakage when selected year has no data.
    if (requestedYear) {
      if (!result.report_date) {
        return res.status(404).json({ error: 'Result not found for requested year' });
      }
      const resultYear = new Date(result.report_date).getFullYear();
      if (resultYear !== requestedYear) {
        return res.status(404).json({ error: 'Result not found for requested year' });
      }
    }

    // Determine Year: Prioritize requested year, fallback to report date, then current year
    let filterYear = requestedYear;

    if (!filterYear) {
      filterYear = result.report_date
        ? new Date(result.report_date).getFullYear()
        : new Date().getFullYear();
    }

    // 2. Fetch User Info (Role & Unit & Yearly Patterns)
    const user = await dbGet(
      `
            SELECT u.role, u.unit_id, uya.allowed_patterns 
            FROM users u 
            LEFT JOIN unit_yearly_access uya ON u.unit_id = uya.unit_id AND uya.year = ? 
            WHERE u.id = ?
        `,
      [filterYear, userId]
    );

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // 3. Access Control
    const isOwner = String(result.user_id) === String(userId);
    const isAdminUpload = result.uploader_role === 'admin';
    const isAdminUser = user.role === 'admin';
    const isSameUnit = user.unit_id && result.uploader_unit_id === user.unit_id;

    if (!isOwner && !isAdminUpload && !isAdminUser && !isSameUnit) {
      return res.status(403).json({ error: 'Access denied' });
    }

    let processedData = parseJsonbField(result.processed_data, []);

    let totals = parseJsonbField(result.totals, []);

    // 4. Filtering Logic
    // 4. Filtering Logic
    // If user is NOT admin AND result is an Admin Upload -> Filter by Unit Patterns
    if (!isAdminUser && isAdminUpload && user.unit_id) {
      const patterns = user.allowed_patterns
        ? user.allowed_patterns
            .split(',')
            .map(p => p.trim())
            .filter(Boolean)
        : [];

      if (patterns.length > 0) {
        // Filter rows
        processedData = processedData.filter(row => {
          const code = String(row[0] || '').trim(); // Assuming first column is code

          // 1. Matches pattern (standard access)
          const matchesPattern = patterns.some(pattern => code.startsWith(pattern));

          // 2. Is a PARENT of the pattern (e.g. code "6336" for pattern "6336.963")
          // This is needed to get the names of Hierarchical parents (Kegiatan, RO, KRO) for reports
          const isParent = patterns.some(pattern => pattern.startsWith(code));

          // 3. Is likely a Program Code (2 letters, e.g. "WA")
          // Program codes are often disjoint from numeric hierarchies, so we explicitly include them
          // as they are needed for report headers.
          const isProgram = /^[A-Z]{2}$/.test(code);

          return matchesPattern || isParent || isProgram;
        });
      } else {
        // Unit has no patterns for this year -> Hide all data
        processedData = [];
      }

      // Recalculate totals based on filtered data
      if (totals.length > 0) {
        const newTotals = new Array(totals.length).fill(0);

        if (processedData.length > 0) {
          processedData.forEach(row => {
            row.forEach((cell, idx) => {
              if (typeof cell === 'number' && idx < newTotals.length) {
                newTotals[idx] += cell;
              }
            });
          });
        }
        totals = newTotals;
      }
    }

    const data = {
      ...result,
      processed_data: processedData,
      totals: totals,
      account_name_map: parseJsonbField(result.account_name_map, {}),
      is_filtered: !isAdminUser && isAdminUpload, // Flag to indicate data was filtered
      is_admin_upload: isAdminUpload,
    };

    res.json(data);
  } catch (error) {
    console.error('Error fetching result:', error);
    res.status(500).json({ error: 'Failed to fetch result' });
  }
});

// Save new processed result
app.post('/api/processed-results', async (req, res) => {
  try {
    const {
      userId,
      file_name,
      processed_data,
      totals,
      account_name_map,
      report_type,
      report_date,
    } = req.body;

    if (!userId || !file_name || !processed_data) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // Get user info
    const user = await dbGet('SELECT unit_id, role FROM users WHERE id = ?', [userId]);
    const unitId = user ? user.unit_id : null;
    const isAdmin = user && user.role === 'admin';

    // 1. REPLACEMENT LOGIC (applies to both admin and regular users)
    // Check if there's already a report for this date + type combination
    if (report_date && report_type) {
      let existingReport;

      if (isAdmin) {
        // For admin: check for existing admin uploads with same date + type
        existingReport = await dbGet(
          `SELECT pr.id FROM processed_results pr
                     JOIN users u ON pr.user_id = u.id
                     WHERE u.role = 'admin' 
                     AND pr.report_date = ? AND pr.report_type = ?`,
          [report_date, report_type]
        );
      } else if (unitId) {
        // For regular users: check within their unit
        existingReport = await dbGet(
          `SELECT pr.id FROM processed_results pr
                     JOIN users u ON pr.user_id = u.id
                     WHERE u.unit_id = ? AND u.role != 'admin' 
                     AND pr.report_date = ? AND pr.report_type = ?`,
          [unitId, report_date, report_type]
        );
      }

      // If exists, delete it (will be replaced by new upload)
      if (existingReport) {
        await dbRun('DELETE FROM processed_results WHERE id = ?', [existingReport.id]);
      }
    }

    // 2. ONE DATE PER MONTH LIMIT (only for non-admin users with a unit)
    // Unit can only have one date per month for their reports
    // If uploading a new date in the same month, delete all reports from other dates in that month
    if (!isAdmin && unitId && report_date) {
      const reportDateObj = new Date(report_date);
      const reportYear = reportDateObj.getFullYear();
      const reportMonth = reportDateObj.getMonth() + 1; // 1-12

      // Find all reports from DIFFERENT dates in the SAME month
      const conflictingReports = await dbAll(
        `SELECT pr.id 
                 FROM processed_results pr
                 JOIN users u ON pr.user_id = u.id
                 WHERE u.unit_id = ? AND u.role != 'admin' 
                 AND EXTRACT(YEAR FROM pr.report_date) = ?
                 AND EXTRACT(MONTH FROM pr.report_date) = ?
                 AND pr.report_date != ?`,
        [unitId, reportYear, reportMonth, report_date]
      );

      // Delete all conflicting reports (from different dates in the same month)
      if (conflictingReports && conflictingReports.length > 0) {
        for (const report of conflictingReports) {
          await dbRun('DELETE FROM processed_results WHERE id = ?', [report.id]);
        }
        console.log(
          `[Upload] Deleted ${conflictingReports.length} reports from different dates in the same month for unit ${unitId}`
        );
      }
    }

    // 3. Insert the new report
    const id = randomUUID();
    await dbRun(
      `INSERT INTO processed_results (id, user_id, unit_id, file_name, processed_data, totals, account_name_map, report_type, report_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        userId,
        unitId,
        file_name,
        JSON.stringify(processed_data),
        totals ? JSON.stringify(totals) : null,
        account_name_map ? JSON.stringify(account_name_map) : null,
        report_type || null,
        report_date || null,
      ]
    );

    res.json({ id, message: 'Result saved successfully' });
  } catch (error) {
    console.error('Error saving result:', error);
    res.status(500).json({ error: 'Failed to save result' });
  }
});

// Delete processed result
app.delete('/api/processed-results/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.query.userId;

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const result = await dbRun('DELETE FROM processed_results WHERE id = ? AND user_id = ?', [
      id,
      userId,
    ]);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'Result not found or no permission' });
    }

    res.json({ message: 'Result deleted successfully' });
  } catch (error) {
    console.error('Error deleting result:', error);
    res.status(500).json({ error: 'Failed to delete result' });
  }
});

function getTerlaksanaStatus(tanggalRencana, tanggalRealisasi) {
  if (!tanggalRencana) {
    return null;
  }
  if (!tanggalRealisasi) {
    return 'tidak';
  }
  
  let hasRealizedDate = false;
  const trimmed = tanggalRealisasi.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    hasRealizedDate = true;
  } else {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        if (parsed.tanggal_mulai && parsed.tanggal_mulai.trim() !== '') {
          hasRealizedDate = true;
        }
      }
    } catch (e) {
      // Ignored
    }
  }
  
  return hasRealizedDate ? 'ya' : 'tidak';
}

const COMBINED_ACTIVITIES_SQL = `(
  SELECT 
    a.id::text AS id, 
    a.user_id, 
    COALESCE(r.nama_kegiatan, a.nama) AS nama, 
    'agenda' AS category, 
    NULL AS status, 
    a.lokasi, 
    COALESCE(r.penyelenggara, a.penyelenggara) AS penyelenggara, 
    a.keterangan,
    r.tanggal_rencana,
    TO_CHAR(a.agenda_mulai AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS tanggal_mulai,
    TO_CHAR(a.agenda_akhir AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS tanggal_akhir,
    TO_CHAR(a.agenda_mulai AT TIME ZONE 'Asia/Jakarta', 'HH24:MI:SS') AS waktu_mulai,
    TO_CHAR(a.agenda_akhir AT TIME ZONE 'Asia/Jakarta', 'HH24:MI:SS') AS waktu_akhir,
    r.tanggal_realisasi, 
    r.tujuan_kegiatan, 
    r.kl_unit_terkait, 
    NULL AS penanggung_jawab,
    r.capaian, 
    r.pending_issue,
    NULL AS rencana_tindak_lanjut,
    NULL AS tanggal_tindak_lanjut,
    r.rtl_items, 
    r.layanan, 
    r.komponen_kegiatan, 
    r.rb, 
    r.kesesuaian_pk,
    r.alokasi_anggaran, 
    r.realisasi_anggaran, 
    COALESCE(r.included_in_rkb, TRUE) AS included_in_rkb,
    COALESCE(r.included_in_lkbb, TRUE) AS included_in_lkbb,
    NULL AS terlaksana, 
    COALESCE(r.unit_id, a.unit_id) AS unit_id,
    a.created_at, 
    a.updated_at
  FROM activities a
  LEFT JOIN rkb_lkkb r ON a.id::text = r.id
)`;

const getAllChildUnitIds = async parentId => {
  const children = await dbAll('SELECT id FROM units WHERE parent_id = ?', [parentId]);
  let allIds = [parseInt(parentId)];
  for (const child of children) {
    const childIds = await getAllChildUnitIds(child.id);
    allIds = allIds.concat(childIds);
  }
  return allIds;
};

const mapRkbLkkbDocumentActivity = activity => {
  const plannedSchedule = parseStoredPlannedSchedule(activity.tanggal_rencana);
  const realizedSchedule = parseStoredRealizedSchedule(activity.tanggal_realisasi);

  return {
    ...activity,
    nama: activity.nama_kegiatan,
    category: 'rkb',
    status: null,
    lokasi: null,
    keterangan: null,
    tanggal_mulai: normalizeScheduleValue(plannedSchedule?.tanggal_mulai),
    tanggal_akhir:
      normalizeScheduleValue(plannedSchedule?.tanggal_akhir) ||
      normalizeScheduleValue(plannedSchedule?.tanggal_mulai),
    waktu_mulai: null,
    waktu_akhir: null,
    penanggung_jawab: null,
    rencana_tindak_lanjut: null,
    tanggal_tindak_lanjut: null,
    terlaksana: getTerlaksanaStatus(activity.tanggal_rencana, activity.tanggal_realisasi),
    realized_tanggal_mulai: normalizeScheduleValue(realizedSchedule?.tanggal_mulai),
    realized_tanggal_akhir:
      normalizeScheduleValue(realizedSchedule?.tanggal_akhir) ||
      normalizeScheduleValue(realizedSchedule?.tanggal_mulai),
    allocations: [],
    attachments: [],
    userName: activity.user_name || null,
    userEmail: activity.user_email || null,
    unitName: activity.unit_name || null,
    unitId: activity.unit_id || null,
    included_in_rkb: Boolean(activity.included_in_rkb),
    included_in_lkbb: Boolean(activity.included_in_lkbb),
  };
};

// Get RKB/LKKB document activities directly from rkb_lkkb.
app.get('/api/rkb-lkkb', async (req, res) => {
  try {
    const userId = req.query.userId;
    const unitFilter = req.query.unitId;
    const yearFilter = req.query.year;

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const user = await dbGet('SELECT role, unit_id FROM users WHERE id = ?', [userId]);
    const isAdmin = user && user.role === 'admin';

    let rows;
    if (isAdmin) {
      if (unitFilter) {
        const unitIds = await getAllChildUnitIds(unitFilter);
        const placeholders = unitIds.map(() => '?').join(',');
        rows = await dbAll(
          `SELECT r.*, u.name as user_name, u.email as user_email, un.name as unit_name
             FROM rkb_lkkb r
             LEFT JOIN users u ON r.user_id = u.id
             LEFT JOIN units un ON r.unit_id = un.id
             WHERE r.unit_id IN (${placeholders})
             ORDER BY r.created_at DESC`,
          unitIds
        );
      } else {
        rows = await dbAll(
          `SELECT r.*, u.name as user_name, u.email as user_email, un.name as unit_name
             FROM rkb_lkkb r
             LEFT JOIN users u ON r.user_id = u.id
             LEFT JOIN units un ON r.unit_id = un.id
             ORDER BY r.created_at DESC`
        );
      }
    } else if (user && user.unit_id) {
      rows = await dbAll(
        `SELECT r.*, u.name as user_name, u.email as user_email, un.name as unit_name
           FROM rkb_lkkb r
           LEFT JOIN users u ON r.user_id = u.id
           LEFT JOIN units un ON r.unit_id = un.id
           WHERE r.unit_id = ?
           ORDER BY r.created_at DESC`,
        [user.unit_id]
      );
    } else {
      rows = await dbAll(
        `SELECT r.*, u.name as user_name, u.email as user_email, un.name as unit_name
           FROM rkb_lkkb r
           LEFT JOIN users u ON r.user_id = u.id
           LEFT JOIN units un ON r.unit_id = un.id
           WHERE r.user_id = ?
           ORDER BY r.created_at DESC`,
        [userId]
      );
    }

    let activities = rows.map(mapRkbLkkbDocumentActivity);
    if (yearFilter) {
      const year = parseInt(yearFilter, 10);
      activities = activities.filter(activity => {
        const realizedSchedule = parseStoredRealizedSchedule(activity.tanggal_realisasi);
        const dateStr =
          normalizeScheduleValue(realizedSchedule?.tanggal_mulai) || activity.tanggal_mulai;
        if (!dateStr) return false;
        const activityYear = new Date(dateStr).getFullYear();
        return activityYear === year;
      });
    }

    res.json(activities);
  } catch (error) {
    console.error('Error fetching RKB/LKKB activities:', error);
    res.status(500).json({ error: 'Failed to fetch RKB/LKKB activities' });
  }
});

// Mark whether an activity is included in RKB/LKKB. The row is kept in rkb_lkkb
// so document details survive even when a user temporarily removes it from preview.
app.patch('/api/rkb-lkkb/:id/inclusion', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId, documentType, included } = req.body;

    if (!userId || !documentType || typeof included !== 'boolean') {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    if (!['rkb', 'lkbb'].includes(documentType)) {
      return res.status(400).json({ error: 'Invalid document type' });
    }

    const user = await dbGet('SELECT role, unit_id FROM users WHERE id = ?', [userId]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const existingDocumentActivity = await dbGet('SELECT id, user_id, unit_id FROM rkb_lkkb WHERE id = ?', [id]);
    const existingAgendaActivity = await dbGet(
      `SELECT a.id, a.user_id, a.unit_id, a.nama, a.penyelenggara,
              TO_CHAR(a.agenda_mulai AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS tanggal_mulai,
              TO_CHAR(a.agenda_akhir AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS tanggal_akhir
         FROM activities a
         WHERE a.id = ?`,
      [id]
    );
    const existingActivity = existingDocumentActivity || existingAgendaActivity;

    if (!existingActivity) {
      return res.status(404).json({ error: 'Activity not found' });
    }

    const isAdmin = user.role === 'admin';
    const isOwner = String(existingActivity.user_id) === String(userId);
    const isSameUnit = user.unit_id && Number(existingActivity.unit_id) === Number(user.unit_id);

    if (!isAdmin && !isOwner && !isSameUnit) {
      return res.status(403).json({ error: 'No permission to update this activity' });
    }

    if (!existingDocumentActivity) {
      if (!included) {
        return res.json({ message: 'Inclusion updated successfully' });
      }

      const plannedSchedule = JSON.stringify({
        tanggal_mulai: existingAgendaActivity.tanggal_mulai || '',
        tanggal_akhir: existingAgendaActivity.tanggal_akhir || existingAgendaActivity.tanggal_mulai || '',
      });

      await dbRun(
        `INSERT INTO rkb_lkkb (
          id, user_id, unit_id, nama_kegiatan, penyelenggara, tanggal_rencana
        ) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (id) DO NOTHING`,
        [
          id,
          existingAgendaActivity.user_id,
          existingAgendaActivity.unit_id || user.unit_id || null,
          existingAgendaActivity.nama,
          existingAgendaActivity.penyelenggara || null,
          plannedSchedule,
        ]
      );
    }

    const columnName = documentType === 'rkb' ? 'included_in_rkb' : 'included_in_lkbb';

    await dbRun(
      `UPDATE rkb_lkkb
       SET ${columnName} = ?,
           updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [included, id]
    );

    res.json({ message: 'Inclusion updated successfully' });
  } catch (error) {
    console.error('Error updating RKB/LKKB inclusion:', error);
    res.status(500).json({ error: 'Failed to update RKB/LKKB inclusion' });
  }
});

// Get all activities for a user (or all activities for admin)
app.get('/api/activities', async (req, res) => {
  try {
    const userId = req.query.userId;
    const unitFilter = req.query.unitId; // Optional: filter by unit (for admin)
    const yearFilter = req.query.year; // Optional: filter by year

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    // Check if user is admin
    const user = await dbGet('SELECT role FROM users WHERE id = ?', [userId]);
    const isAdmin = user && user.role === 'admin';

    let activities;

    if (isAdmin) {
      // Admin can see all activities, optionally filtered by unit
      if (unitFilter) {
        // Get activities from users in the specified unit (including child units)
        // First, get all unit IDs (parent + children recursively)
        const getAllChildUnits = async parentId => {
          const children = await dbAll('SELECT id FROM units WHERE parent_id = ?', [parentId]);
          let allIds = [parseInt(parentId)];
          for (const child of children) {
            const childIds = await getAllChildUnits(child.id);
            allIds = allIds.concat(childIds);
          }
          return allIds;
        };

        const unitIds = await getAllChildUnits(unitFilter);
        const placeholders = unitIds.map(() => '?').join(',');

        activities = await dbAll(
          `SELECT a.*, u.name as user_name, u.email as user_email,
                  COALESCE(tun.name, un.name) as unit_name, COALESCE(a.unit_id, un.id) as unit_id
                     FROM ${COMBINED_ACTIVITIES_SQL} a
                     LEFT JOIN users u ON a.user_id = u.id
                     LEFT JOIN units un ON u.unit_id = un.id
                     LEFT JOIN units tun ON a.unit_id = tun.id
                     WHERE COALESCE(a.unit_id, un.id) IN (${placeholders})
                     ORDER BY a.created_at DESC`,
          unitIds
        );
      } else {
        // No filter - get all activities
        activities = await dbAll(
          `SELECT a.*, u.name as user_name, u.email as user_email,
                  COALESCE(tun.name, un.name) as unit_name, COALESCE(a.unit_id, un.id) as unit_id
                     FROM ${COMBINED_ACTIVITIES_SQL} a
                     LEFT JOIN users u ON a.user_id = u.id
                     LEFT JOIN units un ON u.unit_id = un.id
                     LEFT JOIN units tun ON a.unit_id = tun.id
                     ORDER BY a.created_at DESC`
        );
      }
    } else {
      // Regular users can see all activities from their unit
      const userInfo = await dbGet('SELECT unit_id FROM users WHERE id = ?', [userId]);

      if (userInfo && userInfo.unit_id) {
        // Get all activities from users in the same unit
        activities = await dbAll(
          `SELECT a.*, u.name as user_name, u.email as user_email,
                  COALESCE(tun.name, un.name) as unit_name, COALESCE(a.unit_id, un.id) as unit_id
                     FROM ${COMBINED_ACTIVITIES_SQL} a
                     LEFT JOIN users u ON a.user_id = u.id
                     LEFT JOIN units un ON u.unit_id = un.id
                     LEFT JOIN units tun ON a.unit_id = tun.id
                     WHERE COALESCE(a.unit_id, un.id) = ?
                     ORDER BY a.created_at DESC`,
          [userInfo.unit_id]
        );
      } else {
        // User has no unit - only see their own activities
        activities = await dbAll(
          `SELECT * FROM ${COMBINED_ACTIVITIES_SQL} WHERE user_id = ? ORDER BY created_at ASC`,
          [userId]
        );
      }
    }

    // Get allocations and attachments for each activity
    const activitiesWithAllocations = await Promise.all(
      activities.map(async activity => {
        const allocations = await dbAll('SELECT * FROM allocations WHERE activity_id = ?', [
          activity.id,
        ]);

        // Fetch attachments for this activity
        const attachments = await dbAll(
          `SELECT attachment_id as "attachmentId", activity_id as "activityId", 
                            file_name as "fileName", stored_file_name as "storedFileName", 
                            file_path as "filePath", uploaded_at as "uploadedAt" 
                     FROM activity_attachments WHERE activity_id = ?`,
          [activity.id]
        );

        return {
          ...activity,
          terlaksana: getTerlaksanaStatus(activity.tanggal_rencana, activity.tanggal_realisasi),
          allocations: allocations.map(a => ({
            kode: a.kode,
            uraian: a.uraian || '',
            jumlah: a.jumlah,
          })),
          attachments: attachments || [],
          // Include user/unit info for admin view
          userName: activity.user_name || null,
          userEmail: activity.user_email || null,
          unitName: activity.unit_name || null,
          unitId: activity.unit_id || null,
        };
      })
    );

    // Apply year filter if specified
    let filteredActivities = activitiesWithAllocations;
    if (yearFilter) {
      const year = parseInt(yearFilter, 10);
      filteredActivities = activitiesWithAllocations.filter(activity => {
        const status = (activity.status || '').toLowerCase();
        const isRealized = ['outstanding', 'terbayar'].includes(status);
        const realizedSchedule = parseStoredRealizedSchedule(activity.tanggal_realisasi);

        // Determine effective date string based on status (matching frontend logic)
        const dateStr = isRealized
          ? normalizeScheduleValue(realizedSchedule?.tanggal_mulai) || activity.tanggal_mulai
          : activity.tanggal_mulai;

        // If it effectively has no date, treat it as matching nothing specific?
        // Actually, if dateStr is null, we should include it if we want to show 'no date' items.
        // But the filter is asking for a SPECIFIC year. So we should NOT include 'no date' items here.
        if (!dateStr) return false;

        // Check if the activity's effective year matches
        const activityYear = new Date(dateStr).getFullYear();
        return activityYear === year;
      });
    }

    res.json(filteredActivities);
  } catch (error) {
    console.error('Error fetching activities:', error);
    res.status(500).json({ error: 'Failed to fetch activities' });
  }
});

// Get single activity by ID
app.get('/api/activities/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.query.userId;

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    // Check if user is admin
    const user = await dbGet('SELECT role, unit_id FROM users WHERE id = ?', [userId]);
    const isAdmin = user && user.role === 'admin';

    // Get the activity with owner info
    const activity = await dbGet(
      `SELECT a.*, u.name as user_name, u.email as user_email,
              COALESCE(tun.name, un.name) as unit_name, COALESCE(a.unit_id, un.id) as unit_id
             FROM ${COMBINED_ACTIVITIES_SQL} a
             LEFT JOIN users u ON a.user_id = u.id
             LEFT JOIN units un ON u.unit_id = un.id
             LEFT JOIN units tun ON a.unit_id = tun.id
             WHERE a.id = ?`,
      [id]
    );

    if (!activity) {
      return res.status(404).json({ error: 'Activity not found' });
    }

    // Check access permissions
    const isOwner = activity.user_id === userId;
    const isSameUnit = user && user.unit_id && activity.unit_id === user.unit_id;

    if (!isAdmin && !isOwner && !isSameUnit) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Get allocations
    const allocations = await dbAll('SELECT * FROM allocations WHERE activity_id = ?', [id]);

    // Get attachments
    const attachments = await dbAll(
      `SELECT attachment_id as "attachmentId", activity_id as "activityId", 
                    file_name as "fileName", stored_file_name as "storedFileName", 
                    file_path as "filePath", uploaded_at as "uploadedAt" 
             FROM activity_attachments WHERE activity_id = ?`,
      [id]
    );

    res.json({
      id: activity.id,
      nama: activity.nama,
      status: activity.status || 'draft',
      lokasi: activity.lokasi || null,
      penyelenggara: activity.penyelenggara || null,
      keterangan: activity.keterangan || null,
      tanggal_rencana: activity.tanggal_rencana || null,
      tanggal_mulai: activity.tanggal_mulai || null,
      tanggal_akhir: activity.tanggal_akhir || null,
      waktu_mulai: activity.waktu_mulai || null,
      waktu_akhir: activity.waktu_akhir || null,
      tanggal_realisasi: activity.tanggal_realisasi || null,
      tujuan_kegiatan: activity.tujuan_kegiatan || null,
      kl_unit_terkait: activity.kl_unit_terkait || null,
      penanggung_jawab: activity.penanggung_jawab || null,
      capaian: activity.capaian || null,
      pending_issue: activity.pending_issue || null,
      rencana_tindak_lanjut: activity.rencana_tindak_lanjut || null,
      tanggal_tindak_lanjut: activity.tanggal_tindak_lanjut || null,
      rtl_items: activity.rtl_items || null,
      layanan: activity.layanan || null,
      komponen_kegiatan: activity.komponen_kegiatan || null,
      rb: activity.rb || null,
      kesesuaian_pk: activity.kesesuaian_pk || null,
      alokasi_anggaran:
        activity.alokasi_anggaran == null ? null : Number(activity.alokasi_anggaran),
      included_in_rkb: Boolean(activity.included_in_rkb),
      included_in_lkbb: Boolean(activity.included_in_lkbb),
      terlaksana: getTerlaksanaStatus(activity.tanggal_rencana, activity.tanggal_realisasi),
      allocations: allocations.map(a => ({
        kode: a.kode,
        uraian: a.uraian || '',
        jumlah: a.jumlah,
      })),
      attachments: attachments || [],
      userName: activity.user_name || null,
      userEmail: activity.user_email || null,
      unitName: activity.unit_name || null,
      unitId: activity.unit_id || null,
    });
  } catch (error) {
    console.error('Error fetching activity:', error);
    res.status(500).json({ error: 'Failed to fetch activity' });
  }
});

// Add new activity
app.post('/api/activities', async (req, res) => {
  try {
    const { userId, activity, targetUnitId, unitId } = req.body;

    if (!userId || !activity) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // Get user info to determine their default unit and role
    const user = await dbGet('SELECT role, unit_id FROM users WHERE id = ?', [userId]);
    const userUnitId = user ? user.unit_id : null;
    const isAdmin = user && user.role === 'admin';

    // Lock unit_id on creation (Option 1)
    let effectiveUnitId = userUnitId;
    const inputUnitId = unitId !== undefined ? unitId : targetUnitId;

    if (isAdmin && inputUnitId !== undefined) {
      effectiveUnitId = inputUnitId ? parseInt(inputUnitId, 10) : null;
    }

    const id = randomUUID();

    await dbRun(
      `INSERT INTO activities (
                id, user_id, unit_id, nama, lokasi, penyelenggara, keterangan,
                agenda_mulai, agenda_akhir
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        userId,
        effectiveUnitId,
        activity.nama,
        activity.lokasi || null,
        activity.penyelenggara || null,
        activity.keterangan || null,
        parseTimestamp(activity.tanggal_mulai, activity.waktu_mulai),
        parseTimestamp(activity.tanggal_akhir || activity.tanggal_mulai, activity.waktu_akhir),
      ]
    );

    // Insert allocations if any
    if (activity.allocations && activity.allocations.length > 0) {
      for (const alloc of activity.allocations) {
        await dbRun(
          'INSERT INTO allocations (activity_id, kode, uraian, jumlah) VALUES (?, ?, ?, ?)',
          [id, alloc.kode, alloc.uraian || '', alloc.jumlah]
        );
      }
    }

    res.json({ id, message: 'Activity created successfully' });
  } catch (error) {
    console.error('Error creating activity:', error);
    res.status(500).json({ error: 'Failed to create activity' });
  }
});

// Update activity
app.put('/api/activities/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { userId, activity, isOverride } = req.body;

    if (!userId || !activity) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    // Get user info and activity info to check permissions
    const user = await dbGet('SELECT role, unit_id FROM users WHERE id = ?', [userId]);
    const existingActivity = await dbGet(
      `SELECT a.id, u.unit_id as owner_unit_id 
             FROM activities a 
             LEFT JOIN users u ON a.user_id = u.id 
             WHERE a.id = ?`,
      [id]
    );

    if (!existingActivity) {
      return res.status(404).json({ error: 'Activity not found' });
    }

    // Check permissions: owner, same unit, or admin
    const isAdmin = user && user.role === 'admin';
    const isOwner =
      existingActivity.id &&
      (await dbGet(
        'SELECT 1 FROM activities WHERE id = ? AND user_id = ?',
        [id, userId]
      ));
    const isSameUnit = user && user.unit_id && existingActivity.owner_unit_id === user.unit_id;

    if (!isAdmin && !isOwner && !isSameUnit) {
      return res.status(403).json({ error: 'No permission to update this activity' });
    }

    // Allow admin to update unit_id
    const unitIdInput = req.body.unitId !== undefined ? req.body.unitId : req.body.targetUnitId;
    let effectiveUnitId = undefined; // undefined = don't change
    if (isAdmin && unitIdInput !== undefined) {
      effectiveUnitId = unitIdInput ? parseInt(unitIdInput, 10) : null;
    }

    // Update activity (without user_id constraint since we already verified permissions)
    const unitClause = effectiveUnitId !== undefined ? ', unit_id = ?' : '';

    if (isOverride) {
      const baseParams = [
        id,
        userId,
        effectiveUnitId !== undefined ? effectiveUnitId : (activity.unitId || existingActivity.owner_unit_id || null),
        activity.nama,
        activity.penyelenggara || null,
        buildStoredPlannedSchedule(activity),
        buildStoredRealizedSchedule(activity),
        activity.tujuan_kegiatan || null,
        activity.kl_unit_terkait || null,
        activity.capaian || null,
        activity.pending_issue || null,
        Array.isArray(activity.rtl_items) ? JSON.stringify(activity.rtl_items) : null,
        activity.layanan || null,
        activity.komponen_kegiatan || null,
        activity.rb || null,
        activity.kesesuaian_pk || null,
        activity.alokasi_anggaran == null ? null : Number(activity.alokasi_anggaran),
        activity.realisasi_anggaran == null ? null : Number(activity.realisasi_anggaran),
      ];

      await dbRun(
        `INSERT INTO rkb_lkkb (
          id, user_id, unit_id, nama_kegiatan, penyelenggara,
          tanggal_rencana, tanggal_realisasi, tujuan_kegiatan, kl_unit_terkait,
          capaian, pending_issue, rtl_items,
          layanan, komponen_kegiatan, rb, kesesuaian_pk, alokasi_anggaran, realisasi_anggaran
        ) VALUES (
          ?, ?, ?, ?, ?,
          ?, ?, ?, ?,
          ?, ?, ?,
          ?, ?, ?, ?, ?, ?
        )
        ON CONFLICT (id) DO UPDATE SET
          user_id = EXCLUDED.user_id,
          unit_id = EXCLUDED.unit_id,
          nama_kegiatan = EXCLUDED.nama_kegiatan,
          penyelenggara = EXCLUDED.penyelenggara,
          tanggal_rencana = EXCLUDED.tanggal_rencana,
          tanggal_realisasi = EXCLUDED.tanggal_realisasi,
          tujuan_kegiatan = EXCLUDED.tujuan_kegiatan,
          kl_unit_terkait = EXCLUDED.kl_unit_terkait,
          capaian = EXCLUDED.capaian,
          pending_issue = EXCLUDED.pending_issue,
          rtl_items = EXCLUDED.rtl_items,
          layanan = EXCLUDED.layanan,
          komponen_kegiatan = EXCLUDED.komponen_kegiatan,
          rb = EXCLUDED.rb,
          kesesuaian_pk = EXCLUDED.kesesuaian_pk,
          alokasi_anggaran = EXCLUDED.alokasi_anggaran,
          realisasi_anggaran = EXCLUDED.realisasi_anggaran,
          updated_at = CURRENT_TIMESTAMP`,
        baseParams
      );
    } else {
      const baseParams = [
        activity.nama,
        activity.lokasi || null,
        activity.penyelenggara || null,
        activity.keterangan || null,
        parseTimestamp(activity.tanggal_mulai, activity.waktu_mulai),
        parseTimestamp(activity.tanggal_akhir || activity.tanggal_mulai, activity.waktu_akhir),
      ];
      if (effectiveUnitId !== undefined) baseParams.push(effectiveUnitId);
      baseParams.push(id);

      await dbRun(
        `UPDATE activities SET
                  nama = ?, lokasi = ?, penyelenggara = ?, keterangan = ?,
                  agenda_mulai = ?, agenda_akhir = ?${unitClause}
               WHERE id = ?`,
        baseParams
      );
    }

    // Delete old allocations
    await dbRun('DELETE FROM allocations WHERE activity_id = ?', [id]);

    // Insert new allocations
    if (activity.allocations && activity.allocations.length > 0) {
      for (const alloc of activity.allocations) {
        await dbRun(
          'INSERT INTO allocations (activity_id, kode, uraian, jumlah) VALUES (?, ?, ?, ?)',
          [id, alloc.kode, alloc.uraian || '', alloc.jumlah]
        );
      }
    }

    res.json({ message: 'Activity updated successfully' });
  } catch (error) {
    console.error('Error updating activity:', error);
    res.status(500).json({ error: 'Failed to update activity' });
  }
});

// Delete activity
app.delete('/api/activities/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const userId = req.query.userId;

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    // Get user info and activity info to check permissions
    const user = await dbGet('SELECT role, unit_id FROM users WHERE id = ?', [userId]);
    let existingActivity = await dbGet(
      `SELECT a.id, u.unit_id as owner_unit_id, 'agenda' as table_type 
             FROM activities a 
             LEFT JOIN users u ON a.user_id = u.id 
             WHERE a.id = ?`,
      [id]
    );

    if (!existingActivity) {
      existingActivity = await dbGet(
        `SELECT a.id, u.unit_id as owner_unit_id, 'document' as table_type 
               FROM rkb_lkkb a 
               LEFT JOIN users u ON a.user_id = u.id 
               WHERE a.id = ?`,
        [id]
      );
    }

    if (!existingActivity) {
      return res.status(404).json({ error: 'Activity not found' });
    }

    // Check permissions: owner, same unit, or admin
    const isAdmin = user && user.role === 'admin';
    const isOwner = await dbGet(
      existingActivity.table_type === 'agenda'
        ? 'SELECT 1 FROM activities WHERE id = ? AND user_id = ?'
        : 'SELECT 1 FROM rkb_lkkb WHERE id = ? AND user_id = ?',
      [id, userId]
    );
    const isSameUnit = user && user.unit_id && existingActivity.owner_unit_id === user.unit_id;

    if (!isAdmin && !isOwner && !isSameUnit) {
      return res.status(403).json({ error: 'No permission to delete this activity' });
    }

    // An activity can exist in both tables. Always remove both records so a
    // deleted agenda activity cannot remain visible in RKB/LKKB previews.
    await dbRun('DELETE FROM rkb_lkkb WHERE id = ?', [id]);
    await dbRun('DELETE FROM activity_attachments WHERE activity_id = ?', [id]);
    await dbRun('DELETE FROM allocations WHERE activity_id = ?', [id]);
    await dbRun('DELETE FROM activities WHERE id = ?', [id]);

    res.json({ message: 'Activity deleted successfully' });
  } catch (error) {
    console.error('Error deleting activity:', error);
    res.status(500).json({ error: 'Failed to delete activity' });
  }
});

// Check user mapping status for a specific year
app.get('/api/user/mapping-status', async (req, res) => {
  try {
    const { userId, year } = req.query;

    if (!userId || !year) {
      return res.status(400).json({ error: 'userId and year are required' });
    }

    const user = await dbGet('SELECT unit_id, role, name FROM users WHERE id = ?', [userId]);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    // Admins always have access
    if (user.role === 'admin') {
      return res.json({ hasMapping: true, isAdmin: true });
    }

    if (!user.unit_id) {
      return res.json({ hasMapping: false, reason: 'no-unit' });
    }

    const mapping = await dbGet(
      'SELECT allowed_patterns FROM unit_yearly_access WHERE unit_id = ? AND year = ?',
      [user.unit_id, year]
    );

    const allowedPatterns = mapping?.allowed_patterns
      ? mapping.allowed_patterns
          .split(',')
          .map(p => p.trim())
          .filter(Boolean)
      : [];

    res.json({
      hasMapping: allowedPatterns.length > 0,
      unitId: user.unit_id,
    });
  } catch (error) {
    console.error('Error checking mapping status:', error);
    res.status(500).json({ error: 'Failed to check mapping status' });
  }
});

//===========================================
// USER SETTINGS ENDPOINTS
//===========================================

// Get setting by key
app.get('/api/settings/:key', async (req, res) => {
  try {
    const { key } = req.params;
    const userId = req.query.userId;
    const scope = req.query.scope === 'unit' ? 'unit' : 'user';
    const unitId = req.query.unitId;

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const setting = await getSettingValueByScope({ key, userId, scope, unitId });

    if (!setting) {
      if (key === 'hierarchyMaxDepth') {
        return res.json({ value: '3' });
      }
      return res.json({ value: null });
    }

    res.json({ value: setting.value });
  } catch (error) {
    console.error('Error fetching setting:', error.message || error);
    res
      .status(error.statusCode || 500)
      .json({ error: 'Failed to fetch setting: ' + (error.message || String(error)) });
  }
});

// Save/update setting
app.post('/api/settings', async (req, res) => {
  try {
    const { userId, key, value, unitId } = req.body;
    const scope = req.body.scope === 'unit' ? 'unit' : 'user';

    if (!userId || !key || value === undefined) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    await saveSettingValueByScope({ userId, key, value, scope, unitId });

    res.json({ message: 'Setting saved successfully' });
  } catch (error) {
    console.error('Error saving setting:', error.message || error);
    res.status(error.statusCode || 500).json({ error: 'Failed to save setting' });
  }
});

// Get setting across all units (Admin only)
app.get('/api/settings-all-units/:key', async (req, res) => {
  try {
    const { key } = req.params;
    const userId = req.query.userId;

    if (!userId) {
      return res.status(400).json({ error: 'userId is required' });
    }

    const user = await dbGet('SELECT role FROM users WHERE id = ?', [userId]);
    if (!user || user.role !== 'admin') {
      return res.status(403).json({ error: 'Access denied. Admin only.' });
    }

    const settings = await dbAll('SELECT unit_id, value FROM unit_settings WHERE key = ?', [key]);
    res.json(settings || []);
  } catch (error) {
    console.error('Error fetching all unit settings:', error.message || error);
    res.status(500).json({ error: 'Failed to fetch all unit settings' });
  }
});

//===========================================
// AI ENDPOINTS
//===========================================

import {
  fetchAiResponse,
  getLastSuccessfulModel,
  getLastSuccessfulProvider,
  testProvider,
  loadProviders,
} from './ai-service.js';

// Get active resolved providers for a user
app.get('/api/ai/active-providers', async (req, res) => {
  try {
    const { userId } = req.query;
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    const providers = await loadProviders(userId);
    const safeProviders = providers.map(p => ({
      id: p.id,
      name: p.name,
      model: p.model,
      provider_type: p.provider_type
    }));
    res.json(safeProviders);
  } catch (error) {
    console.error('Error fetching active AI providers:', error);
    res.status(500).json({ error: 'Failed to fetch active AI providers' });
  }
});


// List providers by scope
app.get('/api/ai/providers', async (req, res) => {
  try {
    const { scope, userId } = req.query;
    if (!userId) return res.status(400).json({ error: 'userId is required' });

    const user = await dbGet('SELECT role FROM users WHERE id = ?', [userId]);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const isAdmin = user.role === 'admin';
    const requestedScope = scope || userId;

    // Non-admin can only view their own or global
    if (!isAdmin && requestedScope !== userId && requestedScope !== 'global') {
      return res.status(403).json({ error: 'Access denied' });
    }

    const effectiveScope = scope || userId; // Define effectiveScope here for consistency
    const providers_res = await db.query(
      `SELECT p.id, p.scope, p.name, p.provider_type, p.api_key, p.model, p.base_url, p.timeout_ms, p.priority, p.is_enabled, p.rpm, p.rpd, p.created_at, p.updated_at,
                (SELECT COUNT(*)::int FROM ai_request_logs WHERE provider_id = p.id AND request_time >= NOW() - INTERVAL '1 minute') AS current_rpm,
                (SELECT COUNT(*)::int FROM ai_request_logs WHERE provider_id = p.id AND request_time >= CURRENT_DATE) AS current_rpd,
                (SELECT ROUND(AVG(response_time_ms))::int FROM ai_request_logs WHERE provider_id = p.id AND response_time_ms IS NOT NULL) AS avg_response_time_ms
             FROM ai_providers p WHERE p.scope = $1 ORDER BY p.priority ASC`,
      [effectiveScope]
    );
    const providers = providers_res.rows || [];

    // Mask API keys — only show last 4 chars
    const masked = providers.map(p => {
      const key = p.api_key || '';
      return {
        ...p,
        api_key: undefined,
        api_key_preview: key.length > 4 ? '••••' + key.slice(-4) : '••••',
      };
    });

    res.json(masked);
  } catch (error) {
    console.error('Error fetching AI providers:', error);
    res.status(500).json({ error: 'Failed to fetch AI providers' });
  }
});

// Get provider with API key preview
app.get('/api/ai/providers/:id', async (req, res) => {
  try {
    const { userId } = req.query;
    if (!userId) return res.status(400).json({ error: 'userId is required' });

    const provider_res = await db.query(
      `SELECT p.id, p.scope, p.name, p.provider_type, p.api_key, p.model, p.base_url, p.timeout_ms, p.priority, p.is_enabled, p.rpm, p.rpd,
                (SELECT COUNT(*)::int FROM ai_request_logs WHERE provider_id = p.id AND request_time >= NOW() - INTERVAL '1 minute') AS current_rpm,
                (SELECT COUNT(*)::int FROM ai_request_logs WHERE provider_id = p.id AND request_time >= CURRENT_DATE) AS current_rpd
             FROM ai_providers p WHERE p.id = $1`,
      [req.params.id]
    );
    const provider = provider_res.rows[0];
    if (!provider) return res.status(404).json({ error: 'Provider not found' });

    const user = await dbGet('SELECT role FROM users WHERE id = ?', [userId]);
    const isAdmin = user && user.role === 'admin';

    // Check access: admin can access all, user can access own scope only
    if (!isAdmin && String(provider.scope) !== String(userId)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Mask API key — only show last 4 chars
    const key = provider.api_key || '';
    provider.api_key_preview = key.length > 4 ? '••••' + key.slice(-4) : '••••';
    delete provider.api_key;

    res.json(provider);
  } catch (error) {
    console.error('Error fetching AI provider:', error);
    res.status(500).json({ error: 'Failed to fetch AI provider' });
  }
});

// Add provider
app.post('/api/ai/providers', async (req, res) => {
  try {
    const { userId, scope, name, provider_type, api_key, model, base_url, timeout_ms, rpm, rpd } =
      req.body;
    if (!userId) return res.status(400).json({ error: 'userId is required' });
    if (
      !name ||
      !provider_type ||
      !model ||
      (isApiKeyRequired(provider_type, base_url) && !api_key)
    ) {
      return res
        .status(400)
        .json({ error: 'name, provider_type, model, and api_key (when required) are required' });
    }
    if (!['gemini', 'openrouter', 'groq', 'ollama'].includes(provider_type)) {
      return res
        .status(400)
        .json({ error: 'provider_type must be gemini, openrouter, groq, or ollama' });
    }

    const user = await dbGet('SELECT role FROM users WHERE id = ?', [userId]);
    if (!user) return res.status(404).json({ error: 'User not found' });
    const isAdmin = user.role === 'admin';

    const effectiveScope = scope || userId;

    // Only admin can set admin/global scope
    if (!isAdmin && (effectiveScope === 'admin' || effectiveScope === 'global')) {
      return res.status(403).json({ error: 'Only admin can set admin or global scope' });
    }
    // Non-admin can only create for their own scope
    if (!isAdmin && effectiveScope !== userId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Get next priority number
    const maxPriority = await dbGet(
      'SELECT COALESCE(MAX(priority), -1) as max_pri FROM ai_providers WHERE scope = ?',
      [effectiveScope]
    );
    const nextPriority = (maxPriority?.max_pri ?? -1) + 1;

    const result = await db.query(
      `INSERT INTO ai_providers (scope, name, provider_type, api_key, model, base_url, timeout_ms, priority, rpm, rpd)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
      [
        effectiveScope,
        name,
        provider_type,
        api_key || '',
        model,
        base_url || null,
        timeout_ms || 60000,
        nextPriority,
        rpm || null,
        rpd || null,
      ]
    );

    res.json({ id: result.rows[0].id, message: 'Provider added successfully' });
  } catch (error) {
    console.error('Error adding AI provider:', error);
    res.status(500).json({ error: 'Failed to add AI provider' });
  }
});

app.post('/api/ai/providers/clone', async (req, res) => {
  try {
    const { userId, sourceProviderId, targetScope } = req.body;
    if (!userId || !sourceProviderId || !targetScope) {
      return res
        .status(400)
        .json({ error: 'userId, sourceProviderId, and targetScope are required' });
    }

    const user = await dbGet('SELECT role FROM users WHERE id = ?', [userId]);
    if (!user) return res.status(404).json({ error: 'User not found' });
    if (user.role !== 'admin') {
      return res.status(403).json({ error: 'Only admin can clone provider configurations' });
    }

    if (!['admin', 'global'].includes(targetScope)) {
      return res.status(400).json({ error: 'targetScope must be admin or global' });
    }

    const source = await dbGet('SELECT * FROM ai_providers WHERE id = ?', [sourceProviderId]);
    if (!source) return res.status(404).json({ error: 'Source provider not found' });

    if (!['admin', 'global'].includes(source.scope)) {
      return res
        .status(400)
        .json({ error: 'Source provider must come from admin or global scope' });
    }

    const maxPriority = await dbGet(
      'SELECT COALESCE(MAX(priority), -1) as max_pri FROM ai_providers WHERE scope = ?',
      [targetScope]
    );
    const nextPriority = (maxPriority?.max_pri ?? -1) + 1;

    const result = await db.query(
      `INSERT INTO ai_providers (scope, name, provider_type, api_key, model, base_url, timeout_ms, priority, is_enabled, rpm, rpd)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true, $9, $10) RETURNING id`,
      [
        targetScope,
        source.name,
        source.provider_type,
        source.api_key,
        source.model,
        source.base_url || null,
        source.timeout_ms || 60000,
        nextPriority,
        source.rpm || null,
        source.rpd || null,
      ]
    );

    res.json({ id: result.rows[0].id, message: 'Provider cloned successfully' });
  } catch (error) {
    console.error('Error cloning AI provider:', error);
    res.status(500).json({ error: 'Failed to clone AI provider' });
  }
});

// Update provider
app.put('/api/ai/providers/:id', async (req, res) => {
  try {
    const {
      userId,
      name,
      provider_type,
      api_key,
      model,
      base_url,
      timeout_ms,
      is_enabled,
      rpm,
      rpd,
    } = req.body;
    if (!userId) return res.status(400).json({ error: 'userId is required' });

    const provider = await dbGet('SELECT scope FROM ai_providers WHERE id = ?', [req.params.id]);
    if (!provider) return res.status(404).json({ error: 'Provider not found' });

    const user = await dbGet('SELECT role FROM users WHERE id = ?', [userId]);
    const isAdmin = user && user.role === 'admin';

    if (!isAdmin && String(provider.scope) !== String(userId)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Build dynamic update
    const updates = [];
    const params = [];
    let paramIdx = 1;

    if (name !== undefined) {
      updates.push(`name = $${paramIdx++}`);
      params.push(name);
    }
    if (provider_type !== undefined) {
      updates.push(`provider_type = $${paramIdx++}`);
      params.push(provider_type);
    }
    if (api_key !== undefined && api_key.trim()) {
      updates.push(`api_key = $${paramIdx++}`);
      params.push(api_key);
    }
    if (model !== undefined) {
      updates.push(`model = $${paramIdx++}`);
      params.push(model);
    }
    if (base_url !== undefined) {
      updates.push(`base_url = $${paramIdx++}`);
      params.push(base_url || null);
    }
    if (timeout_ms !== undefined) {
      updates.push(`timeout_ms = $${paramIdx++}`);
      params.push(timeout_ms);
    }
    if (is_enabled !== undefined) {
      updates.push(`is_enabled = $${paramIdx++}`);
      params.push(is_enabled);
    }
    if (rpm !== undefined) {
      updates.push(`rpm = $${paramIdx++}`);
      params.push(rpm || null);
    }
    if (rpd !== undefined) {
      updates.push(`rpd = $${paramIdx++}`);
      params.push(rpd || null);
    }
    updates.push(`updated_at = CURRENT_TIMESTAMP`);

    params.push(req.params.id);

    await db.query(`UPDATE ai_providers SET ${updates.join(', ')} WHERE id = $${paramIdx}`, params);

    res.json({ message: 'Provider updated successfully' });
  } catch (error) {
    console.error('Error updating AI provider:', error);
    res.status(500).json({ error: 'Failed to update AI provider' });
  }
});

// Delete provider
app.delete('/api/ai/providers/:id', async (req, res) => {
  try {
    const { userId } = req.query;
    if (!userId) return res.status(400).json({ error: 'userId is required' });

    const provider = await dbGet('SELECT scope FROM ai_providers WHERE id = ?', [req.params.id]);
    if (!provider) return res.status(404).json({ error: 'Provider not found' });

    const user = await dbGet('SELECT role FROM users WHERE id = ?', [userId]);
    const isAdmin = user && user.role === 'admin';

    if (!isAdmin && String(provider.scope) !== String(userId)) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await db.query('DELETE FROM ai_providers WHERE id = $1', [req.params.id]);
    res.json({ message: 'Provider deleted successfully' });
  } catch (error) {
    console.error('Error deleting AI provider:', error);
    res.status(500).json({ error: 'Failed to delete AI provider' });
  }
});

// Reorder providers
app.post('/api/ai/providers/reorder', async (req, res) => {
  try {
    const { userId, scope, orderedIds } = req.body;
    if (!userId || !orderedIds || !Array.isArray(orderedIds)) {
      return res.status(400).json({ error: 'userId and orderedIds are required' });
    }

    const user = await dbGet('SELECT role FROM users WHERE id = ?', [userId]);
    const isAdmin = user && user.role === 'admin';
    const effectiveScope = scope || userId;

    if (!isAdmin && effectiveScope !== userId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    for (let i = 0; i < orderedIds.length; i++) {
      await db.query(
        'UPDATE ai_providers SET priority = $1, updated_at = CURRENT_TIMESTAMP WHERE id = $2 AND scope = $3',
        [i, orderedIds[i], effectiveScope]
      );
    }

    res.json({ message: 'Providers reordered successfully' });
  } catch (error) {
    console.error('Error reordering AI providers:', error);
    res.status(500).json({ error: 'Failed to reorder AI providers' });
  }
});

// Test a specific provider
app.post('/api/ai/providers/:id/test', async (req, res) => {
  try {
    const { userId } = req.body;
    if (!userId) return res.status(400).json({ error: 'userId is required' });

    const provider = await dbGet('SELECT * FROM ai_providers WHERE id = ?', [req.params.id]);
    if (!provider) return res.status(404).json({ error: 'Provider not found' });

    const user = await dbGet('SELECT role FROM users WHERE id = ?', [userId]);
    const isAdmin = user && user.role === 'admin';

    if (!isAdmin && String(provider.scope) !== String(userId) && provider.scope !== 'global') {
      return res.status(403).json({ error: 'Access denied' });
    }

    const result = await testProvider(provider);
    res.json(result);
  } catch (error) {
    console.error('Error testing AI provider:', error);
    res.status(500).json({ error: 'Failed to test AI provider' });
  }
});

// Test with raw config (for testing before saving)
app.post('/api/ai/providers/test-config', async (req, res) => {
  try {
    const { userId, provider_type, api_key, model, base_url, timeout_ms } = req.body;
    if (
      !userId ||
      !provider_type ||
      !model ||
      (isApiKeyRequired(provider_type, base_url) && !api_key)
    ) {
      return res
        .status(400)
        .json({ error: 'provider_type, model, and api_key (when required) are required' });
    }

    const result = await testProvider({
      provider_type,
      api_key: api_key || '',
      model,
      base_url: base_url || null,
      timeout_ms: timeout_ms || 15000,
    });
    res.json(result);
  } catch (error) {
    console.error('Error testing AI config:', error);
    res.status(500).json({ error: 'Failed to test AI config' });
  }
});

// Generate AI response (updated to pass userId and preferredProviderId)
app.post('/api/ai/generate', async (req, res) => {
  try {
    const { messages, userId, preferredProviderId } = req.body;

    if (!messages || !Array.isArray(messages)) {
      return res.status(400).json({ error: 'Messages array is required' });
    }

    const response = await fetchAiResponse(messages, userId || null, preferredProviderId || null);
    res.json({
      content: response,
      model: getLastSuccessfulModel() || 'unknown-model',
      provider: getLastSuccessfulProvider() || 'unknown',
    });
  } catch (error) {
    console.error('Error generating AI response:', error);
    res.status(500).json({ error: error.message || 'Failed to generate AI response' });
  }
});

// Fetch available models from provider API
app.post('/api/ai/providers/models', async (req, res) => {
  try {
    let { provider_type, api_key, provider_id, base_url } = req.body;

    // If provider_id given, fetch stored API key from DB
    if (provider_id && !api_key) {
      const provider = await dbGet(
        'SELECT provider_type, api_key, base_url FROM ai_providers WHERE id = ?',
        [provider_id]
      );
      if (!provider) return res.status(404).json({ error: 'Provider not found' });
      api_key = provider.api_key;
      if (!provider_type) provider_type = provider.provider_type;
      if (!base_url) base_url = provider.base_url;
    }

    if (!provider_type || (isApiKeyRequired(provider_type, base_url) && !api_key)) {
      return res
        .status(400)
        .json({ error: 'provider_type and api_key (when required) are required' });
    }

    let models = [];

    if (provider_type === 'gemini') {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models?key=${api_key}`
      );
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error?.message || `Gemini API error: ${response.status}`);
      }
      const data = await response.json();
      models = (data.models || [])
        .filter(m => m.supportedGenerationMethods?.includes('generateContent'))
        .map(m => ({
          id: m.name.replace('models/', ''),
          name: m.displayName || m.name.replace('models/', ''),
          description: m.description || '',
        }))
        .sort((a, b) => a.id.localeCompare(b.id));
    } else if (provider_type === 'openrouter') {
      const response = await fetch('https://openrouter.ai/api/v1/models', {
        headers: { Authorization: `Bearer ${api_key}` },
      });
      if (!response.ok) {
        throw new Error(`OpenRouter API error: ${response.status}`);
      }
      const data = await response.json();
      models = (data.data || [])
        .map(m => ({
          id: m.id,
          name: m.name || m.id,
          description: `Context: ${m.context_length || '?'}`,
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    } else if (provider_type === 'groq') {
      const response = await fetch('https://api.groq.com/openai/v1/models', {
        headers: { Authorization: `Bearer ${api_key}` },
      });
      if (!response.ok) {
        throw new Error(`Groq API error: ${response.status}`);
      }
      const data = await response.json();
      models = (data.data || [])
        .map(m => ({
          id: m.id,
          name: m.id,
          description: `Owner: ${m.owned_by}`,
        }))
        .sort((a, b) => {
          // Put llama3 and mixtral at top
          if (a.id.includes('llama3') && !b.id.includes('llama3')) return -1;
          if (!a.id.includes('llama3') && b.id.includes('llama3')) return 1;
          if (a.id.includes('mixtral') && !b.id.includes('mixtral')) return -1;
          if (!a.id.includes('mixtral') && b.id.includes('mixtral')) return 1;
          return a.id.localeCompare(b.id);
        });
    } else if (provider_type === 'ollama') {
      const normalizedBaseUrl = (base_url || 'https://ollama.com')
        .trim()
        .replace(/\/+$/, '')
        .replace(/\/v1$/, '')
        .replace(/\/api$/, '');

      const response = await fetch(`${normalizedBaseUrl}/api/tags`, {
        headers: api_key
          ? {
              Authorization: `Bearer ${api_key}`,
            }
          : undefined,
      });
      if (!response.ok) {
        throw new Error(`Ollama API error: ${response.status}`);
      }
      const data = await response.json();
      models = (data.models || [])
        .map(m => ({
          id: m.model,
          name: m.name || m.model,
          description: m.size ? `Size: ${m.size}` : '',
        }))
        .sort((a, b) => a.name.localeCompare(b.name));
    } else {
      return res.status(400).json({ error: `Unknown provider type: ${provider_type}` });
    }

    res.json({ models });
  } catch (error) {
    console.error('Error fetching models:', error);
    res.status(500).json({ error: error.message || 'Failed to fetch models' });
  }
});

// Ensure Activities Schema (Add new columns if missing)
const ensureActivitiesSchema = async () => {
  try {
    console.log('[Data Server] Checking schema...');
    await db.query(`
            ALTER TABLE activities 
            ADD COLUMN IF NOT EXISTS lokasi TEXT,
            ADD COLUMN IF NOT EXISTS penyelenggara TEXT,
            ADD COLUMN IF NOT EXISTS keterangan TEXT,
            ADD COLUMN IF NOT EXISTS agenda_mulai TIMESTAMP WITH TIME ZONE,
            ADD COLUMN IF NOT EXISTS agenda_akhir TIMESTAMP WITH TIME ZONE
        `);
    await db.query(`
            ALTER TABLE rkb_lkkb
            ADD COLUMN IF NOT EXISTS layanan TEXT,
            ADD COLUMN IF NOT EXISTS komponen_kegiatan TEXT,
            ADD COLUMN IF NOT EXISTS rb TEXT,
            ADD COLUMN IF NOT EXISTS kesesuaian_pk TEXT,
            ADD COLUMN IF NOT EXISTS alokasi_anggaran BIGINT,
            ADD COLUMN IF NOT EXISTS realisasi_anggaran BIGINT,
            ADD COLUMN IF NOT EXISTS rtl_items TEXT
        `);
    await db.query('ALTER TABLE rkb_lkkb DROP COLUMN IF EXISTS rencana_tindak_lanjut');
    await db.query('ALTER TABLE rkb_lkkb DROP COLUMN IF EXISTS tanggal_tindak_lanjut');
    await db.query(`
            DO $$
            BEGIN
                IF EXISTS (
                    SELECT 1
                    FROM information_schema.columns
                    WHERE table_schema = 'public'
                      AND table_name = 'activities'
                      AND column_name = 'rencana_anggaran'
                ) THEN
                    UPDATE rkb_lkkb r
                    SET alokasi_anggaran = COALESCE(r.alokasi_anggaran, a.rencana_anggaran)
                    FROM activities a
                    WHERE r.id = a.id::text
                      AND a.rencana_anggaran IS NOT NULL;
                END IF;
            END $$;
        `);
    await db.query(`
            ALTER TABLE activities
            DROP COLUMN IF EXISTS tanggal_realisasi_mulai,
            DROP COLUMN IF EXISTS tanggal_realisasi_akhir,
            DROP COLUMN IF EXISTS waktu_realisasi_mulai,
            DROP COLUMN IF EXISTS waktu_realisasi_akhir
        `);
    await db.query(`
            ALTER TABLE activities
            DROP COLUMN IF EXISTS pn_pp_kp,
            DROP COLUMN IF EXISTS layanan,
            DROP COLUMN IF EXISTS komponen_kegiatan,
            DROP COLUMN IF EXISTS rb,
            DROP COLUMN IF EXISTS kesesuaian_pk,
            DROP COLUMN IF EXISTS alokasi_anggaran,
            DROP COLUMN IF EXISTS realisasi_anggaran,
            DROP COLUMN IF EXISTS tanggal_tindak_lanjut,
            DROP COLUMN IF EXISTS rtl_items
        `);
    // AI Providers table
    await db.query(`
            CREATE TABLE IF NOT EXISTS ai_providers (
                id SERIAL PRIMARY KEY,
                scope TEXT NOT NULL DEFAULT 'global',
                name TEXT NOT NULL,
                provider_type TEXT NOT NULL,
                api_key TEXT NOT NULL,
                model TEXT NOT NULL,
                base_url TEXT,
                timeout_ms INTEGER DEFAULT 60000,
                priority INTEGER NOT NULL DEFAULT 0,
                is_enabled BOOLEAN DEFAULT true,
                rpm INTEGER,
                rpd INTEGER,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);
    // Add columns to existing ai_providers table safely if they didn't exist
    await db.query(`
            ALTER TABLE ai_providers
            ADD COLUMN IF NOT EXISTS rpm INTEGER,
            ADD COLUMN IF NOT EXISTS rpd INTEGER
        `);
    // AI Request Logs table
    await db.query(`
            CREATE TABLE IF NOT EXISTS ai_request_logs (
                id SERIAL PRIMARY KEY,
                provider_id INTEGER NOT NULL REFERENCES ai_providers(id) ON DELETE CASCADE,
                request_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                response_time_ms INTEGER
            )
        `);
    // Add response_time_ms column to existing ai_request_logs table safely if it didn't exist
    await db.query(`
            ALTER TABLE ai_request_logs
            ADD COLUMN IF NOT EXISTS response_time_ms INTEGER
        `);
    await db.query(`
            CREATE INDEX IF NOT EXISTS idx_ai_request_logs_time ON ai_request_logs(provider_id, request_time)
        `);

    console.log('[Data Server] Schema verified');
  } catch (error) {
    console.error('[Data Server] Schema update failed:', error);
  }
};

//===========================================
// DOCUMENT SNAPSHOTS ENDPOINTS
//===========================================

// Get snapshot
app.get('/api/document-snapshots', async (req, res) => {
  try {
    const { unitId, documentType, periodType, year, periodValue } = req.query;
    if (!unitId || !documentType || !periodType || !year || periodValue === undefined) {
      return res.status(400).json({ error: 'Missing required query parameters' });
    }

    const row = await dbGet(
      `SELECT * FROM document_snapshots 
       WHERE unit_id = ? AND document_type = ? AND period_type = ? AND year = ? AND period_value = ? 
       ORDER BY version DESC LIMIT 1`,
      [parseInt(unitId), documentType, periodType, parseInt(year), parseInt(periodValue)]
    );

    res.json(row || null);
  } catch (error) {
    console.error('Error fetching document snapshot:', error);
    res.status(500).json({ error: 'Failed to fetch document snapshot' });
  }
});

// Save snapshot
app.post('/api/document-snapshots', async (req, res) => {
  try {
    const { unitId, documentType, periodType, year, periodValue, snapshotData, signedBy } = req.body;
    if (!unitId || !documentType || !periodType || !year || periodValue === undefined || !snapshotData) {
      return res.status(400).json({ error: 'Missing required fields' });
    }

    const version = 1;
    await dbRun(
      `INSERT INTO document_snapshots (unit_id, document_type, period_type, year, period_value, version, snapshot_data, signed_by, signed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT (unit_id, document_type, period_type, year, period_value, version) DO UPDATE
       SET snapshot_data = EXCLUDED.snapshot_data,
           signed_by = EXCLUDED.signed_by,
           signed_at = CURRENT_TIMESTAMP`,
      [
        parseInt(unitId),
        documentType,
        periodType,
        parseInt(year),
        parseInt(periodValue),
        version,
        JSON.stringify(snapshotData),
        signedBy || null
      ]
    );

    const saved = await dbGet(
      `SELECT * FROM document_snapshots 
       WHERE unit_id = ? AND document_type = ? AND period_type = ? AND year = ? AND period_value = ? AND version = ?`,
      [parseInt(unitId), documentType, periodType, parseInt(year), parseInt(periodValue), version]
    );

    res.status(201).json(saved);
  } catch (error) {
    console.error('Error saving document snapshot:', error);
    res.status(500).json({ error: 'Failed to save document snapshot' });
  }
});

// Delete/Unlock snapshot
app.delete('/api/document-snapshots', async (req, res) => {
  try {
    const { unitId, documentType, periodType, year, periodValue } = req.query;
    if (!unitId || !documentType || !periodType || !year || periodValue === undefined) {
      return res.status(400).json({ error: 'Missing required query parameters' });
    }

    await dbRun(
      `DELETE FROM document_snapshots 
       WHERE unit_id = ? AND document_type = ? AND period_type = ? AND year = ? AND period_value = ?`,
      [parseInt(unitId), documentType, periodType, parseInt(year), parseInt(periodValue)]
    );

    res.json({ success: true, message: 'Document snapshot deleted (unlocked) successfully' });
  } catch (error) {
    console.error('Error deleting document snapshot:', error);
    res.status(500).json({ error: 'Failed to delete document snapshot' });
  }
});

// Start server
ensureActivitiesSchema().then(() => {
  app.listen(PORT, () => {
    console.log(`🗄️[Data Server] Listening on port ${PORT} `);
    console.log(`   Available at: http://localhost:${PORT}`);
  });
});
