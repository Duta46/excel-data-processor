import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import https from 'https';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { randomInt, createHash, createHmac } from 'crypto';
import db from './db-postgres.js';
import './load-env.js';
import { createCorsOriginValidator, getAllowedCorsOrigins } from './cors-origins.js';

const app = express();
app.set('trust proxy', 1);
const PORT = process.env.AUTH_SERVER_PORT ? Number(process.env.AUTH_SERVER_PORT) : 3002;

// JWT Secret
// JWT Secret
const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET) {
  console.error('FATAL ERROR: JWT_SECRET is not defined in environment variables.');
  console.error('Please set JWT_SECRET in your .env file.');
  process.exit(1);
}
const COOKIE_SECURE = process.env.COOKIE_SECURE
  ? process.env.COOKIE_SECURE.toLowerCase() === 'true'
  : process.env.NODE_ENV === 'production';
const COOKIE_DOMAIN = process.env.COOKIE_DOMAIN
  ? process.env.COOKIE_DOMAIN.trim() || undefined
  : undefined;
const COOKIE_SAME_SITE = process.env.COOKIE_SAME_SITE?.trim() || 'lax';

const MYSQL_UNIT_SOURCE_HOST = (process.env.MYSQL_UNIT_SOURCE_HOST || '').trim();
const MYSQL_UNIT_SOURCE_PORT = Number(process.env.MYSQL_UNIT_SOURCE_PORT || 3306);
const MYSQL_UNIT_SOURCE_USER = (process.env.MYSQL_UNIT_SOURCE_USER || '').trim();
const MYSQL_UNIT_SOURCE_PASSWORD = process.env.MYSQL_UNIT_SOURCE_PASSWORD || '';
const MYSQL_UNIT_SOURCE_DATABASE = (process.env.MYSQL_UNIT_SOURCE_DATABASE || '').trim();
const MYSQL_UNIT_SYNC_INTERVAL_MS = Number(process.env.MYSQL_UNIT_SYNC_INTERVAL_MS || 24 * 60 * 60 * 1000);
const MYSQL_UNIT_SYNC_ENABLED = Boolean(
  MYSQL_UNIT_SOURCE_HOST &&
  MYSQL_UNIT_SOURCE_USER &&
  MYSQL_UNIT_SOURCE_DATABASE
);
const execFileAsync = promisify(execFile);
const unitSyncState = {
  isRunning: false,
  lastRunAt: null,
  lastSuccessAt: null,
  lastError: null,
  lastSummary: null
};
let unitSyncSchedulerStarted = false;

const getBaseCookieOptions = () => {
  const options = {
    httpOnly: true,
    secure: COOKIE_SECURE,
    sameSite: COOKIE_SAME_SITE
  };

  if (COOKIE_DOMAIN) {
    options.domain = COOKIE_DOMAIN;
  }

  return options;
};

// Database helpers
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

const dbRun = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
};

const parseJsonField = (value, defaultValue = null) => {
  if (value === null || value === undefined) return defaultValue;
  if (typeof value === 'object') return value;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return defaultValue;
    }
  }
  return defaultValue;
};

const getFirstNonEmptyString = (...values) => {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return null;
};

const normalizeUnitName = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const getBooleanValue = (value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (['true', 'valid', 'ok', 'success', '1', 'ya', 'yes'].includes(normalized)) return true;
    if (['false', 'invalid', '0', 'no', 'tidak'].includes(normalized)) return false;
  }
  return null;
};

const getSsoAppOrigin = () => {
  try {
    return new URL(SSO_REDIRECT_URI).origin;
  } catch {
    return null;
  }
};

const createAuthTokenPayload = (user) => ({
  id: user.id,
  email: user.email,
  role: user.role,
  name: user.name,
  isApproved: Boolean(user.is_approved)
});

const createAuthToken = (user) => jwt.sign(createAuthTokenPayload(user), JWT_SECRET, { expiresIn: '7d' });

const setAuthSessionCookie = (res, token) => {
  res.cookie('sapa_auth_session', token, {
    ...getBaseCookieOptions(),
    maxAge: 7 * 24 * 60 * 60 * 1000
  });
};

const serializeUser = (user) => ({
  id: user.id,
  email: user.email,
  name: user.name,
  unit_id: user.unit_id,
  unit_name: user.unit_name ?? null,
  role: user.role,
  created_at: user.created_at,
  is_approved: Boolean(user.is_approved),
  phone_number: user.phone_number ?? null,
  auth_source: user.auth_source || 'local',
  sso_username: user.sso_username ?? null,
  sso_pegawai_id: user.sso_pegawai_id ?? null,
  has_unit_mapping: user.role === 'admin' ? true : user.unit_id !== null
});

const getUserSelectSql = () => `
  SELECT
    u.id,
    u.email,
    u.name,
    u.unit_id,
    un.name as unit_name,
    u.role,
    u.created_at,
    u.is_approved,
    u.phone_number,
    u.auth_source,
    u.sso_username,
    u.sso_pegawai_id
  FROM users u
  LEFT JOIN units un ON u.unit_id = un.id
`;

const getUserById = async (id) => dbGet(`${getUserSelectSql()} WHERE u.id = ?`, [id]);

const getUserBySsoUsername = async (ssoUsername) =>
  dbGet(`${getUserSelectSql()} WHERE LOWER(u.sso_username) = LOWER(?)`, [ssoUsername]);

const getUserBySsoPegawaiId = async (pegawaiId) =>
  dbGet(`${getUserSelectSql()} WHERE u.sso_pegawai_id = ?`, [pegawaiId]);

const getUserForPasswordLogin = async (email) =>
  dbGet(
    `SELECT
      u.id,
      u.email,
      u.password_hash,
      u.name,
      u.unit_id,
      un.name as unit_name,
      u.role,
      u.created_at,
      u.is_approved,
      u.phone_number,
      u.auth_source,
      u.sso_username,
      u.sso_pegawai_id
     FROM users u
     LEFT JOIN units un ON u.unit_id = un.id
     WHERE LOWER(u.email) = LOWER(?)`,
    [email]
  );

const ensureDefaultUserSettings = async (userId) => {
  await dbRun(
    `INSERT INTO user_settings (user_id, key, value)
     SELECT ?, ?, ?
     WHERE NOT EXISTS (
       SELECT 1 FROM user_settings WHERE user_id = ? AND key = ?
     )`,
    [userId, 'hierarchyMaxDepth', '3', userId, 'hierarchyMaxDepth']
  );
};

const runMysqlSourceQuery = async (query) => {
  if (!MYSQL_UNIT_SYNC_ENABLED) {
    throw new Error('Konfigurasi sumber unit SMART PMK belum lengkap.');
  }

  const args = [
    '-h',
    MYSQL_UNIT_SOURCE_HOST,
    '-P',
    String(MYSQL_UNIT_SOURCE_PORT),
    '-u',
    MYSQL_UNIT_SOURCE_USER,
    '-D',
    MYSQL_UNIT_SOURCE_DATABASE,
    '--batch',
    '--raw',
    '--skip-column-names',
    '-e',
    query
  ];

  const { stdout } = await execFileAsync('mysql', args, {
    env: {
      ...process.env,
      MYSQL_PWD: MYSQL_UNIT_SOURCE_PASSWORD
    },
    maxBuffer: 10 * 1024 * 1024
  });

  return stdout;
};

const parseMysqlTsv = (rawValue, expectedColumns) =>
  String(rawValue || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split('\t');
      const row = {};
      expectedColumns.forEach((column, index) => {
        row[column] = parts[index] ?? '';
      });
      return row;
    });

const fetchMysqlUnitKerjaRows = async () => {
  const raw = await runMysqlSourceQuery(`
    SELECT id, nama_unit_kerja, parent_id
    FROM unit_kerja
    WHERE deleted_at IS NULL
    ORDER BY id ASC
  `);

  return parseMysqlTsv(raw, ['id', 'nama_unit_kerja', 'parent_id']).map((row) => ({
    mysql_unit_kerja_id: Number(row.id),
    name: String(row.nama_unit_kerja || '').trim(),
    parent_mysql_unit_kerja_id: Number(row.parent_id) > 0 ? Number(row.parent_id) : null
  }));
};

const fetchMysqlPegawaiProfile = async (pegawaiId) => {
  const numericPegawaiId = Number(pegawaiId);
  if (!Number.isFinite(numericPegawaiId) || numericPegawaiId <= 0) {
    return null;
  }

  const raw = await runMysqlSourceQuery(`
    SELECT id, nama, email, unit_kerja_id
    FROM pegawai
    WHERE deleted_at IS NULL
      AND id = ${numericPegawaiId}
    LIMIT 1
  `);

  const rows = parseMysqlTsv(raw, ['id', 'nama', 'email', 'unit_kerja_id']);
  if (rows.length === 0) return null;

  const row = rows[0];
  return {
    id: Number(row.id),
    name: String(row.nama || '').trim() || null,
    email: String(row.email || '').trim() || null,
    unit_kerja_id: Number(row.unit_kerja_id) > 0 ? Number(row.unit_kerja_id) : null
  };
};

