import jwt from 'jsonwebtoken';
import { chromium } from 'playwright';
import '../server/load-env.js';

const baseUrl = 'https://sapa.kemenkopmk.go.id';
const imagePath = '/home/fata/excel-data-processor/public/images/logo-kemenkopmk.png';
const title = `Codex Editor Smoke ${Date.now()}`;
const excerpt = 'Verifikasi otomatis fitur editor artikel.';

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET is not configured.');
}

const authToken = jwt.sign(
  {
    id: 1,
    email: 'admin@kemenkopmk.go.id',
    role: 'admin',
    name: 'Admin Test',
    isApproved: true,
  },
  process.env.JWT_SECRET,
  { expiresIn: '1h' }
);

const cookieHeader = `sapa_auth_session=${authToken}`;

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ ignoreHTTPSErrors: true });
const page = await context.newPage();

let createdArticleId = null;

const logStep = message => {
  console.log(`[editor-check] ${message}`);
};

async function cleanupArticle() {
  if (!createdArticleId) {
    const listResponse = await fetch(`${baseUrl}/api/admin/articles?limit=100`, {
      headers: { Cookie: cookieHeader },
    });

    if (listResponse.ok) {
      const articles = await listResponse.json();
      const article = articles.find(item => item.title === title);
      if (article?.id) {
        createdArticleId = article.id;
      }
    }
  }

  if (!createdArticleId) return;

  await fetch(`${baseUrl}/api/admin/articles/${createdArticleId}`, {
    method: 'DELETE',
    headers: { Cookie: cookieHeader },
  });
}

async function clickToolbarButton(namePattern) {
  const button = page.locator('.ck-toolbar').getByRole('button', { name: namePattern }).first();
  await button.click();
}

async function typeIntoEditor(text) {
  const editor = page.locator('.ck-editor__editable[contenteditable="true"]').first();
  await editor.click();
  await page.keyboard.type(text);
}

