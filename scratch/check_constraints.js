import pg from 'pg';
import fs from 'fs';
import path from 'path';

const envPath = path.resolve('./.env.development');
const envContent = fs.readFileSync(envPath, 'utf8');
const dbUrlLine = envContent.split('\n').find(line => line.startsWith('DATABASE_URL='));
const dbUrl = dbUrlLine.split('=')[1].trim();

const pool = new pg.Pool({ connectionString: dbUrl });

async function run() {
  try {
    const res = await pool.query(`
      SELECT
        tc.table_name, 
        kcu.column_name, 
        ccu.table_name AS foreign_table_name,
        ccu.column_name AS foreign_column_name,
        tc.constraint_name
      FROM 
        information_schema.table_constraints AS tc 
        JOIN information_schema.key_column_usage AS kcu
          ON tc.constraint_name = kcu.constraint_name
          AND tc.table_schema = kcu.table_schema
        JOIN information_schema.constraint_column_usage AS ccu
          ON ccu.constraint_name = tc.constraint_name
          AND ccu.table_schema = tc.table_schema
      WHERE tc.constraint_type = 'FOREIGN KEY';
    `);
    console.log('--- CONSTRAINTS ---');
    console.log(JSON.stringify(res.rows, null, 2));
  } catch (err) {
    console.error('Failed to query constraints:', err.message);
  }
}

run().catch(console.error).finally(() => pool.end());
