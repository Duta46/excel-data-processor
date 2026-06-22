import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Activity, ActivityFollowUpItem } from '@/types';
import type { MasterOption, UnitPK } from '@/services/apiService';
import type { ActivityDocumentTable } from '@/utils/activityDocumentTables';
import { buildKomponenDisplayMap, formatKomponenKegiatan } from '@/utils/activityDocumentTables';
import { formatDateForInput } from '@/services/apiService';
import {
  getLkbbDetailErrors,
  parseFollowUpItems,
  parsePkCodes,
} from '@/utils/activityDocumentValidation';
import { useConfirmDialog } from '@/hooks/useConfirmDialog';
import ConfirmDialog from '@/components/ConfirmDialog';
import DateInputDDMMYYYY from '@/components/DateInputDDMMYYYY';
import {
  getActivityRealizedEndDate,
  getActivityRealizedStartDate,
} from '@/utils/activitySchedule';

export type LkbbActivityOverrideInput = {
  terlaksana: 'ya' | 'tidak' | '';
  nama: string;
  tanggalMulai: string;
  tanggalAkhir: string;
  layanan: string;
  komponenKegiatan: string;
  klUnitTerkait: string;
  rb: string;
  pk: string[];
  realisasiAnggaran: number | null;
  capaian: string;
  pendingIssue: string;
  noPendingIssue?: boolean;
  rtlItems: ActivityFollowUpItem[];
  noRtl?: boolean;
};

type LkbbOverrideByActivityId = Record<string, LkbbActivityOverrideInput>;

