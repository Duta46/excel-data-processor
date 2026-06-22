import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../contexts/AuthContext';
import {
  getAiProviders,
  addAiProvider,
  cloneAiProvider,
  updateAiProvider,
  deleteAiProvider,
  reorderAiProviders,
  testAiProvider,
  testAiProviderConfig,
  fetchAiModels,
  type AiProvider,
} from '../services/apiService';

type StatusMessage = {
  type: 'success' | 'error' | 'warning';
  message: string;
};

type ProviderForm = {
  name: string;
  provider_type: 'gemini' | 'openrouter' | 'groq' | 'ollama';
  api_key: string;
  model: string;
  base_url: string;
  timeout_ms: number;
  rpm?: number | '';
  rpd?: number | '';
};

const EMPTY_FORM: ProviderForm = {
  name: '',
  provider_type: 'gemini',
  api_key: '',
  model: '',
  base_url: '',
  timeout_ms: 60000,
  rpm: '',
  rpd: '',
};

const isLocalOllamaBaseUrl = (baseUrl: string) => {
  const normalized = baseUrl.trim().toLowerCase();
  return (
    normalized.includes('localhost') ||
    normalized.includes('127.0.0.1') ||
    normalized.includes('0.0.0.0')
  );
};

const requiresApiKey = (providerType: ProviderForm['provider_type'], baseUrl: string) => {
  if (providerType === 'ollama') return false;
  return true;
};

// ─── Model Selector with live fetch ────────────────────────