const getUnitByMysqlUnitKerjaId = async (mysqlUnitKerjaId) =>
  dbGet(
    `SELECT id, name, parent_id, mysql_unit_kerja_id, sync_source, last_synced_at
     FROM units
     WHERE mysql_unit_kerja_id = ?`,
    [mysqlUnitKerjaId]
  );

const resolveUnitFromPegawaiId = async (pegawaiId) => {
  if (!MYSQL_UNIT_SYNC_ENABLED || !pegawaiId) {
    return { unitId: null, unitName: null, mysqlUnitKerjaId: null };
  }

  try {
    const pegawai = await fetchMysqlPegawaiProfile(pegawaiId);
    if (!pegawai?.unit_kerja_id) {
      return { unitId: null, unitName: null, mysqlUnitKerjaId: null };
    }

    const localUnit = await getUnitByMysqlUnitKerjaId(pegawai.unit_kerja_id);
    if (!localUnit) {
      return {
        unitId: null,
        unitName: null,
        mysqlUnitKerjaId: pegawai.unit_kerja_id
      };
    }

    return {
      unitId: localUnit.id,
      unitName: localUnit.name,
      mysqlUnitKerjaId: pegawai.unit_kerja_id
    };
  } catch (error) {
    console.error('resolveUnitFromPegawaiId error:', error);
    return { unitId: null, unitName: null, mysqlUnitKerjaId: null };
  }
};

const backfillSsoUserUnitAssignments = async () => {
  const ssoUsers = await dbAll(
    `SELECT id, sso_pegawai_id, unit_id
     FROM users
     WHERE auth_source = 'sso'
       AND sso_pegawai_id IS NOT NULL`
  );

  let updatedCount = 0;

  for (const user of ssoUsers) {
    const resolvedUnit = await resolveUnitFromPegawaiId(user.sso_pegawai_id);
    if (resolvedUnit.unitId && Number(user.unit_id || 0) !== Number(resolvedUnit.unitId)) {
      await dbRun('UPDATE users SET unit_id = ? WHERE id = ?', [resolvedUnit.unitId, user.id]);
      updatedCount += 1;
    }
  }

  return updatedCount;
};

const syncUnitsFromMysqlSource = async ({ trigger = 'manual' } = {}) => {
  if (!MYSQL_UNIT_SYNC_ENABLED) {
    return {
      ok: false,
      skipped: true,
      message: 'Sinkron unit tidak dijalankan karena konfigurasi sumber unit SMART PMK belum lengkap.'
    };
  }

  if (unitSyncState.isRunning) {
    return {
      ok: false,
      skipped: true,
      message: 'Sinkron unit sedang berjalan.'
    };
  }

  unitSyncState.isRunning = true;
  unitSyncState.lastRunAt = new Date().toISOString();
  unitSyncState.lastError = null;

  const summary = {
    trigger,
    totalMysqlUnits: 0,
    matchedByExternalId: 0,
    matchedByName: 0,
    created: 0,
    updated: 0,
    reparented: 0,
    deletedLocalUnits: 0,
    staleProtected: 0,
    updatedUserUnits: 0
  };

  const mysqlUnits = await fetchMysqlUnitKerjaRows();
  summary.totalMysqlUnits = mysqlUnits.length;

  const pool = db.getPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const { rows: localUnits } = await client.query(`
      SELECT id, name, parent_id, sort_order, description, mysql_unit_kerja_id, sync_source
      FROM units
      ORDER BY id ASC
    `);

    const localByExternalId = new Map();
    const reusableByName = new Map();
    const localById = new Map();

    localUnits.forEach((unit) => {
      localById.set(Number(unit.id), unit);

      if (unit.mysql_unit_kerja_id !== null && unit.mysql_unit_kerja_id !== undefined) {
        localByExternalId.set(Number(unit.mysql_unit_kerja_id), unit);
        return;
      }

      const normalizedName = normalizeUnitName(unit.name);
      if (!reusableByName.has(normalizedName)) {
        reusableByName.set(normalizedName, []);
      }
      reusableByName.get(normalizedName).push(unit);
    });

    const mysqlToLocalId = new Map();
    const claimedLocalIds = new Set();

    for (const mysqlUnit of mysqlUnits) {
      let localUnit = localByExternalId.get(mysqlUnit.mysql_unit_kerja_id) || null;

      if (localUnit) {
        summary.matchedByExternalId += 1;
      } else {
        const normalizedName = normalizeUnitName(mysqlUnit.name);
        const reusableUnits = reusableByName.get(normalizedName) || [];
        localUnit =
          reusableUnits.find(
            (candidate) =>
              !claimedLocalIds.has(Number(candidate.id)) &&
              (candidate.sync_source === null ||
                candidate.sync_source === undefined ||
                candidate.sync_source === 'local')
          ) || null;

        if (localUnit) {
          summary.matchedByName += 1;
          await client.query(
            `UPDATE units
             SET mysql_unit_kerja_id = $1,
                 sync_source = 'mysql',
                 last_synced_at = CURRENT_TIMESTAMP
             WHERE id = $2`,
            [mysqlUnit.mysql_unit_kerja_id, localUnit.id]
          );
          localUnit.mysql_unit_kerja_id = mysqlUnit.mysql_unit_kerja_id;
          localUnit.sync_source = 'mysql';
        }
      }

      if (!localUnit) {
        const insertResult = await client.query(
          `INSERT INTO units (name, description, parent_id, sort_order, mysql_unit_kerja_id, sync_source, last_synced_at)
           VALUES ($1, NULL, NULL, $2, $3, 'mysql', CURRENT_TIMESTAMP)
           RETURNING id, name, parent_id, sort_order, description, mysql_unit_kerja_id, sync_source`,
          [mysqlUnit.name, mysqlUnit.mysql_unit_kerja_id, mysqlUnit.mysql_unit_kerja_id]
        );
        localUnit = insertResult.rows[0];
        summary.created += 1;
      }

      const localUnitId = Number(localUnit.id);
      mysqlToLocalId.set(mysqlUnit.mysql_unit_kerja_id, localUnitId);
      claimedLocalIds.add(localUnitId);
      localById.set(localUnitId, localUnit);
    }

    const siblingSortOrder = new Map();
    for (const mysqlUnit of mysqlUnits) {
      const localUnitId = mysqlToLocalId.get(mysqlUnit.mysql_unit_kerja_id);
      const desiredParentId = mysqlUnit.parent_mysql_unit_kerja_id
        ? mysqlToLocalId.get(mysqlUnit.parent_mysql_unit_kerja_id) ?? null
        : null;
      const siblingKey = String(mysqlUnit.parent_mysql_unit_kerja_id || 0);
      const nextSortOrder = (siblingSortOrder.get(siblingKey) || 0) + 1;
      siblingSortOrder.set(siblingKey, nextSortOrder);

      const currentLocalUnit = localById.get(localUnitId);
      const shouldCountReparent =
        Number(currentLocalUnit?.parent_id || 0) !== Number(desiredParentId || 0);
      const shouldCountUpdate =
        String(currentLocalUnit?.name || '') !== mysqlUnit.name ||
        String(currentLocalUnit?.sync_source || '') !== 'mysql' ||
        Number(currentLocalUnit?.mysql_unit_kerja_id || 0) !== mysqlUnit.mysql_unit_kerja_id ||
        Number(currentLocalUnit?.sort_order || 0) !== nextSortOrder;

      if (shouldCountReparent) {
        summary.reparented += 1;
      }
      if (shouldCountUpdate || shouldCountReparent) {
        summary.updated += 1;
      }

      await client.query(
        `UPDATE units
         SET name = $1,
             parent_id = $2,
             sort_order = $3,
             mysql_unit_kerja_id = $4,
             sync_source = 'mysql',
             last_synced_at = CURRENT_TIMESTAMP
         WHERE id = $5`,
        [mysqlUnit.name, desiredParentId, nextSortOrder, mysqlUnit.mysql_unit_kerja_id, localUnitId]
      );
    }

    const mysqlIds = mysqlUnits.map((unit) => unit.mysql_unit_kerja_id);
    const { rows: deletableRows } = await client.query(
      `
        SELECT u.id
        FROM units u
        LEFT JOIN users usr ON usr.unit_id = u.id
        LEFT JOIN unit_yearly_access uya ON uya.unit_id = u.id
        LEFT JOIN units child ON child.parent_id = u.id
        WHERE (
          COALESCE(u.sync_source, 'local') <> 'mysql'
          OR (
            u.sync_source = 'mysql'
            AND u.mysql_unit_kerja_id IS NOT NULL
            AND NOT (u.mysql_unit_kerja_id = ANY($1::int[]))
          )
        )
        GROUP BY u.id
        HAVING COUNT(DISTINCT usr.id) = 0
           AND COUNT(DISTINCT uya.id) = 0
           AND COUNT(DISTINCT child.id) = 0
      `,
      [mysqlIds]
    );

    if (deletableRows.length > 0) {
      const deletableIds = deletableRows.map((row) => Number(row.id));
      await client.query('DELETE FROM units WHERE id = ANY($1::int[])', [deletableIds]);
      summary.deletedLocalUnits = deletableIds.length;
    }

    const { rows: staleProtectedRows } = await client.query(
      `
        SELECT COUNT(*)::int AS count
        FROM units
        WHERE sync_source = 'mysql'
          AND mysql_unit_kerja_id IS NOT NULL
          AND NOT (mysql_unit_kerja_id = ANY($1::int[]))
      `,
      [mysqlIds]
    );
    summary.staleProtected = Number(staleProtectedRows[0]?.count || 0);

    await client.query('COMMIT');

    summary.updatedUserUnits = await backfillSsoUserUnitAssignments();

    unitSyncState.lastSuccessAt = new Date().toISOString();
    unitSyncState.lastSummary = summary;

    return {
      ok: true,
      message: `Sinkron unit selesai. ${summary.totalMysqlUnits} unit sumber diproses.`,
      summary
    };
  } catch (error) {
    await client.query('ROLLBACK');
    unitSyncState.lastError = error?.message || 'Sinkron unit gagal.';
    throw error;
  } finally {
    unitSyncState.isRunning = false;
    client.release();
  }
};

