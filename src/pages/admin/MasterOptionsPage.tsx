import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  getAllMasterOptionsAdmin,
  createMasterOption,
  deleteMasterOption,
  updateMasterOption,
  MasterOption,
} from '@/services/apiService';
import AppToast, { ToastVariant } from '@/components/common/AppToast';

const MasterOptionsPage: React.FC = () => {
  const navigate = useNavigate();
  const [options, setOptions] = useState<MasterOption[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Form state
  const [type, setType] = useState<'komponen' | 'rb'>('komponen');
  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  const [keterangan, setKeterangan] = useState('');
  const [tag, setTag] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [toast, setToast] = useState<{
    title: string;
    lines: string[];
    variant: ToastVariant;
  } | null>(null);

  // Panel collapse state
  const [isKomponenOpen, setIsKomponenOpen] = useState(true);
  const [isRbOpen, setIsRbOpen] = useState(true);

  useEffect(() => {
    fetchOptions();
  }, []);

  const fetchOptions = async () => {
    setIsLoading(true);
    const data = await getAllMasterOptionsAdmin();
    setOptions(data);
    setIsLoading(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim()) return;

    setIsSubmitting(true);
    let success = false;

    if (editingId) {
      const result = await updateMasterOption(editingId, {
        type,
        label: label.trim(),
        value: label.trim(),
        description: description.trim(),
        keterangan: keterangan.trim(),
        tag: tag.trim(),
      });
      success = !!result;
    } else {
      const result = await createMasterOption({
        type,
        label: label.trim(),
        value: label.trim(), // Using label as value for simplicity
        description: description.trim(),
        keterangan: keterangan.trim(),
        tag: tag.trim(),
      });
      success = !!result;
    }

    if (success) {
      setLabel('');
      setDescription('');
      setKeterangan('');
      setTag('');
      setEditingId(null);
      fetchOptions();
      setToast({
        title: editingId ? 'Pilihan Berhasil Diperbarui' : 'Pilihan Berhasil Ditambahkan',
        lines: ['Perubahan data berhasil disimpan.'],
        variant: 'success',
      });
    } else {
      setToast({
        title: editingId ? 'Gagal Memperbarui Pilihan' : 'Gagal Menambah Pilihan',
        lines: ['Silakan coba lagi.'],
        variant: 'error',
      });
    }
    setIsSubmitting(false);
  };

  const handleEdit = (opt: MasterOption) => {
    setEditingId(opt.id);
    setType(opt.type);
    setLabel(opt.label);
    setDescription(opt.description || '');
    setKeterangan(opt.keterangan || '');
    setTag(opt.tag || '');
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setLabel('');
    setDescription('');
    setKeterangan('');
    setTag('');
    setType('komponen'); // Reset to default or keep previous selection? Resetting usually safer.
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Hapus pilihan ini?')) return;

    const success = await deleteMasterOption(id);
    if (success) {
      fetchOptions();
      setToast({
        title: 'Pilihan Berhasil Dihapus',
        lines: ['Data pilihan telah dihapus.'],
        variant: 'success',
      });
    } else {
      setToast({
        title: 'Gagal Menghapus Pilihan',
        lines: ['Silakan coba lagi.'],
        variant: 'error',
      });
    }
  };

  const handleTypeChange = (newType: 'komponen' | 'rb') => {
    setType(newType);
    setTag('');
  };

  const sortByCreatedAtAsc = (a: MasterOption, b: MasterOption) => {
    const aTime = a.created_at ? new Date(a.created_at).getTime() : Number.POSITIVE_INFINITY;
    const bTime = b.created_at ? new Date(b.created_at).getTime() : Number.POSITIVE_INFINITY;
    return aTime - bTime;
  };

  const komponenOptions = options.filter(o => o.type === 'komponen').sort(sortByCreatedAtAsc);
  const rbOptions = options.filter(o => o.type === 'rb').sort(sortByCreatedAtAsc);

  const fieldClassName = 'app-input w-full rounded-lg px-3 py-2 text-sm';
  const labelClassName =
    'mb-1 block text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400';

  return (
    <div className="app-page mx-auto max-w-5xl p-6">
      <AppToast
        open={Boolean(toast)}
        title={toast?.title || ''}
        lines={toast?.lines || []}
        variant={toast?.variant || 'info'}
        onClose={() => setToast(null)}
      />

      <div className="app-surface mb-6 flex flex-col gap-4 rounded-2xl px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">
            Admin
          </p>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">
            Kelola Pilihan Isian
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Atur pilihan dropdown untuk Komponen Kegiatan dan RB.
          </p>
        </div>
        <button
          onClick={() => navigate('/dashboard')}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-4 py-2 text-sm font-medium text-slate-600 transition hover:border-indigo-200 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:border-indigo-500/40 dark:hover:text-indigo-300"
        >
          <svg
            className="h-4 w-4"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
          Kembali
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Form Section */}
        <div className="app-surface h-fit rounded-2xl p-6 md:col-span-1">
          <h3 className="mb-4 font-semibold text-slate-800 dark:text-slate-100">
            {editingId ? 'Edit Pilihan' : 'Tambah Pilihan Baru'}
          </h3>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className={labelClassName}>Kategori</label>
              <select
                value={type}
                onChange={e => handleTypeChange(e.target.value as 'komponen' | 'rb')}
                className={fieldClassName}
              >
                <option value="komponen">Komponen Kegiatan</option>
                <option value="rb">RB (Reformasi Birokrasi)</option>
              </select>
            </div>
            <div>
              <label className={labelClassName}>Kode</label>
              <input
                type="text"
                value={label}
                onChange={e => setLabel(e.target.value)}
                placeholder="Masukkan kode..."
                className={fieldClassName}
              />
            </div>

            <div>
              <label className={labelClassName}>Uraian</label>
              <textarea
                value={description}
                onChange={e => setDescription(e.target.value)}
                placeholder="Masukkan uraian..."
                rows={3}
                className={`${fieldClassName} resize-none`}
              />
            </div>

            <div>
              <label className={labelClassName}>Keterangan</label>
              <textarea
                value={keterangan}
                onChange={e => setKeterangan(e.target.value)}
                placeholder="Masukkan keterangan..."
                rows={3}
                className={`${fieldClassName} resize-none`}
              />
            </div>

            <div>
              <label className={labelClassName}>Tagging</label>
              <select value={tag} onChange={e => setTag(e.target.value)} className={fieldClassName}>
                <option value="">-- Pilih Tagging --</option>
                {type === 'komponen' ? (
                  <>
                    <option value="Keasdepan">Keasdepan</option>
                    <option value="Biro/Inspektorat/Bag. TU">Biro/Inspektorat/Bag. TU</option>
                  </>
                ) : (
                  <>
                    <option value="RB General">RB General</option>
                    <option value="RB Tematik">RB Tematik</option>
                  </>
                )}
              </select>
              <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                Gunakan tagging untuk pengelompokan otomatis.
              </p>
            </div>
            <div className="flex gap-2">
              {editingId && (
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  disabled={isSubmitting}
                  className="flex-1 rounded-lg border border-slate-200 bg-slate-100/90 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-200/80 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
              )}
              <button
                type="submit"
                disabled={isSubmitting || !label.trim()}
                className={`flex-1 rounded-lg py-2 text-sm font-medium text-white transition-colors disabled:opacity-50 ${editingId ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-blue-600 hover:bg-blue-700'}`}
              >
                {isSubmitting ? 'Menyimpan...' : editingId ? 'Simpan Perubahan' : 'Tambah Pilihan'}
              </button>
            </div>
          </form>
        </div>

        {/* List Section */}
        <div className="md:col-span-2 space-y-6">
          {/* Komponen Section */}
          <div className="app-surface overflow-hidden rounded-2xl">
            <div
              className="flex cursor-pointer items-center justify-between border-b border-blue-100 bg-blue-50/80 px-4 py-3 transition-colors hover:bg-blue-100/60 dark:border-blue-500/20 dark:bg-blue-500/10 dark:hover:bg-blue-500/15"
              onClick={() => setIsKomponenOpen(!isKomponenOpen)}
            >
              <div className="flex items-center gap-2">
                <svg
                  className={`w-4 h-4 text-blue-700 dark:text-blue-300 transition-transform duration-200 ${!isKomponenOpen ? '-rotate-90' : ''}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 9l-7 7-7-7"
                  />
                </svg>
                <h3 className="font-semibold text-blue-900 dark:text-blue-300 text-sm">
                  Pilihan Komponen Kegiatan
                </h3>
              </div>
              <span className="rounded-full bg-blue-100 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-blue-500/20 dark:text-blue-200">
                {komponenOptions.length} ITEM
              </span>
            </div>
            {isKomponenOpen && (
              <div className="max-h-80 overflow-y-auto p-2.5">
                {isLoading ? (
                  <div className="p-8 text-center text-sm text-slate-400 dark:text-slate-500">
                    Memuat...
                  </div>
                ) : komponenOptions.length === 0 ? (
                  <div className="p-8 text-center text-sm italic text-slate-400 dark:text-slate-500">
                    Belum ada data
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-1">
                    {komponenOptions.map(opt => (
                      <div
                        key={opt.id}
                        className="group flex items-center justify-between rounded-xl border border-transparent p-3 transition-colors hover:border-slate-200 hover:bg-slate-50/80 dark:hover:border-slate-700 dark:hover:bg-slate-900/70"
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                            {opt.label}
                          </span>
                          {opt.description && (
                            <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
                              : {opt.description}
                            </span>
                          )}
                          {opt.keterangan && (
                            <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                              Ket: {opt.keterangan}
                            </span>
                          )}
                          {opt.tag && (
                            <span className="rounded border border-blue-100 bg-blue-50 px-1.5 py-0.5 text-xs text-blue-600 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300">
                              {opt.tag}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 opacity-60 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                          <button
                            onClick={() => handleEdit(opt)}
                            className="rounded p-1 text-blue-500 transition-all hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
                            title="Edit"
                          >
                            <svg
                              className="w-4 h-4"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                              />
                            </svg>
                          </button>
                          <button
                            onClick={() => handleDelete(opt.id)}
                            className="rounded p-1 text-red-500 transition-all hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-500/10"
                            title="Hapus"
                          >
                            <svg
                              className="w-4 h-4"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                              />
                            </svg>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* RB Section */}
          <div className="app-surface overflow-hidden rounded-2xl">
            <div
              className="flex cursor-pointer items-center justify-between border-b border-fuchsia-100 bg-fuchsia-50/80 px-4 py-3 transition-colors hover:bg-fuchsia-100/60 dark:border-fuchsia-500/20 dark:bg-fuchsia-500/10 dark:hover:bg-fuchsia-500/15"
              onClick={() => setIsRbOpen(!isRbOpen)}
            >
              <div className="flex items-center gap-2">
                <svg
                  className={`w-4 h-4 text-fuchsia-700 dark:text-fuchsia-300 transition-transform duration-200 ${!isRbOpen ? '-rotate-90' : ''}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 9l-7 7-7-7"
                  />
                </svg>
                <h3 className="text-sm font-semibold text-fuchsia-900 dark:text-fuchsia-300">
                  Pilihan RB (Reformasi Birokrasi)
                </h3>
              </div>
              <span className="rounded-full bg-fuchsia-100 px-2 py-0.5 text-[10px] font-bold text-fuchsia-700 dark:bg-fuchsia-500/20 dark:text-fuchsia-200">
                {rbOptions.length} ITEM
              </span>
            </div>
            {isRbOpen && (
              <div className="max-h-80 overflow-y-auto p-2.5">
                {isLoading ? (
                  <div className="p-8 text-center text-sm text-slate-400 dark:text-slate-500">
                    Memuat...
                  </div>
                ) : rbOptions.length === 0 ? (
                  <div className="p-8 text-center text-sm italic text-slate-400 dark:text-slate-500">
                    Belum ada data
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-1">
                    {rbOptions.map(opt => (
                      <div
                        key={opt.id}
                        className="group flex items-center justify-between rounded-xl border border-transparent p-3 transition-colors hover:border-slate-200 hover:bg-slate-50/80 dark:hover:border-slate-700 dark:hover:bg-slate-900/70"
                      >
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-slate-700 dark:text-slate-200">
                            {opt.label}
                          </span>
                          {opt.description && (
                            <span className="text-sm font-normal text-slate-500 dark:text-slate-400">
                              : {opt.description}
                            </span>
                          )}
                          {opt.keterangan && (
                            <span className="rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
                              Ket: {opt.keterangan}
                            </span>
                          )}
                          {opt.tag && (
                            <span className="rounded border border-fuchsia-100 bg-fuchsia-50 px-1.5 py-0.5 text-xs text-fuchsia-600 dark:border-fuchsia-500/20 dark:bg-fuchsia-500/10 dark:text-fuchsia-300">
                              {opt.tag}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1 opacity-60 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                          <button
                            onClick={() => handleEdit(opt)}
                            className="rounded p-1 text-blue-500 transition-all hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
                            title="Edit"
                          >
                            <svg
                              className="w-4 h-4"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                              />
                            </svg>
                          </button>
                          <button
                            onClick={() => handleDelete(opt.id)}
                            className="rounded p-1 text-red-500 transition-all hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-500/10"
                            title="Hapus"
                          >
                            <svg
                              className="w-4 h-4"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                              />
                            </svg>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default MasterOptionsPage;
