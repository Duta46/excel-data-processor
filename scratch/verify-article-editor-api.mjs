import fs from 'fs/promises';
import jwt from 'jsonwebtoken';
import '../server/load-env.js';

const baseUrl = 'https://sapa.kemenkopmk.go.id';
const imagePath = '/home/fata/excel-data-processor/public/images/logo-kemenkopmk.png';
const title = `Codex API Editor Check ${Date.now()}`;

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

let articleId = null;

async function request(path, init = {}) {
  const headers = new Headers(init.headers || {});
  headers.set('Cookie', cookieHeader);

  return fetch(`${baseUrl}${path}`, {
    ...init,
    headers,
  });
}

async function cleanup() {
  if (!articleId) return;
  await request(`/api/admin/articles/${articleId}`, { method: 'DELETE' });
}

try {
  const authResponse = await request('/api/auth/me');
  if (!authResponse.ok) {
    throw new Error(`Admin auth check failed: HTTP ${authResponse.status}`);
  }

  const imageBuffer = await fs.readFile(imagePath);
  const uploadForm = new FormData();
  uploadForm.append(
    'upload',
    new Blob([imageBuffer], { type: 'image/png' }),
    'logo-kemenkopmk.png'
  );

  const uploadResponse = await request('/api/admin/articles/upload-image', {
    method: 'POST',
    body: uploadForm,
  });

  if (!uploadResponse.ok) {
    throw new Error(`Image upload failed: HTTP ${uploadResponse.status}`);
  }

  const uploadData = await uploadResponse.json();
  const uploadedUrl = uploadData?.url;
  if (!uploadedUrl || !uploadedUrl.startsWith('/api/admin/article-uploads/')) {
    throw new Error(`Unexpected upload response: ${JSON.stringify(uploadData)}`);
  }

  const imageFetchResponse = await fetch(`${baseUrl}${uploadedUrl}`);
  if (!imageFetchResponse.ok) {
    throw new Error(`Uploaded image is not publicly reachable: HTTP ${imageFetchResponse.status}`);
  }
  const imageContentType = imageFetchResponse.headers.get('content-type') || '';
  if (!imageContentType.startsWith('image/')) {
    throw new Error(`Uploaded image resolved to unexpected content-type: ${imageContentType}`);
  }

  const initialContent = `
    <h2>Judul Seksi</h2>
    <p><strong>Teks tebal</strong> dan <em>teks miring</em> dengan <a href="https://example.com" target="_blank" rel="noopener noreferrer">tautan</a>.</p>
    <ul><li>Item pertama</li><li>Item kedua</li></ul>
    <table><tbody><tr><td>Sel 1</td><td>Sel 2</td></tr><tr><td>Sel 3</td><td>Sel 4</td></tr></tbody></table>
    <hr />
    <figure class="image"><img src="${uploadedUrl}" alt="Logo Kemenkopmk" /></figure>
  `.trim();

  const createResponse = await request('/api/admin/articles', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title,
      excerpt: 'Verifikasi API editor artikel production',
      content: initialContent,
      cover_image: null,
      category: 'umum',
      tags: 'smoke,editor',
      is_published: false,
      author_name: 'Codex',
      author_id: null,
    }),
  });

  if (!createResponse.ok) {
    throw new Error(`Create article failed: HTTP ${createResponse.status}`);
  }

  const createdArticle = await createResponse.json();
  articleId = createdArticle?.id;
  if (!articleId) {
    throw new Error('Create article response has no id.');
  }

  const listResponse = await request('/api/admin/articles?limit=100');
  const listData = await listResponse.json();
  const listEntry = Array.isArray(listData) ? listData.find(item => item.id === articleId) : null;
  if (!listEntry) {
    throw new Error('Created article is missing from admin list.');
  }

  const detailResponse = await request(`/api/admin/articles/${articleId}`);
  if (!detailResponse.ok) {
    throw new Error(`Fetch detail failed: HTTP ${detailResponse.status}`);
  }
  const detailData = await detailResponse.json();

  const createChecks = {
    heading: /<h2[\s>]/i.test(detailData.content),
    bold: /<strong[\s>]/i.test(detailData.content),
    italic: /<i[\s>]|<em[\s>]/i.test(detailData.content),
    link: /<a [^>]*href="https:\/\/example\.com"/i.test(detailData.content),
    list: /<ul[\s>]/i.test(detailData.content),
    table: /<table[\s>]/i.test(detailData.content),
    hr: /<hr[\s/>]/i.test(detailData.content),
    image: /<img[\s>]/i.test(detailData.content) && detailData.content.includes(uploadedUrl),
  };

  const failedCreateChecks = Object.entries(createChecks)
    .filter(([, passed]) => !passed)
    .map(([name]) => name);
  if (failedCreateChecks.length > 0) {
    throw new Error(`Saved content missing expected HTML: ${failedCreateChecks.join(', ')}`);
  }

  const updatedContent = `
    <h2>Judul Seksi Diperbarui</h2>
    <p><strong>Teks tebal revisi</strong> dan <em>teks miring revisi</em>.</p>
    <ol><li>Urutan satu</li><li>Urutan dua</li></ol>
    <figure class="image"><img src="${uploadedUrl}" alt="Logo Kemenkopmk" /></figure>
  `.trim();

  const updateResponse = await request(`/api/admin/articles/${articleId}`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      title,
      excerpt: 'Verifikasi API editor artikel production',
      content: updatedContent,
      cover_image: null,
      category: 'umum',
      tags: 'smoke,editor',
      is_published: false,
      author_name: 'Codex',
      author_id: null,
    }),
  });

  if (!updateResponse.ok) {
    throw new Error(`Update article failed: HTTP ${updateResponse.status}`);
  }

  const reopenResponse = await request(`/api/admin/articles/${articleId}`);
  if (!reopenResponse.ok) {
    throw new Error(`Reopen detail failed: HTTP ${reopenResponse.status}`);
  }
  const reopenedArticle = await reopenResponse.json();

  const reopenChecks = {
    updatedHeading: reopenedArticle.content.includes('Judul Seksi Diperbarui'),
    updatedBold: reopenedArticle.content.includes('Teks tebal revisi'),
    orderedList: /<ol[\s>]/i.test(reopenedArticle.content),
    imageStillPresent: reopenedArticle.content.includes(uploadedUrl),
  };

  const failedReopenChecks = Object.entries(reopenChecks)
    .filter(([, passed]) => !passed)
    .map(([name]) => name);
  if (failedReopenChecks.length > 0) {
    throw new Error(`Reopen/edit checks failed: ${failedReopenChecks.join(', ')}`);
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        title,
        articleId,
        uploadedUrl,
        createChecks,
        reopenChecks,
      },
      null,
      2
    )
  );
} finally {
  await cleanup().catch(error => {
    console.error('cleanup failed:', error);
  });
}