const scheduleMysqlUnitSync = () => {
  if (unitSyncSchedulerStarted || !MYSQL_UNIT_SYNC_ENABLED) {
    return;
  }

  unitSyncSchedulerStarted = true;

  setTimeout(() => {
    syncUnitsFromMysqlSource({ trigger: 'startup' }).catch((error) => {
      console.error('Startup unit sync error:', error);
    });
  }, 10 * 1000);

  setInterval(() => {
    syncUnitsFromMysqlSource({ trigger: 'scheduled' }).catch((error) => {
      console.error('Scheduled unit sync error:', error);
    });
  }, MYSQL_UNIT_SYNC_INTERVAL_MS);
};

const createSsoClientToken = () => {
  const timestampMs = Date.now().toString();
  const payload = `${SSO_CLIENT_KEY}:${timestampMs}`;
  const signature = createHmac('sha256', SSO_CLIENT_SECRET).update(payload).digest('hex');
  return Buffer.from(`${payload}:${signature}`).toString('base64');
};

const callSsoJson = ({ path, method = 'POST', body = null, headers = {}, timeoutMs = SSO_TIMEOUT_MS }) =>
  new Promise((resolve, reject) => {
    const baseUrl = new URL(SSO_INTERNAL_BASE_URL);
    const requestBody = body === null ? null : JSON.stringify(body);

    const request = https.request(
      {
        protocol: baseUrl.protocol,
        hostname: baseUrl.hostname,
        port: baseUrl.port || 443,
        method,
        path,
        servername: new URL(SSO_URL).hostname,
        headers: {
          Host: new URL(SSO_URL).hostname,
          Accept: 'application/json',
          ...(requestBody
            ? {
                'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(requestBody)
              }
            : {}),
          ...headers
        },
        rejectUnauthorized: false
      },
      (response) => {
        let rawData = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => {
          rawData += chunk;
        });
        response.on('end', () => {
          let parsedBody = null;
          try {
            parsedBody = rawData ? JSON.parse(rawData) : null;
          } catch {
            parsedBody = null;
          }

          resolve({
            statusCode: response.statusCode || 500,
            headers: response.headers,
            body: parsedBody,
            rawBody: rawData
          });
        });
      }
    );

    request.setTimeout(timeoutMs, () => {
      request.destroy(new Error(`SSO request timeout after ${timeoutMs}ms`));
    });
    request.on('error', reject);

    if (requestBody) {
      request.write(requestBody);
    }
    request.end();
  });

const requestSsoRequestId = async () => {
  const response = await callSsoJson({
    path: '/api/generate',
    headers: {
      Authorization: `Bearer ${createSsoClientToken()}`
    },
    body: {
      client_id: SSO_CLIENT_KEY,
      origin: getSsoAppOrigin(),
      redirect_uri: SSO_REDIRECT_URI
    }
  });

  if (response.statusCode >= 200 && response.statusCode < 300 && response.body?.request_id) {
    return response.body.request_id;
  }

  throw new Error(response.body?.error || response.rawBody || 'Gagal membuat request_id ke SSO');
};

const verifySsoToken = async (token) => {
  const response = await callSsoJson({
    path: '/api/verify',
    body: { token }
  });

  if (response.statusCode >= 200 && response.statusCode < 300 && response.body) {
    return response.body;
  }

  throw new Error(response.body?.error || response.rawBody || 'Gagal memverifikasi token SSO');
};

const isSsoVerificationValid = (payload) => {
  if (!payload || typeof payload !== 'object') return false;
  const booleanValid = getBooleanValue(payload.valid);
  if (booleanValid !== null) return booleanValid;
  const booleanStatus = getBooleanValue(payload.status);
  if (booleanStatus !== null) return booleanStatus;
  return false;
};

const normalizeSsoProfile = (verifyPayload) => {
  const candidates = [
    verifyPayload?.user,
    verifyPayload?.data,
    verifyPayload
  ].filter((value) => value && typeof value === 'object');

  const pick = (...keys) => {
    for (const candidate of candidates) {
      for (const key of keys) {
        if (candidate[key] !== undefined && candidate[key] !== null) {
          const value = candidate[key];
          if (typeof value === 'string' && value.trim()) return value.trim();
          if (typeof value === 'number' && Number.isFinite(value)) return String(value);
        }
      }
    }
    return null;
  };

  const pegawaiId = getFirstNonEmptyString(pick('pegawai_id', 'pegawaiId'));
  const username = getFirstNonEmptyString(
    pick('username', 'user_name', 'userid', 'user_id', 'pegawai_id')
  );
  const name = getFirstNonEmptyString(
    pick('name', 'full_name', 'nama', 'display_name'),
    username
  );

  return {
    username,
    pegawaiId,
    name
  };
};