try {
  await context.addCookies([
    {
      name: 'sapa_auth_session',
      value: authToken,
      domain: 'sapa.kemenkopmk.go.id',
      path: '/',
      httpOnly: true,
      secure: true,
      sameSite: 'Lax',
    },
  ]);

  logStep('Open admin article page');
  await page.goto(`${baseUrl}/admin/articles`, { waitUntil: 'networkidle' });
  await page.getByRole('heading', { name: /Kelola Artikel/i }).waitFor();

  logStep('Open create article form');
  await page.getByRole('button', { name: /Artikel Baru/i }).click();
  await page.locator('input[placeholder="Masukkan judul artikel..."]').fill(title);
  await page.locator('textarea[placeholder*="Deskripsi singkat artikel"]').fill(excerpt);
  await page.locator('.ck-editor__editable[contenteditable="true"]').waitFor();

  logStep('Apply heading');
  await typeIntoEditor('Judul Seksi');
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A');
  await page.locator('.ck-heading-dropdown').getByRole('button').click();
  await page.getByRole('button', { name: /Heading 2/i }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');

  logStep('Apply bold and italic');
  await clickToolbarButton(/^Bold$/i);
  await typeIntoEditor('Teks tebal. ');
  await clickToolbarButton(/^Bold$/i);
  await clickToolbarButton(/^Italic$/i);
  await typeIntoEditor('Teks miring. ');
  await clickToolbarButton(/^Italic$/i);
  await typeIntoEditor('Link otomatis https://example.com');
  await page.keyboard.press('Enter');

  logStep('Create bulleted list');
  await clickToolbarButton(/bulleted list/i);
  await typeIntoEditor('Item pertama');
  await page.keyboard.press('Enter');
  await typeIntoEditor('Item kedua');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');

  logStep('Insert table');
  await clickToolbarButton(/insert table/i);
  await page.locator('.ck-insert-table-dropdown-grid-box').first().click();
  await page.keyboard.type('Sel tabel');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('Sel dua');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('Sel tiga');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.type('Sel empat');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');

  logStep('Insert horizontal line');
  await clickToolbarButton(/horizontal line/i);

  logStep('Upload image');
  await clickToolbarButton(/insert image/i);
  const fileChooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /upload from computer/i }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles(imagePath);
  await page.locator('.ck-content img').first().waitFor({ timeout: 15000 });

  await page.screenshot({
    path: '/home/fata/excel-data-processor/scratch/editor-production-before-save.png',
    fullPage: true,
  });

  logStep('Save article');
  await page.getByRole('button', { name: /Simpan Artikel/i }).click();
  await page.getByRole('heading', { name: /Kelola Artikel/i }).waitFor({ timeout: 15000 });

  const listResponse = await fetch(`${baseUrl}/api/admin/articles?limit=100`, {
    headers: { Cookie: cookieHeader },
  });

  if (!listResponse.ok) {
    throw new Error(`Failed to fetch admin article list: HTTP ${listResponse.status}`);
  }

  const articles = await listResponse.json();
  const createdArticle = articles.find(item => item.title === title);
  if (!createdArticle?.id) {
    throw new Error('Saved article was not found in admin list.');
  }
  createdArticleId = createdArticle.id;

  logStep('Validate saved HTML via API');
  const detailResponse = await fetch(`${baseUrl}/api/admin/articles/${createdArticleId}`, {
    headers: { Cookie: cookieHeader },
  });

  if (!detailResponse.ok) {
    throw new Error(`Failed to fetch admin article detail: HTTP ${detailResponse.status}`);
  }

  const detail = await detailResponse.json();
  const content = String(detail.content || '');

  const checks = [
    ['heading', /<h2[\s>]/i.test(content)],
    ['bold', /<strong[\s>]/i.test(content)],
    ['italic', /<i[\s>]|<em[\s>]/i.test(content)],
    ['list', /<ul[\s>]/i.test(content)],
    ['table', /<table[\s>]/i.test(content)],
    ['horizontal line', /<hr[\s/>]/i.test(content)],
    ['image', /<img[\s>]/i.test(content) && /article-uploads\//i.test(content)],
    ['link', /<a [^>]*href="https:\/\/example\.com"/i.test(content)],
  ];

  const failedChecks = checks.filter(([, passed]) => !passed).map(([name]) => name);
  if (failedChecks.length > 0) {
    throw new Error(`Saved content is missing expected editor output: ${failedChecks.join(', ')}`);
  }

  logStep('Re-open article in editor');
  const row = page.locator('tr', { hasText: title }).first();
  await row.hover();
  await row.locator('button[title="Edit"]').click();
  await page.locator('.ck-editor__editable[contenteditable="true"]').waitFor({ timeout: 15000 });

  const editorHtml = await page
    .locator('.ck-editor__editable[contenteditable="true"]')
    .first()
    .evaluate(node => node.innerHTML);

  const reopenChecks = [
    ['heading text', /Judul Seksi/i.test(editorHtml)],
    ['bold text', /Teks tebal/i.test(editorHtml)],
    ['table content', /Sel tabel/i.test(editorHtml)],
    ['image element', /<img[\s>]/i.test(editorHtml)],
  ];
  const failedReopenChecks = reopenChecks.filter(([, passed]) => !passed).map(([name]) => name);
  if (failedReopenChecks.length > 0) {
    throw new Error(`Editor reopen check failed: ${failedReopenChecks.join(', ')}`);
  }

  await page.screenshot({
    path: '/home/fata/excel-data-processor/scratch/editor-production-reopen.png',
    fullPage: true,
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        title,
        articleId: createdArticleId,
        checks: Object.fromEntries(checks),
        reopenChecks: Object.fromEntries(reopenChecks),
        screenshots: [
          '/home/fata/excel-data-processor/scratch/editor-production-before-save.png',
          '/home/fata/excel-data-processor/scratch/editor-production-reopen.png',
        ],
      },
      null,
      2
    )
  );
} finally {
  await cleanupArticle().catch(error => {
    console.error('[editor-check] cleanup failed:', error);
  });
  await context.close();
  await browser.close();
}
