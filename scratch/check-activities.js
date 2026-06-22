import db from '../server/db-postgres.js';

async function check() {
    try {
        const res = await db.query(`
            SELECT column_name, data_type, is_nullable 
            FROM information_schema.columns 
            WHERE table_schema = 'public' AND table_name = 'activities'
            ORDER BY ordinal_position
        `);
        console.log('Columns of activities table:');
        console.log(JSON.stringify(res.rows, null, 2));
    } catch (err) {
        console.error(err);
    } finally {
        await db.close();
    }
}
check();
