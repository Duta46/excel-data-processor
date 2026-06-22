import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Activity } from '@/types';
import type { MasterOption, UnitPK } from '@/services/apiService';
import type { ActivityDocumentTable } from '@/utils/activityDocumentTables';
import { buildKomponenDisplayMap, formatKomponenKegiatan } from '@/utils/activityDocumentTables';
import { formatDateForInput } from '@/services/apiService';
import { getRkbDetailErrors, parsePkCodes } from '@/utils/activityDocumentValidation';
import { useConfirmDialog } from '@/hooks/useConfirmDialog';
import ConfirmDialog from '@/components/ConfirmDialog';

export type RkbActivityOverrideInput = {
  nama: string;
  tanggalMulai: string;
  tanggalAkhir: string;
  layanan: string;
  komponenKegiatan: string;
  klUnitTerkait: string;
  tujuan: string;
  rb: string;
  pk: string[];
  alokasiAnggaran: number | null;
};

type RkbOverrideByActivityId = Record<string, RkbActivityOverrideInput>;

interface RkbActivityFlowModalProps {
  isOpen: boolean;
  activities: Activity[];
  initialIncludedIds?: string[];
  initialActiveId?: string | null;
  initialPreviewTable?: ActivityDocumentTable | null;
  filterMonth: number;
  filterYear?: number | 'all';
  unitName?: string;
  layananOptions: string[];
  komponenOptions: MasterOption[];
  rbOptions: MasterOption[];
  unitPks: UnitPK[];
  onClose: () => void;
  onConfirm: (activityIds: string[], overrides: RkbOverrideByActivityId) => void;
  onAddActivity?: () => void;
  onDeleteActivity?: (activityId: string, activityName: string) => void;
}

const formatCurrencyValue = (value: number) => {
  const safeValue = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safeValue);
};

const parseCurrencyValue = (rawValue?: string) => {
  if (!rawValue) return 0;

  const digitsOnly = rawValue.replace(/[^\d-]/g, '');
  if (!digitsOnly) return 0;

  const parsed = Number(digitsOnly);
  return Number.isFinite(parsed) ? parsed : 0;
};

const LOCAL_STORAGE_KEY = 'sapa_rkb_drafts';

