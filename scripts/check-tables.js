import db from '../server/db-postgres.js';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.development' });

async function check() {
  const pool = db.getPool();
  try {
    const res = await pool.query("SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'");
    console.log("Tables:");
    console.log(res.rows.map(r => r.table_name));
  } catch (e) {
    console.error(e);
  } finally {
    db.close();
  }
}
check();
