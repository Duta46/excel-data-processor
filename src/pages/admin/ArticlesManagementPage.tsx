import React, { Suspense, lazy, useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  getAdminArticles,
  getAdminArticle,
  createAdminArticle,
  updateAdminArticle,
  deleteAdminArticle,
  Article,
  ArticleFormData,
  getSetting,
  saveSetting,
} from '@/services/apiService';
import AppToast, { ToastVariant } from '@/components/common/AppToast';
import { hasMeaningfulArticleContent, renderArticleContent } from '@/utils/articleContent';
import { useMemo } from 'react';

const RichTextEditor = lazy(() => import('@/components/common/RichTextEditor'));



const EMPTY_FORM: ArticleFormData = {
  title: '',
  content: '',
  cover_image: '',
  tags: '',
  is_published: false,
  author_name: '',
  author_id: null,
};

function formatDate(d: string) {
  return new Date(d).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

const ArticlesManagementPage: React.FC = () => {
  const navigate = useNavigate();
  const [articles, setArticles] = useState<Article[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<ArticleFormData>(EMPTY_FORM);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isEditorLoading, setIsEditorLoading] = useState(false);
  const [toast, setToast] = useState<{
    title: string;
    lines: string[];
    variant: ToastVariant;
  } | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [showTabOrderModal, setShowTabOrderModal] = useState(false);
  const [manualTabOrder, setManualTabOrder] = useState<string[]>([]);

  const loadArticles = useCallback(() => getAdminArticles(), []);

  const fetchArticles = useCallback(async () => {
    setIsLoading(true);
    const data = await loadArticles();
    setArticles(data);
    setIsLoading(false);
  }, [loadArticles]);

  useEffect(() => {
    let cancelled = false;

    void (async () => {
      const [articleData, orderJson] = await Promise.all([
        loadArticles(),
        getSetting('articleTabOrder', '0'),
      ]);

      if (cancelled) return;

      setArticles(articleData);

      if (orderJson) {
        try {
          setManualTabOrder(JSON.parse(orderJson));
        } catch (e) {
          console.error('Failed to parse tab order', e);
        }
      }

      setIsLoading(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [loadArticles]);

  const uniqueTags = useMemo(() => {
    const tags = new Set<string>();
    articles.forEach(a => {
      const t = (a.tags || '').trim();
      if (t) tags.add(t);
    });
    return Array.from(tags);
  }, [articles]);

  const handleSaveTabOrder = async (newOrder: string[]) => {
    setManualTabOrder(newOrder);
    await saveSetting('articleTabOrder', JSON.stringify(newOrder), '0');
    setShowTabOrderModal(false);
    setToast({
      title: 'Urutan Tab Disimpan',
      lines: ['Urutan sub-tab pada halaman informasi telah diperbarui.'],
      variant: 'success',
    });
  };

  const openCreateEditor = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowEditor(true);
  };

  const openEditEditor = async (article: Article) => {
    setIsEditorLoading(true);
    setEditingId(article.id);
    const fullArticle = await getAdminArticle(article.id);

    if (!fullArticle) {
      setIsEditorLoading(false);
      setEditingId(null);
      setToast({
        title: 'Gagal Memuat Artikel',
        lines: ['Data artikel tidak berhasil diambil.'],
        variant: 'error',
      });
      return;
    }

    setForm({
      title: fullArticle.title || '',
      content: renderArticleContent(fullArticle.content),
      cover_image: null,
      tags: fullArticle.tags ?? '',
      is_published: fullArticle.is_published,
      author_name: fullArticle.author_name ?? '',
      author_id: fullArticle.author_id ?? null,
    });
    setIsEditorLoading(false);
    setShowEditor(true);
  };

  const handleSave = async () => {
    if (!form.title.trim() || !hasMeaningfulArticleContent(form.content) || !(form.tags || '').trim()) {
      setToast({
        title: 'Validasi Gagal',
        lines: ['Judul artikel, konten, dan judul tab wajib diisi.'],
        variant: 'error',
      });
      return;
    }
    setIsSubmitting(true);
    const payload: ArticleFormData = {
      ...form,
      content: renderArticleContent(form.content),
      cover_image: null,
      tags: form.tags || null,
      author_name: form.author_name || null,
    };
    let result: Article | null = null;
    if (editingId) {
      result = await updateAdminArticle(editingId, payload);
    } else {
      result = await createAdminArticle(payload);
    }
    setIsSubmitting(false);
    if (result) {
      setToast({
        title: editingId ? 'Artikel Diperbarui' : 'Artikel Disimpan',
        lines: ['Perubahan berhasil disimpan.'],
        variant: 'success',
      });
      setShowEditor(false);
      void fetchArticles();
    } else {
      setToast({ title: 'Gagal Menyimpan', lines: ['Silakan coba lagi.'], variant: 'error' });
    }
  };

  const handleDelete = async (id: string) => {
    const ok = await deleteAdminArticle(id);
    setDeleteConfirmId(null);
    if (ok) {
      setToast({
        title: 'Artikel Dihapus',
        lines: ['Artikel berhasil dihapus.'],
        variant: 'success',
      });
      void fetchArticles();
    } else {
      setToast({ title: 'Gagal Menghapus', lines: ['Silakan coba lagi.'], variant: 'error' });
    }
  };

  const togglePublish = async (article: Article) => {
    const payload: ArticleFormData = {
      title: article.title,
      content: article.content,
      cover_image: null,
      tags: article.tags,
      is_published: !article.is_published,
      author_name: article.author_name,
      author_id: article.author_id,
    };
    const result = await updateAdminArticle(article.id, payload);
    if (result) {
      void fetchArticles();
      setToast({
        title: result.is_published ? 'Artikel Dipublikasikan' : 'Artikel ke Draft',
        lines: ['Status berhasil diubah.'],
        variant: 'success',
      });
    }
  };

  // ─── Editor view ───────────────────────────────────────────────────
  if (showEditor) {
    return (
      <div className="app-page mx-auto max-w-6xl p-6">
        <AppToast
          open={Boolean(toast)}
          title={toast?.title ?? ''}
          lines={toast?.lines ?? []}
          variant={toast?.variant ?? 'info'}
          onClose={() => setToast(null)}
        />
        {/* Header */}
        <div className="app-surface mb-6 flex items-center justify-between rounded-2xl px-5 py-4">
          <div>
            <p className="text-xs uppercase tracking-widest text-slate-400">Admin · Artikel</p>
            <h1 className="text-xl font-bold text-slate-900 dark:text-slate-100">
              {editingId ? 'Edit Artikel' : 'Artikel Baru'}
            </h1>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setShowEditor(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSubmitting}
              className="rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-60 transition"
            >
              {isSubmitting ? 'Menyimpan...' : 'Simpan Artikel'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Editor col */}
          <div className="lg:col-span-2 space-y-4">
            <div className="app-surface rounded-2xl p-5 space-y-4">
              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Judul Artikel *
                </label>
                <input
                  type="text"
                  value={form.title}
                  onChange={e => setForm(f => ({ ...f, title: e.target.value }))}
                  placeholder="Masukkan judul artikel..."
                  className="app-input w-full rounded-xl px-4 py-3 text-base font-semibold"
                />
              </div>
            </div>

            {/* MD Editor */}
            <div className="app-surface overflow-hidden rounded-2xl">
              <div className="border-b border-slate-200/80 px-5 py-3 dark:border-slate-800">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Konten Artikel *
                </p>
                <p className="text-[11px] text-slate-400">
                  Editor visual dengan heading, tabel, gambar URL, dan tautan.
                </p>
              </div>
              <div className="p-3">
                {isEditorLoading ? (
                  <div className="flex min-h-[500px] items-center justify-center rounded-xl border border-slate-200 bg-white text-sm text-slate-400 dark:border-slate-700 dark:bg-slate-900">
                    Memuat artikel...
                  </div>
                ) : (
                  <Suspense
                    fallback={
                      <div className="flex min-h-[500px] items-center justify-center rounded-xl border border-slate-200 bg-white text-sm text-slate-400 dark:border-slate-700 dark:bg-slate-900">
                        Memuat editor...
                      </div>
                    }
                  >
                    <RichTextEditor
                      editorId={editingId ?? 'new-article'}
                      value={form.content}
                      onChange={val => setForm(f => ({ ...f, content: val }))}
                      minHeight={500}
                      placeholder="Tulis isi artikel di sini..."
                    />
                  </Suspense>
                )}
              </div>
            </div>
          </div>

          {/* Sidebar */}
          <div className="space-y-4">
            {/* Publish settings */}
            <div className="app-surface rounded-2xl p-5 space-y-4">
              <h3 className="font-semibold text-slate-800 dark:text-slate-100">
                Pengaturan Publikasi
              </h3>
              <label className="flex cursor-pointer items-center justify-between rounded-xl border border-slate-200 px-4 py-3 dark:border-slate-700">
                <div>
                  <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Publikasikan
                  </p>
                  <p className="text-xs text-slate-400">Tampilkan ke pengguna</p>
                </div>
                <div
                  className={`relative h-6 w-11 cursor-pointer rounded-full transition-colors ${form.is_published ? 'bg-indigo-600' : 'bg-slate-200 dark:bg-slate-700'}`}
                  onClick={() => setForm(f => ({ ...f, is_published: !f.is_published }))}
                >
                  <span
                    className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${form.is_published ? 'translate-x-5' : 'translate-x-0.5'}`}
                  />
                </div>
              </label>



              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Penulis
                </label>
                <input
                  type="text"
                  value={form.author_name ?? ''}
                  onChange={e => setForm(f => ({ ...f, author_name: e.target.value }))}
                  placeholder="Nama penulis..."
                  className="app-input w-full rounded-xl px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Judul Tab *
                </label>
                <input
                  type="text"
                  value={form.tags ?? ''}
                  onChange={e => setForm(f => ({ ...f, tags: e.target.value }))}
                  placeholder="Masukkan judul tab..."
                  className="app-input w-full rounded-xl px-3 py-2 text-sm"
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ─── List view ───────────────────────────────────────────────────
  return (
    <div className="app-page mx-auto max-w-5xl p-6">
      <AppToast
        open={Boolean(toast)}
        title={toast?.title ?? ''}
        lines={toast?.lines ?? []}
        variant={toast?.variant ?? 'info'}
        onClose={() => setToast(null)}
      />

      <TabOrderModal
        isOpen={showTabOrderModal}
        onClose={() => setShowTabOrderModal(false)}
        tags={uniqueTags}
        currentOrder={manualTabOrder}
        onSave={handleSaveTabOrder}
      />

      {/* Delete Confirm Modal */}
      {deleteConfirmId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm">
          <div className="app-surface w-full max-w-sm rounded-2xl p-6 shadow-2xl">
            <h3 className="mb-2 text-lg font-bold text-slate-900 dark:text-slate-100">
              Hapus Artikel?
            </h3>
            <p className="mb-6 text-sm text-slate-500">
              Artikel yang dihapus tidak dapat dikembalikan.
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setDeleteConfirmId(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              >
                Batal
              </button>
              <button
                onClick={() => handleDelete(deleteConfirmId)}
                className="rounded-xl bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="app-surface mb-6 flex flex-col gap-4 rounded-2xl px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-widest text-slate-400">Admin</p>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Kelola Artikel</h1>
          <p className="text-sm text-slate-500">Tambah, edit, dan hapus artikel informasi.</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-4 py-2 text-sm font-medium text-slate-600 transition hover:border-indigo-200 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300"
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
          <button
            onClick={() => setShowTabOrderModal(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200/80 bg-white/80 px-4 py-2 text-sm font-medium text-slate-600 transition hover:border-indigo-200 hover:text-indigo-600 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-300"
          >
            <svg
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M3 4h13M3 8h9m-9 4h6m4 0l4-4m0 0l4 4m-4-4v12"
              />
            </svg>
            Urutan Tab
          </button>
          <button
            onClick={openCreateEditor}
            className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm shadow-indigo-200 hover:bg-indigo-700 transition dark:shadow-indigo-900/40"
          >
            <svg
              className="h-4 w-4"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
            Artikel Baru
          </button>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[1, 2, 3].map(i => (
            <div
              key={i}
              className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-slate-800"
            />
          ))}
        </div>
      ) : articles.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 py-20 text-center dark:border-slate-800">
          <svg
            className="mb-3 h-12 w-12 text-slate-300 dark:text-slate-700"
            fill="none"
            viewBox="0 0 24 24"
            stroke="currentColor"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={1.5}
              d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
            />
          </svg>
          <p className="font-medium text-slate-500 dark:text-slate-400">Belum ada artikel</p>
          <button
            onClick={openCreateEditor}
            className="mt-3 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Buat Artikel Pertama
          </button>
        </div>
      ) : (
        <div className="app-surface overflow-hidden rounded-2xl">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200/80 dark:border-slate-800">
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Judul
                </th>
                <th className="hidden px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 sm:table-cell">
                  Judul Tab
                </th>

                <th className="hidden px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 md:table-cell">
                  Penulis
                </th>
                <th className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Status
                </th>
                <th className="hidden px-5 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 lg:table-cell">
                  Dibuat
                </th>
                <th className="px-5 py-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {articles.map(article => (
                <tr
                  key={article.id}
                  className="group transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/50"
                >
                  <td className="px-5 py-3">
                    <p className="font-medium text-slate-800 dark:text-slate-200 line-clamp-1">
                      {article.title}
                    </p>
                  </td>
                  <td className="hidden px-5 py-3 sm:table-cell">
                    <span className="inline-flex items-center rounded-full bg-blue-50 px-2.5 py-0.5 text-xs font-medium text-blue-700 dark:bg-blue-500/20 dark:text-blue-300">
                      {article.tags || '—'}
                    </span>
                  </td>

                  <td className="hidden px-5 py-3 text-slate-500 dark:text-slate-400 md:table-cell">
                    {article.author_name ?? '—'}
                  </td>
                  <td className="px-5 py-3">
                    <button
                      type="button"
                      onClick={() => togglePublish(article)}
                      title={
                        article.is_published ? 'Klik untuk ke draft' : 'Klik untuk publikasikan'
                      }
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium transition-opacity hover:opacity-70 ${article.is_published ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${article.is_published ? 'bg-emerald-500' : 'bg-slate-400'}`}
                      />
                      {article.is_published ? 'Publik' : 'Draft'}
                    </button>
                  </td>
                  <td className="hidden px-5 py-3 text-xs text-slate-400 dark:text-slate-500 lg:table-cell">
                    {formatDate(article.created_at)}
                  </td>
                  <td className="px-5 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => openEditEditor(article)}
                        title="Edit"
                        aria-label={`Edit artikel ${article.title}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-blue-100 bg-blue-50 text-blue-600 transition hover:border-blue-200 hover:bg-blue-100 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-300 dark:hover:bg-blue-500/20"
                      >
                        <svg
                          className="h-4 w-4"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2}
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                          />
                        </svg>
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteConfirmId(article.id)}
                        title="Hapus"
                        aria-label={`Hapus artikel ${article.title}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-red-100 bg-red-50 text-red-600 transition hover:border-red-200 hover:bg-red-100 dark:border-red-500/20 dark:bg-red-500/10 dark:text-red-300 dark:hover:bg-red-500/20"
                      >
                        <svg
                          className="h-4 w-4"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2}
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                          />
                        </svg>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

const TabOrderModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  tags: string[];
  currentOrder: string[];
  onSave: (newOrder: string[]) => void;
}> = ({ isOpen, onClose, tags, currentOrder, onSave }) => {
  const [order, setOrder] = useState<string[]>([]);

  useEffect(() => {
    if (isOpen) {
      // Merge tags with currentOrder
      const combined = [...currentOrder];
      tags.forEach(tag => {
        if (!combined.includes(tag)) combined.push(tag);
      });
      // Filter out tags that no longer exist in articles
      setOrder(combined.filter(tag => tags.includes(tag)));
    }
  }, [isOpen, tags, currentOrder]);

  const move = (index: number, direction: 'up' | 'down') => {
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= order.length) return;
    const newOrder = [...order];
    const [movedItem] = newOrder.splice(index, 1);
    newOrder.splice(newIndex, 0, movedItem);
    setOrder(newOrder);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4">
      <div className="app-surface w-full max-w-md rounded-2xl p-6 shadow-2xl animate-in zoom-in-95 duration-200">
        <div className="mb-4">
          <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100">Atur Urutan Tab</h3>
          <p className="text-sm text-slate-500">
            Tentukan urutan sub-tab yang tampil di dashboard Informasi.
          </p>
        </div>

        <div className="mb-6 max-h-[40vh] overflow-y-auto space-y-2 pr-1 custom-scrollbar">
          {order.length === 0 ? (
            <p className="text-center py-4 text-sm text-slate-400 italic">Belum ada tab.</p>
          ) : (
            order.map((tag, i) => (
              <div
                key={tag}
                className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/50"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-slate-100 text-[10px] font-bold text-slate-400 dark:bg-slate-800">
                    {i + 1}
                  </span>
                  <span className="font-medium text-slate-700 dark:text-slate-200">{tag}</span>
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => move(i, 'up')}
                    disabled={i === 0}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-20 dark:hover:bg-slate-800 dark:hover:text-slate-300 transition-colors"
                  >
                    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M5 15l7-7 7 7"
                      />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => move(i, 'down')}
                    disabled={i === order.length - 1}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 disabled:opacity-20 dark:hover:bg-slate-800 dark:hover:text-slate-300 transition-colors"
                  >
                    <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M19 9l-7 7-7-7"
                      />
                    </svg>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 transition-colors"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={() => onSave(order)}
            className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-medium text-white hover:bg-indigo-700 shadow-sm shadow-indigo-200 dark:shadow-none transition-colors"
          >
            Simpan Urutan
          </button>
        </div>
      </div>
    </div>
  );
};

export default ArticlesManagementPage;
