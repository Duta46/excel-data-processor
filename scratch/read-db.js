import pg from 'pg';
import fs from 'fs';
import path from 'path';

const envPath = path.resolve('./.env.development');
const envContent = fs.readFileSync(envPath, 'utf8');
const dbUrlLine = envContent.split('\n').find(line => line.startsWith('DATABASE_URL='));
if (!dbUrlLine) {
  console.error('DATABASE_URL not found in .env.development');
  process.exit(1);
}
const dbUrl = dbUrlLine.split('=')[1].trim();

const pool = new pg.Pool({ connectionString: dbUrl });

async function run() {
  try {
    for (const tableName of ['activities', 'rkb_lkkb']) {
      const res = await pool.query(
        `SELECT column_name, data_type 
         FROM information_schema.columns 
         WHERE table_name = $1
         ORDER BY ordinal_position`,
        [tableName]
      );
      console.log(`\nColumns in ${tableName} table:`);
      res.rows.forEach(row => {
        console.log(`- ${row.column_name} (${row.data_type})`);
      });
    }
  } catch (err) {
    console.error('Error querying schema:', err.message);
  }
}

run().catch(console.error).finally(() => pool.end());