interface LkbbActivityFlowModalProps {
  isOpen: boolean;
  activities: Activity[];
  mandatoryActivityIds: string[];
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
  onConfirm: (activityIds: string[], overrides: LkbbOverrideByActivityId) => void;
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

const getCurrentYearMonthKey = (year: number, monthIndex: number) => {
  const date = new Date(year, monthIndex, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

const LOCAL_STORAGE_KEY = 'sapa_lkbb_drafts';

const LkbbActivityFlowModal: React.FC<LkbbActivityFlowModalProps> = ({
  isOpen,
  activities,
  mandatoryActivityIds,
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
  const [detailsById, setDetailsById] = useState<LkbbOverrideByActivityId>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [errorMessage, setErrorMessage] = useState('');
  const [activeDetailId, setActiveDetailId] = useState<string>('');
  const detailFormContainerRef = useRef<HTMLDivElement>(null);

  const { confirmDialog, showWarningConfirmation, handleConfirm: handleConfirmDialog, closeConfirmDialog } = useConfirmDialog();

  const mandatoryIdSet = useMemo(() => new Set(mandatoryActivityIds), [mandatoryActivityIds]);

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
    () => activities
      .map(activity => activity.id)
      .filter(activityId => !includedActivityIds.includes(activityId) && !mandatoryIdSet.has(activityId)),
    [activities, includedActivityIds, mandatoryIdSet]
  );

  // Initialize included IDs and detail overrides when modal opens
  useEffect(() => {
    if (!isOpen) return;
    const nextIncludedIds =
      initialIncludedIds !== undefined
        ? initialIncludedIds.filter(activityId => activityMap.has(activityId))
        : [...mandatoryActivityIds.filter(id => activityMap.has(id))];

    // Ensure mandatory IDs are always included
    mandatoryActivityIds.forEach(id => {
      if (activityMap.has(id) && !nextIncludedIds.includes(id)) {
        nextIncludedIds.unshift(id);
      }
    });

    setIncludedActivityIds(nextIncludedIds);
    setDetailsById({});
    setFieldErrors({});
    setErrorMessage('');
    setActiveDetailId(
      initialActiveId && nextIncludedIds.includes(initialActiveId) ? initialActiveId : ''
    );
  }, [activities, activityMap, initialActiveId, initialIncludedIds, isOpen, mandatoryActivityIds]);

  // Build detail defaults from activities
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
        const komponenValue = formatKomponenKegiatan(
          activity.komponen_kegiatan,
          komponenDisplayMap
        );
        const fallbackLayanan =
          layananOptions.length === 1 ? (layananOptions[0] || '').trim() : '';

        const isMandatory = mandatoryIdSet.has(activity.id);
        let initialTanggalMulai = getActivityRealizedStartDate(activity) || '';
        let initialTanggalAkhir = getActivityRealizedEndDate(activity) || '';

        if (!isMandatory && activity.terlaksana !== 'tidak') {
          if (!initialTanggalMulai) initialTanggalMulai = activity.tanggal_mulai || '';
          if (!initialTanggalAkhir) initialTanggalAkhir = activity.tanggal_akhir || '';
        }

        const initialPendingIssue = (activity.pending_issue || '').trim();
        const noPendingIssue = initialPendingIssue === 'Tidak ada pending issue';
        const actualPendingIssue = noPendingIssue ? '' : initialPendingIssue;

        const isNoRtl = activity.rencana_tindak_lanjut === 'Tidak ada rencana tindak lanjut';
        const actualRtlItems = isNoRtl ? [{ text: '', targetMonth: '' }] : parseFollowUpItems(activity);

        next[activity.id] = {
          terlaksana: (activity.terlaksana as 'ya' | 'tidak' | '') || '',
          nama: (activity.nama || '').trim(),
          tanggalMulai: initialTanggalMulai,
          tanggalAkhir: initialTanggalAkhir,
          layanan: (activity.layanan || '').trim() || fallbackLayanan,
          komponenKegiatan: komponenValue === '-' ? '' : komponenValue,
          klUnitTerkait: (activity.kl_unit_terkait || '').trim(),
          rb: (activity.rb || '').trim(),
          pk: parsePkCodes(activity.kesesuaian_pk),
          realisasiAnggaran:
            activity.realisasi_anggaran != null ? Number(activity.realisasi_anggaran) : null,
          capaian: (activity.capaian || '').trim(),
          pendingIssue: actualPendingIssue,
          noPendingIssue,
          rtlItems: actualRtlItems,
          noRtl: isNoRtl,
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
    mandatoryIdSet,
  ]);

  if (!isOpen) return null;

  const updateDetail = (
    activityId: string,
    field: keyof LkbbActivityOverrideInput,
    value: string | number | string[] | ActivityFollowUpItem[] | boolean | null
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
    if (mandatoryIdSet.has(activityId)) return; // Never remove mandatory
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
      const activity = activities.find(item => item.id === activityId);
      const fallbackYearSource =
        detailsById[activityId]?.tanggalMulai ||
        detailsById[activityId]?.tanggalAkhir ||
        activity?.tanggal_mulai ||
        activity?.tanggal_akhir ||
        '';
      const activityErrors = getLkbbDetailErrors({
        detail: detailsById[activityId],
        filterMonth,
        filterYear,
        isMandatory: mandatoryIdSet.has(activityId),
        fallbackYearSource,
      });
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
      const finalOverrides: LkbbOverrideByActivityId = {};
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
        title: 'Konfirmasi LKKB',
        message: 'Masih ada field wajib yang kosong pada LKKB. Data tetap akan disimpan sebagai draft, tetapi Generate PDF akan ditolak sampai dilengkapi. Lanjut terapkan?',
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

    const activity = activities.find(item => item.id === activityId);
    const fallbackYearSource =
      detailsById[activityId]?.tanggalMulai ||
      detailsById[activityId]?.tanggalAkhir ||
      activity?.tanggal_mulai ||
      activity?.tanggal_akhir ||
      '';
    const activityErrors = getLkbbDetailErrors({
      detail: detailsById[activityId],
      filterMonth,
      filterYear,
      isMandatory: mandatoryIdSet.has(activityId),
      fallbackYearSource,
    });
    if (activityErrors.length > 0) {
      setFieldErrors(prev => ({
        ...prev,
        [activityId]: activityErrors,
      }));
      setErrorMessage(
        'Masih ada field wajib yang kosong pada kegiatan ini, data sementara tetap akan disimpan sebagai draft.'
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
                Tambah/Edit LKKB
              </h3>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Lengkapi komponen dan rincian LKKB untuk setiap kegiatan.
              </p>
            </div>
            <div className="flex items-center gap-3">
              {onAddActivity ? (
                <button
                  type="button"
                  onClick={onAddActivity}
                  className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-700"
                >
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                  Tambah Kegiatan
                </button>
              ) : null}
              <button
                onClick={onClose}
                className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <svg className="h-6 w-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
          </div>
        </div>



        <div className="flex flex-row gap-6 overflow-hidden p-6 bg-slate-50/70 dark:bg-slate-950/20">
          {/* Left sidebar: activity list */}
          <div className="w-1/3 shrink-0 flex flex-col gap-3 overflow-y-auto pr-2 pb-4">
            {includedActivityIds.length > 0 ? (
              <div className="px-1">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  Masuk Ke LKKB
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
                const isMandatory = mandatoryIdSet.has(activityId);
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
                    <div className="min-w-0 flex-1">
                      <p className={`truncate text-sm font-semibold leading-tight ${isActive ? 'text-slate-900 dark:text-slate-100' : 'text-slate-700 dark:text-slate-200'}`}>
                        {activity.nama}
                      </p>
                      {isMandatory && (
                        <span className="text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                          Wajib dari RKB
                        </span>
                      )}
                    </div>
                    {hasErrors && (
                      <span
                        className="shrink-0 flex h-2 w-2 rounded-full bg-red-500"
                        title="Ada isian yang belum lengkap"
                      />
                    )}
                    {!isMandatory && (
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); handleRemoveActivity(activityId); }}
                        className="shrink-0 p-0.5 text-slate-400 hover:text-red-500 dark:text-slate-500 dark:hover:text-red-400"
                        title="Hapus dari LKKB"
                        aria-label={`Hapus ${activity.nama} dari LKKB`}
                      >
                        <svg className="h-3.5 w-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="app-surface rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
                {unitName?.trim()
                  ? 'Belum ada kegiatan yang siap ditambahkan ke LKKB.'
                  : 'Nama unit belum tersedia, jadi daftar kegiatan untuk LKKB belum bisa ditampilkan.'}
              </div>
            )}

            {inactiveActivityIds.length > 0 ? (
              <div className="mt-2 space-y-3">
                <div className="px-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Belum Masuk LKKB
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
                        title="Tambahkan lagi ke LKKB"
                        aria-label={`Tambahkan lagi ${activity.nama} ke LKKB`}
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

          {/* Right side: detail form */}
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
              const isMandatory = mandatoryIdSet.has(activityId);
              const realisasiValue = detail?.realisasiAnggaran;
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
              const rtlMonthMin = getCurrentYearMonthKey(effectiveFilterYear, filterMonth);
              const endDateMin =
                detail?.tanggalMulai && detail.tanggalMulai > monthStart
                  ? detail.tanggalMulai
                  : monthStart;

              const rtlItems = detail?.rtlItems || [{ text: '', targetMonth: '' }];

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

                    <div className="space-y-2 md:col-span-2 flex flex-col md:flex-row md:items-center md:justify-between">
                      <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                        Tanggal Realisasi
                      </label>
                      {isMandatory && (
                        <label className="inline-flex items-center gap-2 cursor-pointer text-xs text-slate-600 dark:text-slate-400">
                          <input
                            type="checkbox"
                            checked={detail?.terlaksana === 'tidak'}
                            onChange={event => {
                              const checked = event.target.checked;
                              const status = checked ? 'tidak' : 'ya';
                              updateDetail(activityId, 'terlaksana', status);
                              if (checked) {
                                updateDetail(activityId, 'tanggalMulai', '');
                                updateDetail(activityId, 'tanggalAkhir', '');
                                updateDetail(activityId, 'capaian', '-');
                                updateDetail(activityId, 'realisasiAnggaran', 0);
                              } else {
                                updateDetail(activityId, 'capaian', '');
                                updateDetail(activityId, 'realisasiAnggaran', null);
                              }
                            }}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                          <span>Kegiatan tidak terlaksana</span>
                        </label>
                      )}
                    </div>

                    <div className="space-y-2" data-activity-field="tanggalMulai">
                      <label className="text-[13px] text-slate-600 dark:text-slate-300">
                        Tanggal Mulai (Realisasi)
                      </label>
                      <DateInputDDMMYYYY
                        disabled={detail?.terlaksana === 'tidak'}
                        value={detail?.tanggalMulai || ''}
                        onChange={val => {
                          updateDetail(activityId, 'tanggalMulai', val);
                          if (!detail?.tanggalAkhir || detail.tanggalAkhir < val) {
                            updateDetail(activityId, 'tanggalAkhir', val);
                          }
                        }}
                        className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-50 disabled:bg-slate-100 dark:disabled:bg-slate-800 ${hasError('tanggalMulai')
                          ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                          : ''
                          }`}
                        min={monthStart}
                        max={monthEnd}
                      />
                    </div>

                    <div className="space-y-2" data-activity-field="tanggalAkhir">
                      <label className="text-[13px] text-slate-600 dark:text-slate-300">
                        Tanggal Akhir (Realisasi)
                      </label>
                      <DateInputDDMMYYYY
                        disabled={detail?.terlaksana === 'tidak'}
                        value={detail?.tanggalAkhir || ''}
                        onChange={val => {
                          updateDetail(activityId, 'tanggalAkhir', val);
                        }}
                        min={endDateMin}
                        className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-50 disabled:bg-slate-100 dark:disabled:bg-slate-800 ${hasError('tanggalAkhir')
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

                    {/* Realisasi Anggaran */}
                    <div className="space-y-2" data-activity-field="realisasiAnggaran">
                      <label className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                        Realisasi Anggaran (Rp)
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
                        disabled={detail?.terlaksana === 'tidak'}
                        value={realisasiValue ?? ''}
                        onChange={event => {
                          const val = event.target.value;
                          updateDetail(
                            activityId,
                            'realisasiAnggaran',
                            val === '' ? null : Number(val)
                          );
                        }}
                        className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-50 disabled:bg-slate-100 dark:disabled:bg-slate-800 ${hasError('realisasiAnggaran')
                          ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                          : ''
                          }`}
                      />
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        {realisasiValue == null
                          ? 'Belum diisi. Isi 0 jika tidak terdapat alokasi anggaran.'
                          : `Rp ${formatCurrencyValue(realisasiValue)}`}
                      </p>
                    </div>

                    {/* Capaian - shown only if terlaksana === 'ya' or non-mandatory */}
                    {(!isMandatory || detail?.terlaksana === 'ya') && (
                      <div className="space-y-2 md:col-span-2" data-activity-field="capaian">
                        <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                          Capaian
                        </label>
                        <textarea
                          value={detail?.capaian || ''}
                          disabled={detail?.terlaksana === 'tidak'}
                          onChange={event =>
                            updateDetail(activityId, 'capaian', event.target.value)
                          }
                          className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-50 disabled:bg-slate-100 dark:disabled:bg-slate-800 ${hasError('capaian')
                            ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                            : ''
                            }`}
                          rows={3}
                          placeholder="Masukkan capaian kegiatan (Minimal 200 karakter)"
                        />
                        {detail?.capaian && detail.capaian.trim().length < 200 && detail.terlaksana !== 'tidak' && (
                          <p className="text-xs text-red-500 mt-1">Minimal 200 karakter (saat ini: {detail.capaian.trim().length})</p>
                        )}
                      </div>
                    )}

                    <div className="space-y-2 md:col-span-2" data-activity-field="pendingIssue">
                      <div className="flex items-center justify-between">
                        <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                          Pending Issue
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={detail?.noPendingIssue || false}
                            onChange={(e) => updateDetail(activityId, 'noPendingIssue', e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                          <span className="text-xs text-slate-600 dark:text-slate-300">Tidak ada pending issue</span>
                        </label>
                      </div>
                      <textarea
                        value={detail?.pendingIssue || ''}
                        disabled={detail?.noPendingIssue}
                        onChange={event =>
                          updateDetail(activityId, 'pendingIssue', event.target.value)
                        }
                        className={`app-input w-full rounded-lg px-3.5 py-2.5 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:opacity-50 disabled:bg-slate-50 dark:disabled:bg-slate-900 ${hasError('pendingIssue')
                          ? '!border-red-400 !bg-red-50 dark:!border-red-500 dark:!bg-red-900/30'
                          : ''
                          }`}
                        rows={3}
                        placeholder="Contoh: Belum ada penyelesaian masalah XYZ (Minimal 200 karakter)"
                      />
                      {!detail?.noPendingIssue && detail?.pendingIssue && detail.pendingIssue.trim().length < 200 && (
                        <p className="text-xs text-red-500 mt-1">Minimal 200 karakter (saat ini: {detail.pendingIssue.trim().length})</p>
                      )}
                    </div>

                    <div className="space-y-2 md:col-span-2" data-activity-field="rtlItems">
                      <div className="flex items-center justify-between">
                        <label className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                          Rencana Tindak Lanjut
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={detail?.noRtl || false}
                            onChange={(e) => updateDetail(activityId, 'noRtl', e.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                          <span className="text-xs text-slate-600 dark:text-slate-300">Tidak ada rencana tindak lanjut</span>
                        </label>
                      </div>
                      <div className={`space-y-2 ${detail?.noRtl ? 'opacity-50 pointer-events-none' : ''}`}>
                        {rtlItems.map((item, index) => (
                          <div
                            key={`${activityId}-rtl-${index}`}
                            className={`rounded-lg border p-2.5 ${hasError('rtlItems')
                              ? 'border-red-300 bg-red-50 dark:border-red-500 dark:bg-red-900/20'
                              : 'border-slate-200 dark:border-slate-800'
                              }`}
                          >
                            <div className="grid grid-cols-1 gap-2 md:grid-cols-[minmax(0,1fr)_180px_40px] md:items-end">
                              <div className="space-y-1 self-start">
                                <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                  RTL {index + 1}
                                </label>
                                <textarea
                                  value={item.text}
                                  disabled={detail?.noRtl}
                                  onChange={event => {
                                    const nextItems = rtlItems.map((rtlItem, rtlIndex) =>
                                      rtlIndex === index
                                        ? { ...rtlItem, text: event.target.value }
                                        : rtlItem
                                    );
                                    updateDetail(activityId, 'rtlItems', nextItems);
                                  }}
                                  className="app-input w-full rounded-md px-3 py-2 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:bg-slate-50 dark:disabled:bg-slate-900"
                                  rows={3}
                                  placeholder="Contoh: Rapat koordinasi lanjutan"
                                />
                              </div>
                              <div className="space-y-1 self-start">
                                <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                  Bulan/Tahun
                                </label>
                                <input
                                  type="month"
                                  value={item.targetMonth}
                                  disabled={detail?.noRtl}
                                  onChange={event => {
                                    const nextItems = rtlItems.map((rtlItem, rtlIndex) =>
                                      rtlIndex === index
                                        ? { ...rtlItem, targetMonth: event.target.value }
                                        : rtlItem
                                    );
                                    updateDetail(activityId, 'rtlItems', nextItems);
                                  }}
                                  min={rtlMonthMin}
                                  className="app-input w-full rounded-md px-3 py-2 text-sm transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500/40 disabled:bg-slate-50 dark:disabled:bg-slate-900"
                                />
                              </div>
                              <div className="flex self-start md:justify-end md:self-end">
                                <button
                                  type="button"
                                  disabled={detail?.noRtl}
                                  onClick={() => {
                                    const nextItems =
                                      rtlItems.length > 1
                                        ? rtlItems.filter((_, rtlIndex) => rtlIndex !== index)
                                        : [{ text: '', targetMonth: '' }];
                                    updateDetail(activityId, 'rtlItems', nextItems);
                                  }}
                                  className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 text-slate-500 transition-colors hover:bg-slate-100 hover:text-red-600 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-red-400 disabled:opacity-50 disabled:hover:bg-transparent"
                                  title="Hapus RTL"
                                  aria-label={`Hapus RTL ${index + 1}`}
                                >
                                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                                  </svg>
                                </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={detail?.noRtl}
                        onClick={() =>
                          updateDetail(activityId, 'rtlItems', [
                            ...rtlItems,
                            { text: '', targetMonth: '' },
                          ])
                        }
                        className="inline-flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-sm font-semibold text-blue-700 transition-colors hover:bg-blue-100 dark:border-blue-900/50 dark:bg-blue-950/20 dark:text-blue-300 dark:hover:bg-blue-950/30 disabled:opacity-50 disabled:hover:bg-blue-50 dark:disabled:hover:bg-blue-950/20"
                      >
                        <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                        </svg>
                        Tambah RTL
                      </button>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Wajib diisi kecuali opsi "Tidak ada rencana tindak lanjut" dicentang. Teks RTL dan bulan/tahun harus lengkap, dan bulan RTL harus setelah periode LKKB.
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
                Terapkan ke LKKB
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

export default LkbbActivityFlowModal;