const provisionSsoUser = async (profile) => {
  const username = getFirstNonEmptyString(profile.username);
  const pegawaiId = getFirstNonEmptyString(profile.pegawaiId);
  const name = getFirstNonEmptyString(profile.name, username);
  const resolvedUnit = await resolveUnitFromPegawaiId(pegawaiId);

  if (!username) {
    throw new Error('Payload SSO belum menyediakan username yang dapat dipakai untuk provisioning.');
  }

  let existingUser = await getUserBySsoUsername(username);
  if (!existingUser && pegawaiId) {
    existingUser = await getUserBySsoPegawaiId(pegawaiId);
  }

  if (!existingUser) {
    const created = await dbRun(
      `INSERT INTO users (
        email,
        password_hash,
        name,
        unit_id,
        role,
        is_approved,
        phone_number,
        sso_username,
        sso_pegawai_id,
        auth_source
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      [
        null,
        null,
        name,
        resolvedUnit.unitId,
        'user',
        true,
        null,
        username,
        pegawaiId,
        'sso'
      ]
    );

    await ensureDefaultUserSettings(created.lastID);
    return getUserById(created.lastID);
  }

  const updates = [
    'name = ?',
    'sso_username = ?',
    'sso_pegawai_id = ?',
    'auth_source = ?',
    'password_hash = NULL'
  ];
  const params = [
    name,
    username,
    pegawaiId,
    'sso'
  ];

  if (resolvedUnit.unitId !== null) {
    updates.push('unit_id = ?');
    params.push(resolvedUnit.unitId);
  }

  params.push(existingUser.id);
  await dbRun(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);

  return getUserById(existingUser.id);
};

const buildSsoLoginUrl = (requestId) => {
  const loginUrl = SSO_LOGIN_URL.startsWith('http')
    ? SSO_LOGIN_URL
    : `${SSO_URL}${SSO_LOGIN_URL.startsWith('/') ? '' : '/'}${SSO_LOGIN_URL}`;

  if (loginUrl.includes('requestId=')) {
    return `${loginUrl}${encodeURIComponent(requestId)}`;
  }

  const url = new URL(loginUrl);
  url.searchParams.set('requestId', requestId);
  return url.toString();
};

const redirectToLoginWithMessage = (res, message, type = 'error') => {
  const params = new URLSearchParams({ [type]: message });
  res.redirect(`/login?${params.toString()}`);
};

// Build a set of valid tree codes (all hierarchy prefixes) from processed_data rows.
const buildValidTreeCodeSet = (processedData) => {
  const validCodes = new Set();
  const rows = Array.isArray(processedData) ? processedData : [];

  rows.forEach((row) => {
    if (!Array.isArray(row)) return;
    const rawCode = String(row[0] ?? '').trim();
    if (!rawCode) return;

    const parts = rawCode.split('.').map((p) => p.trim()).filter(Boolean);
    if (parts.length === 0) return;

    let prefix = '';
    parts.forEach((part) => {
      prefix = prefix ? `${prefix}.${part}` : part;
      validCodes.add(prefix);
    });
  });

  return validCodes;
};

const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 menit
const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 detik
const OTP_MAX_ATTEMPTS = 5;
const FONNTE_API_URL = process.env.FONNTE_API_URL || 'https://api.fonnte.com/send';
const FONNTE_TOKEN = process.env.FONNTE_TOKEN;

const otpStore = new Map();

const normalizePhoneNumber = (input) => {
  if (typeof input !== 'string' && typeof input !== 'number') return '';
  const digits = String(input).replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) {
    return `62${digits.slice(1)}`;
  }
  if (digits.startsWith('62')) {
    return digits;
  }
  return `62${digits}`;
};

const hashOtp = (otp) => createHash('sha256').update(otp).digest('hex');

const generateOtp = () => String(randomInt(100000, 1000000));

const sendOtpToPhone = async ({ phoneNumber, name, requesterUserId = null, purpose = 'signup' }) => {
  if (!FONNTE_TOKEN) {
    return { success: false, status: 500, error: 'FONNTE_TOKEN belum dikonfigurasi di server.' };
  }

  const normalizedPhone = normalizePhoneNumber(phoneNumber);
  if (!normalizedPhone) {
    return { success: false, status: 400, error: 'Nomor WhatsApp tidak valid.' };
  }

  try {
    const existingPhone = await dbGet('SELECT id FROM users WHERE phone_number = ?', [normalizedPhone]);

    if (existingPhone && (!requesterUserId || existingPhone.id !== requesterUserId)) {
      return {
        success: false,
        status: 409,
        error:
          purpose === 'phone_update'
            ? 'Nomor WhatsApp ini sudah digunakan oleh akun lain.'
            : 'Nomor WhatsApp ini sudah terdaftar.'
      };
    }

    const now = Date.now();
    const existingOtp = otpStore.get(normalizedPhone);
    if (existingOtp && now - existingOtp.lastSent < OTP_RESEND_COOLDOWN_MS) {
      const waitSeconds = Math.ceil(
        (OTP_RESEND_COOLDOWN_MS - (now - existingOtp.lastSent)) / 1000
      );
      return {
        success: false,
        status: 429,
        error: `Harap tunggu ${waitSeconds} detik sebelum meminta OTP lagi.`
      };
    }

    const otp = generateOtp();
    const messageName =
      typeof name === 'string' && name.trim().length > 0 ? name.trim() : 'Pengguna SAPA';
    const defaultMessage = `Halo ${messageName}, kode OTP SAPA Anda adalah ${otp}. Berlaku 5 menit. Jangan bagikan kode ini kepada siapa pun.`;
    const phoneUpdateMessage = `Halo ${messageName}, kode OTP untuk mengubah nomor WhatsApp SAPA Anda adalah ${otp}. Berlaku 5 menit. Jangan bagikan kode ini kepada siapa pun.`;
    const message = purpose === 'phone_update' ? phoneUpdateMessage : defaultMessage;

    const response = await fetch(FONNTE_API_URL, {
      method: 'POST',
      headers: {
        Authorization: FONNTE_TOKEN,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        target: normalizedPhone,
        message
      })
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      console.error('FONNTE OTP send error:', response.status, detail);
      return {
        success: false,
        status: 502,
        error: 'Gagal mengirim OTP melalui FONNTE. Silakan coba lagi.',
        detail: detail ? detail.slice(0, 200) : undefined
      };
    }

    otpStore.set(normalizedPhone, {
      otpHash: hashOtp(otp),
      expiresAt: now + OTP_EXPIRY_MS,
      attempts: 0,
      lastSent: now
    });

    return { success: true };
  } catch (error) {
    console.error('sendOtpToPhone error:', error);
    return { success: false, status: 500, error: 'Terjadi kesalahan saat mengirim OTP.' };
  }
};

app.use(cors({
  origin: createCorsOriginValidator(getAllowedCorsOrigins()),
  credentials: true
}));
app.use(express.json());
app.use(cookieParser());

// Initialize Database Schema for Yearly Access
const ensureSchema = async () => {
  try {
    await db.query('ALTER TABLE users ALTER COLUMN email DROP NOT NULL');
    await db.query('ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL');
    await db.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS sso_username TEXT");
    await db.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS sso_pegawai_id TEXT");
    await db.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS auth_source TEXT DEFAULT 'local'");
    await db.query("UPDATE users SET auth_source = 'local' WHERE auth_source IS NULL");
    await db.query("UPDATE users SET password_hash = NULL WHERE auth_source = 'sso'");
    await db.query(`
      UPDATE users
      SET email = NULL
      WHERE auth_source = 'sso'
        AND sso_username IS NOT NULL
        AND LOWER(email) = LOWER(sso_username || '@kemenkopmk.go.id')
    `);
    await db.query("ALTER TABLE users DROP COLUMN IF EXISTS sso_unit_raw");
    await db.query("ALTER TABLE users DROP COLUMN IF EXISTS sso_position_raw");
    await db.query("ALTER TABLE users DROP COLUMN IF EXISTS last_sso_login_at");
    await db.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS users_sso_username_unique_idx
      ON users (LOWER(sso_username))
      WHERE sso_username IS NOT NULL
    `);
    await db.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS users_sso_pegawai_id_unique_idx
      ON users (sso_pegawai_id)
      WHERE sso_pegawai_id IS NOT NULL
    `);

    // Create new table
    await db.query(`
      CREATE TABLE IF NOT EXISTS unit_yearly_access (
        id SERIAL PRIMARY KEY,
        unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
        year INTEGER NOT NULL,
        allowed_patterns TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE(unit_id, year)
      );
    `);

    // Clean up legacy column if it exists
    await db.query('ALTER TABLE units DROP COLUMN IF EXISTS allowed_patterns');

    // Manual ordering support per sibling group
    await db.query('ALTER TABLE units ADD COLUMN IF NOT EXISTS sort_order INTEGER');
    await db.query('ALTER TABLE units ADD COLUMN IF NOT EXISTS mysql_unit_kerja_id INTEGER');
    await db.query("ALTER TABLE units ADD COLUMN IF NOT EXISTS sync_source TEXT DEFAULT 'local'");
    await db.query('ALTER TABLE units ADD COLUMN IF NOT EXISTS last_synced_at TIMESTAMP');
    await db.query("UPDATE units SET sync_source = 'local' WHERE sync_source IS NULL");
    await db.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS units_mysql_unit_kerja_id_unique_idx
      ON units (mysql_unit_kerja_id)
      WHERE mysql_unit_kerja_id IS NOT NULL
    `);
    await db.query(`
      WITH ranked AS (
        SELECT
          id,
          ROW_NUMBER() OVER (
            PARTITION BY parent_id
            ORDER BY name ASC, id ASC
          ) AS rn
        FROM units
      )
      UPDATE units u
      SET sort_order = ranked.rn
      FROM ranked
      WHERE u.id = ranked.id
        AND u.sort_order IS NULL
    `);
    console.log('Database schema ensured.');
  } catch (err) {
    console.error('Schema initialization error:', err);
  }
};

// Run schema check on startup
ensureSchema().then(() => {
  scheduleMysqlUnitSync();
});

// Middleware untuk verifikasi token
const authenticateToken = (req, res, next) => {
  const token = req.cookies.sapa_auth_session || req.headers.authorization?.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Token tidak ditemukan' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    return res.status(403).json({ error: 'Token tidak valid' });
  }
};

// Middleware untuk verifikasi admin
const requireAdmin = (req, res, next) => {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Akses ditolak. Hanya admin yang dapat mengakses.' });
  }
  next();
};

// Validasi format email
const isValidEmail = (email) => {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
};

app.post('/api/auth/request-otp', async (req, res) => {
  try {
    const { phoneNumber, name } = req.body || {};
    const result = await sendOtpToPhone({ phoneNumber, name, purpose: 'signup' });

    if (!result.success) {
      return res
        .status(result.status || 500)
        .json({ error: result.error, detail: result.detail });
    }

    res.json({ success: true, message: 'OTP berhasil dikirim.' });
  } catch (error) {
    console.error('request-otp error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan saat mengirim OTP.' });
  }
});

app.post('/api/auth/request-phone-change-otp', authenticateToken, async (req, res) => {
  try {
    const { phoneNumber } = req.body || {};

    if (!phoneNumber) {
      return res.status(400).json({ error: 'Nomor WhatsApp wajib diisi.' });
    }

    const currentUser = await dbGet('SELECT id, name, phone_number FROM users WHERE id = ?', [req.user.id]);

    if (!currentUser) {
      return res.status(404).json({ error: 'User tidak ditemukan.' });
    }

    const normalizedPhone = normalizePhoneNumber(phoneNumber);
    if (!normalizedPhone) {
      return res.status(400).json({ error: 'Nomor WhatsApp tidak valid.' });
    }

    if (currentUser.phone_number && normalizedPhone === currentUser.phone_number) {
      return res.status(400).json({ error: 'Nomor baru tidak boleh sama dengan nomor saat ini.' });
    }

    const result = await sendOtpToPhone({
      phoneNumber: normalizedPhone,
      name: currentUser.name,
      requesterUserId: currentUser.id,
      purpose: 'phone_update'
    });

    if (!result.success) {
      return res
        .status(result.status || 500)
        .json({ error: result.error, detail: result.detail });
    }

    res.json({ success: true, message: 'OTP berhasil dikirim ke nomor WhatsApp baru.' });
  } catch (error) {
    console.error('request-phone-change-otp error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan saat mengirim OTP.' });
  }
});