const RkbActivityFlowModal: React.FC<RkbActivityFlowModalProps> = ({
  isOpen,
  activities,
  initialIncludedIds,
  initialActiveId,
  initialPreviewTable = null,
  filterMonth,
  filterYear,
  unitName,
  layananOptions,
  komponenOptions,
  rbOptions,
  unitPks,
  onClose,
  onConfirm,
  onAddActivity,
  onDeleteActivity,
}) => {
  const [includedActivityIds, setIncludedActivityIds] = useState<string[]>([]);
  const [detailsById, setDetailsById] = useState<RkbOverrideByActivityId>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [errorMessage, setErrorMessage] = useState('');
  const [activeDetailId, setActiveDetailId] = useState<string>('');
  const detailFormContainerRef = useRef<HTMLDivElement>(null);

  const { confirmDialog, showWarningConfirmation, handleConfirm: handleConfirmDialog, closeConfirmDialog } = useConfirmDialog();
  const wasOpenRef = useRef(false);

  const komponenDisplayMap = useMemo(
    () => buildKomponenDisplayMap(komponenOptions),
    [komponenOptions]
  );
  const komponenSelectOptions = useMemo(
    () =>
      komponenOptions.map(option => ({
        id: option.id,
        value: option.description ? `${option.value}: ${option.description}` : option.value,
      })),
    [komponenOptions]
  );
  const rbSelectOptions = useMemo(
    () =>
      rbOptions.map(option => {
        const description = (option.description || '').trim();
        return {
          id: option.id,
          value: option.value,
          label: description ? `${option.value} - ${description}` : option.value,
        };
      }),
    [rbOptions]
  );
  const pkOptions = useMemo(() => {
    return unitPks
      .map(pk => {
        const value = (pk.indikator_code || pk.narrative || '').trim();
        const description = (pk.indikator_kinerja || pk.narrative || '').trim();
        if (!value) return null;
        return {
          id: pk.id,
          value,
          label: pk.indikator_code
            ? `${pk.indikator_code}${description ? ` - ${description}` : ''}`
            : description,
        };
      })
      .filter((option): option is { id: string; value: string; label: string } => Boolean(option));
  }, [unitPks]);
  const activityMap = useMemo(
    () => new Map(activities.map(activity => [activity.id, activity])),
    [activities]
  );
  const inactiveActivityIds = useMemo(
    () => activities.map(activity => activity.id).filter(activityId => !includedActivityIds.includes(activityId)),
    [activities, includedActivityIds]
  );
  const previewOverrideByActivityId = useMemo(() => {
    if (!initialPreviewTable) return {};

    const nextOverrides: Record<string, Partial<RkbActivityOverrideInput>> = {};
    let currentLayanan = '';

    initialPreviewTable.rows.forEach(row => {
      if (row.type === 'group') {
        currentLayanan = (row.label || '').trim();
        return;
      }

      nextOverrides[row.activityId] = {
        nama: (row.cells[1] || '').trim(),
        layanan: currentLayanan,
        komponenKegiatan: (row.cells[2] || '').trim(),
        klUnitTerkait: (row.cells[3] || '').trim(),
        tujuan: (row.cells[4] || '').trim(),
        rb: (row.cells[5] || '').trim(),
        pk: parsePkCodes(row.cells[6]),
        alokasiAnggaran: parseCurrencyValue(row.cells[8]),
      };
    });

    return nextOverrides;
  }, [initialPreviewTable]);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }

    if (!wasOpenRef.current) {
      const nextIncludedIds =
        initialIncludedIds !== undefined
          ? initialIncludedIds.filter(activityId => activityMap.has(activityId))
          : activities.map(activity => activity.id);

      setIncludedActivityIds(nextIncludedIds);
      setDetailsById({});
      setFieldErrors({});
      setErrorMessage('');
      setActiveDetailId(
        initialActiveId && nextIncludedIds.includes(initialActiveId) ? initialActiveId : ''
      );
      wasOpenRef.current = true;
      return;
    }

    setIncludedActivityIds(previous =>
      previous.filter(activityId => activityMap.has(activityId))
    );
  }, [activities, activityMap, initialIncludedIds, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (activities.length === 0) return;

    setDetailsById(previous => {
      const next = { ...previous };
      let savedDrafts: Record<string, any> = {};
      try {
        const stored = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (stored) savedDrafts = JSON.parse(stored);
      } catch (e) { }

      activities.forEach(activity => {
        if (next[activity.id]) return;
        const previewOverride = previewOverrideByActivityId[activity.id];
        const komponenValue = formatKomponenKegiatan(
          activity.komponen_kegiatan,
          komponenDisplayMap
        );
        const hasStoredKomponen = Boolean((activity.komponen_kegiatan || '').trim());
        const previewKomponenValue = (previewOverride?.komponenKegiatan || '').trim();
        const previewKlUnit = (previewOverride?.klUnitTerkait || '').trim();
        const previewTujuan = (previewOverride?.tujuan || '').trim();
        const previewRb = (previewOverride?.rb || '').trim();
        const previewLayanan = (previewOverride?.layanan || '').trim();
        const fallbackLayanan =
          layananOptions.length === 1 ? (layananOptions[0] || '').trim() : '';
        const previewPk = previewOverride?.pk || [];
        const previewAlokasi = previewOverride?.alokasiAnggaran;

        const previewNama = (previewOverride?.nama || '').trim();

        next[activity.id] = {
          nama: previewNama && previewNama !== '-' ? previewNama : (activity.nama || '').trim(),
          tanggalMulai: activity.tanggal_mulai ? formatDateForInput(activity.tanggal_mulai) : '',
          tanggalAkhir: activity.tanggal_akhir ? formatDateForInput(activity.tanggal_akhir) : '',
          layanan: previewLayanan || (activity.layanan || '').trim() || fallbackLayanan,
          komponenKegiatan:
            hasStoredKomponen
              ? previewKomponenValue && previewKomponenValue !== '-'
                ? previewKomponenValue
                : komponenValue === '-'
                  ? ''
                  : komponenValue
              : '',
          klUnitTerkait: previewKlUnit && previewKlUnit !== '-' ? previewKlUnit : (activity.kl_unit_terkait || '').trim(),
          tujuan: previewTujuan && previewTujuan !== '-' ? previewTujuan : (activity.tujuan_kegiatan || '').trim(),
          rb: previewRb && previewRb !== '-' ? previewRb : (activity.rb || '').trim(),
          pk: previewPk.length > 0 ? previewPk : parsePkCodes(activity.kesesuaian_pk),
          alokasiAnggaran:
            previewAlokasi != null && Number.isFinite(previewAlokasi) ? previewAlokasi : null,
          ...(savedDrafts[activity.id] || {}),
        };
      });
      return next;
    });

    if (!activeDetailId && includedActivityIds.length > 0) {
      const preferredActivityId =
        initialActiveId && includedActivityIds.includes(initialActiveId)
          ? initialActiveId
          : includedActivityIds[0];
      setActiveDetailId(preferredActivityId);
    }
  }, [
    activities,
    komponenDisplayMap,
    isOpen,
    activeDetailId,
    includedActivityIds,
    initialActiveId,
    layananOptions,
    previewOverrideByActivityId,
  ]);

  useEffect(() => {
    if (!isOpen) return;
    if (layananOptions.length !== 1) return;

    const onlyLayanan = (layananOptions[0] || '').trim();
    if (!onlyLayanan) return;

    setDetailsById(previous => {
      let hasChanges = false;
      const next = { ...previous };

      Object.entries(previous).forEach(([activityId, detail]) => {
        if ((detail.layanan || '').trim()) return;
        next[activityId] = {
          ...detail,
          layanan: onlyLayanan,
        };
        hasChanges = true;
      });

      return hasChanges ? next : previous;
    });
  }, [isOpen, layananOptions]);

  if (!isOpen) return null;

  const updateDetail = (
    activityId: string,
    field: keyof RkbActivityOverrideInput,
    value: string | number | string[]
  ) => {
    setDetailsById(prev => {
      const next = {
        ...prev,
        [activityId]: {
          ...prev[activityId],
          [field]: value,
        },
      };
      try {
        localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
      } catch (e) { }
      return next;
    });
    setFieldErrors(prev => {
      if (!prev[activityId]) return prev;
      const nextErrors = { ...prev };
      nextErrors[activityId] = (nextErrors[activityId] || []).filter(err => err !== field);
      if (nextErrors[activityId].length === 0) {
        delete nextErrors[activityId];
      }
      return nextErrors;
    });
  };

  const handleRemoveActivity = (activityId: string) => {
    setIncludedActivityIds(prev => prev.filter(id => id !== activityId));
    setFieldErrors(prev => {
      const nextErrors = { ...prev };
      delete nextErrors[activityId];
      return nextErrors;
    });

    if (activeDetailId === activityId) {
      const currentIndex = includedActivityIds.indexOf(activityId);
      const remainingIds = includedActivityIds.filter(id => id !== activityId);
      if (remainingIds.length > 0) {
        const nextIndex = Math.min(currentIndex, remainingIds.length - 1);
        setActiveDetailId(remainingIds[nextIndex]);
      } else {
        setActiveDetailId('');
      }
    }
  };

  const handleRestoreActivity = (activityId: string) => {
    setIncludedActivityIds(prev => {
      if (prev.includes(activityId)) return prev;
      return [...prev, activityId];
    });
    setFieldErrors(prev => {
      const nextErrors = { ...prev };
      delete nextErrors[activityId];
      return nextErrors;
    });
    setErrorMessage('');
    setActiveDetailId(activityId);
  };

  const handleConfirm = () => {
    const errors: Record<string, string[]> = {};
    includedActivityIds.forEach(activityId => {
      const activityErrors = getRkbDetailErrors(detailsById[activityId]);
      if (activityErrors.length > 0) errors[activityId] = activityErrors;
    });

    setFieldErrors(errors);
    const hasErrors = Object.keys(errors).length > 0;
    setErrorMessage(
      hasErrors
        ? 'Masih ada field wajib yang kosong. Data tetap akan disimpan, tetapi Generate PDF akan ditolak sampai dilengkapi.'
        : ''
    );

    const executeConfirm = () => {
      const finalOverrides: RkbOverrideByActivityId = {};
      includedActivityIds.forEach(activityId => {
        const detail = detailsById[activityId];
        if (detail) {
          finalOverrides[activityId] = detail;
        }
      });
      try {
        localStorage.removeItem(LOCAL_STORAGE_KEY);
      } catch (e) { }
      onConfirm(includedActivityIds, finalOverrides);
    };

    if (hasErrors) {
      showWarningConfirmation({
        title: 'Konfirmasi RKB',
        message: 'Masih ada field wajib yang kosong pada RKB. Data tetap akan disimpan sebagai draft, tetapi Generate PDF akan ditolak sampai dilengkapi. Lanjut terapkan?',
        onConfirm: executeConfirm,
      });
      return;
    }

    executeConfirm();
  };

  const currentDetailActivityId = activeDetailId || includedActivityIds[0] || '';
  const currentDetailIndex = currentDetailActivityId
    ? includedActivityIds.indexOf(currentDetailActivityId)
    : -1;
  const isLastDetail = currentDetailIndex === includedActivityIds.length - 1;

  const handleNextDetail = () => {
    const activityId = activeDetailId || includedActivityIds[0];
    if (!activityId) return;

    const activityErrors = getRkbDetailErrors(detailsById[activityId]);
    if (activityErrors.length > 0) {
      setFieldErrors(prev => ({
        ...prev,
        [activityId]: activityErrors,
      }));
      setErrorMessage(
        'Masih ada field wajib yang kosong pada kegiatan ini. Anda tetap bisa lanjut, tetapi Generate PDF akan ditolak sampai dilengkapi.'
      );
    }

    const currentIndex = includedActivityIds.indexOf(activityId);
    const nextActivityId = includedActivityIds[currentIndex + 1];

    if (nextActivityId) {
      if (activityErrors.length === 0) {
        setErrorMessage('');
      }
      setActiveDetailId(nextActivityId);
      requestAnimationFrame(() => {
        detailFormContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
      });
    }
  };

  const modalContent = (
    <div
      className="app-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
    >
      <div
        className="app-modal flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-slate-200/80 shadow-2xl dark:border-slate-800"
        onClick={event => event.stopPropagation()}
      >
        <div className="app-surface-subtle border-b border-slate-200/80 px-6 py-5 dark:border-slate-800">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Tambah/Edit RKB
              </h3>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Lengkapi komponen dan rincian RKB untuk setiap kegiatan.
              </p>
            </div>
            <div className="flex items-center gap-3">
              {onAddActivity ? (
                <button
                  type="button"
                  onClick={onAddActivity}
                  className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
                >
                  <svg
                    className="h-4 w-4"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 4v16m8-8H4"
                    />
                  </svg>
                  Tambah Kegiatan
                </button>
              ) : null}
              <button
                onClick={onClose}
                className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <svg
                  className="h-6 w-6"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M6 18L18 6M6 6l12 12"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>



        <div className="flex flex-row gap-6 overflow-hidden p-6 bg-slate-50/70 dark:bg-slate-950/20">
          <div className="w-1/3 shrink-0 flex flex-col gap-3 overflow-y-auto pr-2 pb-4">
            {includedActivityIds.length > 0 ? (
              <div className="px-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Masuk Ke RKB
                </p>
              </div>
            ) : null}
            {includedActivityIds.length > 0 ? (
              includedActivityIds.map((activityId) => {
                const activity = activityMap.get(activityId);
                if (!activity) return null;
                const isActive = activeDetailId === activityId;
                const errors = fieldErrors[activityId] || [];
                const hasErrors = errors.length > 0;
                return (
                  <div
                    key={activityId}
                    className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2.5 text-left shadow-sm transition-all cursor-pointer ${isActive
                      ? 'border-blue-500 bg-white ring-1 ring-blue-500 dark:bg-slate-900'
                      : 'app-surface border-slate-200/80 hover:border-blue-300 hover:bg-blue-50/70 dark:border-slate-800 dark:hover:border-blue-500/40 dark:hover:bg-blue-500/10'
                      }`}
                    onClick={() => setActiveDetailId(activityId)}
                  >
                    <span className={`shrink-0 w-5 text-right text-xs font-bold tabular-nums ${isActive ? 'text-blue-600 dark:text-blue-300' : 'text-slate-400 dark:text-slate-500'}`}>
                      {includedActivityIds.indexOf(activityId) + 1}.
                    </span>
                    <p className={`flex-1 truncate text-sm font-semibold leading-tight ${isActive ? 'text-slate-900 dark:text-slate-100' : 'text-slate-700 dark:text-slate-200'}`}>
                      {activity.nama}
                    </p>
                    {hasErrors && (
                      <span
                        className="shrink-0 flex h-2 w-2 rounded-full bg-red-500"
                        title="Ada isian yang belum lengkap"
                      />
                    )}
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); handleRemoveActivity(activityId); }}
                      className="shrink-0 p-0.5 text-slate-400 hover:text-red-500 dark:text-slate-500 dark:hover:text-red-400"
                      title="Hapus dari RKB"
                      aria-label={`Hapus ${activity.nama} dari RKB`}
                    >
                      <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                      </svg>
                    </button>
                  </div>
                );
              })
            ) : (
              <div className="app-surface rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
                {unitName?.trim()
                  ? 'Belum ada kegiatan unit sendiri yang siap ditambahkan ke RKB.'
                  : 'Nama unit belum tersedia, jadi daftar kegiatan untuk RKB belum bisa ditampilkan.'}
              </div>
            )}

            {inactiveActivityIds.length > 0 ? (
              <div className="mt-2 space-y-3">
                <div className="px-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Belum Masuk RKB
                  </p>
                  <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                    Kegiatan yang di-remove dipindah ke sini. Klik plus untuk memasukkannya lagi.
                  </p>
                </div>
                {inactiveActivityIds.map(activityId => {
                  const activity = activityMap.get(activityId);
                  if (!activity) return null;

                  return (
                    <div
                      key={`inactive-${activityId}`}
                      className="flex w-full items-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-100/80 px-3 py-2 opacity-75 dark:border-slate-700 dark:bg-slate-900/60"
                    >
                      <button
                        type="button"
                        onClick={() => handleRestoreActivity(activityId)}
                        className="shrink-0 inline-flex h-6 w-6 items-center justify-center rounded-md border border-emerald-200 bg-white text-emerald-600 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 dark:border-emerald-900/60 dark:bg-slate-900 dark:text-emerald-400 dark:hover:bg-emerald-950/20"
                        title="Tambahkan lagi ke RKB"
                        aria-label={`Tambahkan lagi ${activity.nama} ke RKB`}
                      >
                        <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                        </svg>
                      </button>
                      <p className="flex-1 truncate text-sm font-medium text-slate-500 dark:text-slate-300">
                        {activity.nama}
                      </p>
                      {onDeleteActivity ? (
                        <button
                          type="button"
                          onClick={() => onDeleteActivity(activityId, activity.nama)}
                          className="shrink-0 inline-flex h-6 w-6 items-center justify-center rounded-md border border-red-200 bg-white text-red-500 transition-colors hover:border-red-300 hover:bg-red-50 hover:text-red-700 dark:border-red-900/60 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/20"
                          title="Hapus kegiatan"
                          aria-label={`Hapus kegiatan ${activity.nama}`}
                        >
                          <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>

          <div
            ref={detailFormContainerRef}
            className="app-surface flex-1 overflow-y-auto rounded-2xl border border-slate-200/80 p-6 shadow-sm dark:border-slate-800"
          >
            {(() => {
              const activityId = currentDetailActivityId;
              if (!activityId) {
                return (
                  <div className="flex items-center justify-center h-full text-sm text-slate-500 dark:text-slate-400">
                    {includedActivityIds.length === 0
                      ? 'Tidak ada kegiatan untuk ditampilkan.'
                      : 'Pilih kegiatan dari daftar.'}
                  </div>
                );
              }
              const activity = activities.find(item => item.id === activityId);
              if (!activity) return null;
              const detail = detailsById[activityId];
              const errors = fieldErrors[activityId] || [];
              const hasError = (field: string) => errors.includes(field);
              const alokasiValue = detail?.alokasiAnggaran;
              const fallbackYearSource =
                detail?.tanggalMulai ||
                detail?.tanggalAkhir ||
                activity.tanggal_mulai ||
                activity.tanggal_akhir ||
                '';
              const parsedFallbackYear = fallbackYearSource
                ? new Date(fallbackYearSource).getFullYear()
                : NaN;
              const effectiveFilterYear =
                typeof filterYear === 'number'
                  ? filterYear
                  : Number.isFinite(parsedFallbackYear)
                    ? parsedFallbackYear
                    : new Date().getFullYear();
              const monthStart = `${effectiveFilterYear}-${String(filterMonth + 1).padStart(2, '0')}-01`;
              const monthEnd = `${effectiveFilterYear}-${String(filterMonth + 1).padStart(2, '0')}-${String(
                new Date(effectiveFilterYear, filterMonth + 1, 0).getDate()
              ).padStart(2, '0')}`;
              const endDateMin =
                detail?.tanggalMulai && detail.tanggalMulai > monthStart
                  ? detail.tanggalMulai
                  : monthStart;

              return (
                <div className="space-y-6 pb-6">
                  <div className="mb-6 flex items-start justify-between gap-3 border-b border-slate-200/80 pb-4 dark:border-slate-800">
                    <div className="min-w-0">
                      <h4 className="break-words text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {detail?.nama || activity.nama}
                      </h4>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {(detail?.layanan || activity.layanan || '').trim() ||
                          'RAK/Koordinasi/Layanan belum diisi'}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                    <div className="space-y-2 md:col-span-2" data-activity-field="nama">
                      <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                        Nama Kegiatan
                      </label>
                      <input
                        type="text"
                        value={detail?.nama || ''}
                        onChange={event =>
                          updateDetail(activityId, 'nama', event.target.value)
                        }
                        className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${hasError('nama')
                          ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                          : ''
                          }`}
                        placeholder="Contoh: Pembangunan Jalan Desa"
                      />
                    </div>

                    <div className="space-y-2" data-activity-field="tanggalMulai">
                      <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                        Tanggal Mulai
                      </label>
                      <input
                        type="date"
                        value={detail?.tanggalMulai || ''}
                        onChange={event => {
                          const val = event.target.value;
                          updateDetail(activityId, 'tanggalMulai', val);
                          if (!detail?.tanggalAkhir || detail.tanggalAkhir < val) {
                            updateDetail(activityId, 'tanggalAkhir', val);
                          }
                        }}
                        className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${hasError('tanggalMulai')
                          ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                          : ''
                          }`}
                        min={monthStart}
                        max={monthEnd}
                      />
                    </div>

                    <div className="space-y-2" data-activity-field="tanggalAkhir">
                      <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                        Tanggal Akhir
                      </label>
                      <input
                        type="date"
                        value={detail?.tanggalAkhir || ''}
                        onChange={event => {
                          updateDetail(activityId, 'tanggalAkhir', event.target.value);
                        }}
                        min={endDateMin}
                        className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${hasError('tanggalAkhir')
                          ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                          : ''
                          }`}
                      />
                    </div>
                    <div className="space-y-2 md:col-span-2" data-activity-field="layanan">
                      <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                        RAK/Koordinasi/Layanan
                      </label>
                      <select
                        value={detail?.layanan || ''}
                        onChange={event =>
                          updateDetail(activityId, 'layanan', event.target.value)
                        }
                        className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${hasError('layanan')
                          ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                          : ''
                          }`}
                      >
                        <option value="">Pilih RAK/Koordinasi/Layanan</option>
                        {layananOptions.map(option => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-2" data-activity-field="komponenKegiatan">
                      <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                        Komponen Kegiatan
                      </label>
                      <select
                        value={detail?.komponenKegiatan || ''}
                        onChange={event =>
                          updateDetail(activityId, 'komponenKegiatan', event.target.value)
                        }
                        className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${hasError('komponenKegiatan')
                          ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                          : ''
                          }`}
                      >
                        <option value="">Pilih komponen</option>
                        {komponenSelectOptions.map(option => (
                          <option key={option.id} value={option.value}>
                            {option.value}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-2" data-activity-field="rb">
                      <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                        RB
                      </label>
                      <select
                        value={detail?.rb || ''}
                        onChange={event => updateDetail(activityId, 'rb', event.target.value)}
                        className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${hasError('rb')
                          ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                          : ''
                          }`}
                      >
                        <option value="">Pilih RB</option>
                        {rbSelectOptions.map(option => (
                          <option key={option.id} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-2 md:col-span-2" data-activity-field="klUnitTerkait">
                      <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                        K/L/Unit Terkait
                      </label>
                      <input
                        type="text"
                        value={detail?.klUnitTerkait || ''}
                        onChange={event =>
                          updateDetail(activityId, 'klUnitTerkait', event.target.value)
                        }
                        className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${hasError('klUnitTerkait')
                          ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                          : ''
                          }`}
                        placeholder="Contoh: Unit A, Unit B"
                      />
                    </div>

                    <div className="space-y-2 md:col-span-2" data-activity-field="tujuan">
                      <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                        Tujuan
                      </label>
                      <textarea
                        value={detail?.tujuan || ''}
                        onChange={event =>
                          updateDetail(activityId, 'tujuan', event.target.value)
                        }
                        className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${hasError('tujuan')
                          ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                          : ''
                          }`}
                        rows={4}
                        placeholder="Tujuan pelaksanaan kegiatan"
                      />
                    </div>

                    <div className="space-y-2 md:col-span-2" data-activity-field="pk">
                      <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                        PK
                      </label>
                      <div
                        className={`app-surface-subtle rounded-lg border px-4 py-3 text-sm transition-colors ${hasError('pk')
                          ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                          : 'border-slate-200/80 dark:border-slate-800'
                          }`}
                      >
                        <div className="max-h-48 space-y-3 overflow-y-auto pr-2 custom-scrollbar">
                          {pkOptions.length > 0 ? (
                            pkOptions.map(option => {
                              const isChecked = detail?.pk?.includes(option.value) || false;
                              return (
                                <label
                                  key={option.id}
                                  className="mx-[-0.375rem] flex cursor-pointer items-start gap-3 rounded p-1.5 text-[13px] transition-colors hover:bg-slate-50 dark:hover:bg-slate-800"
                                >
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={event => {
                                      const nextValues = event.target.checked
                                        ? [...(detail?.pk || []), option.value]
                                        : (detail?.pk || []).filter(
                                          value => value !== option.value
                                        );
                                      updateDetail(activityId, 'pk', nextValues);
                                    }}
                                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600"
                                  />
                                  <span className="leading-snug text-slate-800 dark:text-slate-100">
                                    {option.label}
                                  </span>
                                </label>
                              );
                            })
                          ) : (
                            <div className="py-2 text-[13px] italic text-slate-500 dark:text-slate-400">
                              Belum ada opsi PK untuk unit ini.
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2" data-activity-field="alokasiAnggaran">
                      <label className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                        Rencana Anggaran (Total)
                        <span
                          title="Termasuk: belanja bahan (konsumsi, ATK, computer supplies), narasumber, moderator, biaya pelatihan, transportasi, uang harian, dan lainnya"
                          className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full bg-slate-100 text-[10px] font-bold text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                        >
                          ?
                        </span>
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={alokasiValue ?? ''}
                        onChange={event => {
                          const val = event.target.value;
                          updateDetail(
                            activityId,
                            'alokasiAnggaran',
                            val === '' ? null : Number(val)
                          );
                        }}
                        className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${hasError('alokasiAnggaran')
                          ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                          : ''
                          }`}
                      />
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {alokasiValue == null
                          ? 'Belum diisi. Isi 0 jika tidak terdapat alokasi anggaran.'
                          : `Rp ${formatCurrencyValue(alokasiValue)}`}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })()}
          </div>
        </div>

        <div className="app-surface-subtle border-t border-slate-200/80 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center justify-between">
            <button
              onClick={onClose}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <div className="flex items-center gap-3">
              {!isLastDetail && includedActivityIds.length > 0 && (
                <button
                  onClick={handleNextDetail}
                  className="rounded-md bg-slate-100 px-4 py-2 text-sm font-semibold text-blue-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-blue-400 dark:hover:bg-slate-700"
                >
                  Selanjutnya
                </button>
              )}
              <button
                onClick={handleConfirm}
                className="rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700"
              >
                Terapkan ke RKB
              </button>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmDialog.isOpen}
        title={confirmDialog.title}
        message={confirmDialog.message}
        onConfirm={handleConfirmDialog}
        onCancel={closeConfirmDialog}
        type={confirmDialog.type}
        confirmText="Lanjut"
        cancelText="Batal"
      />
      <ConfirmDialog
        isOpen={!!errorMessage}
        title="Terjadi Kesalahan"
        message={errorMessage}
        onConfirm={() => setErrorMessage('')}
        onCancel={() => setErrorMessage('')}
        type="danger"
        confirmText="Tutup"
        showCancel={false}
      />
    </div>
  );

  return createPortal(modalContent, document.body);
};

export default RkbActivityFlowModal;
