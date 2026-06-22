import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config({ path: './.env' });

const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL
});

async function main() {
    try {
        const ids = [
            "660c6ca0-d97a-45af-96c1-4b02470d0e63",
            "04b96660-7d4d-47f4-861f-e8dcedb277a0",
            "d0dfd14e-1162-401f-8373-aa5885dbbedd",
            "5bc663fa-5b67-4eb7-ae5a-59a8d3f34b7a"
        ];
        
        const query = `
            SELECT id, nama, penyelenggara, tanggal_rencana, tanggal_mulai, tanggal_akhir, status
            FROM activities
            WHERE id = ANY($1);
        `;
        const res = await pool.query(query, [ids]);
        console.log("Selected RKB Activities for unit 4:");
        console.log(JSON.stringify(res.rows, null, 2));
    } catch (err) {
        console.error(err);
    } finally {
        await pool.end();
    }
}

main();
