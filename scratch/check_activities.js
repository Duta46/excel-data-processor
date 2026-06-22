import pg from 'pg';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const { Pool } = pg;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL
});

async function main() {
  try {
    const res = await pool.query(
      "SELECT id, nama, komponen_kegiatan, alokasi_anggaran FROM activities WHERE nama LIKE '%Clearance%' OR komponen_kegiatan LIKE '%Clearance%' OR nama LIKE '%Pembinaan Statistik%' OR komponen_kegiatan LIKE '%Pembinaan Statistik%' LIMIT 10"
    );
    console.log('--- TARGETED ACTIVITIES ---');
    console.log(JSON.stringify(res.rows, null, 2));
  } catch (err) {
    console.error('Error:', err.message);
  } finally {
    await pool.end();
  }
}

main();
