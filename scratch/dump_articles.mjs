import db from '../server/db-postgres.js';

async function dumpArticles() {
  try {
    const result = await db.query('SELECT id, title, tags, is_published FROM articles');
    console.log(JSON.stringify(result.rows, null, 2));
  } catch (error) {
    console.error('Error:', error);
  } finally {
    process.exit(0);
  }
}

dumpArticles();
