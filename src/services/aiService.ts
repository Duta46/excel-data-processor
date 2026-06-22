export type AiChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

let lastSuccessfulModel: string | null = 'backend-model';
let lastSuccessfulProvider: string | null = null;

export const getLastSuccessfulModel = (): string | null => lastSuccessfulModel;
export const getLastSuccessfulProvider = (): string | null => lastSuccessfulProvider;

const buildAiErrorMessage = (status: number, backendError?: string): string => {
  const technical = backendError?.trim();

  if (status === 504) {
    return `Server timeout (504): analisis AI melebihi batas waktu gateway. Coba lagi atau kurangi konteks dokumen.`;
  }
  if (status === 503) {
    return `Layanan AI tidak tersedia sementara (503). Coba beberapa saat lagi.`;
  }
  if (status === 502) {
    return `Gateway AI bermasalah (502). Backend tidak berhasil menerima respons valid dari layanan AI.`;
  }
  if (status === 429) {
    return `Permintaan ke AI terlalu banyak (429). Tunggu sebentar lalu coba lagi.`;
  }
  if (status === 401 || status === 403) {
    return `Akses ke layanan AI ditolak (${status}). Periksa konfigurasi API key dan izin layanan.`;
  }
  if (status >= 500) {
    return `Terjadi gangguan di server AI (${status}).${technical ? ` Detail: ${technical}` : ''}`;
  }
  if (status >= 400) {
    return `Permintaan ke layanan AI gagal (${status}).${technical ? ` Detail: ${technical}` : ''}`;
  }
  return technical || `Server error: ${status}`;
};

export type ActiveAiProvider = {
  id: number;
  name: string;
  model: string;
  provider_type: string;
};

export const getActiveProviders = async (userId: string): Promise<ActiveAiProvider[]> => {
  try {
    const response = await fetch(`/api/ai/active-providers?userId=${encodeURIComponent(userId)}`);
    if (!response.ok) return [];
    return await response.json();
  } catch (error) {
    console.error('Failed to fetch active providers:', error);
    return [];
  }
};

export const fetchAiResponse = async (
  messages: AiChatMessage[],
  userId?: string,
  preferredProviderId?: number | null
): Promise<string> => {
  const requestStart = performance.now();
  const totalInputChars = messages.reduce((sum, message) => sum + (message.content?.length || 0), 0);

  try {
    const response = await fetch('/api/ai/generate', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ messages, userId, preferredProviderId }),
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      const backendError = typeof errorData?.error === 'string' ? errorData.error : '';
      throw new Error(buildAiErrorMessage(response.status, backendError));
    }

    const data = await response.json();
    if (typeof data?.model === 'string' && data.model.trim()) {
      lastSuccessfulModel = data.model.trim();
    }
    if (typeof data?.provider === 'string' && data.provider.trim()) {
      lastSuccessfulProvider = data.provider.trim();
    }
    const elapsedMs = performance.now() - requestStart;
    const outputChars = typeof data?.content === 'string' ? data.content.length : 0;
    return data.content;
  } catch (error) {
    const elapsedMs = performance.now() - requestStart;
    if (error instanceof TypeError && /fetch/i.test(error.message)) {
      throw new Error('Koneksi ke server AI gagal. Periksa jaringan atau status server lalu coba lagi.');
    }
    throw error instanceof Error ? error : new Error('Failed to fetch AI response');
  }
};
