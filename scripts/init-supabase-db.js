import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import db from '../server/db-postgres.js';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.development' });

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function initDb() {
  try {
    console.log('🔄 Menghubungkan ke Supabase...');
    const pool = db.getPool();
    
    // Test connection first
    await pool.query('SELECT NOW()');
    console.log('✅ Terhubung ke database Supabase');

    const sqlPath = path.join(__dirname, 'bootstrap-postgres-dev.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    console.log('⏳ Menjalankan script bootstrap SQL...');
    await pool.query(sql);

    console.log('🎉 Tabel berhasil dibuat di Supabase!');
  } catch (error) {
    console.error('❌ Gagal membuat tabel:', error.message);
  } finally {
    db.close();
  }
}

initDb();
