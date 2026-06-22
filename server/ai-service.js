import db from './db-postgres.js';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1';
const GROQ_API_BASE = 'https://api.groq.com/openai/v1';
const OLLAMA_API_BASE = 'https://ollama.com/v1';

let lastSuccessfulModel = null;
let lastSuccessfulProvider = null;

// ─── Database helpers ──────────────────────────────────────────

const dbQuery = async (sql, params = []) => {
  const result = await db.query(sql, params);
  return result.rows;
};

// ─── AI Tools Schema Definitions ───────────────────────────────

export const APP_AI_TOOLS = [
  {
    type: "function",
    function: {
      name: "query_database_rkakl",
      description: "Mencari rincian alokasi anggaran mentah langsung dari data RKAKL (gelondongan). Gunakan ini jika data spesifik tidak muncul di pencarian kegiatan rutin.",
      parameters: {
        type: "object",
        properties: {
          keyword: {
            type: "string",
            description: "Kata kunci untuk pencarian uraian."
          },
          tahun: {
            type: "string",
            description: "Tahun laporan anggaran, misal '2024' (wajib disediakan)."
          },
          unit_name: {
            type: "string",
            description: "Nama unit kerja untuk memfilter data (opsional)."
          },
          limit: {
            type: "number",
            description: "Jumlah maksimal baris data (default 10, max 20)."
          }
        },
        required: ["tahun"]
      }
    }
  },

  {
    type: "function",
    function: {
      name: "query_database_kegiatan",
      description: "Mencari dan mengambil data kegiatan dari database aplikasi, termasuk ringkasan alokasi anggaran, kode akun, unit, dan nilai anggaran berdasarkan kata kunci atau filter.",
      parameters: {
        type: "object",
        properties: {
          keyword: {
            type: "string",
            description: "Kata kunci untuk mencari nama kegiatan (opsional)."
          },
          tahun: {
            type: "string",
            description: "Tahun pelaksanaan kegiatan, misal '2024' (wajib disediakan)."
          },
          unit_name: {
            type: "string",
            description: "Nama unit kerja untuk memfilter data (opsional)."
          },
          limit: {
            type: "number",
            description: "Jumlah maksimal baris data yang dikembalikan (default 10, max 20)."
          }
        },
        required: ["tahun"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "query_database_pk",
      description: "Mencari dan mengambil data Perjanjian Kinerja (PK) atau Sasaran Strategis dari database.",
      parameters: {
        type: "object",
        properties: {
          keyword: {
            type: "string",
            description: "Kata kunci untuk mencari nama PK atau Sasaran Strategis."
          },
          tahun: {
            type: "string",
            description: "Tahun PK yang ingin dicari, misal '2024' (wajib disediakan)."
          },
          unit_name: {
            type: "string",
            description: "Nama unit kerja (opsional)."
          }
        },
        required: ["tahun"]
      }
    }
  }
];

/**
 * Load providers for a given userId.
 * Resolution: user-scope → global scope (for non-admin) or admin scope (for admin).
 * If no providers found, returns empty array.
 */
export const loadProviders = async (userId) => {
  console.log("DEBUG loadProviders called with userId:", userId, typeof userId);
  // 1. Try user-specific providers
  if (userId) {
    const userProviders = await dbQuery(
      `SELECT * FROM ai_providers WHERE scope = $1 AND is_enabled = true ORDER BY priority ASC`,
      [userId]
    );
    if (userProviders.length > 0) return userProviders;
  }

  // 2. Check if user is admin
  let isAdmin = false;
  if (userId) {
    const userRows = await dbQuery(`SELECT role FROM users WHERE id = $1`, [userId]);
    isAdmin = userRows.length > 0 && userRows[0].role === 'admin';
  }

  // 3. For admin → try admin scope first
  if (isAdmin) {
    const adminProviders = await dbQuery(
      `SELECT * FROM ai_providers WHERE scope = 'admin' AND is_enabled = true ORDER BY priority ASC`
    );
    if (adminProviders.length > 0) return adminProviders;
  }

  // 4. Try global scope (for all users)
  const globalProviders = await dbQuery(
    `SELECT * FROM ai_providers WHERE scope = 'global' AND is_enabled = true ORDER BY priority ASC`
  );
  return globalProviders;
};

// ─── Gemini adapter ────────────────────────────────────────────

const mapRoleToGeminiRole = role => (role === 'assistant' ? 'model' : 'user');

const buildGeminiPayload = (messages, modelStr) => {
  const systemMessage = messages.find(m => m.role === 'system');
  const isGemma = modelStr && modelStr.toLowerCase().includes('gemma');

  let conversation = messages.filter(m => m.role !== 'system');

  if (isGemma && systemMessage) {
    // Gemma doesn't support system instructions, prepend as very first user prompt
    if (conversation.length > 0 && conversation[0].role === 'user') {
      conversation[0].content = systemMessage.content + '\n\n' + conversation[0].content;
    } else {
      conversation = [{ role: 'user', content: systemMessage.content }, ...conversation];
    }
  }

  const contents = conversation.map(m => ({
    role: mapRoleToGeminiRole(m.role),
    parts: [{ text: m.content }]
  }));

  const payload = { contents };

  // Only use systemInstruction feature for non-gemma models (e.g. flash, pro)
  if (!isGemma && systemMessage) {
    payload.systemInstruction = { role: 'system', parts: [{ text: systemMessage.content }] };
  }

  // Inject Gemini Tools (Function Declarations format)
  const geminiTools = APP_AI_TOOLS.map(t => t.function);
  payload.tools = [{ functionDeclarations: geminiTools }];

  return payload;
};

const attemptGeminiRequest = async (provider, messages, signal) => {
  const model = provider.model.startsWith('models/') ? provider.model : `models/${provider.model}`;
  const baseUrl = provider.base_url || GEMINI_API_BASE;
  const url = `${baseUrl}/${model}:generateContent?key=${provider.api_key}`;

  const geminiPayload = buildGeminiPayload(messages, model);

  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(geminiPayload),
    signal
  });

  if (!response.ok) {
    const detail = await extractErrorDetail(response);
    throw new Error(`Gemini error (${response.status}): ${detail}`);
  }

  const data = await response.json();

  const part = data?.candidates?.[0]?.content?.parts?.[0];
  if (part?.functionCall) {
    return { type: 'tool_call', name: part.functionCall.name, args: part.functionCall.args };
  }
  return { type: 'text', content: data?.candidates?.[0]?.content?.parts?.map(p => p?.text ?? '').join('').trim() ?? '' };
};

