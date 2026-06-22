require('dotenv').config({ path: '.env.development' });
const { dbAll } = require('../server/db-postgres');

async function main() {
  try {
    const users = await dbAll("SELECT id, name, email FROM users WHERE role = 'admin'");
    console.log(users);
  } catch (error) {
    console.error(error);
  } finally {
    process.exit(0);
  }
}

main();
