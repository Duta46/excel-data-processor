import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';
import db from '../server/db-postgres.js';

// Get __dirname in ES module
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load environment variables from root .env file
dotenv.config({ path: path.resolve(__dirname, '../.env') });

// Helper functions for database operations
const dbGet = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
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

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout
});

const question = (query) => new Promise((resolve) => rl.question(query, resolve));

async function resetPassword() {
  console.log('=== Reset Password User ===\n');

  try {
    // Get email from user input
    const email = await question('Masukkan email user yang akan direset: ');

    if (!email || !email.trim()) {
      console.error('\n❌ Error: Email tidak boleh kosong');
      rl.close();
      process.exit(1);
      return;
    }

    // Check if user exists
    const user = await dbGet('SELECT id, name, email FROM users WHERE email = ?', [email.trim()]);

    if (!user) {
      console.error(`\n❌ Error: User dengan email "${email}" tidak ditemukan`);
      rl.close();
      process.exit(1);
      return;
    }

    console.log(`\nUser ditemukan: ${user.name} (${user.email})`);

    // Get new password
    const newPassword = await question('Masukkan password baru (min 6 karakter): ');

    if (!newPassword || newPassword.length < 6) {
      console.error('\n❌ Error: Password minimal 6 karakter');
      rl.close();
      process.exit(1);
      return;
    }

    // Confirm password
    const confirmPassword = await question('Konfirmasi password baru: ');

    if (newPassword !== confirmPassword) {
      console.error('\n❌ Error: Password tidak cocok');
      rl.close();
      process.exit(1);
      return;
    }

    // Hash new password
    const password_hash = await bcrypt.hash(newPassword, 10);

    // Update user in database
    const result = await dbRun(
      'UPDATE users SET password_hash = ? WHERE email = ?',
      [password_hash, email.trim()]
    );

    if (result.changes === 0) {
      console.error(`\n❌ Error: Gagal mengupdate password`);
      rl.close();
      process.exit(1);
      return;
    }

    console.log(`\n✅ Password berhasil direset untuk ${user.name} (${user.email})`);
    console.log('User sekarang bisa login dengan password baru.');

  } catch (error) {
    console.error('\n❌ Error:', error.message);
  } finally {
    rl.close();
    process.exit(0);
  }
}

resetPassword();