// ─── OpenRouter adapter ────────────────────────────────────────

const buildOpenRouterPayload = (messages, model) => ({
  model,
  messages: messages.map(m => ({ role: m.role, content: m.content })),
  tools: APP_AI_TOOLS
});

const attemptOpenRouterRequest = async (provider, messages, signal) => {
  const baseUrl = provider.base_url || OPENROUTER_API_BASE;
  const url = `${baseUrl}/chat/completions`;

  const openRouterPayload = buildOpenRouterPayload(messages, provider.model);

  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${provider.api_key}`,
      'HTTP-Referer': `https://${process.env.FRONTEND_HOST || 'sapa.kemenkopmk.go.id'}`,
      'X-Title': 'SAPA AI'
    },
    body: JSON.stringify(openRouterPayload),
    signal
  });

  if (!response.ok) {
    const detail = await extractErrorDetail(response);
    throw new Error(`OpenRouter error (${response.status}): ${detail}`);
  }

  const data = await response.json();

  const message = data?.choices?.[0]?.message;
  if (message?.tool_calls && message.tool_calls.length > 0) {
    const call = message.tool_calls[0];
    try {
      return { type: 'tool_call', name: call.function.name, args: JSON.parse(call.function.arguments) };
    } catch (e) { /* ignore parse error, fallback to text */ }
  }
  return { type: 'text', content: message?.content?.trim() ?? '' };
};

// ─── Shared helpers ────────────────────────────────────────────

const extractErrorDetail = async (response) => {
  try {
    const body = await response.json();
    return body?.error?.message || JSON.stringify(body);
  } catch {
    try { return await response.text(); } catch { return 'Tidak dapat membaca detail error.'; }
  }
};

// ─── Groq adapter (OpenAI compatible) ──────────────────────────

