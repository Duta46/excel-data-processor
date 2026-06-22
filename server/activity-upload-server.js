import express from 'express';
import { randomUUID } from 'crypto';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs/promises';
import fsSync from 'fs';
import cors from 'cors';
import db from './db-postgres.js';
import './load-env.js';
import { createCorsOriginValidator, getAllowedCorsOrigins } from './cors-origins.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const uploadsDir = path.resolve(__dirname, '../activity_uploads');
const port = process.env.ACTIVITY_SERVER_PORT ? Number(process.env.ACTIVITY_SERVER_PORT) : 3001;

// Database helpers
const dbGet = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
};

const dbAll = (sql, params = []) => {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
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

async function ensureUploadsDir() {
  if (!fsSync.existsSync(uploadsDir)) {
    await fs.mkdir(uploadsDir, { recursive: true });
  }
}

function isValidUUID(uuid) {
  const regex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return regex.test(uuid);
}

async function ensureActivityDir(activityId) {
  if (!isValidUUID(activityId)) {
    throw new Error('Invalid Activity ID format');
  }
  await ensureUploadsDir();
  const activityDir = path.join(uploadsDir, activityId);
  await fs.mkdir(activityDir, { recursive: true });
  return activityDir;
}

async function removeActivityDir(activityId) {
  const activityDir = path.join(uploadsDir, activityId);
  if (fsSync.existsSync(activityDir)) {
    await fs.rm(activityDir, { recursive: true, force: true }).catch(() => { });
  }
}

async function removeFileIfExists(relativePath) {
  if (!relativePath) return;
  const fullPath = path.join(uploadsDir, relativePath);
  if (fsSync.existsSync(fullPath)) {
    await fs.unlink(fullPath).catch(() => { });
  }
}

async function cleanupActivityDirIfEmpty(activityId) {
  const activityDir = path.join(uploadsDir, activityId);
  if (fsSync.existsSync(activityDir)) {
    try {
      const contents = await fs.readdir(activityDir);
      if (!contents.length) {
        await fs.rmdir(activityDir).catch(() => { });
      }
    } catch {
      // ignore cleanup errors
    }
  }
}

const storage = multer.diskStorage({
  destination: async (req, _file, cb) => {
    try {
      const dir = await ensureActivityDir(req.params.id);
      cb(null, dir);
    } catch (error) {
      cb(error, uploadsDir);
    }
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    const shortId = randomUUID().replace(/-/g, '').slice(0, 16);
    cb(null, `${shortId}${ext}`);
  }
});

const upload = multer({ storage });

const app = express();

app.use(cors({
  origin: createCorsOriginValidator(getAllowedCorsOrigins()),
  credentials: true
}));

app.use(express.json());

app.get('/api/activities/attachments', async (_req, res) => {
  try {
    const attachments = await dbAll('SELECT attachment_id as "attachmentId", activity_id as "activityId", file_name as "fileName", stored_file_name as "storedFileName", file_path as "filePath", uploaded_at as "uploadedAt" FROM activity_attachments');

    // Group by activityId to match previous API format
    const grouped = attachments.reduce((acc, curr) => {
      if (!acc[curr.activityId]) {
        acc[curr.activityId] = [];
      }
      acc[curr.activityId].push(curr);
      return acc;
    }, {});

    res.json(grouped);
  } catch (error) {
    console.error('Error fetching attachments:', error);
    res.status(500).json({ error: 'Failed to fetch attachments' });
  }
});

app.get('/api/activities/:id/attachments', async (req, res) => {
  try {
    const attachments = await dbAll('SELECT attachment_id as "attachmentId", activity_id as "activityId", file_name as "fileName", stored_file_name as "storedFileName", file_path as "filePath", uploaded_at as "uploadedAt" FROM activity_attachments WHERE activity_id = ?', [req.params.id]);

    if (!attachments.length) {
      return res.status(404).json({ error: 'Attachment not found' });
    }
    res.json(attachments);
  } catch (error) {
    console.error('Error fetching attachment:', error);
    res.status(500).json({ error: 'Failed to fetch attachment' });
  }
});

app.post('/api/activities/:id/attachments', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No file uploaded' });
  }

  const activityId = req.params.id;
  const attachmentId = randomUUID();
  const fileName = req.file.originalname;
  const storedFileName = path.posix.join(activityId, req.file.filename);
  const filePath = `/activity-uploads/${storedFileName}`;
  const uploadedAt = new Date().toISOString();

  try {
    await dbRun(
      `INSERT INTO activity_attachments (attachment_id, activity_id, file_name, stored_file_name, file_path, uploaded_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [attachmentId, activityId, fileName, storedFileName, filePath, uploadedAt]
    );

    res.json({
      attachmentId,
      activityId,
      fileName,
      storedFileName,
      filePath,
      uploadedAt
    });
  } catch (error) {
    console.error('Error saving attachment:', error);
    res.status(500).json({ error: 'Failed to save attachment' });
  }
});

app.delete('/api/activities/:id/attachments/:attachmentId', async (req, res) => {
  const activityId = req.params.id;
  const attachmentId = req.params.attachmentId;

  try {
    const attachment = await dbGet(
      'SELECT stored_file_name as storedFileName FROM activity_attachments WHERE activity_id = ? AND attachment_id = ?',
      [activityId, attachmentId]
    );

    if (!attachment) {
      return res.status(404).json({ error: 'Attachment not found' });
    }

    await removeFileIfExists(attachment.storedFileName);
    await dbRun('DELETE FROM activity_attachments WHERE activity_id = ? AND attachment_id = ?', [activityId, attachmentId]);

    // Check if any attachments remain for this activity
    const remaining = await dbGet('SELECT COUNT(*) as count FROM activity_attachments WHERE activity_id = ?', [activityId]);
    if (remaining.count === 0) {
      await removeActivityDir(activityId);
    } else {
      await cleanupActivityDirIfEmpty(activityId);
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting attachment:', error);
    res.status(500).json({ error: 'Failed to delete attachment' });
  }
});

app.delete('/api/activities/:id/attachments', async (req, res) => {
  const activityId = req.params.id;

  try {
    // Delete all attachments for activity
    const attachments = await dbAll('SELECT stored_file_name as storedFileName FROM activity_attachments WHERE activity_id = ?', [activityId]);

    for (const item of attachments) {
      await removeFileIfExists(item.storedFileName);
    }

    await dbRun('DELETE FROM activity_attachments WHERE activity_id = ?', [activityId]);
    await removeActivityDir(activityId);

    res.json({ success: true });
  } catch (error) {
    console.error('Error deleting all attachments:', error);
    res.status(500).json({ error: 'Failed to delete attachments' });
  }
});

app.use('/activity-uploads', express.static(uploadsDir));

app.get('/api/activities/:id/attachments/:attachmentId/download', async (req, res) => {
  try {
    const { id: activityId, attachmentId } = req.params;

    const attachment = await dbGet(
      'SELECT file_name as "fileName", stored_file_name as "storedFileName" FROM activity_attachments WHERE activity_id = ? AND attachment_id = ?',
      [activityId, attachmentId]
    );

    if (!attachment) {
      return res.status(404).json({ error: 'Attachment not found' });
    }

    const fileAbsolutePath = path.join(uploadsDir, attachment.storedFileName);
    if (!fsSync.existsSync(fileAbsolutePath)) {
      return res.status(404).json({ error: 'File not found' });
    }

    res.download(fileAbsolutePath, attachment.fileName);
  } catch (error) {
    console.error('Error serving attachment download:', error);
    res.status(500).json({ error: 'Failed to download attachment' });
  }
});

app.listen(port, () => {
  console.log(`Activity upload server listening on port ${port}`);
});
