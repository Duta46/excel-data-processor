import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import db from '../server/db-postgres.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const articleUploadsDir = path.resolve(__dirname, '../article_uploads');

async function checkUnusedFiles() {
  try {
    const files = await fs.readdir(articleUploadsDir);
    console.log(`Found ${files.length} files in article_uploads/`);

    // Use the raw pool query for PostgreSQL
    const result = await db.query('SELECT content FROM articles');
    const articles = result.rows || [];
    
    const contentList = articles.map(a => a.content || '');
    console.log(`Found ${contentList.length} articles in database\n`);

    const unusedFiles = [];
    const usedFiles = [];
    for (const file of files) {
      if (file.startsWith('.')) continue;
      
      let isUsed = false;
      for (const content of contentList) {
        if (content.includes(file)) {
          isUsed = true;
          break;
        }
      }
      
      if (isUsed) {
        usedFiles.push(file);
      } else {
        unusedFiles.push(file);
      }
    }

    console.log(`✅ Used files (${usedFiles.length}):`);
    for (const file of usedFiles) {
      console.log(`   ${file}`);
    }

    console.log(`\n🗑️  Unused files (${unusedFiles.length}):`);
    for (const file of unusedFiles) {
      const stats = await fs.stat(path.join(articleUploadsDir, file));
      const sizeKB = (stats.size / 1024).toFixed(1);
      console.log(`   ${file} (${sizeKB} KB)`);
    }

    const totalUnusedSize = await Promise.all(
      unusedFiles.map(f => fs.stat(path.join(articleUploadsDir, f)).then(s => s.size))
    );
    const totalKB = (totalUnusedSize.reduce((a, b) => a + b, 0) / 1024).toFixed(1);
    console.log(`\nTotal unused: ${totalKB} KB`);

  } catch (error) {
    console.error('Error:', error);
  } finally {
    process.exit(0);
  }
}

checkUnusedFiles();