const attemptGroqRequest = async (provider, messages, signal) => {
  const modelToUse = provider.model || 'llama3-8b-8192';
  const baseUrl = provider.base_url || GROQ_API_BASE;
  const timeoutMs = parseInt(provider.timeout_ms || '60000', 10);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  // Link signal with controller
  if (signal) {
    signal.addEventListener('abort', () => controller.abort());
  }

  const payload = {
    model: modelToUse,
    messages: messages.map(m => ({ role: m.role, content: m.content })),
    temperature: 0.2, // low temp for data tasks
    tools: APP_AI_TOOLS
  };

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${provider.api_key}`
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    clearTimeout(timeoutId);
    if (!response.ok) {
      throw new Error(await extractErrorDetail(response));
    }

    const data = await response.json();

    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`[AI-DEBUG] GROQ RAW RESPONSE:\n${JSON.stringify(data, null, 2)}`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    const message = data?.choices?.[0]?.message;
    if (message?.tool_calls && message.tool_calls.length > 0) {
      const call = message.tool_calls[0];
      try {
        return { type: 'tool_call', name: call.function.name, args: JSON.parse(call.function.arguments) };
      } catch (e) { }
    }
    if (message?.content) {
      return { type: 'text', content: message.content.trim() };
    }
    throw new Error('Respons API Groq tidak valid.');
  } catch (error) {
    clearTimeout(timeoutId);
    throw error;
  }
};

const normalizeOllamaBaseUrl = (baseUrl) => {
  const rawBaseUrl = (baseUrl || '').trim() || OLLAMA_API_BASE;
  const sanitized = rawBaseUrl.replace(/\/+$/, '');
  if (sanitized.endsWith('/v1')) return sanitized;
  if (sanitized.endsWith('/api')) return sanitized.replace(/\/api$/, '/v1');
  return `${sanitized}/v1`;
};

const attemptOllamaRequest = async (provider, messages, signal) => {
  const modelToUse = provider.model || 'gpt-oss:20b';
  const baseUrl = normalizeOllamaBaseUrl(provider.base_url);
  const timeoutMs = parseInt(provider.timeout_ms || '60000', 10);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  if (signal) {
    signal.addEventListener('abort', () => controller.abort());
  }

  const payload = {
    model: modelToUse,
    messages: messages.map(m => ({ role: m.role, content: m.content })),
    temperature: 0.2,
    tools: APP_AI_TOOLS
  };

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(provider.api_key ? { 'Authorization': `Bearer ${provider.api_key}` } : {})
      },
      body: JSON.stringify(payload),
      signal: controller.signal
    });

    clearTimeout(timeoutId);
    if (!response.ok) {
      throw new Error(await extractErrorDetail(response));
    }

    const data = await response.json();
    const message = data?.choices?.[0]?.message;
    if (message?.tool_calls && message.tool_calls.length > 0) {
      const call = message.tool_calls[0];
      try {
        return { type: 'tool_call', name: call.function.name, args: JSON.parse(call.function.arguments) };
      } catch (e) { }
    }
    if (message?.content) {
      return { type: 'text', content: message.content.trim() };
    }
    throw new Error('Respons API Ollama tidak valid.');
  } catch (error) {
    clearTimeout(timeoutId);
    throw error;
  }
};

const isRetryableError = (error) => {
  const msg = (error.message || '').toLowerCase();
  return (
    msg.includes('quota') || msg.includes('exceeded') ||
    msg.includes('rate') || msg.includes('429') ||
    msg.includes('503') || msg.includes('502') ||
    error.name === 'AbortError'
  );
};

const attemptProvider = async (provider, messages, signal) => {
  switch (provider.provider_type) {
    case 'gemini':
      return attemptGeminiRequest(provider, messages, signal);
    case 'openrouter':
      return attemptOpenRouterRequest(provider, messages, signal);
    case 'groq':
      return attemptGroqRequest(provider, messages, signal);
    case 'ollama':
      return attemptOllamaRequest(provider, messages, signal);
    default:
      throw new Error(`Provider type tidak dikenal: ${provider.provider_type}`);
  }
};

// ─── Tool Executor ─────────────────────────────────────────────

const executeTool = async (toolName, args, dbQuery, userId) => {
  try {
    if (toolName === 'query_database_kegiatan') {
      const effectiveDateExpr = `
        COALESCE(
          NULLIF(
            TRIM(
              CASE
                WHEN a.tanggal_realisasi ~ '^\\s*\\{' THEN COALESCE(a.tanggal_realisasi::jsonb ->> 'tanggal_mulai', '')
                ELSE a.tanggal_realisasi
              END
            ),
            ''
          ),
          NULLIF(TRIM(a.tanggal_mulai::text), ''),
          NULLIF(TRIM(a.tanggal_akhir::text), ''),
          NULLIF(TRIM(a.tanggal_rencana), ''),
          ''
        )
      `;

      let query = `
        WITH combined_activities AS (
          SELECT 
            a.id::text AS id, 
            a.user_id, 
            COALESCE(r.nama_kegiatan, a.nama) AS nama, 
            NULL AS status, 
            a.lokasi, 
            COALESCE(r.penyelenggara, a.penyelenggara) AS penyelenggara, 
            r.tanggal_realisasi, 
            TO_CHAR(a.agenda_mulai AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS tanggal_mulai, 
            TO_CHAR(a.agenda_akhir AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS tanggal_akhir, 
            r.tanggal_rencana, 
            r.tujuan_kegiatan, 
            a.unit_id 
          FROM activities a
          LEFT JOIN rkb_lkkb r ON a.id::text = r.id
        )
        SELECT
          a.id,
          a.nama AS kegiatan,
          a.status,
          ${effectiveDateExpr} AS tanggal,
          COALESCE(a.lokasi, '') AS lokasi,
          COALESCE(a.penyelenggara, '') AS penyelenggara,
          COALESCE(u.name, '') AS user_name,
          COALESCE(un.name, '') AS unit_name,
          COALESCE(SUM(al.jumlah), 0) AS total_anggaran,
          STRING_AGG(DISTINCT al.kode, ' | ') FILTER (WHERE COALESCE(al.kode, '') <> '') AS kode_anggaran,
          STRING_AGG(DISTINCT al.uraian, ' | ') FILTER (WHERE COALESCE(al.uraian, '') <> '') AS rincian_anggaran
        FROM combined_activities a
        LEFT JOIN allocations al ON al.activity_id = a.id
        LEFT JOIN users u ON a.user_id = u.id
        LEFT JOIN units un ON u.unit_id = un.id
        WHERE LEFT(COALESCE(${effectiveDateExpr}, ''), 4) = $1
      `;
      const params = [String(args.tahun)];
      let nextParam = 2;

      if (userId) {
        const userRows = await dbQuery(`SELECT role, unit_id FROM users WHERE id = $1`, [userId]);
        const user = userRows?.[0];

        if (user && user.role !== 'admin') {
          if (user.unit_id) {
            query += ` AND u.unit_id = $${nextParam++}`;
            params.push(user.unit_id);
          } else {
            query += ` AND a.user_id = $${nextParam++}`;
            params.push(userId);
          }
        }
      }

      if (args.unit_name && args.unit_name.toLowerCase() !== 'semua unit') {
        query += ` AND un.name ILIKE $${nextParam++}`;
        params.push(`%${args.unit_name}%`);
      }

      if (args.keyword) {
        query += ` AND (
          a.nama ILIKE $${nextParam}
          OR COALESCE(a.tujuan_kegiatan, '') ILIKE $${nextParam}
          OR COALESCE(a.penyelenggara, '') ILIKE $${nextParam}
          OR COALESCE(a.lokasi, '') ILIKE $${nextParam}
          OR COALESCE(al.kode, '') ILIKE $${nextParam}
          OR COALESCE(al.uraian, '') ILIKE $${nextParam}
        )`;
        params.push(`%${args.keyword}%`);
        nextParam += 1;
      }

      query += `
        GROUP BY a.id, a.nama, a.status, tanggal, a.lokasi, a.penyelenggara, u.name, un.name
        ORDER BY total_anggaran DESC, tanggal DESC NULLS LAST
        LIMIT $${nextParam}
      `;
      params.push(args.limit || 10);
      const rows = await dbQuery(query, params);
      return JSON.stringify(rows);
    }
    else if (toolName === 'query_database_pk') {
      let query = "SELECT id, unit_name, program, kegiatan_name, sasaran_strategis, sasaran_kinerja, target, satuan, anggaran_kegiatan FROM pk WHERE tahun = $1";
      let params = [args.tahun];
      let nextParam = 2;
      
      if (args.unit_name && args.unit_name.toLowerCase() !== 'semua unit') {
        query += ` AND unit_name ILIKE $${nextParam++}`;
        params.push(`%${args.unit_name}%`);
      }
      
      if (args.keyword) {
        query += ` AND (kegiatan_name ILIKE $${nextParam} OR sasaran_strategis ILIKE $${nextParam})`;
        params.push(`%${args.keyword}%`);
        nextParam++;
      }
      query += ` LIMIT $${nextParam}`;
      params.push(15);
      
      const rows = await dbQuery(query, params);
      return JSON.stringify(rows);
    }
    else if (toolName === 'query_database_rkakl') {
      let query = `
        WITH expanded_data AS (
          SELECT 
            pr.report_date,
            pr.unit_id,
            u.name AS unit_name,
            pr.user_id,
            (data_row->>0) AS kode,
            (data_row->>1) AS uraian,
            NULLIF(REGEXP_REPLACE(data_row->>2, '[^0-9.]', '', 'g'), '')::NUMERIC AS pagu,
            NULLIF(REGEXP_REPLACE(data_row->>6, '[^0-9.]', '', 'g'), '')::NUMERIC AS realisasi
          FROM processed_results pr
          LEFT JOIN units u ON pr.unit_id = u.id,
          LATERAL jsonb_array_elements(pr.processed_data) AS data_row
          WHERE EXTRACT(YEAR FROM pr.report_date)::TEXT = $1
      `;

      const params = [String(args.tahun)];
      let nextParam = 2;

      if (userId) {
        const userRows = await dbQuery(`SELECT role, unit_id FROM users WHERE id = $1`, [userId]);
        const user = userRows?.[0];

        if (user && user.role !== 'admin') {
          if (user.unit_id) {
            query += ` AND pr.unit_id = $${nextParam++}`;
            params.push(user.unit_id);
          } else {
            query += ` AND pr.user_id = $${nextParam++}`;
            params.push(userId);
          }
        }
      }

      query += `)
        SELECT kode, uraian, pagu, realisasi, (COALESCE(pagu, 0) - COALESCE(realisasi, 0)) AS sisa_anggaran, unit_name
        FROM expanded_data
        WHERE 1=1
      `;
      
      if (args.unit_name && args.unit_name.toLowerCase() !== 'semua unit') {
        query += ` AND unit_name ILIKE $${nextParam++}`;
        params.push(`%${args.unit_name}%`);
      }

      if (args.keyword) {
        query += ` AND (uraian ILIKE $${nextParam} OR kode ILIKE $${nextParam})`;
        params.push(`%${args.keyword}%`);
        nextParam += 1;
      }

      query += ` ORDER BY pagu DESC NULLS LAST LIMIT $${nextParam}`;
      params.push(args.limit || 15);

      const rows = await dbQuery(query, params);
      return JSON.stringify(rows);
    }
    return JSON.stringify({ error: `Tool ${toolName} not implemented` });
  } catch (err) {
    console.error(`[AI Tool] Error executing ${toolName}:`, err);
    return JSON.stringify({ error: err.message });
  }
};

// ─── Main entry point ──────────────────────────────────────────

/**
 * Send messages to AI, iterating through providers by priority.
 * @param {Array} messages - Chat messages
 * @param {string} [userId] - User ID for provider resolution
 */
export const fetchAiResponse = async (messages, userId, preferredProviderId = null) => {
  let providers = await loadProviders(userId);

  if (preferredProviderId) {
    const prefIdx = providers.findIndex(p => p.id === Number(preferredProviderId));
    if (prefIdx > -1) {
      const [pref] = providers.splice(prefIdx, 1);
      providers = [pref, ...providers];
    }
  }

  if (providers.length === 0) {
    throw new Error('Belum ada provider AI yang dikonfigurasi. Buka menu Pengaturan AI untuk menambahkan provider.');
  }

  let lastError = null;

  for (const provider of providers) {
    // Check rate limits if configured
    if (provider.rpm || provider.rpd) {
      try {
        const counts = await dbQuery(`
                SELECT 
                    (SELECT COUNT(*)::int FROM ai_request_logs WHERE provider_id = $1 AND request_time >= NOW() - INTERVAL '1 minute') as current_rpm,
                    (SELECT COUNT(*)::int FROM ai_request_logs WHERE provider_id = $1 AND request_time >= CURRENT_DATE) as current_rpd
            `, [provider.id]);

        if (counts.length > 0) {
          const { current_rpm, current_rpd } = counts[0];
          if (provider.rpm && current_rpm >= provider.rpm) {
            const err = new Error(`Limit rate API tercapai untuk model ${provider.model} (${provider.rpm} permintaan/menit).`);
            console.warn(`[AI] Provider "${provider.name}" gagal: ${err.message}`);
            lastError = err;
            continue;
          }
          if (provider.rpd && current_rpd >= provider.rpd) {
            const err = new Error(`Limit kuota harian tercapai untuk model ${provider.model} (${provider.rpd} permintaan/hari).`);
            console.warn(`[AI] Provider "${provider.name}" gagal: ${err.message}`);
            lastError = err;
            continue;
          }
        }
      } catch (dbErr) {
        console.error('[AI] Gagal mengecek limit penggunaan:', dbErr.message);
      }
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutMs = provider.timeout_ms || 60000;
    let timeoutId;

    if (controller) {
      timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    }

    try {
      const startTimeMs = performance.now();

      let currentMessages = [...messages];
      let aiResponse = await attemptProvider(provider, currentMessages, controller?.signal);
      let toolCallCount = 0;

      while (aiResponse?.type === 'tool_call' && toolCallCount < 3) {
        toolCallCount++;
        console.log(`[AI] Provider ${provider.name} called tool: ${aiResponse.name}`);

        const toolResult = await executeTool(aiResponse.name, aiResponse.args, dbQuery, userId);

        currentMessages.push({
          role: 'system',
          content: `DATA FROM DATABASE (${aiResponse.name}):\n${toolResult}\n\nUse this data to answer the user's question accurately. Do NOT quote the raw JSON, explain it naturally.`
        });

        // Let the AI read the DB results and answer
        aiResponse = await attemptProvider(provider, currentMessages, controller?.signal);
      }

      if (aiResponse?.type === 'tool_call') {
        throw new Error('Terlalu banyak pemanggilan tool database berturut-turut (>3).');
      }

      const endTimeMs = performance.now();
      const responseTimeMs = Math.round(endTimeMs - startTimeMs);
      if (timeoutId) clearTimeout(timeoutId);

      if (!aiResponse || !aiResponse.content) {
        throw new Error('Respon AI kosong.');
      }

      // Log successful usage with response time
      await dbQuery(`INSERT INTO ai_request_logs (provider_id, response_time_ms) VALUES ($1, $2)`, [provider.id, responseTimeMs])
        .catch(e => console.error("[AI] Gagal mencatat penggunaan:", e.message));

      lastSuccessfulModel = provider.model;
      lastSuccessfulProvider = provider.name;
      return aiResponse.content;
    } catch (error) {
      if (timeoutId) clearTimeout(timeoutId);
      const err = error instanceof Error ? error : new Error(String(error));
      lastError = err;

      console.warn(`[AI] Provider "${provider.name}" (${provider.provider_type}) gagal: ${err.message}`);

      if (isRetryableError(err)) {
        continue; // Try next provider
      }
      // Non-retryable error — still try next provider for resilience
      continue;
    }
  }

  if (lastError) {
    throw lastError;
  }
  throw new Error('Semua provider AI gagal memproses permintaan.');
};

/**
 * Quick test a provider configuration.
 */
export const testProvider = async (providerConfig) => {
  const testMessages = [
    { role: 'user', content: 'Respond with exactly: OK' }
  ];

  const controller = new AbortController();
  const timeoutMs = Math.min(providerConfig.timeout_ms || 15000, 15000);
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const result = await attemptProvider(providerConfig, testMessages, controller.signal);
    clearTimeout(timeoutId);

    let textResponse = '';
    if (result && result.type === 'text') {
      textResponse = result.content || '';
    } else if (result && result.type === 'tool_call') {
      textResponse = `[Berhasil merespon Tool Call: ${result.name}]`;
    } else {
      textResponse = String(result || '');
    }

    return { success: true, response: textResponse.substring(0, 100), model: providerConfig.model };
  } catch (error) {
    clearTimeout(timeoutId);
    return { success: false, error: error.message };
  }
};

export const getLastSuccessfulModel = () => lastSuccessfulModel;
export const getLastSuccessfulProvider = () => lastSuccessfulProvider;