const ModelSelector: React.FC<{
  providerType: string;
  apiKey: string;
  value: string;
  onChange: (model: string) => void;
  placeholder?: string;
  providerId?: number; // Pass if editing an existing provider
  baseUrl?: string;
}> = ({ providerType, apiKey, value, onChange, placeholder, providerId, baseUrl }) => {
  const [models, setModels] = useState<{ id: string; name: string; description?: string }[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showList, setShowList] = useState(false);
  const [search, setSearch] = useState('');

  const handleFetchModels = async () => {
    // Optional: If adding a NEW provider and API key is empty, warn user
    if (
      !providerId &&
      requiresApiKey(providerType as ProviderForm['provider_type'], baseUrl || '') &&
      !apiKey.trim()
    ) {
      setError('Masukkan API Key terlebih dahulu');
      setTimeout(() => setError(''), 3000);
      return;
    }

    setLoading(true);
    setError('');
    try {
      const data = await fetchAiModels(providerType, apiKey, providerId, baseUrl);
      setModels(data);
      setShowList(true);
      setSearch('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat model');
      setTimeout(() => setError(''), 4000);
    } finally {
      setLoading(false);
    }
  };

  const filtered = models.filter(
    m =>
      m.id.toLowerCase().includes(search.toLowerCase()) ||
      (m.name && m.name.toLowerCase().includes(search.toLowerCase()))
  );

  return (
    <div className="relative col-span-1 sm:col-span-2">
      <label className="mb-1 block text-xs font-medium text-gray-600 dark:text-slate-400">
        Model *
      </label>
      <div className="flex gap-2">
        <input
          type="text"
          value={value}
          onChange={e => onChange(e.target.value)}
          placeholder={placeholder || 'Ketik ID model secara manual...'}
          className="flex-1 rounded-lg border px-3 py-2 text-sm font-mono focus:border-indigo-400 focus:ring-2 focus:ring-indigo-200 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-indigo-500/30"
        />
        <button
          type="button"
          onClick={handleFetchModels}
          disabled={loading}
          className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-sm text-indigo-700 transition hover:bg-indigo-100 disabled:opacity-50 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200 dark:hover:bg-indigo-500/20"
        >
          {loading ? (
            <svg
              className="animate-spin h-4 w-4 text-indigo-700"
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
            >
              <circle
                className="opacity-25"
                cx="12"
                cy="12"
                r="10"
                stroke="currentColor"
                strokeWidth="4"
              ></circle>
              <path
                className="opacity-75"
                fill="currentColor"
                d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
              ></path>
            </svg>
          ) : (
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </svg>
          )}
          Muat Model
        </button>
      </div>
      {error && <span className="text-xs text-red-500 mt-1 block">{error}</span>}

      {showList && models.length > 0 && (
        <div className="absolute z-10 mt-1 flex max-h-60 w-full flex-col overflow-hidden rounded-lg border border-gray-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900 dark:shadow-2xl">
          <div className="flex items-center justify-between border-b border-gray-200 bg-gray-50 p-2 dark:border-slate-700 dark:bg-slate-950">
            <span className="text-xs font-semibold text-gray-500 dark:text-slate-400">
              Pilih Model ({models.length})
            </span>
            <button
              type="button"
              onClick={() => setShowList(false)}
              className="text-gray-400 hover:text-gray-600 dark:text-slate-500 dark:hover:text-slate-200"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>
          {models.length > 8 && (
            <div className="border-b border-gray-200 p-2 dark:border-slate-700">
              <input
                type="text"
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Cari model..."
                className="w-full rounded-md border px-2.5 py-1.5 text-sm focus:border-indigo-400 focus:ring-1 focus:ring-indigo-200 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-indigo-500/30"
                autoFocus
              />
            </div>
          )}
          <div className="overflow-y-auto">
            {filtered.length === 0 ? (
              <div className="px-3 py-4 text-center text-sm text-gray-400 dark:text-slate-500">
                Tidak ada model cocok
              </div>
            ) : (
              filtered.map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onChange(m.id);
                    setShowList(false);
                  }}
                  className={`w-full px-3 py-2 text-left text-sm transition hover:bg-indigo-50 dark:hover:bg-indigo-500/10 ${
                    value === m.id
                      ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-200'
                      : 'text-gray-700 dark:text-slate-300'
                  }`}
                >
                  <span className="font-mono">{m.id}</span>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ─── Provider Card ─────────────────────────────────────────

const ProviderCard: React.FC<{
  provider: AiProvider;
  index: number;
  total: number;
  userId: string;
  onRefresh: () => void;
  handleDragStart: (e: React.DragEvent<HTMLDivElement>, index: number) => void;
  handleDragOver: (e: React.DragEvent<HTMLDivElement>, index: number) => void;
  handleDragEnd: () => void;
  isDragging: boolean;
}> = ({
  provider,
  index,
  total,
  userId,
  onRefresh,
  handleDragStart,
  handleDragOver,
  handleDragEnd,
  isDragging,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editForm, setEditForm] = useState<ProviderForm>(EMPTY_FORM);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<StatusMessage | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [status, setStatus] = useState<StatusMessage | null>(null);

  const startEdit = () => {
    setEditForm({
      name: provider.name,
      provider_type: provider.provider_type,
      api_key: '',
      model: provider.model,
      base_url: provider.base_url || '',
      timeout_ms: provider.timeout_ms || 60000,
      rpm: provider.rpm || '',
      rpd: provider.rpd || '',
    });
    setIsEditing(true);
    setStatus(null);
    setTestResult(null);
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testAiProvider(provider.id, userId);
      setTestResult(
        result.success
          ? { type: 'success', message: `Koneksi berhasil! Respons: "${result.response}"` }
          : { type: 'error', message: `Gagal: ${result.error}` }
      );
    } catch {
      setTestResult({ type: 'error', message: 'Gagal menguji koneksi.' });
    }
    setTesting(false);
  };

  const handleToggle = async () => {
    try {
      await updateAiProvider(provider.id, userId, { is_enabled: !provider.is_enabled });
      onRefresh();
    } catch {
      setStatus({ type: 'error', message: 'Gagal mengubah status provider.' });
    }
  };

  const handleSave = async () => {
    if (!editForm.name || !editForm.model) {
      setStatus({ type: 'error', message: 'Nama dan Model wajib diisi.' });
      return;
    }
    setSaving(true);
    setStatus(null);
    try {
      const updates: Record<string, unknown> = {
        name: editForm.name,
        provider_type: editForm.provider_type,
        model: editForm.model,
        base_url: editForm.base_url || null,
        timeout_ms: editForm.timeout_ms,
        rpm: editForm.rpm || undefined,
        rpd: editForm.rpd || undefined,
      };
      if (editForm.api_key.trim()) {
        updates.api_key = editForm.api_key;
      }
      await updateAiProvider(provider.id, userId, updates);
      setIsEditing(false);
      onRefresh();
    } catch (err) {
      setStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menyimpan.',
      });
    }
    setSaving(false);
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteAiProvider(provider.id, userId);
      onRefresh();
    } catch (err) {
      setStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menghapus.',
      });
      setDeleting(false);
    }
  };

  const providerTypeLabel =
    provider.provider_type === 'gemini'
      ? 'Google Gemini'
      : provider.provider_type === 'groq'
        ? 'Groq'
        : provider.provider_type === 'ollama'
          ? 'Ollama'
          : 'OpenRouter';
  const providerColor =
    provider.provider_type === 'gemini'
      ? 'blue'
      : provider.provider_type === 'groq'
        ? 'orange'
        : provider.provider_type === 'ollama'
          ? 'emerald'
          : 'purple';

  return (
    <div
      draggable
      onDragStart={e => handleDragStart(e, index)}
      onDragOver={e => handleDragOver(e, index)}
      onDragEnd={handleDragEnd}
      className={`relative ${confirmDelete || isEditing ? 'z-20' : 'z-10'} rounded-lg border p-4 space-y-3 transition transform ${provider.is_enabled ? 'bg-white border-gray-200 dark:bg-slate-900 dark:border-slate-700' : 'bg-gray-50 border-gray-200 opacity-70 dark:bg-slate-950/70 dark:border-slate-800'} ${isDragging ? 'opacity-50 scale-[0.98]' : 'hover:border-indigo-300 dark:hover:border-indigo-500/40'}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0 flex-1">
          <div
            className=" -ml-1.5 cursor-grab rounded p-1.5 text-gray-400 hover:bg-indigo-50 hover:text-indigo-600 active:cursor-grabbing dark:text-slate-500 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-200"
            title="Tahan dan geser kotak ini untuk mengubah urutan"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 8h16M4 16h16"
              />
            </svg>
          </div>
          <span className="w-4 select-none text-center font-mono text-lg text-gray-300 dark:text-slate-600">
            {index + 1}
          </span>
          <div className="min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <h3 className="truncate font-semibold text-gray-800 dark:text-slate-100">
                {provider.name}
              </h3>
              <span
                className={`px-2 py-0.5 text-[10px] font-bold tracking-wider rounded-full bg-${providerColor}-100 text-${providerColor}-700`}
              >
                {providerTypeLabel}
              </span>

              {/* Metrics on the right side of the name */}
              <div className="ml-1 flex items-center gap-3 text-xs text-gray-500 dark:text-slate-400">
                <span className="flex items-center gap-1.5 cursor-help" title="Rata-rata Respon">
                  <svg
                    className="h-4 w-4 text-gray-400 dark:text-slate-500"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                  {provider.avg_response_time_ms ? (
                    <span className="font-medium text-gray-600 dark:text-slate-300">{`${(provider.avg_response_time_ms / 1000).toFixed(2)}s`}</span>
                  ) : (
                    '-'
                  )}
                </span>
                {(provider.rpm ||
                  (provider.current_rpm !== undefined && provider.current_rpm > 0)) && (
                  <span
                    className="flex items-center gap-1.5 cursor-help"
                    title="RPM (Requests Per Minute)"
                  >
                    <svg
                      className="w-4 h-4 text-indigo-400"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M13 10V3L4 14h7v7l9-11h-7z"
                      />
                    </svg>
                    <span className="font-medium text-gray-600 dark:text-slate-300">
                      {provider.current_rpm || 0}
                      {provider.rpm ? (
                        <span className="font-normal text-gray-400 dark:text-slate-500">
                          {' '}
                          / {provider.rpm}
                        </span>
                      ) : (
                        ''
                      )}
                    </span>
                  </span>
                )}
                {(provider.rpd ||
                  (provider.current_rpd !== undefined && provider.current_rpd > 0)) && (
                  <span
                    className="flex items-center gap-1.5 cursor-help"
                    title="RPD (Requests Per Day)"
                  >
                    <svg
                      className="w-4 h-4 text-emerald-400"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                      />
                    </svg>
                    <span className="font-medium text-gray-600 dark:text-slate-300">
                      {provider.current_rpd || 0}
                      {provider.rpd ? (
                        <span className="font-normal text-gray-400 dark:text-slate-500">
                          {' '}
                          / {provider.rpd}
                        </span>
                      ) : (
                        ''
                      )}
                    </span>
                  </span>
                )}
              </div>
            </div>
            <p className="mt-0.5 flex items-center gap-1.5 truncate text-xs text-gray-500 dark:text-slate-400">
              <span className="font-medium">Model:</span>{' '}
              <span className="font-mono">{provider.model}</span>
              <span>•</span>
              <span>API Key: {provider.api_key_preview}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center space-x-1 shrink-0">
          {/* Actions */}
          {!isEditing && (
            <>
              <button
                onClick={handleToggle}
                title={provider.is_enabled ? 'Nonaktifkan' : 'Aktifkan'}
                className={`rounded p-1.5 transition ${provider.is_enabled ? 'text-green-600 hover:bg-green-50 dark:text-green-300 dark:hover:bg-green-500/10' : 'text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200'}`}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  {provider.is_enabled ? (
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2.5}
                      d="M5 13l4 4L19 7"
                    />
                  ) : (
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636"
                    />
                  )}
                </svg>
              </button>
              <button
                onClick={startEdit}
                className="rounded p-1.5 text-blue-600 transition hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
                title="Edit Provider"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                  />
                </svg>
              </button>
              <div className="relative">
                <button
                  onClick={() => setConfirmDelete(!confirmDelete)}
                  className="rounded p-1.5 text-red-500 transition hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-500/10"
                  title="Hapus"
                >
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                    />
                  </svg>
                </button>
                {confirmDelete && (
                  <div className="absolute right-0 top-full z-10 mt-1 flex w-40 flex-col gap-2 rounded-lg border border-gray-200 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                    <p className="text-center text-xs text-gray-700 dark:text-slate-300">
                      Yakin hapus?
                    </p>
                    <div className="flex gap-1 justify-center">
                      <button
                        onClick={() => setConfirmDelete(false)}
                        className="rounded border border-gray-300 px-2 py-1 text-xs hover:bg-gray-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Batal
                      </button>
                      <button
                        onClick={handleDelete}
                        disabled={deleting}
                        className="px-2 py-1 text-xs bg-red-500 text-white rounded hover:bg-red-600 disabled:opacity-50"
                      >
                        Hapus
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {isEditing && (
        <div className="mt-4 space-y-3 border-t border-gray-100 pt-4 dark:border-slate-800">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Nama Provider</label>
              <input
                type="text"
                value={editForm.name}
                onChange={e => setEditForm(f => ({ ...f, name: e.target.value }))}
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Tipe</label>
              <select
                value={editForm.provider_type}
                onChange={e =>
                  setEditForm(f => ({
                    ...f,
                    provider_type: e.target.value as 'gemini' | 'openrouter' | 'groq' | 'ollama',
                    model: '',
                  }))
                }
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              >
                <option value="gemini">Google Gemini</option>
                <option value="openrouter">OpenRouter</option>
                <option value="groq">Groq (Llama, Mixtral)</option>
                <option value="ollama">Ollama</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                API Key <span className="text-gray-400">(kosongkan jika tidak diubah)</span>
              </label>
              <input
                type="password"
                value={editForm.api_key}
                onChange={e => setEditForm(f => ({ ...f, api_key: e.target.value }))}
                placeholder={provider.api_key_preview || '••••'}
                className="w-full px-3 py-2 border rounded-lg text-sm font-mono focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              />
            </div>
            <ModelSelector
              providerType={editForm.provider_type}
              apiKey={editForm.api_key}
              value={editForm.model}
              onChange={model => setEditForm(f => ({ ...f, model }))}
              providerId={provider.id}
              baseUrl={editForm.base_url}
            />
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Base URL <span className="text-gray-400">(opsional)</span>
              </label>
              <input
                type="text"
                value={editForm.base_url}
                onChange={e => setEditForm(f => ({ ...f, base_url: e.target.value }))}
                placeholder={
                  provider.provider_type === 'openrouter'
                    ? 'https://openrouter.ai/api/v1'
                    : provider.provider_type === 'ollama'
                      ? 'https://ollama.com atau http://localhost:11434'
                      : 'Default'
                }
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Timeout (ms)</label>
              <input
                type="number"
                value={editForm.timeout_ms}
                onChange={e =>
                  setEditForm(f => ({ ...f, timeout_ms: Number(e.target.value) || 60000 }))
                }
                min={5000}
                max={300000}
                step={1000}
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              />
            </div>
            <div>
              <label
                className="block text-xs font-medium text-gray-600 mb-1"
                title="Requests per minute"
              >
                PM <span className="text-gray-400">(opsional)</span>
              </label>
              <input
                type="number"
                value={editForm.rpm === '' ? '' : editForm.rpm}
                onChange={e =>
                  setEditForm(f => ({
                    ...f,
                    rpm: e.target.value === '' ? '' : Number(e.target.value),
                  }))
                }
                min={1}
                placeholder="Limit per menit"
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              />
            </div>
            <div>
              <label
                className="block text-xs font-medium text-gray-600 mb-1"
                title="Requests per day"
              >
                RPD <span className="text-gray-400">(opsional)</span>
              </label>
              <input
                type="number"
                value={editForm.rpd === '' ? '' : editForm.rpd}
                onChange={e =>
                  setEditForm(f => ({
                    ...f,
                    rpd: e.target.value === '' ? '' : Number(e.target.value),
                  }))
                }
                min={1}
                placeholder="Limit per hari"
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              />
            </div>
          </div>

          {status && (
            <div
              className={`rounded-lg px-3 py-2 text-sm ${status.type === 'error' ? 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-200' : 'bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-200'}`}
            >
              {status.message}
            </div>
          )}
          {testResult && (
            <div
              className={`rounded-lg px-3 py-2 text-sm ${testResult.type === 'success' ? 'border border-green-200 bg-green-50 text-green-700 dark:border-green-500/30 dark:bg-green-500/10 dark:text-green-200' : 'border border-red-200 bg-red-50 text-red-600 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200'}`}
            >
              {testResult.message}
            </div>
          )}

          <div className="flex gap-2 justify-end pt-2">
            <button
              onClick={() => setIsEditing(false)}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              onClick={handleTest}
              disabled={testing}
              className="px-4 py-2 text-sm rounded-lg border border-indigo-300 text-indigo-600 hover:bg-indigo-50 disabled:opacity-50"
            >
              {testing ? 'Menguji...' : '⚡ Test Koneksi'}
            </button>
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

// ─── Provider List Section ─────────────────────────────────

const ProviderSection: React.FC<{
  title: string;
  description: string;
  scope: string;
  userId: string;
  icon: React.ReactNode;
  colorClass: string;
}> = ({ title, description, scope, userId, icon, colorClass }) => {
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [adminProviders, setAdminProviders] = useState<AiProvider[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [addForm, setAddForm] = useState<ProviderForm>(EMPTY_FORM);
  const [addStatus, setAddStatus] = useState<StatusMessage | null>(null);
  const [adding, setAdding] = useState(false);
  const [testingNew, setTestingNew] = useState(false);
  const [testNewResult, setTestNewResult] = useState<StatusMessage | null>(null);
  const [loadingAdminProviders, setLoadingAdminProviders] = useState(false);
  const [cloningProviderId, setCloningProviderId] = useState<number | null>(null);
  const [draggingIndex, setDraggingIndex] = useState<number | null>(null);

  const draggedItem = useRef<number | null>(null);
  const dragOverItem = useRef<number | null>(null);

  const loadProviders = useCallback(async () => {
    try {
      const data = await getAiProviders(scope, userId);
      setProviders(data);
    } catch (error) {
      console.error('Failed to load providers:', error);
    } finally {
      setLoading(false);
    }
  }, [userId, scope]);

  useEffect(() => {
    loadProviders();
  }, [loadProviders]);

  useEffect(() => {
    if (scope !== 'global' || !showAddForm) return;

    const loadAdminProviders = async () => {
      setLoadingAdminProviders(true);
      try {
        const data = await getAiProviders('admin', userId);
        setAdminProviders(data);
      } catch (error) {
        console.error('Failed to load admin providers:', error);
      } finally {
        setLoadingAdminProviders(false);
      }
    };

    loadAdminProviders();
  }, [scope, showAddForm, userId]);

  const handleTestNew = async () => {
    const apiKeyRequired = requiresApiKey(addForm.provider_type, addForm.base_url);
    if ((apiKeyRequired && !addForm.api_key) || !addForm.model) {
      setTestNewResult({
        type: 'error',
        message: `${apiKeyRequired ? 'API Key dan ' : ''}Model wajib diisi untuk test.`,
      });
      return;
    }
    setTestingNew(true);
    setTestNewResult(null);
    try {
      const result = await testAiProviderConfig(userId, {
        provider_type: addForm.provider_type,
        api_key: addForm.api_key,
        model: addForm.model,
        base_url: addForm.base_url || undefined,
        timeout_ms: addForm.timeout_ms,
      });
      setTestNewResult(
        result.success
          ? { type: 'success', message: `Berhasil! Respons: "${result.response}"` }
          : { type: 'error', message: `Gagal: ${result.error}` }
      );
    } catch {
      setTestNewResult({ type: 'error', message: 'Gagal menguji koneksi.' });
    }
    setTestingNew(false);
  };

  const handleAdd = async () => {
    const apiKeyRequired = requiresApiKey(addForm.provider_type, addForm.base_url);
    if (!addForm.name || !addForm.model || (apiKeyRequired && !addForm.api_key)) {
      setAddStatus({
        type: 'error',
        message: `Nama, ${apiKeyRequired ? 'API Key, dan ' : ''}Model wajib diisi.`,
      });
      return;
    }
    setAdding(true);
    setAddStatus(null);
    try {
      await addAiProvider(userId, {
        scope,
        name: addForm.name,
        provider_type: addForm.provider_type,
        api_key: addForm.api_key,
        model: addForm.model,
        base_url: addForm.base_url || undefined,
        timeout_ms: addForm.timeout_ms,
        rpm: addForm.rpm || undefined,
        rpd: addForm.rpd || undefined,
      });
      setShowAddForm(false);
      setAddForm(EMPTY_FORM);
      setTestNewResult(null);
      loadProviders();
    } catch (err) {
      setAddStatus({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal menambah provider.',
      });
    }
    setAdding(false);
  };

  const handleCloneFromAdmin = async (providerId: number) => {
    setCloningProviderId(providerId);
    setAddStatus(null);
    setTestNewResult(null);
    try {
      await cloneAiProvider(userId, providerId, scope);
      setShowAddForm(false);
      setAddForm(EMPTY_FORM);
      await loadProviders();
    } catch (err) {
      setAddStatus({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Gagal menyalin provider dari konfigurasi admin.',
      });
    } finally {
      setCloningProviderId(null);
    }
  };

  // --- Drag and Drop Logic ---
  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    draggedItem.current = index;
    setDraggingIndex(index);
    e.dataTransfer.effectAllowed = 'move';
    // To make drag image look clean, we can optionally use setDragImage
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>, index: number) => {
    e.preventDefault(); // Necessary to allow dropping
    e.dataTransfer.dropEffect = 'move';

    if (draggedItem.current === null) return;
    if (draggedItem.current !== index) {
      const newProviders = [...providers];
      const draggedProvider = newProviders[draggedItem.current];
      newProviders.splice(draggedItem.current, 1);
      newProviders.splice(index, 0, draggedProvider);
      draggedItem.current = index;
      setDraggingIndex(index);
      setProviders(newProviders);
    }
  };

  const handleDragEnd = async () => {
    draggedItem.current = null;
    dragOverItem.current = null;
    setDraggingIndex(null);

    // Save new order to backend
    const orderedIds = providers.map(p => p.id);
    try {
      await reorderAiProviders(userId, scope, orderedIds);
    } catch (error) {
      console.error('Failed to save order', error);
      loadProviders(); // Revert on failure
    }
  };

  return (
    <section className="space-y-4 rounded-xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:shadow-none">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className={`${colorClass} rounded-lg p-2`}>{icon}</div>
          <div>
            <h2 className="text-lg font-semibold text-gray-900 dark:text-slate-100">{title}</h2>
            <p className="text-sm text-gray-500 dark:text-slate-400">{description}</p>
          </div>
        </div>
        <button
          onClick={() => {
            setShowAddForm(true);
            setAddForm(EMPTY_FORM);
            setAddStatus(null);
            setTestNewResult(null);
          }}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 transition"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          Tambah
        </button>
      </div>

      {/* Info banner */}
      {providers.length > 1 && (
        <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200">
          💡 Klik tahan dan geser kotak tabel provider untuk mengatur prioritas urutan.
        </div>
      )}

      {/* Loading */}
      {loading && (
        <p className="py-4 text-center text-sm text-gray-400 dark:text-slate-500">Memuat...</p>
      )}

      {/* Empty state */}
      {!loading && providers.length === 0 && !showAddForm && (
        <div className="py-8 text-center text-gray-400 dark:text-slate-500">
          <svg
            className="w-12 h-12 mx-auto mb-3 opacity-40"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
            />
          </svg>
          <p className="text-sm">Belum ada provider AI dikonfigurasi.</p>
          <p className="text-xs mt-1">Klik "Tambah" untuk menambahkan provider.</p>
        </div>
      )}

      {/* Provider list with Native HTML5 Drag & Drop */}
      {!loading && (
        <div className="space-y-3 relative min-h-[50px]">
          {providers.map((p, idx) => (
            <ProviderCard
              key={p.id}
              provider={p}
              index={idx}
              total={providers.length}
              userId={userId}
              onRefresh={loadProviders}
              handleDragStart={handleDragStart}
              handleDragOver={handleDragOver}
              handleDragEnd={handleDragEnd}
              isDragging={draggingIndex === idx}
            />
          ))}
        </div>
      )}

      {/* Add form */}
      {showAddForm && (
        <div className="space-y-3 rounded-lg border-2 border-dashed border-indigo-200 bg-indigo-50/30 p-4 dark:border-indigo-500/30 dark:bg-indigo-500/10">
          <h3 className="font-medium text-gray-800 dark:text-slate-100">Tambah Provider Baru</h3>

          {scope === 'global' && (
            <div className="space-y-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-500/30 dark:bg-emerald-500/10">
              <div>
                <h4 className="text-sm font-medium text-emerald-900 dark:text-emerald-200">
                  Gunakan layanan dari Konfigurasi AI Admin
                </h4>
                <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
                  Pilih provider yang sudah terdaftar di panel admin untuk langsung dipakai sebagai
                  default semua user.
                </p>
              </div>

              {loadingAdminProviders && (
                <p className="text-sm text-emerald-700 dark:text-emerald-300">
                  Memuat layanan admin...
                </p>
              )}

              {!loadingAdminProviders && adminProviders.length === 0 && (
                <p className="text-sm text-emerald-700 dark:text-emerald-300">
                  Belum ada layanan di Konfigurasi AI Admin.
                </p>
              )}

              {!loadingAdminProviders && adminProviders.length > 0 && (
                <div className="space-y-2">
                  {adminProviders.map(provider => (
                    <div
                      key={provider.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-white px-3 py-2 dark:border-emerald-500/30 dark:bg-slate-950/80"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-gray-900 dark:text-slate-100">
                          {provider.name}
                        </p>
                        <p className="truncate text-xs text-gray-500 dark:text-slate-400">
                          {provider.provider_type} •{' '}
                          <span className="font-mono">{provider.model}</span>
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCloneFromAdmin(provider.id)}
                        disabled={cloningProviderId === provider.id}
                        className="shrink-0 rounded-lg border border-emerald-300 px-3 py-1.5 text-sm font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200 dark:hover:bg-emerald-500/20"
                      >
                        {cloningProviderId === provider.id ? 'Menyalin...' : 'Gunakan'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {scope === 'global' && (
            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-indigo-200" />
              <span className="text-xs font-medium uppercase tracking-wide text-indigo-400 dark:text-indigo-300">
                atau tambah manual
              </span>
              <div className="h-px flex-1 bg-indigo-200" />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Nama Provider *
              </label>
              <input
                type="text"
                value={addForm.name}
                onChange={e => setAddForm(f => ({ ...f, name: e.target.value }))}
                placeholder="Contoh: Gemini Flash"
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Tipe Provider *
              </label>
              <select
                value={addForm.provider_type}
                onChange={e =>
                  setAddForm(f => ({
                    ...f,
                    provider_type: e.target.value as 'gemini' | 'openrouter' | 'groq' | 'ollama',
                    model: '',
                  }))
                }
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              >
                <option value="gemini">Google Gemini</option>
                <option value="openrouter">OpenRouter</option>
                <option value="groq">Groq (Llama, Mixtral)</option>
                <option value="ollama">Ollama</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                API Key{' '}
                {requiresApiKey(addForm.provider_type, addForm.base_url) ? (
                  '*'
                ) : (
                  <span className="text-gray-400">(opsional untuk Ollama)</span>
                )}
              </label>
              <input
                type="password"
                value={addForm.api_key}
                onChange={e => setAddForm(f => ({ ...f, api_key: e.target.value }))}
                placeholder={
                  requiresApiKey(addForm.provider_type, addForm.base_url)
                    ? 'Masukkan API key'
                    : 'Kosongkan jika pakai Ollama'
                }
                className="w-full px-3 py-2 border rounded-lg text-sm font-mono focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              />
            </div>
            <ModelSelector
              providerType={addForm.provider_type}
              apiKey={addForm.api_key}
              value={addForm.model}
              onChange={model => setAddForm(f => ({ ...f, model }))}
              baseUrl={addForm.base_url}
              placeholder={
                addForm.provider_type === 'gemini'
                  ? 'gemini-2.0-flash'
                  : addForm.provider_type === 'groq'
                    ? 'llama3-8b-8192'
                    : addForm.provider_type === 'ollama'
                      ? 'qwen3-coder:480b atau gpt-oss:20b'
                      : 'google/gemini-2.0-flash-001'
              }
            />
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">
                Base URL <span className="text-gray-400">(opsional)</span>
              </label>
              <input
                type="text"
                value={addForm.base_url}
                onChange={e => setAddForm(f => ({ ...f, base_url: e.target.value }))}
                placeholder={
                  addForm.provider_type === 'ollama'
                    ? 'https://ollama.com atau http://localhost:11434'
                    : 'Default'
                }
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              />
              {addForm.provider_type === 'ollama' && (
                  <p className="mt-1 text-xs text-emerald-600 dark:text-emerald-300">
                    Ollama terdeteksi, API key tidak diperlukan.
                  </p>
                )}
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">Timeout (ms)</label>
              <input
                type="number"
                value={addForm.timeout_ms}
                onChange={e =>
                  setAddForm(f => ({ ...f, timeout_ms: Number(e.target.value) || 60000 }))
                }
                min={5000}
                max={300000}
                step={1000}
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              />
            </div>
            <div>
              <label
                className="block text-xs font-medium text-gray-600 mb-1"
                title="Requests per minute"
              >
                PM <span className="text-gray-400">(opsional)</span>
              </label>
              <input
                type="number"
                value={addForm.rpm === '' ? '' : addForm.rpm}
                onChange={e =>
                  setAddForm(f => ({
                    ...f,
                    rpm: e.target.value === '' ? '' : Number(e.target.value),
                  }))
                }
                min={1}
                placeholder="Limit per menit"
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              />
            </div>
            <div>
              <label
                className="block text-xs font-medium text-gray-600 mb-1"
                title="Requests per day"
              >
                RPD <span className="text-gray-400">(opsional)</span>
              </label>
              <input
                type="number"
                value={addForm.rpd === '' ? '' : addForm.rpd}
                onChange={e =>
                  setAddForm(f => ({
                    ...f,
                    rpd: e.target.value === '' ? '' : Number(e.target.value),
                  }))
                }
                min={1}
                placeholder="Limit per hari"
                className="w-full px-3 py-2 border rounded-lg text-sm focus:ring-2 focus:ring-indigo-200 focus:border-indigo-400"
              />
            </div>
          </div>

          {addStatus && (
            <div
              className={`rounded-lg px-3 py-2 text-sm ${addStatus.type === 'error' ? 'bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-200' : 'bg-green-50 text-green-700 dark:bg-green-500/10 dark:text-green-200'}`}
            >
              {addStatus.message}
            </div>
          )}
          {testNewResult && (
            <div
              className={`rounded-lg px-3 py-2 text-sm ${testNewResult.type === 'success' ? 'border border-green-200 bg-green-50 text-green-700 dark:border-green-500/30 dark:bg-green-500/10 dark:text-green-200' : 'border border-red-200 bg-red-50 text-red-600 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200'}`}
            >
              {testNewResult.message}
            </div>
          )}

          <div className="flex gap-2 justify-end pt-2">
            <button
              onClick={() => setShowAddForm(false)}
              className="rounded-lg border border-gray-300 px-4 py-2 text-sm hover:bg-gray-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              onClick={handleTestNew}
              disabled={testingNew}
              className="px-4 py-2 text-sm rounded-lg border border-indigo-300 text-indigo-600 hover:bg-indigo-50 disabled:opacity-50"
            >
              {testingNew ? 'Menguji...' : '⚡ Test Koneksi'}
            </button>
            <button
              onClick={handleAdd}
              disabled={adding}
              className="px-4 py-2 text-sm rounded-lg bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {adding ? 'Menyimpan...' : 'Simpan'}
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

// ─── Main Page ─────────────────────────────────────────────

const AiSettingsPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  if (!user) return null;

  const isAdmin = user.role === 'admin';

  return (
    <div className="app-page py-6 px-4">
      <div className="max-w-3xl mx-auto space-y-5">
        {/* Header */}
        <section className="space-y-3 rounded-xl border border-slate-200/80 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:shadow-none">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-wide text-gray-500 dark:text-slate-400">
                Pengaturan AI
              </p>
              <h1 className="text-xl font-semibold text-gray-900 dark:text-slate-100">
                Konfigurasi Provider AI
              </h1>
              <p className="mt-1 text-sm text-gray-500 dark:text-slate-400">
                Kelola koneksi ke layanan AI.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="inline-flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-1.5 text-sm font-medium text-gray-600 transition hover:border-indigo-200 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300 dark:hover:border-indigo-500/40 dark:hover:text-indigo-200"
            >
              <svg
                className="w-4 h-4"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
              </svg>
              Dashboard
            </button>
          </div>
        </section>

        {/* Admin sections */}
        {isAdmin && (
          <>
            <ProviderSection
              title="Konfigurasi AI Admin"
              description="Provider AI khusus untuk akun admin. Hanya digunakan oleh admin."
              scope="admin"
              userId={user.id}
              colorClass="bg-amber-100"
              icon={
                <svg
                  className="w-5 h-5 text-amber-600"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                  />
                </svg>
              }
            />
            <ProviderSection
              title="Default Semua User"
              description="Provider AI default yang digunakan oleh semua user yang belum mengatur konfigurasi sendiri."
              scope="global"
              userId={user.id}
              colorClass="bg-emerald-100"
              icon={
                <svg
                  className="w-5 h-5 text-emerald-600"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M3.055 11H5a2 2 0 012 2v1a2 2 0 002 2 2 2 0 012 2v2.945M8 3.935V5.5A2.5 2.5 0 0010.5 8h.5a2 2 0 012 2 2 2 0 104 0 2 2 0 012-2h1.064M15 20.488V18a2 2 0 012-2h3.064M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </svg>
              }
            />
          </>
        )}

        {/* User's own config */}
        {!isAdmin && (
          <ProviderSection
            title="Konfigurasi AI Saya"
            description="Provider AI pribadi Anda. Jika tidak dikonfigurasi, akan menggunakan konfigurasi default dari admin."
            scope={user.id}
            userId={user.id}
            colorClass="bg-indigo-100"
            icon={
              <svg
                className="w-5 h-5 text-indigo-600"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                />
              </svg>
            }
          />
        )}
      </div>
    </div>
  );
};

export default AiSettingsPage;