// GET /api/auth/units-public - List all units (PUBLIC - for signup form)
// This endpoint doesn't require authentication
app.get('/api/auth/units-public', async (req, res) => {
  try {
    const units = await dbAll(`
      SELECT u.id, u.name, u.unit_type, u.parent_id, p.name as parent_name, u.sort_order,
             u.mysql_unit_kerja_id, u.sync_source, u.last_synced_at
      FROM units u
      LEFT JOIN units p ON u.parent_id = p.id
      ${MYSQL_UNIT_SYNC_ENABLED ? "WHERE COALESCE(u.sync_source, 'local') = 'mysql'" : ''}
      ORDER BY COALESCE(p.sort_order, 2147483647), COALESCE(u.sort_order, 2147483647), u.name ASC
    `);
    res.json({ units });
  } catch (error) {
    console.error('Get public units error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

// POST /api/auth/signup - Registrasi user baru
app.post('/api/auth/signup', async (req, res) => {
  try {
    const { email, password, name, unit_name, phoneNumber } = req.body;

    // Validasi input
    if (!email || !password || !name || !phoneNumber) {
      return res.status(400).json({ error: 'Email, password, nama, dan nomor WhatsApp wajib diisi' });
    }

    // Validasi format email
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Format email tidak valid' });
    }

    // Validasi panjang password
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password minimal 6 karakter' });
    }

    const normalizedPhone = normalizePhoneNumber(phoneNumber);
    if (!normalizedPhone) {
      return res.status(400).json({ error: 'Nomor WhatsApp tidak valid' });
    }


    // Cek apakah email sudah terdaftar
    const existingUser = await dbGet('SELECT id FROM users WHERE email = ?', [email]);

    if (existingUser) {
      return res.status(400).json({ error: 'Email sudah terdaftar' });
    }

    const existingPhone = await dbGet('SELECT id FROM users WHERE phone_number = ?', [normalizedPhone]);

    if (existingPhone) {
      return res.status(400).json({ error: 'Nomor WhatsApp sudah digunakan oleh akun lain' });
    }

    // Hash password
    const password_hash = await bcrypt.hash(password, 10);

    // Cek apakah email termasuk dalam daftar admin
    const adminEmails = (process.env.ADMIN_EMAILS || '').split(',').map(e => e.trim());
    const isAutoApprovedAdmin = adminEmails.includes(email);

    const role = isAutoApprovedAdmin ? 'admin' : 'user';
    const is_approved = true; // Auto approve all users

    // Insert user baru
    const result = await dbRun(
      `INSERT INTO users (email, password_hash, name, unit, role, is_approved, phone_number, auth_source) 
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      [email, password_hash, name, unit_name || null, role, is_approved, normalizedPhone, 'local']
    );

    // Set default hierarchy setting to 3
    await dbRun(
      'INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)',
      [result.lastID, 'hierarchyMaxDepth', '3']
    );

    const newUser = await dbGet('SELECT * FROM users WHERE id = ?', [result.lastID]);

    res.status(201).json({
      message: 'Registrasi berhasil',
      id: newUser.id,
      email: newUser.email,
      name: newUser.name,
      unit_id: newUser.unit_id,
      role: newUser.role,
      is_approved: Boolean(newUser.is_approved),
      phone_number: newUser.phone_number
    });
  } catch (error) {
    console.error('Signup error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

// POST /api/auth/login - Login user
app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    // Validasi input
    if (!email || !password) {
      return res.status(400).json({ error: 'Email dan password wajib diisi' });
    }

    // Validasi format email
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Format email tidak valid' });
    }

    // Cari user berdasarkan email
    // Cari user berdasarkan email dengan join ke units
    const user = await getUserForPasswordLogin(email);

    if (!user) {
      return res.status(401).json({ error: 'Email atau password salah' });
    }



    // Verifikasi password
    const isPasswordValid = await bcrypt.compare(password, user.password_hash);
    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Email atau password salah' });
    }

    // Generate JWT token
    const token = createAuthToken(user);
    setAuthSessionCookie(res, token);

    res.json({
      message: 'Login berhasil',
      user: serializeUser(user),
      token
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});



// POST /api/auth/logout - Logout user
app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('sapa_auth_session', getBaseCookieOptions());
  res.json({ message: 'Logout berhasil' });
});

// GET /api/auth/me - Get current user
app.get('/api/auth/me', authenticateToken, async (req, res) => {
  try {
    const user = await getUserById(req.user.id);

    if (!user) {
      return res.status(404).json({ error: 'User tidak ditemukan' });
    }

    // Tambahan keamanan
    if (!user.is_approved) {
      res.clearCookie('sapa_auth_session', getBaseCookieOptions());
      return res.status(403).json({ error: 'Akun Anda belum disetujui oleh admin.' });
    }

    res.json({ user: serializeUser(user) });
  } catch (error) {
    console.error('Get user error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

app.post('/api/auth/change-password', authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body || {};

    if (!currentPassword || !newPassword) {
      return res
        .status(400)
        .json({ error: 'Password saat ini dan password baru wajib diisi.' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ error: 'Password baru minimal 6 karakter.' });
    }

    if (currentPassword === newPassword) {
      return res
        .status(400)
        .json({ error: 'Password baru harus berbeda dengan password saat ini.' });
    }

    const user = await dbGet('SELECT id, password_hash FROM users WHERE id = ?', [req.user.id]);

    if (!user) {
      return res.status(404).json({ error: 'User tidak ditemukan.' });
    }

    const isPasswordValid = await bcrypt.compare(currentPassword, user.password_hash);
    if (!isPasswordValid) {
      return res.status(400).json({ error: 'Password saat ini tidak sesuai.' });
    }

    const newPasswordHash = await bcrypt.hash(newPassword, 10);
    await dbRun('UPDATE users SET password_hash = ? WHERE id = ?', [newPasswordHash, req.user.id]);

    res.json({ message: 'Password berhasil diperbarui.' });
  } catch (error) {
    console.error('change-password error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan saat memperbarui password.' });
  }
});

app.post('/api/auth/change-phone', authenticateToken, async (req, res) => {
  try {
    const { phoneNumber, otp } = req.body || {};

    if (!phoneNumber || !otp) {
      return res.status(400).json({ error: 'Nomor WhatsApp dan OTP wajib diisi.' });
    }

    const normalizedPhone = normalizePhoneNumber(phoneNumber);
    if (!normalizedPhone) {
      return res.status(400).json({ error: 'Nomor WhatsApp tidak valid.' });
    }

    const otpEntry = otpStore.get(normalizedPhone);
    if (!otpEntry) {
      return res.status(400).json({ error: 'OTP belum diminta atau sudah kadaluarsa' });
    }

    if (Date.now() > otpEntry.expiresAt) {
      otpStore.delete(normalizedPhone);
      return res.status(400).json({ error: 'OTP sudah kadaluarsa. Silakan minta ulang.' });
    }

    if (otpEntry.attempts >= OTP_MAX_ATTEMPTS) {
      otpStore.delete(normalizedPhone);
      return res
        .status(429)
        .json({ error: 'Percobaan OTP terlalu banyak. Silakan minta OTP baru.' });
    }

    if (hashOtp(String(otp).trim()) !== otpEntry.otpHash) {
      otpEntry.attempts += 1;
      otpStore.set(normalizedPhone, otpEntry);
      return res.status(400).json({ error: 'Kode OTP tidak valid.' });
    }

    const conflictingUser = await dbGet(
      'SELECT id FROM users WHERE phone_number = ? AND id != ?',
      [normalizedPhone, req.user.id]
    );

    if (conflictingUser) {
      return res.status(409).json({ error: 'Nomor WhatsApp ini sudah digunakan oleh akun lain.' });
    }

    otpStore.delete(normalizedPhone);

    await dbRun('UPDATE users SET phone_number = ? WHERE id = ?', [normalizedPhone, req.user.id]);

    const updatedUser = await dbGet(
      'SELECT id, email, name, unit, role, created_at, is_approved, phone_number FROM users WHERE id = ?',
      [req.user.id]
    );

    if (updatedUser) {
      updatedUser.is_approved = Boolean(updatedUser.is_approved);
    }

    res.json({
      message: 'Nomor WhatsApp berhasil diperbarui.',
      user: updatedUser
    });
  } catch (error) {
    console.error('change-phone error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan saat memperbarui nomor WhatsApp.' });
  }
});

app.post('/api/auth/update-profile', authenticateToken, async (req, res) => {
  try {
    const { name } = req.body || {};

    const trimmedName = typeof name === 'string' ? name.trim() : '';
    if (!trimmedName) {
      return res.status(400).json({ error: 'Nama tidak boleh kosong.' });
    }

    if (trimmedName.length < 3) {
      return res.status(400).json({ error: 'Nama minimal 3 karakter.' });
    }

    await dbRun('UPDATE users SET name = ? WHERE id = ?', [trimmedName, req.user.id]);

    const updatedUser = await dbGet(
      'SELECT id, email, name, unit, role, created_at, is_approved, phone_number FROM users WHERE id = ?',
      [req.user.id]
    );

    if (updatedUser) {
      updatedUser.is_approved = Boolean(updatedUser.is_approved);
    }

    res.json({
      message: 'Nama berhasil diperbarui.',
      user: updatedUser
    });
  } catch (error) {
    console.error('update-profile error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan saat memperbarui profil.' });
  }
});

//===========================================
// UNIT MANAGEMENT ENDPOINTS
//===========================================

const normalizeSiblingSortOrder = async (parentId) => {
  const siblings = await dbAll(
    `SELECT id, sort_order, name
     FROM units
     WHERE parent_id IS NOT DISTINCT FROM ?
     ORDER BY COALESCE(sort_order, 2147483647), name ASC, id ASC`,
    [parentId]
  );

  for (let i = 0; i < siblings.length; i++) {
    const expectedOrder = i + 1;
    if (Number(siblings[i].sort_order) !== expectedOrder) {
      await dbRun('UPDATE units SET sort_order = ? WHERE id = ?', [expectedOrder, siblings[i].id]);
      siblings[i].sort_order = expectedOrder;
    }
  }

  return siblings;
};

// Helper function to build hierarchy tree recursively
const buildUnitHierarchy = (units, parentId = null) => {
  return units
    .filter(u => u.parent_id === parentId)
    .sort((a, b) => {
      const orderA = Number.isFinite(Number(a.sort_order)) ? Number(a.sort_order) : Number.MAX_SAFE_INTEGER;
      const orderB = Number.isFinite(Number(b.sort_order)) ? Number(b.sort_order) : Number.MAX_SAFE_INTEGER;
      if (orderA !== orderB) return orderA - orderB;
      return String(a.name || '').localeCompare(String(b.name || ''), 'id', { sensitivity: 'base', numeric: true });
    })
    .map(unit => ({
      ...unit,
      children: buildUnitHierarchy(units, unit.id)
    }));
};

// Helper to check for circular reference
const wouldCreateCircular = async (unitId, newParentId) => {
  // Ensure both are integers
  const uid = parseInt(unitId, 10);
  const pid = parseInt(newParentId, 10);

  if (!pid || !uid || isNaN(pid) || isNaN(uid)) return false;
  if (pid === uid) return true;

  // Walk up the tree from newParentId to see if we hit unitId
  let currentId = pid;
  const visited = new Set();

  while (currentId) {
    if (visited.has(currentId)) break; // Prevent infinite loop
    visited.add(currentId);

    if (currentId === uid) return true;

    const parent = await new Promise((resolve, reject) => {
      db.get('SELECT parent_id FROM units WHERE id = ?', [currentId], (err, row) => {
        if (err) reject(err);
        else resolve(row);
      });
    });

    currentId = parent?.parent_id ? parseInt(parent.parent_id, 10) : null;
  }

  return false;
};

// GET /api/units - List all units with hierarchy info
// GET /api/units - List all units with hierarchy info
app.get('/api/units', authenticateToken, async (req, res) => {
  try {
    const year = req.query.year ? parseInt(req.query.year) : 2025; // Default to 2025

    // Get all units using the NEW tagging system
    // We join with unit_yearly_access for the specific year
    const units = await dbAll(`
      SELECT u.id, u.name, u.description, u.parent_id, u.unit_type,
             p.name as parent_name,
             uya.allowed_patterns,
             u.sort_order,
             u.mysql_unit_kerja_id,
             u.sync_source,
             u.last_synced_at
      FROM units u 
      LEFT JOIN units p ON u.parent_id = p.id 
      LEFT JOIN unit_yearly_access uya ON u.id = uya.unit_id AND uya.year = ?
      ${MYSQL_UNIT_SYNC_ENABLED ? "WHERE COALESCE(u.sync_source, 'local') = 'mysql'" : ''}
      ORDER BY
        COALESCE(u.parent_id, 0) ASC,
        COALESCE(u.sort_order, 2147483647) ASC,
        u.name ASC
    `, [year]);

    // Build recursive hierarchy tree
    const hierarchy = buildUnitHierarchy(units, null);

    // Return flat list with hierarchy info (for table display)
    // and also include hierarchical tree structure
    res.json({
      units: units,
      hierarchy: hierarchy,
      year: year
    });
  } catch (error) {
    console.error('Get units error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

app.post('/api/units/sync-mysql', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const result = await syncUnitsFromMysqlSource({ trigger: 'manual' });
    res.json({
      message: result.message,
      summary: result.summary || null,
      state: unitSyncState
    });
  } catch (error) {
    console.error('Manual unit sync error:', error);
    res.status(500).json({
      error: error?.message || 'Sinkron unit dari SMART PMK gagal.'
    });
  }
});

// POST /api/units - Create or Update unit (Admin only)
// POST /api/units - Create or Update unit (Admin only)
app.post('/api/units', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { name, description, allowed_patterns } = req.body;
    // Ensure id and parent_id are integers or null
    const id = req.body.id ? parseInt(req.body.id, 10) : null;
    const parent_id = req.body.parent_id ? parseInt(req.body.parent_id, 10) : null;
    const year = req.body.year ? parseInt(req.body.year, 10) : 2025; // Default to 2025 if not provided

    if (MYSQL_UNIT_SYNC_ENABLED && !id) {
      return res.status(400).json({
        error: 'Unit bersumber dari SMART PMK. Tambah unit manual tidak diperbolehkan.'
      });
    }

    if (!name) {
      return res.status(400).json({ error: 'Nama unit wajib diisi' });
    }

    // Validate: cannot set parent_id to self
    if (id && parent_id && parent_id === id) {
      return res.status(400).json({ error: 'Unit tidak dapat menjadi parent dari dirinya sendiri' });
    }

    // Check for circular reference
    if (id && parent_id) {
      const isCircular = await wouldCreateCircular(id, parent_id);
      if (isCircular) {
        return res.status(400).json({ error: 'Tidak dapat membuat referensi sirkular (unit child tidak bisa menjadi parent dari ancestornya)' });
      }
    }

    const finalParentId = parent_id || null;
    let finalId = id;

    if (id) {
      const existingUnit = await dbGet(
        'SELECT id, parent_id, sort_order, name, sync_source FROM units WHERE id = ?',
        [id]
      );
      if (!existingUnit) {
        return res.status(404).json({ error: 'Unit tidak ditemukan' });
      }

      if (MYSQL_UNIT_SYNC_ENABLED && existingUnit.sync_source === 'mysql') {
        if (String(existingUnit.name || '') !== String(name || '') || (existingUnit.parent_id ?? null) !== finalParentId) {
          return res.status(400).json({
            error: 'Nama dan parent unit tersinkron dari SMART PMK dan tidak dapat diubah manual.'
          });
        }
      }

      const oldParentId = existingUnit.parent_id ?? null;
      let nextSortOrder = existingUnit.sort_order;

      if (oldParentId !== finalParentId && (!MYSQL_UNIT_SYNC_ENABLED || existingUnit.sync_source !== 'mysql')) {
        const maxOrderRow = await dbGet(
          'SELECT COALESCE(MAX(sort_order), 0) as max_order FROM units WHERE parent_id IS NOT DISTINCT FROM ? AND id <> ?',
          [finalParentId, id]
        );
        nextSortOrder = (Number(maxOrderRow?.max_order) || 0) + 1;
      }

      // Update existing unit (Base info only)
      // Note: We Don't update allowed_patterns in 'units' table anymore, only in unit_yearly_access
      await dbRun(
        'UPDATE units SET name = ?, description = ?, parent_id = ?, sort_order = ? WHERE id = ?',
        [
          MYSQL_UNIT_SYNC_ENABLED && existingUnit.sync_source === 'mysql' ? existingUnit.name : name,
          description || null,
          MYSQL_UNIT_SYNC_ENABLED && existingUnit.sync_source === 'mysql' ? oldParentId : finalParentId,
          nextSortOrder,
          id
        ]
      );

      if (oldParentId !== finalParentId && (!MYSQL_UNIT_SYNC_ENABLED || existingUnit.sync_source !== 'mysql')) {
        await normalizeSiblingSortOrder(oldParentId);
      }
      await normalizeSiblingSortOrder(
        MYSQL_UNIT_SYNC_ENABLED && existingUnit.sync_source === 'mysql' ? oldParentId : finalParentId
      );
    } else {
      const maxOrderRow = await dbGet(
        'SELECT COALESCE(MAX(sort_order), 0) as max_order FROM units WHERE parent_id IS NOT DISTINCT FROM ?',
        [finalParentId]
      );
      const nextSortOrder = (Number(maxOrderRow?.max_order) || 0) + 1;

      // Create new unit
      const result = await dbRun(
        'INSERT INTO units (name, description, parent_id, sort_order) VALUES (?, ?, ?, ?) RETURNING id',
        [name, description || null, finalParentId, nextSortOrder]
      );
      finalId = result.lastID;

      await normalizeSiblingSortOrder(finalParentId);
    }

    // Upsert Access Patterns for the specific YEAR
    // We use the new table unit_yearly_access
    if (finalId) {
      await dbRun(
        `INSERT INTO unit_yearly_access (unit_id, year, allowed_patterns)
         VALUES (?, ?, ?)
         ON CONFLICT (unit_id, year)
         DO UPDATE SET allowed_patterns = excluded.allowed_patterns, updated_at = CURRENT_TIMESTAMP`,
        [finalId, year, allowed_patterns || null]
      );
    }

    res.json({ message: 'Unit berhasil disimpan', id: finalId });
  } catch (error) {
    console.error('Save unit error:', error);
    if (error.message && error.message.includes('UNIQUE constraint failed')) {
      return res.status(400).json({ error: 'Nama unit sudah ada' });
    }
    if (error.message && error.message.includes('unique')) {
      return res.status(400).json({ error: 'Nama unit sudah ada' });
    }
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

// POST /api/units/reorder - Reorder sibling units manually (Admin only)
app.post('/api/units/reorder', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const id = req.body.id ? parseInt(req.body.id, 10) : null;
    const direction = req.body.direction;

    if (!id || !['up', 'down'].includes(direction)) {
      return res.status(400).json({ error: 'Parameter id/direction tidak valid' });
    }

    const unit = await dbGet('SELECT id, parent_id, sync_source FROM units WHERE id = ?', [id]);
    if (!unit) {
      return res.status(404).json({ error: 'Unit tidak ditemukan' });
    }

    if (MYSQL_UNIT_SYNC_ENABLED && unit.sync_source === 'mysql') {
      return res.status(400).json({
        error: 'Urutan unit tersinkron dari SMART PMK dan tidak dapat diubah manual.'
      });
    }

    const siblings = await normalizeSiblingSortOrder(unit.parent_id ?? null);
    const currentIndex = siblings.findIndex(s => Number(s.id) === id);

    if (currentIndex === -1) {
      return res.status(404).json({ error: 'Urutan unit tidak ditemukan' });
    }

    const targetIndex = direction === 'up' ? currentIndex - 1 : currentIndex + 1;
    if (targetIndex < 0 || targetIndex >= siblings.length) {
      return res.json({ message: 'Unit sudah berada di batas urutan' });
    }

    const currentUnit = siblings[currentIndex];
    const targetUnit = siblings[targetIndex];

    await dbRun('UPDATE units SET sort_order = ? WHERE id = ?', [targetUnit.sort_order, currentUnit.id]);
    await dbRun('UPDATE units SET sort_order = ? WHERE id = ?', [currentUnit.sort_order, targetUnit.id]);

    res.json({ message: 'Urutan unit berhasil diperbarui' });
  } catch (error) {
    console.error('Reorder unit error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

// DELETE /api/units/:id - Delete unit (Admin only)
app.delete('/api/units/:id', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const unit = await dbGet('SELECT id, sync_source FROM units WHERE id = ?', [id]);
    if (!unit) {
      return res.status(404).json({ error: 'Unit tidak ditemukan' });
    }

    if (MYSQL_UNIT_SYNC_ENABLED && unit.sync_source === 'mysql') {
      return res.status(400).json({
        error: 'Unit bersumber dari SMART PMK dan tidak dapat dihapus manual.'
      });
    }

    // Check if unit has child units
    const childUnits = await dbGet('SELECT COUNT(*) as count FROM units WHERE parent_id = ?', [id]);
    if (childUnits && childUnits.count > 0) {
      return res.status(400).json({ error: 'Unit tidak dapat dihapus karena masih memiliki unit child. Hapus atau pindahkan child terlebih dahulu.' });
    }

    // Check if unit is used by users
    const usersInUnit = await dbGet('SELECT COUNT(*) as count FROM users WHERE unit_id = ?', [id]);
    if (usersInUnit && usersInUnit.count > 0) {
      return res.status(400).json({ error: 'Unit tidak dapat dihapus karena masih memiliki pengguna.' });
    }

    await dbRun('DELETE FROM units WHERE id = ?', [id]);
    res.json({ message: 'Unit berhasil dihapus' });
  } catch (error) {
    console.error('Delete unit error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

// POST /api/units/copy-mappings - Copy mappings from previous year (Admin only)
app.post('/api/units/copy-mappings', authenticateToken, requireAdmin, async (req, res) => {
  try {
    const { sourceYear, targetYear } = req.body;

    if (!sourceYear || !targetYear) {
      return res.status(400).json({ error: 'sourceYear dan targetYear wajib diisi' });
    }

    const srcYear = parseInt(sourceYear, 10);
    const tgtYear = parseInt(targetYear, 10);

    if (srcYear === tgtYear) {
      return res.status(400).json({ error: 'Tahun sumber dan target tidak boleh sama' });
    }

    // Get all mappings from source year
    const sourceMappings = await dbAll(
      'SELECT unit_id, allowed_patterns FROM unit_yearly_access WHERE year = ? AND allowed_patterns IS NOT NULL AND allowed_patterns != ?',
      [srcYear, '']
    );

    if (sourceMappings.length === 0) {
      return res.status(404).json({ error: `Tidak ada mapping ditemukan untuk tahun ${srcYear}` });
    }

    // Use latest report in target year as source of truth for valid codes.
    const targetYearLatestReport = await dbGet(
      `SELECT processed_data
       FROM processed_results
       WHERE user_id = ? AND report_date IS NOT NULL AND EXTRACT(YEAR FROM report_date) = ?
       ORDER BY report_date DESC
       LIMIT 1`,
      [req.user.id, tgtYear]
    );

    if (!targetYearLatestReport) {
      return res.status(400).json({
        error: `Tidak ada laporan anggaran untuk tahun ${tgtYear}. Upload laporan tahun target terlebih dahulu.`
      });
    }

    const parsedProcessedData = parseJsonField(targetYearLatestReport.processed_data, []);
    const validCodesForTargetYear = buildValidTreeCodeSet(parsedProcessedData);

    if (validCodesForTargetYear.size === 0) {
      return res.status(400).json({
        error: `Struktur kode pada laporan terbaru tahun ${tgtYear} kosong atau tidak valid.`
      });
    }

    const sourceAllCodes = new Set();
    sourceMappings.forEach((mapping) => {
      String(mapping.allowed_patterns || '')
        .split(',')
        .map((code) => code.trim())
        .filter(Boolean)
        .forEach((code) => sourceAllCodes.add(code));
    });

    const getCodeLevel = (code) => String(code).split('.').map((part) => part.trim()).filter(Boolean).length;
    const codePaguMap = new Map();
    const processedRows = Array.isArray(parsedProcessedData) ? parsedProcessedData : [];
    processedRows.forEach((row) => {
      if (!Array.isArray(row)) return;
      const rawCode = String(row[0] ?? '').trim();
      if (!rawCode) return;
      const pagu = Number(row[2]) || 0;
      const parts = rawCode.split('.').map((part) => part.trim()).filter(Boolean);
      const maxLevel = Math.min(6, parts.length);
      for (let i = 1; i <= maxLevel; i++) {
        const prefix = parts.slice(0, i).join('.');
        codePaguMap.set(prefix, (codePaguMap.get(prefix) || 0) + pagu);
      }
    });

    const staleCodes = [...sourceAllCodes].filter(
      (code) => getCodeLevel(code) <= 6 && !validCodesForTargetYear.has(code)
    );
    const newCodesInTargetYear = [...validCodesForTargetYear].filter(
      (code) => getCodeLevel(code) <= 6 && !sourceAllCodes.has(code)
    );

    // Pre-index all target codes level 7+ by their level-6 parent.
    const targetLevel7PlusByLevel6 = new Map();
    [...validCodesForTargetYear].forEach((code) => {
      const level = getCodeLevel(code);
      if (level < 7) return;
      const level6Code = code.split('.').slice(0, 6).join('.');
      if (!level6Code) return;

      if (!targetLevel7PlusByLevel6.has(level6Code)) {
        targetLevel7PlusByLevel6.set(level6Code, []);
      }
      targetLevel7PlusByLevel6.get(level6Code).push(code);
    });

    // Copy each mapping to target year (upsert - will overwrite existing)
    let copiedCount = 0;
    let droppedInvalidCodeCount = 0;
    for (const mapping of sourceMappings) {
      const sourceCodes = Array.from(new Set(String(mapping.allowed_patterns || '')
        .split(',')
        .map((code) => code.trim())
        .filter(Boolean)));

      // 1) Copy source mappings only up to level 6.
      const sourceCodesUpToLevel6 = sourceCodes.filter((code) => getCodeLevel(code) <= 6);
      const validSourceCodesUpToLevel6 = sourceCodesUpToLevel6.filter((code) => validCodesForTargetYear.has(code));

      // 2) For each owned level-6 code, auto-select all target descendants level 7+.
      const sourceLevel6Codes = validSourceCodesUpToLevel6.filter((code) => getCodeLevel(code) === 6);
      const autoSelectedDescendants = new Set();
      sourceLevel6Codes.forEach((level6Code) => {
        const descendants = targetLevel7PlusByLevel6.get(level6Code) || [];
        descendants.forEach((descendantCode) => autoSelectedDescendants.add(descendantCode));
      });

      const finalCodes = [...new Set([...validSourceCodesUpToLevel6, ...autoSelectedDescendants])]
        .sort((a, b) => a.localeCompare(b, 'id', { numeric: true }));
      const finalCodesSet = new Set(finalCodes);
      droppedInvalidCodeCount += sourceCodes.filter((code) => !finalCodesSet.has(code)).length;

      await dbRun(
        `INSERT INTO unit_yearly_access (unit_id, year, allowed_patterns)
         VALUES (?, ?, ?)
         ON CONFLICT (unit_id, year)
         DO UPDATE SET allowed_patterns = excluded.allowed_patterns, updated_at = CURRENT_TIMESTAMP`,
        [mapping.unit_id, tgtYear, finalCodes.length > 0 ? finalCodes.join(',') : null]
      );
      copiedCount++;
    }

    const targetYearMappings = await dbAll(
      `SELECT uya.unit_id, uya.allowed_patterns, u.name AS unit_name
       FROM unit_yearly_access uya
       JOIN units u ON u.id = uya.unit_id
       WHERE uya.year = ? AND uya.allowed_patterns IS NOT NULL AND uya.allowed_patterns != ''`,
      [tgtYear]
    );

    const parsedTargetMappings = targetYearMappings.map((mapping) => ({
      unitId: mapping.unit_id,
      unitName: mapping.unit_name,
      patterns: String(mapping.allowed_patterns || '')
        .split(',')
        .map((code) => code.trim())
        .filter(Boolean),
    }));

    const newCodeDetails = newCodesInTargetYear
      .map((code) => {
        const owners = parsedTargetMappings
          .filter((mapping) =>
            mapping.patterns.some((pattern) =>
              code === pattern ||
              code.startsWith(`${pattern}.`) ||
              pattern.startsWith(`${code}.`)
            )
          )
          .map((mapping) => ({
            unitId: mapping.unitId,
            unitName: mapping.unitName,
          }));

        return {
          code,
          paguRevisi: Number(codePaguMap.get(code) || 0),
          ownerCount: owners.length,
          isOwned: owners.length > 0,
          owners,
        };
      })
      .sort((a, b) => a.code.localeCompare(b.code, 'id', { numeric: true }));

    res.json({
      message: `Berhasil menyalin ${copiedCount} mapping dari tahun ${srcYear} ke tahun ${tgtYear}`,
      copiedCount,
      droppedInvalidCodeCount,
      staleCodes: staleCodes.sort((a, b) => a.localeCompare(b, 'id', { numeric: true })),
      newCodesInTargetYear: newCodesInTargetYear.sort((a, b) => a.localeCompare(b, 'id', { numeric: true })),
      newCodeDetails,
    });
  } catch (error) {
    console.error('Copy mappings error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan saat menyalin mapping' });
  }
});

const userRouter = express.Router();

userRouter.use(authenticateToken);
userRouter.use(requireAdmin);

// GET /users - Get all users (admin only)
userRouter.get('/users', async (req, res) => {
  try {
    const users = await dbAll(
      `SELECT
        u.id,
        u.email,
        u.name,
        u.unit_id,
        un.name as unit_name,
        u.role,
        u.created_at,
        u.is_approved,
        u.phone_number,
        u.auth_source,
        u.sso_username,
        u.sso_pegawai_id
       FROM users u
       LEFT JOIN units un ON u.unit_id = un.id
       ORDER BY u.created_at DESC`
    );

    const formattedUsers = users.map(u => ({
      ...u,
      is_approved: Boolean(u.is_approved)
    }));

    res.json({ users: formattedUsers });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

// PUT /users/:id/approve - Approve user (admin only)
userRouter.put('/users/:id/approve', async (req, res) => {
  try {
    const { id } = req.params;

    await dbRun('UPDATE users SET is_approved = TRUE WHERE id = ?', [id]);

    const updatedUser = await dbGet(
      `SELECT
        id,
        email,
        name,
        unit_id,
        role,
        created_at,
        is_approved,
        phone_number,
        auth_source,
        sso_username,
        sso_pegawai_id
       FROM users
       WHERE id = ?`,
      [id]
    );

    if (!updatedUser) {
      return res.status(404).json({ error: 'User tidak ditemukan' });
    }

    updatedUser.is_approved = Boolean(updatedUser.is_approved);

    res.json({
      message: 'User berhasil disetujui',
      user: updatedUser
    });
  } catch (error) {
    console.error('Approve user error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

// POST /users - Create user (admin only)
userRouter.post('/users', async (req, res) => {
  try {
    const { email, password, name, unit_id, role, is_approved, phone_number } = req.body;

    // Validasi input
    if (!email || !password || !name) {
      return res.status(400).json({ error: 'Email, password, dan nama wajib diisi' });
    }

    // Validasi format email
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Format email tidak valid' });
    }

    // Validasi role
    const validRoles = ['admin', 'user', 'viewer'];
    if (role && !validRoles.includes(role)) {
      return res.status(400).json({ error: 'Role tidak valid' });
    }

    // Cek apakah email sudah terdaftar
    const existingUser = await dbGet('SELECT id FROM users WHERE email = ?', [email]);

    if (existingUser) {
      return res.status(400).json({ error: 'Email sudah terdaftar' });
    }

    // Hash password
    const password_hash = await bcrypt.hash(password, 10);

    // Insert user baru
    const result = await dbRun(
      `INSERT INTO users (email, password_hash, name, unit_id, role, is_approved, phone_number, auth_source) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      [
        email,
        password_hash,
        name,
        unit_id || null,
        role || 'user',
        is_approved ? true : false,
        phone_number || null,
        'local'
      ]
    );

    // Set default hierarchy setting to 3
    await dbRun(
      'INSERT INTO user_settings (user_id, key, value) VALUES (?, ?, ?)',
      [result.lastID, 'hierarchyMaxDepth', '3']
    );

    const newUser = await dbGet(
      `SELECT
        id,
        email,
        name,
        unit_id,
        role,
        created_at,
        is_approved,
        phone_number,
        auth_source,
        sso_username,
        sso_pegawai_id
       FROM users
       WHERE id = ?`,
      [result.lastID]
    );

    newUser.is_approved = Boolean(newUser.is_approved);

    res.status(201).json({
      message: 'User berhasil dibuat',
      user: newUser
    });
  } catch (error) {
    console.error('Create user error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

// PUT /users/:id - Update user (admin only)
userRouter.put('/users/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { email, name, unit_id, role, is_approved, phone_number, password } = req.body;

    const user = await dbGet(
      'SELECT id, auth_source FROM users WHERE id = ?',
      [id]
    );
    if (!user) {
      return res.status(404).json({ error: 'User tidak ditemukan' });
    }

    const updates = [];
    const params = [];

    if (email) {
      if (user.auth_source === 'sso') {
        return res.status(400).json({ error: 'Email akun SSO tidak dapat diubah dari panel admin.' });
      }
      if (!isValidEmail(email)) {
        return res.status(400).json({ error: 'Format email tidak valid' });
      }
      // Check if email is taken by another user
      const existing = await dbGet('SELECT id FROM users WHERE email = ? AND id != ?', [email, id]);
      if (existing) {
        return res.status(400).json({ error: 'Email sudah digunakan user lain' });
      }
      updates.push('email = ?');
      params.push(email);
    }

    if (name) {
      updates.push('name = ?');
      params.push(name);
    }



    if (unit_id !== undefined) {
      updates.push('unit_id = ?');
      params.push(unit_id);
    }

    if (role) {
      const validRoles = ['admin', 'user', 'viewer'];
      if (!validRoles.includes(role)) {
        return res.status(400).json({ error: 'Role tidak valid' });
      }
      updates.push('role = ?');
      params.push(role);
    }

    if (is_approved !== undefined) {
      updates.push('is_approved = ?');
      params.push(is_approved ? true : false);
    }

    if (phone_number !== undefined) {
      updates.push('phone_number = ?');
      params.push(phone_number);
    }

    if (password) {
      if (user.auth_source === 'sso') {
        return res.status(400).json({ error: 'Password akun SSO tidak dikelola di aplikasi ini.' });
      }
      const password_hash = await bcrypt.hash(password, 10);
      updates.push('password_hash = ?');
      params.push(password_hash);
    }

    if (updates.length > 0) {
      params.push(id);
      await dbRun(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
    }

    const updatedUser = await dbGet(
      `SELECT
        id,
        email,
        name,
        unit_id,
        role,
        created_at,
        is_approved,
        phone_number,
        auth_source,
        sso_username,
        sso_pegawai_id
       FROM users
       WHERE id = ?`,
      [id]
    );

    updatedUser.is_approved = Boolean(updatedUser.is_approved);

    res.json({
      message: 'User berhasil diupdate',
      user: updatedUser
    });
  } catch (error) {
    console.error('Update user error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

// DELETE /users/:id - Delete user (admin only)
userRouter.delete('/users/:id', async (req, res) => {
  try {
    const { id } = req.params;

    // Prevent deleting self
    if (parseInt(id) === req.user.id) {
      return res.status(400).json({ error: 'Tidak dapat menghapus akun sendiri' });
    }

    const result = await dbRun('DELETE FROM users WHERE id = ?', [id]);

    if (result.changes === 0) {
      return res.status(404).json({ error: 'User tidak ditemukan' });
    }

    res.json({ message: 'User berhasil dihapus' });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan server' });
  }
});

app.use('/api/auth', userRouter);

app.listen(PORT, () => {
  console.log(`Auth server listening on port ${PORT}`);
});
