import React, { Suspense, useState, useRef, useMemo, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useDashboard } from '@/contexts/DashboardContext';
import { useYear } from '@/contexts/YearContext';
import { useAuth } from '@/contexts/AuthContext';
import { useActivityFilters } from '@/hooks/useActivityFilters';
import { useActivityForm } from '@/hooks/useActivityForm';
import { usePdfExport } from '@/hooks/usePdfExport';
import { useConfirmDialog } from '@/hooks/useConfirmDialog';
import DateInputDDMMYYYY from '@/components/DateInputDDMMYYYY';
import TimeInput24 from '@/components/TimeInput24';
import ActivityDocumentWorkspace from '@/components/dashboard/ActivityDocumentWorkspace';
import ActivityDocumentHeader from '@/components/dashboard/ActivityDocumentHeader';
import { Activity, ActivityAttachment } from '@/types';
import type { RkbActivityOverrideInput } from '@/components/modals/RkbActivityFlowModal';
import type { LkbbActivityOverrideInput } from '@/components/modals/LkbbActivityFlowModal';
import * as attachmentService from '@/services/activityAttachmentService';
import {
  addActivity,
  removeActivity,
  updateActivity,
  getRkbLkkbActivities,
  getUnitPKs,
  UnitPK,
  getMasterOptions,
  MasterOption,
  getUnits,
  Unit,
  getSetting,
  saveSetting,
  getDocumentSnapshot,
  saveDocumentSnapshot,
  deleteDocumentSnapshot,
  updateRkbLkkbInclusion,
} from '@/services/apiService';
import { fetchAiResponse, getLastSuccessfulModel, getActiveProviders, type ActiveAiProvider } from '@/services/aiService';
import { formatCurrency, formatActivityDate } from '@/utils/formatUtils';
import {
  buildActivityDocumentTable,
  buildKomponenDisplayMap,
  formatDateRangeCompact,
  formatLkbbFollowUpCell,
  normalizeActivityRowNumbers,
} from '@/utils/activityDocumentTables';
import type { ActivityDocumentTable, ActivityDocumentType } from '@/utils/activityDocumentTables';
import {
  getActivityPlannedEndDate as getStoredPlannedEndDate,
  getActivityPlannedStartDate as getStoredPlannedStartDate,
  getActivityRealizedEndDate as getStoredRealizedEndDate,
  getActivityRealizedStartDate as getStoredRealizedStartDate,
  serializeRealizedSchedule,
} from '@/utils/activitySchedule';
import {
  buildLkbbValidationDetailFromActivity,
  buildRkbValidationDetailFromActivity,
  getLkbbDetailErrors,
  getRkbDetailErrors,
} from '@/utils/activityDocumentValidation';
import {
  ACTIVITY_DOCUMENT_SETTING_SCOPE,
} from '@/utils/activityDocumentSettings';
import { PAGE_SIZE_OPTIONS, AiAutofillStep } from '@/constants/app';

interface ActivitiesSectionProps {
  showActivities: boolean;
  setShowActivities: (show: boolean) => void;
  isLoading?: boolean;
}

type ActivityFormDefaults = {
  layanan?: string;
  rb?: string;
  komponen_kegiatan?: string;
};

type ActivityCreateContext = 'agenda' | 'rkb' | 'lkbb';

type RkbOverridesByActivityId = Record<string, RkbActivityOverrideInput>;
type LkbbOverridesByActivityId = Record<string, LkbbActivityOverrideInput>;

const RKB_EDITED_PERIODS_SETTING_KEY = 'rkbEditedPeriodsByScope';

const SelectActivitiesModal = React.lazy(() => import('@/components/modals/SelectActivitiesModal'));
const RkbActivityFlowModal = React.lazy(() => import('@/components/modals/RkbActivityFlowModal'));
const LkbbActivityFlowModal = React.lazy(
  () => import('@/components/modals/LkbbActivityFlowModal')
);
const ActivityCalendarPanel = React.lazy(
  () => import('@/components/dashboard/ActivityCalendarPanel')
);
const ConfirmDialog = React.lazy(() => import('@/components/ConfirmDialog'));
const ActivityDetailModal = React.lazy(() => import('@/components/dashboard/ActivityDetailModal'));
const ActivityAutofillSelectionModal = React.lazy(
  () => import('@/components/dashboard/ActivityAutofillSelectionModal')
);
const ActivityAiAutofillStatusModal = React.lazy(
  () => import('@/components/dashboard/ActivityAiAutofillStatusModal')
);
const AdminUnitAccordion = React.lazy(() => import('@/components/dashboard/AdminUnitAccordion'));
const DocumentLockBanner = React.lazy(() => import('@/components/dashboard/DocumentLockBanner'));

const ActivitiesSection = React.forwardRef(function ActivitiesSection(
  { isLoading = false }: ActivitiesSectionProps,
  ref: React.ForwardedRef<HTMLDivElement>
) {
  const { activities, setActivities, result, selectedActivity, setSelectedActivity } =
    useDashboard();
  const { user, isAdmin } = useAuth();
  const { selectedYear: globalSelectedYear, availableYears: globalAvailableYears } = useYear();
  const { confirmDialog, showConfirmDialog, showWarningConfirmation, handleConfirm, closeConfirmDialog } =
    useConfirmDialog();
  const [unitPks, setUnitPks] = useState<UnitPK[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [activityDefaultsByUnit, setActivityDefaultsByUnit] = useState<
    Record<string, ActivityFormDefaults>
  >({});
  const [activeProviders, setActiveProviders] = useState<ActiveAiProvider[]>([]);
  const [selectedProviderId, setSelectedProviderId] = useState<number | null>(null);

  useEffect(() => {
    if (user?.id) {
      getActiveProviders(user.id).then(setActiveProviders);
    }
  }, [user?.id]);

  useEffect(() => {
    const fetchPks = async () => {
      let targetUnitId = user?.unit_id;
      if (selectedActivity?.unitId) {
        targetUnitId = selectedActivity.unitId;
      }

      if (targetUnitId) {
        try {
          const pks = await getUnitPKs(targetUnitId, globalSelectedYear);
          setUnitPks(pks);
        } catch (e) {
          console.error('Failed to fetch PKs', e);
          setUnitPks([]);
        }
      } else {
        setUnitPks([]);
      }
    };

    fetchPks();
  }, [user?.unit_id, selectedActivity?.unitId, globalSelectedYear]);

  const [komponenOptions, setKomponenOptions] = useState<MasterOption[]>([]);
  const [rbOptions, setRbOptions] = useState<MasterOption[]>([]);

  useEffect(() => {
    const fetchMasterOptions = async () => {
      const [k, r] = await Promise.all([getMasterOptions('komponen'), getMasterOptions('rb')]);
      setKomponenOptions(k);
      setRbOptions(r);
    };
    fetchMasterOptions();
  }, []);

  useEffect(() => {
    const fetchUnits = async () => {
      const unitData = await getUnits(globalSelectedYear);
      setUnits(unitData);
    };

    fetchUnits();
  }, [globalSelectedYear]);

  const [rkbMaxDate, setRkbMaxDate] = useState<number>(5);
  const [rkbDeadlineEnabled, setRkbDeadlineEnabled] = useState<boolean>(true);

  useEffect(() => {
    const fetchSettings = async () => {
      try {
        const [maxDateVal, enabledVal] = await Promise.all([
          getSetting('rkbMaxDate', '0'),
          getSetting('rkbDeadlineEnabled', '0')
        ]);
        if (maxDateVal) setRkbMaxDate(parseInt(maxDateVal, 10));
        setRkbDeadlineEnabled(enabledVal !== 'false');
      } catch (err) {
        // ignore
      }
    };
    fetchSettings();
  }, []);


  useEffect(() => {
    const loadActivityDefaults = async () => {
      if (!user?.id) {
        setActivityDefaultsByUnit({});
        return;
      }

      try {
        const rawDefaults = await getSetting('activityFormDefaultsByUnit', user.id);
        if (!rawDefaults) {
          setActivityDefaultsByUnit({});
          return;
        }

        const parsedDefaults = JSON.parse(rawDefaults);
        if (
          parsedDefaults &&
          typeof parsedDefaults === 'object' &&
          !Array.isArray(parsedDefaults)
        ) {
          setActivityDefaultsByUnit(parsedDefaults as Record<string, ActivityFormDefaults>);
        } else {
          setActivityDefaultsByUnit({});
        }
      } catch (error) {
        console.error('Gagal memuat default form kegiatan per unit:', error);
        setActivityDefaultsByUnit({});
      }
    };

    loadActivityDefaults();
  }, [user?.id]);

  useEffect(() => {
    const loadUserMonthFilters = async () => {
      if (!user?.id) return;
      try {
        const [savedRkbMonth, savedLkbbMonth] = await Promise.all([
          getSetting('rkbSelectedMonth', user.id),
          getSetting('lkbbSelectedMonth', user.id)
        ]);
        
        if (savedRkbMonth !== null) {
          const parsedRkb = parseInt(savedRkbMonth, 10);
          if (!isNaN(parsedRkb) && parsedRkb >= 0 && parsedRkb <= 11) {
            setRkbSelectedMonth(parsedRkb);
            localStorage.setItem('rkbSelectedMonth', String(parsedRkb));
          }
        }
        
        if (savedLkbbMonth !== null) {
          const parsedLkbb = parseInt(savedLkbbMonth, 10);
          if (!isNaN(parsedLkbb) && parsedLkbb >= 0 && parsedLkbb <= 11) {
            setLkbbSelectedMonth(parsedLkbb);
            localStorage.setItem('lkbbSelectedMonth', String(parsedLkbb));
          }
        }
      } catch (err) {
        console.error('Gagal memuat pengaturan filter bulan RKB/LKKB:', err);
      }
    };

    loadUserMonthFilters();
  }, [user?.id]);

  // AI Autofill States

  // Local state for AI Autofill
  const [isAiAutofilling, setIsAiAutofilling] = useState(false);
  const [aiAutofillSteps, setAiAutofillSteps] = useState<AiAutofillStep[]>([]);
  const [aiAutofillModal, setAiAutofillModal] = useState<{
    isOpen: boolean;
    status: 'processing' | 'success' | 'error' | 'info';
    title: string;
    model: string;
    message: string;
  }>({
    isOpen: false,
    status: 'info',
    title: 'Pengisian Otomatis AI',
    model: '',
    message: '',
  });
  const [, setAiAutofillMetrics] = useState<{
    ocrExtractedChars: number;
    ocrElapsedMs: number;
    aiElapsedMs: number;
    totalElapsedMs: number;
    appliedFieldCount: number;
    extractedPages: number;
    totalPages: number;
    missingFieldCount: number;
  } | null>(null);
  const [aiAutofillTiming, setAiAutofillTiming] = useState<{
    processStartMs: number | null;
    processEndMs: number | null;
    extractStartMs: number | null;
    extractEndMs: number | null;
    analyzeStartMs: number | null;
    analyzeEndMs: number | null;
  }>({
    processStartMs: null,
    processEndMs: null,
    extractStartMs: null,
    extractEndMs: null,
    analyzeStartMs: null,
    analyzeEndMs: null,
  });
  const [aiAutofillNowMs, setAiAutofillNowMs] = useState(0);

  // New states for multiple file selection
  const [autofillCandidates, setAutofillCandidates] = useState<File[]>([]);
  const [showAutofillFileSelection, setShowAutofillFileSelection] = useState(false);
  const [selectedAutofillFiles, setSelectedAutofillFiles] = useState<Set<string>>(new Set());
  const logAiAutofillDebug = (..._args: unknown[]) => undefined;

  const formatMillisecondsToSeconds = (milliseconds: number): string =>
    `${(milliseconds / 1000).toFixed(1)} detik`;
  const resetAiAutofillDisplay = useCallback(() => {
    setAiAutofillModal({
      isOpen: false,
      status: 'info',
      title: 'Pengisian Otomatis AI',
      model: '',
      message: '',
    });
    setAiAutofillMetrics(null);
    setAiAutofillTiming({
      processStartMs: null,
      processEndMs: null,
      extractStartMs: null,
      extractEndMs: null,
      analyzeStartMs: null,
      analyzeEndMs: null,
    });
    setAiAutofillNowMs(0);
  }, []);

  useEffect(() => {
    if (!aiAutofillModal.isOpen || !isAiAutofilling) return;
    const timer = window.setInterval(() => {
      setAiAutofillNowMs(window.performance.now());
    }, 100);
    return () => window.clearInterval(timer);
  }, [aiAutofillModal.isOpen, isAiAutofilling]);

  const getElapsedText = useCallback(
    (startMs: number | null, endMs: number | null) => {
      if (!startMs) return '-';
      const stopMs = endMs ?? aiAutofillNowMs;
      if (!stopMs || stopMs < startMs) return '0.0 detik';
      return formatMillisecondsToSeconds(stopMs - startMs);
    },
    [aiAutofillNowMs]
  );
  const getAiStepStatus = useCallback(
    (index: number): 'pending' | 'processing' | 'success' | 'error' => {
      const status = aiAutofillSteps[index]?.status;
      if (status === 'processing' || status === 'success' || status === 'error') {
        return status;
      }
      return 'pending';
    },
    [aiAutofillSteps]
  );
  const getAiStepProgress = useCallback(
    (
      status: 'pending' | 'processing' | 'success' | 'error',
      startMs: number | null,
      endMs: number | null
    ): number => {
      if (status === 'success' || status === 'error') return 100;
      if (status === 'pending') return 8;
      if (!startMs) return 12;

      const stopMs = endMs ?? aiAutofillNowMs;
      const elapsedMs = Math.max(0, stopMs - startMs);

      // Ease-out curve: cepat di awal, melambat mendekati akhir agar terasa "berjalan".
      const eased = 1 - Math.exp(-elapsedMs / 7000);
      return Math.min(92, 12 + 80 * eased);
    },
    [aiAutofillNowMs]
  );
  const aiAutofillStageItems = useMemo(
    () => [
      {
        key: 'extract',
        label: aiAutofillSteps[0]?.label || 'Mengekstrak teks dari dokumen...',
        detail: aiAutofillSteps[0]?.detail,
        durationLabel: 'Durasi OCR',
        durationValue: getElapsedText(
          aiAutofillTiming.extractStartMs,
          aiAutofillTiming.extractEndMs
        ),
        extras: [] as string[],
        status: getAiStepStatus(0),
        progress: getAiStepProgress(
          getAiStepStatus(0),
          aiAutofillTiming.extractStartMs,
          aiAutofillTiming.extractEndMs
        ),
      },
      {
        key: 'analyze',
        label: aiAutofillSteps[1]?.label || 'Menganalisis konten dengan AI...',
        detail: aiAutofillSteps[1]?.detail,
        durationLabel: 'Durasi Request AI',
        durationValue: getElapsedText(
          aiAutofillTiming.analyzeStartMs,
          aiAutofillTiming.analyzeEndMs
        ),
        extras: aiAutofillModal.model ? [`Model AI: ${aiAutofillModal.model}`] : [],
        status: getAiStepStatus(1),
        progress: getAiStepProgress(
          getAiStepStatus(1),
          aiAutofillTiming.analyzeStartMs,
          aiAutofillTiming.analyzeEndMs
        ),
      },
    ],
    [
      aiAutofillModal.model,
      aiAutofillSteps,
      aiAutofillTiming.analyzeEndMs,
      aiAutofillTiming.analyzeStartMs,
      aiAutofillTiming.extractEndMs,
      aiAutofillTiming.extractStartMs,
      getAiStepProgress,
      getAiStepStatus,
      getElapsedText,
    ]
  );

  // State for form errors
  const [formError, setFormError] = useState('');

  // State for Lampiran highlight
  const [isLampiranHighlighted, setIsLampiranHighlighted] = useState(false);
  const lampiranRef = useRef<HTMLDivElement>(null);

  // State for sorting
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(
    null
  );

  // Tab state
  const [activeTab, setActiveTab] = useState<'list' | 'rkb' | 'lkbb' | 'calendar'>(() => {
    const saved = localStorage.getItem('sapa_activeActivitiesTab');
    return (saved as 'list' | 'rkb' | 'lkbb' | 'calendar') || 'list';
  });

  useEffect(() => {
    localStorage.setItem('sapa_activeActivitiesTab', activeTab);
  }, [activeTab]);

  const statusFilterEnabled = activeTab === 'list';
  const [shouldReturnToRkb, setShouldReturnToRkb] = useState(false);
  const [shouldReturnToLkbb, setShouldReturnToLkbb] = useState(false);
  const [pendingRkbActiveActivityId, setPendingRkbActiveActivityId] = useState<string | null>(null);
  const [pendingLkbbActiveActivityId, setPendingLkbbActiveActivityId] = useState<string | null>(null);
  const [activityCreateContext, setActivityCreateContext] =
    useState<ActivityCreateContext>('agenda');
  const [activityOrganizerType, setActivityOrganizerType] = useState<
    'unit-sendiri' | 'undangan-eksternal'
  >('unit-sendiri');

  const [isStatusDropdownOpen, setIsStatusDropdownOpen] = useState(false);
  const statusDropdownRef = useRef<HTMLDivElement>(null);
  const pdfImportInputRef = useRef<HTMLInputElement>(null);

  // Hooks
  const currentYear = globalSelectedYear;
  const currentMonthIndex = useMemo(() => {
    const reportDate = result?.reportDate ? new Date(result.reportDate) : new Date();
    return reportDate.getMonth();
  }, [result?.reportDate]);

  const {
    activitySearchTerm,
    setActivitySearchTerm,
    selectedYear,
    setSelectedYear,
    selectedMonth,
    setSelectedMonth,
    selectedStatus,
    setSelectedStatus,
    filteredActivities,
    monthOptions,
    hasNoDateActivities,
  } = useActivityFilters(activities, currentYear, currentMonthIndex, globalAvailableYears, {
    statusFilterEnabled,
    periodFilterEnabled: activeTab !== 'lkbb' && activeTab !== 'rkb',
  });

  const [rkbSelectedMonth, setRkbSelectedMonth] = useState<number>(() => {
    try {
      const cached = localStorage.getItem('rkbSelectedMonth');
      if (cached !== null) {
        const parsed = parseInt(cached, 10);
        if (!isNaN(parsed) && parsed >= 0 && parsed <= 11) return parsed;
      }
    } catch (e) {}
    return new Date().getMonth();
  });
  const [lkbbSelectedMonth, setLkbbSelectedMonth] = useState<number>(() => {
    try {
      const cached = localStorage.getItem('lkbbSelectedMonth');
      if (cached !== null) {
        const parsed = parseInt(cached, 10);
        if (!isNaN(parsed) && parsed >= 0 && parsed <= 11) return parsed;
      }
    } catch (e) {}
    return new Date().getMonth();
  });

  const isRkbEditAllowed = useMemo(() => {
    if (isAdmin) return true;
    if (!rkbDeadlineEnabled) return true;
    
    // Allow editing for future months and years, block for past
    const now = new Date();
    const currentYearVal = now.getFullYear();
    const currentMonthVal = now.getMonth();
    const today = now.getDate();

    if (typeof selectedYear === 'number') {
      if (selectedYear > currentYearVal) return true;
      if (selectedYear < currentYearVal) return false;
      
      // Same year
      if (rkbSelectedMonth > currentMonthVal) return true;
      if (rkbSelectedMonth < currentMonthVal) return false;
      
      // Same year and same month
      return today <= rkbMaxDate;
    }

    return today <= rkbMaxDate;
  }, [rkbDeadlineEnabled, rkbMaxDate, isAdmin, rkbSelectedMonth, selectedYear]);

  // RKB and LKKB have their own independent month filters (rkbSelectedMonth, lkbbSelectedMonth)
  // so no auto-switch needed here.

  // Pagination state (managed locally instead of hook)
  const [activitiesPage, setActivitiesPage] = useState(1);
  const [activitiesPerPage, setActivitiesPerPage] = useState(() => {
    const saved = localStorage.getItem('sapa_activities_per_page');
    if (saved === 'all') return 1000000;
    return Number(saved) || 10;
  });

  const totalActivities = filteredActivities.length;
  const totalPages = Math.max(1, Math.ceil(totalActivities / activitiesPerPage));
  const pageRangeStart = totalActivities === 0 ? 0 : (activitiesPage - 1) * activitiesPerPage + 1;
  const pageRangeEnd = Math.min(activitiesPage * activitiesPerPage, totalActivities);
  const statusOptions = useMemo(
    () => [
      {
        value: 'Rencana',
        label: 'Rencana',
        description: 'Kegiatan belum berjalan; masih dalam tahap perencanaan.',
      },
      {
        value: 'Komitmen',
        label: 'Komitmen',
        description: 'Sudah terdapat ikatan/kontrak kerja; belum dibayar.',
      },
      {
        value: 'Outstanding',
        label: 'Outstanding',
        description: 'Kegiatan telah selesai; menunggu proses pembayaran.',
      },
      {
        value: 'Terbayar',
        label: 'Terbayar',
        description: 'Kegiatan dan proses pembayaran telah selesai sepenuhnya.',
      },
    ],
    []
  );

  const normalizeTimeDisplay = (value?: string | null): string => {
    if (!value) return '';
    const match = String(value).match(/^(\d{2}:\d{2})/);
    return match ? match[1] : '';
  };

  const normalizeAiDate = (value?: string | null): string => {
    if (!value) return '';
    const trimmed = String(value).trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : '';
  };

  const normalizeAiStatus = (value?: string | null): string => {
    if (!value) return 'Rencana';
    const trimmed = String(value).trim().toLowerCase();
    if (trimmed === 'rencana') return 'Rencana';
    if (trimmed === 'komitmen') return 'Komitmen';
    if (trimmed === 'outstanding') return 'Outstanding';
    if (trimmed === 'terbayar') return 'Terbayar';
    return 'Rencana';
  };

  const normalizeAiText = (value?: unknown): string => {
    if (typeof value !== 'string') return '';
    return value.trim();
  };

  const normalizeAiPreviewData = (raw: unknown) => {
    const rawRecord = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<
      string,
      unknown
    >;
    const tanggalMulai = normalizeAiDate((rawRecord.tanggal_mulai || rawRecord.tanggal) as string);
    const tanggalAkhir = normalizeAiDate(
      (rawRecord.tanggal_akhir || rawRecord.tanggal_mulai || rawRecord.tanggal) as string
    );
    const tanggalRealisasiMulai = normalizeAiDate(
      (rawRecord.tanggal_realisasi_mulai || rawRecord.tanggal_realisasi) as string
    );
    const tanggalRealisasiAkhir = normalizeAiDate(
      (rawRecord.tanggal_realisasi_akhir ||
        rawRecord.tanggal_realisasi_mulai ||
        rawRecord.tanggal_realisasi) as string
    );

    return {
      nama: normalizeAiText(rawRecord.nama),
      lokasi: normalizeAiText(rawRecord.lokasi),
      penyelenggara: normalizeAiText(rawRecord.penyelenggara),
      keterangan: normalizeAiText(rawRecord.keterangan),
      tanggal: tanggalMulai,
      tanggal_mulai: tanggalMulai,
      tanggal_akhir: tanggalAkhir,
      waktu_mulai: normalizeTimeDisplay(rawRecord.waktu_mulai as string),
      waktu_akhir: normalizeTimeDisplay(rawRecord.waktu_akhir as string),
      tanggal_realisasi: serializeRealizedSchedule({
        tanggal_mulai: tanggalRealisasiMulai,
        tanggal_akhir: tanggalRealisasiAkhir,
      }),
      status: normalizeAiStatus(rawRecord.status as string),
      tujuan_kegiatan: normalizeAiText(rawRecord.tujuan_kegiatan),
      kl_unit_terkait: normalizeAiText(rawRecord.kl_unit_terkait),
      penanggung_jawab: normalizeAiText(rawRecord.penanggung_jawab),
      capaian: normalizeAiText(rawRecord.capaian),
      pending_issue: normalizeAiText(rawRecord.pending_issue),
      rencana_tindak_lanjut: normalizeAiText(rawRecord.rencana_tindak_lanjut),
      komponen_kegiatan: normalizeAiText(rawRecord.komponen_kegiatan),
      rb: normalizeAiText(rawRecord.rb),
      kesesuaian_pk: normalizeAiText(rawRecord.kesesuaian_pk),
    };
  };

  type AiAutofillFieldRequest = {
    key: string;
    description: string;
    example: string;
  };

  const getMissingAutofillFieldRequests = (): AiAutofillFieldRequest[] => {
    const isEmpty = (value?: string | null) => !(value || '').trim();
    const requests: AiAutofillFieldRequest[] = [];

    if (isEmpty(newActivity.nama)) {
      requests.push({
        key: 'nama',
        description: 'Nama Kegiatan (ringkas, jelas).',
        example: 'Rapat Koordinasi Program X',
      });
    }
    if (isEmpty(newActivity.status)) {
      requests.push({
        key: 'status',
        description: 'Status Kegiatan (pilih satu: Rencana, Komitmen, Outstanding, Terbayar).',
        example: 'Rencana',
      });
    }
    if (isEmpty(newActivity.tanggal_mulai)) {
      requests.push({
        key: 'tanggal_mulai',
        description: 'Tanggal Mulai Pelaksanaan (format YYYY-MM-DD).',
        example: '2026-02-24',
      });
    }
    if (isEmpty(newActivity.tanggal_akhir)) {
      requests.push({
        key: 'tanggal_akhir',
        description: 'Tanggal Akhir Pelaksanaan (format YYYY-MM-DD).',
        example: '2026-02-24',
      });
    }
    if (isEmpty(newActivity.waktu_mulai)) {
      requests.push({
        key: 'waktu_mulai',
        description: 'Waktu Mulai Pelaksanaan (format HH:mm, opsional jika ada).',
        example: '09:00',
      });
    }
    if (isEmpty(newActivity.waktu_akhir)) {
      requests.push({
        key: 'waktu_akhir',
        description: 'Waktu Akhir Pelaksanaan (format HH:mm, opsional jika ada).',
        example: '12:00',
      });
    }
    if (isEmpty(newActivity.lokasi)) {
      requests.push({
        key: 'lokasi',
        description: 'Lokasi kegiatan (jika ada).',
        example: 'Ruang Rapat Lt. 3',
      });
    }
    if (isEmpty(newActivity.penyelenggara)) {
      requests.push({
        key: 'penyelenggara',
        description: 'Penyelenggara (jika ada).',
        example: 'Biro MKKSDM',
      });
    }
    if (isEmpty(newActivity.keterangan)) {
      requests.push({
        key: 'keterangan',
        description: 'Keterangan tambahan (jika ada).',
        example: 'Koordinasi internal lintas unit',
      });
    }
    if (isEmpty(newActivity.penanggung_jawab)) {
      requests.push({
        key: 'penanggung_jawab',
        description: 'PIC/Dispo Kepada (jika ada).',
        example: 'Nama PIC',
      });
    }
    return requests;
  };

  const parseAiJsonResponse = (responseText: string) => {
    const cleaned = responseText
      .replace(/```json/gi, '```')
      .replace(/```/g, '')
      .trim();

    try {
      return JSON.parse(cleaned);
    } catch {
      // Fallback to scanning first valid JSON object in mixed text response.
    }

    let start = -1;
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = 0; i < cleaned.length; i++) {
      const ch = cleaned[i];

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
        continue;
      }

      if (ch === '{') {
        if (depth === 0) start = i;
        depth += 1;
        continue;
      }

      if (ch === '}') {
        depth -= 1;
        if (depth === 0 && start >= 0) {
          const candidate = cleaned.slice(start, i + 1);
          try {
            return JSON.parse(candidate);
          } catch {
            start = -1;
          }
        }
      }
    }

    throw new Error('Gagal memparsing respons AI');
  };

  const buildNextActivityFromAiData = (
    current: typeof newActivity,
    aiData: ReturnType<typeof normalizeAiPreviewData>
  ) => {
    const isEmpty = (value?: string | null) => !(value || '').trim();
    const fillIfEmpty = (fieldValue?: string | null, incoming?: string | null) =>
      isEmpty(fieldValue) ? (incoming || '').trim() || fieldValue || '' : fieldValue || '';

    const nextStatus = isEmpty(current.status) ? aiData.status || current.status : current.status;
    const shouldClearRealisasiByStatus = ['rencana', 'komitmen'].includes(
      (nextStatus || '').toLowerCase()
    );

    const nextTanggalMulai = fillIfEmpty(
      current.tanggal_mulai,
      aiData.tanggal_mulai || aiData.tanggal
    );
    const nextTanggalAkhir = fillIfEmpty(
      current.tanggal_akhir,
      aiData.tanggal_akhir || nextTanggalMulai
    );
    const currentTanggalRealisasiMulai = getStoredRealizedStartDate(current);
    const currentTanggalRealisasiAkhir = getStoredRealizedEndDate(current);
    const incomingRealizedStart = getStoredRealizedStartDate(aiData);
    const incomingRealizedEnd = getStoredRealizedEndDate(aiData);
    const nextTanggalRealisasiMulai = shouldClearRealisasiByStatus
      ? ''
      : fillIfEmpty(currentTanggalRealisasiMulai, incomingRealizedStart);
    const nextTanggalRealisasiAkhir = shouldClearRealisasiByStatus
      ? ''
      : fillIfEmpty(currentTanggalRealisasiAkhir, incomingRealizedEnd || nextTanggalRealisasiMulai);

    const next = {
      ...current,
      nama: fillIfEmpty(current.nama, aiData.nama),
      status: nextStatus,
      lokasi: fillIfEmpty(current.lokasi, aiData.lokasi),
      penyelenggara: fillIfEmpty(current.penyelenggara, aiData.penyelenggara),
      keterangan: fillIfEmpty(current.keterangan, aiData.keterangan),
      tanggal_mulai: nextTanggalMulai,
      tanggal_akhir: nextTanggalAkhir,
      tanggal_rencana: nextTanggalMulai,
      waktu_mulai: fillIfEmpty(current.waktu_mulai, aiData.waktu_mulai),
      waktu_akhir: fillIfEmpty(current.waktu_akhir, aiData.waktu_akhir),
      tanggal_realisasi: serializeRealizedSchedule({
        tanggal_mulai: nextTanggalRealisasiMulai,
        tanggal_akhir: nextTanggalRealisasiAkhir,
      }),
      tujuan_kegiatan: fillIfEmpty(current.tujuan_kegiatan, aiData.tujuan_kegiatan),
      kl_unit_terkait: fillIfEmpty(current.kl_unit_terkait, aiData.kl_unit_terkait),
      penanggung_jawab: fillIfEmpty(current.penanggung_jawab, aiData.penanggung_jawab),
      capaian: fillIfEmpty(current.capaian, aiData.capaian),
      pending_issue: fillIfEmpty(current.pending_issue, aiData.pending_issue),
      rencana_tindak_lanjut: fillIfEmpty(
        current.rencana_tindak_lanjut,
        aiData.rencana_tindak_lanjut
      ),
      komponen_kegiatan: fillIfEmpty(current.komponen_kegiatan, aiData.komponen_kegiatan),
      rb: fillIfEmpty(current.rb, aiData.rb),
      kesesuaian_pk: fillIfEmpty(current.kesesuaian_pk, aiData.kesesuaian_pk),
    };

    const trackedKeys: Array<keyof typeof next> = [
      'nama',
      'status',
      'lokasi',
      'penyelenggara',
      'keterangan',
      'tanggal_mulai',
      'tanggal_akhir',
      'waktu_mulai',
      'waktu_akhir',
      'tanggal_realisasi',
      'tujuan_kegiatan',
      'kl_unit_terkait',
      'penanggung_jawab',
      'capaian',
      'pending_issue',
      'rencana_tindak_lanjut',
      'komponen_kegiatan',
      'rb',
      'kesesuaian_pk',
    ];

    const filledFieldCount = trackedKeys.reduce((count, key) => {
      const beforeValue = (current[key] ?? '').toString().trim();
      const afterValue = (next[key] ?? '').toString().trim();
      if (!beforeValue && afterValue) {
        return count + 1;
      }
      return count;
    }, 0);

    return {
      next,
      filledFieldCount,
    };
  };

  const applyAiDataToEmptyFields = (aiData: ReturnType<typeof normalizeAiPreviewData>): number => {
    const { next, filledFieldCount } = buildNextActivityFromAiData(newActivity, aiData);
    setNewActivity(next);
    return filledFieldCount;
  };

  const getActivityPlannedStartDate = (activity: Activity): string => {
    return getStoredPlannedStartDate(activity) || getStoredRealizedStartDate(activity) || '';
  };

  const getActivityPlannedEndDate = (activity: Activity): string => {
    return getStoredPlannedEndDate(activity) || getActivityPlannedStartDate(activity);
  };

  const getActivityRealizedStartDate = useCallback((activity: Activity): string => {
    return getStoredRealizedStartDate(activity);
  }, []);

  const getActivityRealizedEndDate = useCallback(
    (activity: Activity): string => {
      return getStoredRealizedEndDate(activity) || getActivityRealizedStartDate(activity);
    },
    [getActivityRealizedStartDate]
  );

  const getActivityEffectiveDate = useCallback(
    (activity: Activity): string => {
      const normalizedStatus = (activity.status || '').toLowerCase();
      if (['outstanding', 'terbayar'].includes(normalizedStatus)) {
        return (
          getActivityRealizedStartDate(activity) ||
          getStoredPlannedEndDate(activity) ||
          getStoredPlannedStartDate(activity) ||
          ''
        );
      }

      return (
        getStoredPlannedStartDate(activity) ||
        getStoredPlannedEndDate(activity) ||
        getActivityRealizedStartDate(activity) ||
        ''
      );
    },
    [getActivityRealizedStartDate]
  );

  const matchesCurrentActivityListFilters = useCallback(
    (activity: Activity): boolean => {
      const category = activity.category || 'agenda';
      if (category !== 'agenda') {
        return false;
      }

      if (activeTab !== 'list') {
        return true;
      }

      const normalizedSearch = activitySearchTerm.trim().toLowerCase();
      if (normalizedSearch) {
        const searchableFields = [
          activity.nama,
          activity.layanan,
          activity.unitName || '',
          activity.kl_unit_terkait,
          activity.tujuan_kegiatan,
          activity.rb,
          activity.komponen_kegiatan,
        ];
        const matchesSearch = searchableFields.some(value =>
          String(value || '')
            .toLowerCase()
            .includes(normalizedSearch)
        );
        if (!matchesSearch) {
          return false;
        }
      }

      if (statusFilterEnabled && !selectedStatus.has('all')) {
        const activityStatus = (activity.status || 'tanpa-status').toLowerCase();
        if (!selectedStatus.has(activityStatus)) {
          return false;
        }
      }

      const effectiveDate = getActivityEffectiveDate(activity);
      if (!effectiveDate) {
        return selectedMonth === 'all' && selectedYear === 'all';
      }

      const date = new Date(effectiveDate);
      if (Number.isNaN(date.getTime())) {
        return selectedMonth === 'all' && selectedYear === 'all';
      }

      if (selectedMonth === 'no-date') {
        return false;
      }

      const monthMatches = selectedMonth === 'all' || date.getMonth() === selectedMonth;
      const yearMatches = selectedYear === 'all' || date.getFullYear() === selectedYear;
      return monthMatches && yearMatches;
    },
    [
      activeTab,
      activitySearchTerm,
      getActivityEffectiveDate,
      selectedMonth,
      selectedStatus,
      selectedYear,
      statusFilterEnabled,
    ]
  );

  const revealSavedActivityInList = useCallback(
    (activity: Activity) => {
      if (activeTab !== 'list') {
        return;
      }

      setActivitySearchTerm('');
      if (statusFilterEnabled) {
        setSelectedStatus(new Set(['all']));
      }

      const effectiveDate = getActivityEffectiveDate(activity);
      if (!effectiveDate) {
        setSelectedYear('all');
        setSelectedMonth('all');
        setActivitiesPage(1);
        return;
      }

      const date = new Date(effectiveDate);
      if (Number.isNaN(date.getTime())) {
        setSelectedYear('all');
        setSelectedMonth('all');
        setActivitiesPage(1);
        return;
      }

      setSelectedYear(date.getFullYear());
      setSelectedMonth(date.getMonth());
      setActivitiesPage(1);
    },
    [
      activeTab,
      getActivityEffectiveDate,
      setActivitySearchTerm,
      setSelectedMonth,
      setSelectedStatus,
      setSelectedYear,
      statusFilterEnabled,
    ]
  );

  const formatActivitySchedule = (activity: Activity): string => {
    const startDate = getActivityPlannedStartDate(activity);
    const endDate = getActivityPlannedEndDate(activity);
    if (!startDate && !endDate) return '-';
    if (startDate && endDate && startDate !== endDate) {
      const startDateObj = new Date(startDate);
      const endDateObj = new Date(endDate);
      if (
        !Number.isNaN(startDateObj.getTime()) &&
        !Number.isNaN(endDateObj.getTime()) &&
        startDateObj.getFullYear() === endDateObj.getFullYear()
      ) {
        const startShort = startDateObj.toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'short',
        });
        return `${startShort} - ${formatActivityDate(endDate)}`;
      }
      return `${formatActivityDate(startDate)} - ${formatActivityDate(endDate)}`;
    }
    return formatActivityDate(startDate || endDate) || '-';
  };

  const formatActivityExecutionTime = (activity: Activity): string => {
    const startTime = normalizeTimeDisplay(activity.waktu_mulai);
    const endTime = normalizeTimeDisplay(activity.waktu_akhir);
    if (!startTime && !endTime) return '-';
    if (startTime && endTime) return `${startTime} - ${endTime}`;
    return startTime || endTime || '-';
  };

  const formatActivityRealizationSchedule = (activity: Activity): string => {
    const startDate = getActivityRealizedStartDate(activity);
    const endDate = getActivityRealizedEndDate(activity);
    if (!startDate && !endDate) return '-';
    if (startDate && endDate && startDate !== endDate) {
      const startDateObj = new Date(startDate);
      const endDateObj = new Date(endDate);
      if (
        !Number.isNaN(startDateObj.getTime()) &&
        !Number.isNaN(endDateObj.getTime()) &&
        startDateObj.getFullYear() === endDateObj.getFullYear()
      ) {
        const startShort = startDateObj.toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'short',
        });
        return `${startShort} - ${formatActivityDate(endDate)}`;
      }
      return `${formatActivityDate(startDate)} - ${formatActivityDate(endDate)}`;
    }
    return formatActivityDate(startDate || endDate) || '-';
  };

  const formatActivityRealizationTime = (activity: Activity): string => {
    const startTime = normalizeTimeDisplay(activity.waktu_mulai);
    const endTime = normalizeTimeDisplay(activity.waktu_akhir);
    if (!startTime && !endTime) return '-';
    if (startTime && endTime) return `${startTime} - ${endTime}`;
    return startTime || endTime || '-';
  };

  const formatOptionalText = (value?: string | null): string => {
    const normalized = (value || '').trim();
    return normalized || '-';
  };
  const handleSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const sortedActivities = useMemo(() => {
    const sortableItems = [...filteredActivities];
    if (sortConfig !== null) {
      sortableItems.sort((a, b) => {
        const rawAValue = a[sortConfig.key as keyof Activity];
        const rawBValue = b[sortConfig.key as keyof Activity];
        let aValue: string | number =
          typeof rawAValue === 'number' ? rawAValue : String(rawAValue || '').toLowerCase();
        let bValue: string | number =
          typeof rawBValue === 'number' ? rawBValue : String(rawBValue || '').toLowerCase();

        // Special handling for derived or complex fields
        if (sortConfig.key === 'tanggal') {
          aValue = getStoredPlannedStartDate(a);
          bValue = getStoredPlannedStartDate(b);
        } else if (sortConfig.key === 'total_alokasi') {
          aValue = a.allocations.reduce((sum, alloc) => sum + (alloc.jumlah || 0), 0);
          bValue = b.allocations.reduce((sum, alloc) => sum + (alloc.jumlah || 0), 0);
        } else if (sortConfig.key === 'unitName') {
          aValue = (a.unitName || '').toLowerCase();
          bValue = (b.unitName || '').toLowerCase();
        } else if (sortConfig.key === 'nama') {
          aValue = (a.nama || '').toLowerCase();
          bValue = (b.nama || '').toLowerCase();
        }

        if (aValue < bValue) {
          return sortConfig.direction === 'asc' ? -1 : 1;
        }
        if (aValue > bValue) {
          return sortConfig.direction === 'asc' ? 1 : -1;
        }
        return 0;
      });
    }
    return sortableItems;
  }, [filteredActivities, sortConfig]);
  const sortedAllActivities = useMemo(() => {
    const sortableItems = [...activities];
    if (sortConfig !== null) {
      sortableItems.sort((a, b) => {
        const rawAValue = a[sortConfig.key as keyof Activity];
        const rawBValue = b[sortConfig.key as keyof Activity];
        let aValue: string | number =
          typeof rawAValue === 'number' ? rawAValue : String(rawAValue || '').toLowerCase();
        let bValue: string | number =
          typeof rawBValue === 'number' ? rawBValue : String(rawBValue || '').toLowerCase();

        if (sortConfig.key === 'tanggal') {
          aValue = getStoredPlannedStartDate(a);
          bValue = getStoredPlannedStartDate(b);
        } else if (sortConfig.key === 'total_alokasi') {
          aValue = a.allocations.reduce((sum, alloc) => sum + (alloc.jumlah || 0), 0);
          bValue = b.allocations.reduce((sum, alloc) => sum + (alloc.jumlah || 0), 0);
        } else if (sortConfig.key === 'unitName') {
          aValue = (a.unitName || '').toLowerCase();
          bValue = (b.unitName || '').toLowerCase();
        } else if (sortConfig.key === 'nama') {
          aValue = (a.nama || '').toLowerCase();
          bValue = (b.nama || '').toLowerCase();
        }

        if (aValue < bValue) {
          return sortConfig.direction === 'asc' ? -1 : 1;
        }
        if (aValue > bValue) {
          return sortConfig.direction === 'asc' ? 1 : -1;
        }
        return 0;
      });
    }
    return sortableItems;
  }, [activities, sortConfig]);
  const paginatedActivities = useMemo(() => {
    const startIndex = (activitiesPage - 1) * activitiesPerPage;
    const endIndex = startIndex + activitiesPerPage;
    return sortedActivities.slice(startIndex, endIndex);
  }, [sortedActivities, activitiesPage, activitiesPerPage]);

  const handlePageSizeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value;
    localStorage.setItem('sapa_activities_per_page', value);
    if (value === 'all') {
      setActivitiesPerPage(1000000); // Set to large number
    } else {
      setActivitiesPerPage(Number(value));
    }
    setActivitiesPage(1);
  };

  // Admin: selected unit for creating activities on behalf of a unit
  const [adminSelectedUnitId, setAdminSelectedUnitId] = useState<number | null>(null);

  // Admin: selected unit for viewing RKB/LKBB documents per unit
  const [adminDocumentUnitId, setAdminDocumentUnitId] = useState<number | null>(null);

  // The effective unit ID used for document scope keys (RKB/LKBB)
  const documentScopeUnitId = useMemo(() => {
    if (isAdmin) return adminDocumentUnitId;
    return user?.unit_id ?? null;
  }, [isAdmin, adminDocumentUnitId, user?.unit_id]);

  // The effective unit name for document scope
  const documentScopeUnitName = useMemo(() => {
    if (isAdmin && adminDocumentUnitId) {
      const selectedUnit = units.find(u => u.id === adminDocumentUnitId);
      return selectedUnit?.name || '';
    }
    return user?.unit_name || '';
  }, [isAdmin, adminDocumentUnitId, units, user?.unit_name]);
  const documentScopeKey = useMemo(
    () =>
      `${documentScopeUnitId != null ? String(documentScopeUnitId) : 'global'}:${typeof selectedYear === 'number' ? selectedYear : 'all'}`,
    [documentScopeUnitId, selectedYear]
  );

  const getDocumentActivitiesCacheKey = (userId: string, unitId: number | null | undefined, year: number | string | undefined) => {
    return `sapa_doc_activities_${userId}_${unitId || 'global'}_${year || 'all'}`;
  };

  const [documentActivities, setDocumentActivities] = useState<Activity[]>([]);

  // Initialize from cache on mount
  useEffect(() => {
    if (typeof window !== 'undefined' && user?.id) {
      const year = typeof selectedYear === 'number' ? selectedYear : undefined;
      const unitId = isAdmin ? adminDocumentUnitId : documentScopeUnitId;
      const cacheKey = getDocumentActivitiesCacheKey(user.id, unitId, year);
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        try {
          setDocumentActivities(JSON.parse(cached));
        } catch (e) {
          console.error('Failed to parse cached document activities', e);
        }
      }
    }
  }, [adminDocumentUnitId, documentScopeUnitId, isAdmin, selectedYear, user?.id]);

  useEffect(() => {
    const loadDocumentActivities = async () => {
      if (!user?.id) {
        setDocumentActivities([]);
        return;
      }

      try {
        const year = typeof selectedYear === 'number' ? selectedYear : undefined;
        const unitId = isAdmin ? adminDocumentUnitId : documentScopeUnitId;
        const cacheKey = getDocumentActivitiesCacheKey(user.id, unitId, year);
        const data = await getRkbLkkbActivities(user.id, unitId, year);
        setDocumentActivities(data);
        sessionStorage.setItem(cacheKey, JSON.stringify(data));
      } catch (error) {
        console.error('Gagal memuat data RKB/LKKB:', error);
        setDocumentActivities([]);
      }
    };

    void loadDocumentActivities();
  }, [adminDocumentUnitId, documentScopeUnitId, isAdmin, selectedYear, user?.id]);


  // Activities filtered by the admin's selected document unit (for RKB/LKBB)
  const documentScopedActivities = useMemo(() => {
    if (!isAdmin || !adminDocumentUnitId) return documentActivities;
    return documentActivities.filter(a => a.unitId === adminDocumentUnitId);
  }, [adminDocumentUnitId, documentActivities, isAdmin]);
  const agendaScopedActivities = useMemo(() => {
    if (!isAdmin || !adminDocumentUnitId) return sortedAllActivities;
    return sortedAllActivities.filter(a => a.unitId === adminDocumentUnitId);
  }, [adminDocumentUnitId, isAdmin, sortedAllActivities]);

  const {
    newActivity,
    setNewActivity,
    isEditing,
    editingActivityId,
    showActivityForm,
    activityAttachments,
    newAttachmentFiles,
    attachmentsToRemove,
    isSaving,
    openNewActivityForm,
    openEditActivityForm,
    resetForm,
    handleAttachmentSelection,
    handleRemoveNewAttachment,
    toggleAttachmentRemoval,
    saveActivity,
  } = useActivityForm({
    userId: user?.id,
    unitId: isAdmin ? adminSelectedUnitId : undefined,
    onSuccess: (savedActivity, isEdit) => {
      setActivities(prev => {
        if (isEdit) {
          return prev.map(a => (a.id === savedActivity.id ? savedActivity : a));
        }
        return [savedActivity, ...prev];
      });
      setDocumentActivities(prev => {
        const exists = prev.some(activity => activity.id === savedActivity.id);
        if (exists) {
          return prev.map(activity =>
            activity.id === savedActivity.id ? { ...activity, ...savedActivity } : activity
          );
        }
        return [savedActivity, ...prev];
      });

      if (!matchesCurrentActivityListFilters(savedActivity)) {
        revealSavedActivityInList(savedActivity);
      }
    },
    onError: error => {
      setFormError(error);
    },
  });
  const selectedStatusOption = useMemo(
    () => statusOptions.find(option => option.value === (newActivity.status || '')) || null,
    [newActivity.status, statusOptions]
  );

  const formUnitName = useMemo(() => {
    // Admin creating new activity: use selected unit name
    if (isAdmin && !isEditing && adminSelectedUnitId) {
      const selectedUnit = units.find(u => u.id === adminSelectedUnitId);
      return selectedUnit?.name || '';
    }
    if (isEditing && editingActivityId) {
      const editingActivity = activities.find(activity => activity.id === editingActivityId);
      return editingActivity?.unitName || user?.unit_name || '';
    }
    return user?.unit_name || '';
  }, [activities, editingActivityId, isEditing, user?.unit_name, isAdmin, adminSelectedUnitId, units]);

  const formUnitId = useMemo(() => {
    // Admin creating new activity: use selected unit
    if (isAdmin && !isEditing && adminSelectedUnitId) {
      return adminSelectedUnitId;
    }
    if (isEditing && editingActivityId) {
      const editingActivity = activities.find(activity => activity.id === editingActivityId);
      return editingActivity?.unitId ?? user?.unit_id ?? null;
    }
    return user?.unit_id ?? null;
  }, [activities, editingActivityId, isEditing, user?.unit_id, isAdmin, adminSelectedUnitId]);

  const filteredKomponenOptions = useMemo(() => {
    const isAsistenDeputiUnit = formUnitName.toLowerCase().includes('asisten deputi');

    return komponenOptions.filter(option => {
      const optionTag = (option.tag || '').trim().toLowerCase();
      const isKeasdepanTag = optionTag.includes('keasdepan');
      return isAsistenDeputiUnit ? isKeasdepanTag : !isKeasdepanTag;
    });
  }, [formUnitName, komponenOptions]);

  const formUnitParentLevel1Name = useMemo(() => {
    if (!formUnitId || units.length === 0) return '';

    const unitMap = new Map<number, Unit>(
      units
        .filter((unit): unit is Unit & { id: number } => typeof unit.id === 'number')
        .map(unit => [unit.id, unit])
    );

    const currentUnit = unitMap.get(formUnitId);
    if (!currentUnit) return '';

    let level1ParentName = currentUnit.name || '';
    let currentParentId = currentUnit.parent_id ?? null;

    while (currentParentId && unitMap.has(currentParentId)) {
      const parentUnit = unitMap.get(currentParentId);
      if (!parentUnit) break;
      level1ParentName = parentUnit.name || level1ParentName;
      currentParentId = parentUnit.parent_id ?? null;
    }

    return level1ParentName;
  }, [formUnitId, units]);

  const filteredRbOptions = useMemo(() => {
    const isDeputiParentLevel1 = formUnitParentLevel1Name.toLowerCase().includes('deputi');

    return rbOptions.filter(option => {
      const optionTag = (option.tag || '').trim().toLowerCase();
      const isRbTematikTag = optionTag.includes('rb tematik') || optionTag.includes('tematik');
      return isDeputiParentLevel1 ? isRbTematikTag : !isRbTematikTag;
    });
  }, [formUnitParentLevel1Name, rbOptions]);
  const isDocumentFlowActivityCreate =
    !isEditing && (activityCreateContext === 'rkb' || activityCreateContext === 'lkbb');

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const clickedNode = event.target as Node;

      if (statusDropdownRef.current && !statusDropdownRef.current.contains(clickedNode)) {
        setIsStatusDropdownOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  const [rkbSnapshot, setRkbSnapshot] = useState<any | null>(null);
  const [lkbbSnapshot, setLkbbSnapshot] = useState<any | null>(null);

  const [importingDocumentType, setImportingDocumentType] = useState<ActivityDocumentType | null>(null);

  const handleImportPdfClick = (documentType: ActivityDocumentType) => {
    setImportingDocumentType(documentType);
    pdfImportInputRef.current?.click();
  };

  const handlePdfImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !importingDocumentType) return;

    if (file.type && file.type !== 'application/pdf') {
      setImportingDocumentType(null);
      if (pdfImportInputRef.current) pdfImportInputRef.current.value = '';
      setAiAutofillModal({
        isOpen: true,
        status: 'error',
        title: 'Import PDF Gagal',
        model: '',
        message: 'File yang dipilih harus berformat PDF.',
      });
      return;
    }

    if (!user?.id) {
      setImportingDocumentType(null);
      if (pdfImportInputRef.current) pdfImportInputRef.current.value = '';
      setAiAutofillModal({
        isOpen: true,
        status: 'error',
        title: 'Import PDF Gagal',
        model: '',
        message: 'Sesi pengguna tidak valid. Silakan login ulang.',
      });
      return;
    }

    if (pdfImportInputRef.current) pdfImportInputRef.current.value = '';

    const processStartMs = window.performance.now();
    setIsAiAutofilling(true);
    setAiAutofillSteps([]);
    setAiAutofillTiming({
      processStartMs,
      processEndMs: null,
      extractStartMs: processStartMs,
      extractEndMs: null,
      analyzeStartMs: null,
      analyzeEndMs: null,
    });
    setAiAutofillNowMs(processStartMs);
    setAiAutofillModal({
      isOpen: true,
      status: 'processing',
      title: `Import PDF ${importingDocumentType.toUpperCase()}`,
      model: '',
      message: 'Sistem sedang mengekstrak kegiatan dari dokumen PDF...',
    });

    try {
      setAiAutofillSteps([{ label: 'Mengekstrak teks dari PDF...', status: 'processing' }]);
      const { extractTextFromFile } = await import('@/utils/documentExtractor');
      let extractionMeta: {
        usedOcrFallback: boolean;
        extractedChars: number;
        pageCount: number;
        pagesExtracted: number;
        ocrElapsedMs: number;
      } | null = null;
      const text = await extractTextFromFile(file, {
        maxPdfOcrPages: 12,
        onMeta: meta => {
          extractionMeta = meta;
        },
      });
      
      if (!text || text.length < 100) {
        throw new Error('Gagal mengekstrak teks dari PDF. Pastikan file PDF tidak terenkripsi, kualitas scan cukup jelas, dan dapat dibaca.');
      }

      const extractEndMs = window.performance.now();
      setAiAutofillTiming(prev => ({
        ...prev,
        extractEndMs,
        analyzeStartMs: extractEndMs,
      }));

      const extractionDetail = extractionMeta
        ? extractionMeta.usedOcrFallback
          ? `OCR selesai (${extractionMeta.pagesExtracted}/${extractionMeta.pageCount} halaman, ${text.length} karakter).`
          : `Ekstraksi selesai (${extractionMeta.pageCount} halaman, ${text.length} karakter).`
        : `Ekstraksi selesai (${text.length} karakter).`;

      setAiAutofillSteps(prev => [
        { ...prev[0], status: 'success', detail: extractionDetail },
        { label: 'Menganalisis kegiatan dengan AI...', status: 'processing' }
      ]);

      const prompt = `
        Ekstrak daftar kegiatan dari teks dokumen ${importingDocumentType.toUpperCase()} berikut:
        
        ${text.substring(0, 15000)}
        
        Identifikasi field-field berikut untuk setiap kegiatan:
        - nama_kegiatan
        - tanggal (format YYYY-MM-DD)
        - alokasi_anggaran (angka saja)
        - komponen_kegiatan (contoh: PS: Persiapan, PL: Pelaksanaan)
        - penyelenggara / unit_terkait
        - tujuan_kegiatan
        - rb (contoh: 1.4)
        - pk (contoh: 1.1.4.1.1)

        Kembalikan dalam format JSON array of objects.
        Contoh:
        [
          {
            "nama_kegiatan": "Rapat X",
            "tanggal": "2026-06-09",
            "alokasi_anggaran": 500000,
            "komponen_kegiatan": "PL: Pelaksanaan",
            "penyelenggara": "Biro A",
            "tujuan_kegiatan": "...",
            "rb": "1.4",
            "pk": "1.1.4.1.1"
          }
        ]
        Kembalikan JSON valid SAJA.
      `;

      const aiResponse = await fetchAiResponse([{ role: 'user', content: prompt }], user?.id, selectedProviderId);
      const activitiesToImport = parseAiJsonResponse(aiResponse);
      const analyzeEndMs = window.performance.now();
      setAiAutofillTiming(prev => ({
        ...prev,
        analyzeEndMs,
      }));

      if (!Array.isArray(activitiesToImport) || activitiesToImport.length === 0) {
        throw new Error('AI tidak berhasil menemukan daftar kegiatan dalam dokumen ini.');
      }

      setAiAutofillSteps(prev => [
        prev[0],
        { ...prev[1], status: 'success', detail: `Ditemukan ${activitiesToImport.length} kegiatan.` },
        { label: 'Menyimpan kegiatan ke database...', status: 'processing' }
      ]);

      const unitId = isAdmin ? adminDocumentUnitId : (user.unit_id ?? null);
      const userId = user.id;
      const otherDocumentType = importingDocumentType === 'rkb' ? 'lkbb' : 'rkb';
      const importingUnitName = (documentScopeUnitName || user.unit_name || '').trim();
      const importedActivityIds: string[] = [];
      const importedDocumentActivities: Activity[] = [];

      for (const act of activitiesToImport) {
        const activityDate = typeof act.tanggal === 'string' ? act.tanggal : '';
        const aiOrganizer = String(act.penyelenggara || act.unit_terkait || '').trim();
        const organizer = importingUnitName || aiOrganizer;
        const relatedUnit = String(act.kl_unit_terkait || act.unit_terkait || act.penyelenggara || '').trim();
        const importedActivity: Omit<Activity, 'id'> = {
          nama: String(act.nama_kegiatan || act.nama || '').trim(),
          category: 'agenda',
          status: 'Rencana',
          penyelenggara: organizer,
          tanggal_mulai: activityDate,
          tanggal_akhir: activityDate,
          tanggal_rencana: activityDate,
          tanggal_realisasi: importingDocumentType === 'lkbb' ? activityDate : '',
          tujuan_kegiatan: String(act.tujuan_kegiatan || '').trim(),
          kl_unit_terkait: relatedUnit,
          komponen_kegiatan: String(act.komponen_kegiatan || '').trim(),
          rb: String(act.rb || '').trim(),
          kesesuaian_pk: Array.isArray(act.pk) ? act.pk.join(', ') : String(act.pk || '').trim(),
          alokasi_anggaran: Number(act.alokasi_anggaran) || 0,
          realisasi_anggaran: importingDocumentType === 'lkbb' ? Number(act.realisasi_anggaran) || null : null,
          layanan: String(act.layanan || '').trim(),
          capaian: String(act.capaian || '').trim(),
          pending_issue: String(act.pending_issue || '').trim(),
          rtl_items: [],
          allocations: [],
          attachments: [],
          included_in_rkb: importingDocumentType === 'rkb',
          included_in_lkbb: importingDocumentType === 'lkbb',
        };

        if (!importedActivity.nama) {
          continue;
        }

        const saved = await addActivity(importedActivity, userId, unitId);
        const documentActivity: Activity = {
          ...importedActivity,
          ...saved,
          unitId,
          included_in_rkb: importingDocumentType === 'rkb',
          included_in_lkbb: importingDocumentType === 'lkbb',
        };

        await updateActivity(saved.id, documentActivity, userId, true);
        await updateRkbLkkbInclusion(saved.id, otherDocumentType, false, userId);
        importedActivityIds.push(saved.id);
        importedDocumentActivities.push(documentActivity);
        
        setActivities(prev => [saved, ...prev]);
      }

      if (importedActivityIds.length === 0) {
        throw new Error('AI menemukan data, tetapi tidak ada kegiatan valid yang bisa disimpan.');
      }

      setDocumentActivities(prev => [...importedDocumentActivities, ...prev]);
      await addDocumentActivityIds(importingDocumentType, importedActivityIds);
      const processEndMs = window.performance.now();
      setAiAutofillTiming(prev => ({
        ...prev,
        processEndMs,
      }));
      setAiAutofillNowMs(processEndMs);

      setAiAutofillSteps(prev => [
        prev[0],
        prev[1],
        { ...prev[2], status: 'success', detail: `Berhasil menyimpan ${importedActivityIds.length} kegiatan.` }
      ]);

      setAiAutofillModal({
        isOpen: true,
        status: 'success',
        title: 'Import PDF Berhasil',
        model: getLastSuccessfulModel() || '',
        message: `Berhasil mengimport ${importedActivityIds.length} kegiatan dari PDF ke dalam ${importingDocumentType.toUpperCase()}.`,
      });

    } catch (error) {
      console.error('Import PDF Error:', error);
      const errorEndMs = window.performance.now();
      setAiAutofillTiming(prev => ({
        ...prev,
        extractEndMs: prev.extractEndMs ?? errorEndMs,
        analyzeEndMs: prev.analyzeStartMs && !prev.analyzeEndMs ? errorEndMs : prev.analyzeEndMs,
        processEndMs: errorEndMs,
      }));
      setAiAutofillNowMs(errorEndMs);
      setAiAutofillModal({
        isOpen: true,
        status: 'error',
        title: 'Import PDF Gagal',
        model: '',
        message: error instanceof Error ? error.message : 'Terjadi kesalahan yang tidak diketahui.',
      });
    } finally {
      setIsAiAutofilling(false);
      setImportingDocumentType(null);
    }
  };

  const handlePdfGenerated = useCallback(async (
    docType: 'rkb' | 'lkbb',
    snapshotData: any,
    signedBy?: string
  ) => {
    const effectiveUnitId = documentScopeUnitId ?? user?.unit_id ?? null;
    if (!effectiveUnitId || !snapshotData) return;

    const yearNum = typeof selectedYear === 'number' ? selectedYear : new Date().getFullYear();
    const monthVal = docType === 'rkb' ? rkbSelectedMonth : lkbbSelectedMonth;

    try {
      const saved = await saveDocumentSnapshot(
        effectiveUnitId,
        docType,
        'monthly',
        yearNum,
        monthVal,
        snapshotData,
        signedBy
      );
      if (docType === 'rkb') {
        setRkbSnapshot(saved);
      } else {
        setLkbbSnapshot(saved);
      }
    } catch (err) {
      console.error('Failed to save document snapshot:', err);
    }
  }, [documentScopeUnitId, selectedYear, rkbSelectedMonth, lkbbSelectedMonth, user?.unit_id]);

  const handleUnlockDocument = useCallback(
    async (docType: 'rkb' | 'lkbb') => {
      if (!user?.id) return;
      const effectiveUnitId = documentScopeUnitId ?? user?.unit_id ?? null;
      if (!effectiveUnitId) return;

      const yearNum = typeof selectedYear === 'number' ? selectedYear : new Date().getFullYear();
      const monthVal = docType === 'rkb' ? rkbSelectedMonth : lkbbSelectedMonth;

      const docLabel = docType === 'rkb' ? 'RKB' : 'LKKB';

      showConfirmDialog({
        title: `Buka Kunci ${docLabel}`,
        message: `Apakah Anda yakin ingin membuka kunci dokumen ${docLabel} untuk periode ini? Snapshot lama akan dihapus dan Anda bisa mengedit kembali.`,
        onConfirm: async () => {
          try {
            const success = await deleteDocumentSnapshot(
              effectiveUnitId,
              docType,
              'monthly',
              yearNum,
              monthVal
            );
            if (success) {
              if (docType === 'rkb') setRkbSnapshot(null);
              else setLkbbSnapshot(null);
            } else {
              setFormError(`Gagal membuka kunci dokumen ${docLabel}.`);
            }
          } catch (err) {
            console.error(err);
            setFormError(`Gagal membuka kunci dokumen ${docLabel}.`);
          }
        },
      });
    },
    [documentScopeUnitId, selectedYear, rkbSelectedMonth, lkbbSelectedMonth, user?.id, showConfirmDialog]
  );

  // Load document snapshots for locking
  useEffect(() => {
    const loadSnapshots = async () => {
      if (!user?.id) return;
      const effectiveUnitId = documentScopeUnitId ?? user?.unit_id ?? null;
      if (!effectiveUnitId) return;

      const yearNum = typeof selectedYear === 'number' ? selectedYear : new Date().getFullYear();

      try {
        if (activeTab === 'rkb') {
          const snapshot = await getDocumentSnapshot(
            effectiveUnitId,
            'rkb',
            'monthly',
            yearNum,
            rkbSelectedMonth
          );
          setRkbSnapshot(snapshot);
        } else if (activeTab === 'lkbb') {
          const snapshot = await getDocumentSnapshot(
            effectiveUnitId,
            'lkbb',
            'monthly',
            yearNum,
            lkbbSelectedMonth
          );
          setLkbbSnapshot(snapshot);
        }
      } catch (err) {
        console.error('Failed to load document snapshot:', err);
      }
    };

    void loadSnapshots();
  }, [documentScopeUnitId, selectedYear, rkbSelectedMonth, lkbbSelectedMonth, activeTab, user?.id]);

  const handleDocumentInclusionChange = useCallback(
    (
      documentType: 'rkb' | 'lkbb',
      changes: Array<{ activityId: string; included: boolean }>
    ) => {
      if (changes.length === 0) return;

      const changesById = new Map(changes.map(change => [change.activityId, change.included]));
      const inclusionField = documentType === 'rkb' ? 'included_in_rkb' : 'included_in_lkbb';

      setDocumentActivities(previous =>
        previous.map(activity =>
          changesById.has(activity.id)
            ? { ...activity, [inclusionField]: changesById.get(activity.id) }
            : activity
        )
      );
    },
    []
  );

  const {
    showSelectActivitiesModal,
    setShowSelectActivitiesModal,
    selectedActivitiesForExport,
    exportType,
    handleDownloadPdf,
    isGeneratingPdf,
    signatoryDefaultsForUnit,
    handleDownloadWithSelectedActivities,
    documentSelections,
    toggleDocumentActivitySelection,
    addDocumentActivityIds,
    clearDocumentActivitySelection,
    setDocumentSelectedActivityIds,
  } = usePdfExport({
    result,
    activities: documentActivities,
    selectedYear,
    selectedMonth: activeTab === 'lkbb' ? lkbbSelectedMonth : activeTab === 'rkb' ? rkbSelectedMonth : selectedMonth,
    selectedStatus,
    setError: err => setFormError(err),
    unitName: documentScopeUnitName || user?.unit_name || undefined,
    user: user || undefined,
    documentScopeUnitId,
    komponenOptions,
    onPdfGenerated: handlePdfGenerated,
    onDocumentInclusionChange: handleDocumentInclusionChange,
  });

  const komponenDisplayMap = useMemo(
    () => buildKomponenDisplayMap(komponenOptions),
    [komponenOptions]
  );
  const [rkbEditedPeriodsByScope, setRkbEditedPeriodsByScope] = useState<Record<string, string[]>>(
    {}
  );
  const activityMap = useMemo(
    () => new Map(activities.map(activity => [activity.id, activity])),
    [activities]
  );
  const documentActivityMap = useMemo(
    () => new Map(documentActivities.map(activity => [activity.id, activity])),
    [documentActivities]
  );
  
  const getUnitSelectedActivities = useCallback((unitId: number, docType: 'rkb' | 'lkbb') => {
    return documentActivities.filter(
      activity =>
        activity.unitId === unitId &&
        (docType === 'rkb' ? Boolean(activity.included_in_rkb) : Boolean(activity.included_in_lkbb))
    );
  }, [documentActivities]);

  const rkbSelectedActivities = useMemo(
    () =>
      documentSelections.rkb
        .map(activityId => documentActivityMap.get(activityId) || activityMap.get(activityId))
        .filter((activity): activity is Activity => Boolean(activity)),
    [activityMap, documentActivityMap, documentSelections.rkb]
  );
  const getActivitiesByIds = useCallback(
    (activityIds: string[]) =>
      activityIds
        .map(activityId => documentActivityMap.get(activityId) || activityMap.get(activityId))
        .filter((activity): activity is Activity => Boolean(activity)),
    [activityMap, documentActivityMap]
  );
  const matchesCurrentRkbPeriod = useCallback(
    (activity: Activity) => {
      const category = activity.category || 'agenda';
      if (category !== 'rkb' && category !== 'agenda') {
        return false;
      }

      const effectiveDate = getActivityEffectiveDate(activity);

      if (!effectiveDate) {
        return selectedYear === 'all';
      }

      const date = new Date(effectiveDate);
      if (Number.isNaN(date.getTime())) {
        return selectedYear === 'all';
      }

      const monthMatches = date.getMonth() === rkbSelectedMonth;
      const yearMatches = selectedYear === 'all' || date.getFullYear() === selectedYear;
      return monthMatches && yearMatches;
    },
    [getActivityEffectiveDate, rkbSelectedMonth, selectedYear]
  );
  const rkbSelectedActivitiesInPeriod = useMemo(
    () => rkbSelectedActivities.filter(matchesCurrentRkbPeriod),
    [matchesCurrentRkbPeriod, rkbSelectedActivities]
  );
  const rkbSelectedActivityIdsOutsidePeriod = useMemo(
    () =>
      documentSelections.rkb.filter(activityId => {
        const activity = documentActivityMap.get(activityId) || activityMap.get(activityId);
        return Boolean(activity) && !matchesCurrentRkbPeriod(activity);
      }),
    [activityMap, documentActivityMap, documentSelections.rkb, matchesCurrentRkbPeriod]
  );
  const rkbFlowActivities = useMemo(() => {
    const normalizedUnitName = (documentScopeUnitName || formUnitName || '').trim().toLowerCase();
    const seenIds = new Set<string>();
    const result: Activity[] = [];

    rkbSelectedActivitiesInPeriod.forEach(activity => {
      if (!seenIds.has(activity.id)) {
        seenIds.add(activity.id);
        result.push(activity);
      }
    });

    agendaScopedActivities.forEach(activity => {
      if (!normalizedUnitName) return;
      const normalizedPenyelenggara = (activity.penyelenggara || '').trim().toLowerCase();
      if (
        normalizedPenyelenggara === normalizedUnitName &&
        matchesCurrentRkbPeriod(activity) &&
        !seenIds.has(activity.id)
      ) {
        seenIds.add(activity.id);
        result.push(activity);
      }
    });

    return result;
  }, [
    documentScopeUnitName,
    formUnitName,
    matchesCurrentRkbPeriod,
    rkbSelectedActivitiesInPeriod,
    agendaScopedActivities,
  ]);
  const rkbInitialIncludedIds = useMemo(() => {
    if (rkbSelectedActivitiesInPeriod.length > 0) {
      return rkbSelectedActivitiesInPeriod
        .map(activity => activity.id)
        .filter(activityId => rkbFlowActivities.some(activity => activity.id === activityId));
    }

    const currentRkbPeriodKey = `${typeof selectedYear === 'number' ? selectedYear : 'all'}:${rkbSelectedMonth}`;
    const editedPeriods = rkbEditedPeriodsByScope[documentScopeKey] || [];
    if (editedPeriods.includes(currentRkbPeriodKey)) {
      return [];
    }

    return rkbFlowActivities.map(activity => activity.id);
  }, [
    rkbEditedPeriodsByScope,
    rkbFlowActivities,
    rkbSelectedActivitiesInPeriod,
    rkbSelectedMonth,
    selectedYear,
    documentScopeUnitId,
    documentScopeKey,
  ]);
  const rkbPreviewActivities = useMemo(
    () =>
      rkbSelectedActivities.length > 0
        ? rkbSelectedActivities
        : getActivitiesByIds(rkbInitialIncludedIds),
    [getActivitiesByIds, rkbInitialIncludedIds, rkbSelectedActivities]
  );
  const lkbbPeriod = useMemo(
    () => ({ month: lkbbSelectedMonth as number | 'all' | 'no-date', year: selectedYear }),
    [lkbbSelectedMonth, selectedYear]
  );
  const lkbbSelectedActivities = useMemo(
    () =>
      documentSelections.lkbb
        .map(activityId => documentActivityMap.get(activityId) || activityMap.get(activityId))
        .filter((activity): activity is Activity => Boolean(activity)),
    [activityMap, documentActivityMap, documentSelections.lkbb]
  );
  const matchesLkbbPeriod = useCallback(
    (activity: Activity) => {
      const category = activity.category || 'agenda';
      if (category !== 'lkbb' && category !== 'rkb' && category !== 'agenda') {
        return false;
      }

      const effectiveDate = getActivityEffectiveDate(activity);
      const hasValidDate = Boolean(effectiveDate);

      if (lkbbPeriod.month === 'no-date') {
        return !hasValidDate;
      }

      if (!hasValidDate) {
        return lkbbPeriod.month === 'all' && lkbbPeriod.year === 'all';
      }

      const date = new Date(effectiveDate);
      if (Number.isNaN(date.getTime())) {
        return lkbbPeriod.month === 'all' && lkbbPeriod.year === 'all';
      }

      const monthMatches = lkbbPeriod.month === 'all' || date.getMonth() === lkbbPeriod.month;
      const yearMatches = lkbbPeriod.year === 'all' || date.getFullYear() === lkbbPeriod.year;
      return monthMatches && yearMatches;
    },
    [getActivityEffectiveDate, lkbbPeriod.month, lkbbPeriod.year]
  );
  const lkbbSelectedActivitiesInPeriod = useMemo(
    () => lkbbSelectedActivities.filter(activity => matchesLkbbPeriod(activity)),
    [lkbbSelectedActivities, matchesLkbbPeriod]
  );
  const lkbbSelectedActivityIdsOutsidePeriod = useMemo(
    () =>
      documentSelections.lkbb.filter(activityId => {
        const activity = documentActivityMap.get(activityId) || activityMap.get(activityId);
        return Boolean(activity) && !matchesLkbbPeriod(activity);
      }),
    [activityMap, documentActivityMap, documentSelections.lkbb, matchesLkbbPeriod]
  );
  const lkbbMandatoryActivityIds = useMemo(
    () =>
      documentSelections.rkb.filter(activityId => {
        const activity = documentActivityMap.get(activityId) || activityMap.get(activityId);
        return Boolean(activity) && matchesLkbbPeriod(activity);
      }),
    [activityMap, documentActivityMap, documentSelections.rkb, matchesLkbbPeriod]
  );
  const lkbbAdditionalActivityCount = useMemo(() => {
    const mandatoryIdSet = new Set(lkbbMandatoryActivityIds);
    return lkbbSelectedActivitiesInPeriod.filter(activity => !mandatoryIdSet.has(activity.id)).length;
  }, [lkbbMandatoryActivityIds, lkbbSelectedActivitiesInPeriod]);
  const lkbbFlowActivities = useMemo(() => {
    const seenIds = new Set<string>();
    const result: Activity[] = [];

    // Add mandatory activities from RKB first
    lkbbMandatoryActivityIds.forEach(id => {
      const activity = documentActivityMap.get(id) || activityMap.get(id);
      if (activity && !seenIds.has(id)) {
        seenIds.add(id);
        result.push(activity);
      }
    });

    // Add already selected LKKB activities within the active period only
    documentSelections.lkbb.forEach(id => {
      const activity = documentActivityMap.get(id) || activityMap.get(id);
      if (activity && matchesLkbbPeriod(activity) && !seenIds.has(id)) {
        seenIds.add(id);
        result.push(activity);
      }
    });

    // Add available unit activities in period
    agendaScopedActivities.forEach(activity => {
      if (
        matchesLkbbPeriod(activity) &&
        !seenIds.has(activity.id)
      ) {
        seenIds.add(activity.id);
        result.push(activity);
      }
    });

    return result;
  }, [
    activityMap,
    agendaScopedActivities,
    documentActivityMap,
    documentSelections.lkbb,
    lkbbMandatoryActivityIds,
    matchesLkbbPeriod,
  ]);
  const lkbbInitialIncludedIds = useMemo(() => {
    // Only include activities that the user has explicitly confirmed.
    // Mandatory RKB activities will be auto-added inside the modal, not here.
    return documentSelections.lkbb.filter(id => lkbbFlowActivities.some(a => a.id === id));
  }, [documentSelections.lkbb, lkbbFlowActivities]);
  const hasLkbbDetail = useCallback(
    (activity: Activity) =>
      Boolean(
        getStoredRealizedStartDate(activity) ||
          getStoredRealizedEndDate(activity) ||
          (activity.capaian || '').trim() ||
          (activity.pending_issue || '').trim() ||
          (activity.rencana_tindak_lanjut || '').trim() ||
          (activity.terlaksana || '').trim() ||
          (Array.isArray(activity.rtl_items) && activity.rtl_items.length > 0)
      ),
    []
  );
  const lkbbPreviewActivities = useMemo(() => {
    if (lkbbSelectedActivities.length > 0) return lkbbSelectedActivities;
    const mandatoryActivities = getActivitiesByIds(lkbbMandatoryActivityIds);
    const filledLkbbActivities = lkbbFlowActivities.filter(hasLkbbDetail);
    const seenIds = new Set<string>();
    return [...mandatoryActivities, ...filledLkbbActivities].filter(activity => {
      if (seenIds.has(activity.id)) return false;
      seenIds.add(activity.id);
      return true;
    });
  }, [
    getActivitiesByIds,
    hasLkbbDetail,
    lkbbFlowActivities,
    lkbbMandatoryActivityIds,
    lkbbSelectedActivities,
  ]);
  const rkbBasePreviewTable = useMemo(
    () => buildActivityDocumentTable('rkb', rkbPreviewActivities, komponenDisplayMap),
    [komponenDisplayMap, rkbPreviewActivities]
  );
  const lkbbBasePreviewTable = useMemo(
    () => buildActivityDocumentTable('lkbb', lkbbPreviewActivities, komponenDisplayMap, lkbbMandatoryActivityIds),
    [komponenDisplayMap, lkbbMandatoryActivityIds, lkbbPreviewActivities]
  );
  const [isRkbFlowModalOpen, setIsRkbFlowModalOpen] = useState(false);
  const [rkbOverrideTable, setRkbOverrideTable] = useState<ActivityDocumentTable | null>(null);
  const [rkbOverrideKey, setRkbOverrideKey] = useState(0);
  const [rkbOverrideSelection, setRkbOverrideSelection] = useState<string[]>([]);
  const [rkbPreviewSnapshot, setRkbPreviewSnapshot] = useState<ActivityDocumentTable | null>(null);
  const [lkbbPreviewSnapshot, setLkbbPreviewSnapshot] = useState<ActivityDocumentTable | null>(
    null
  );
  const [lkbbOverrideTable, setLkbbOverrideTable] = useState<ActivityDocumentTable | null>(null);
  const [lkbbOverrideKey, setLkbbOverrideKey] = useState(0);
  const [lkbbOverrideSelection, setLkbbOverrideSelection] = useState<string[]>([]);
  const [isLkbbSelectionModalOpen, setIsLkbbSelectionModalOpen] = useState(false);


  useEffect(() => {
    if (!rkbOverrideTable) return;
    const currentIds = documentSelections.rkb;
    if (currentIds.length === 0) {
      setRkbOverrideTable(null);
      setRkbOverrideSelection([]);
      return;
    }
    const sameSelection =
      currentIds.length === rkbOverrideSelection.length &&
      currentIds.every(id => rkbOverrideSelection.includes(id));
    if (!sameSelection) {
      setRkbOverrideTable(null);
      setRkbOverrideSelection([]);
    }
  }, [documentSelections.rkb, rkbOverrideSelection, rkbOverrideTable]);

  useEffect(() => {
    if (!lkbbOverrideTable) return;
    const currentIds = documentSelections.lkbb;
    if (currentIds.length === 0) {
      setLkbbOverrideTable(null);
      setLkbbOverrideSelection([]);
      return;
    }
    const sameSelection =
      currentIds.length === lkbbOverrideSelection.length &&
      currentIds.every(id => lkbbOverrideSelection.includes(id));
    if (!sameSelection) {
      setLkbbOverrideTable(null);
      setLkbbOverrideSelection([]);
    }
  }, [documentSelections.lkbb, lkbbOverrideSelection, lkbbOverrideTable]);

  useEffect(() => {
    const loadRkbEditedPeriods = async () => {
      if (!user?.id) {
        setRkbEditedPeriodsByScope({});
        return;
      }

      try {
        const rawValue = await getSetting(RKB_EDITED_PERIODS_SETTING_KEY, user.id, {
          scope: ACTIVITY_DOCUMENT_SETTING_SCOPE,
          unitId: documentScopeUnitId,
        });
        if (!rawValue) {
          setRkbEditedPeriodsByScope({});
          return;
        }

        const parsedValue = JSON.parse(rawValue);
        if (parsedValue && typeof parsedValue === 'object' && !Array.isArray(parsedValue)) {
          setRkbEditedPeriodsByScope(parsedValue as Record<string, string[]>);
        } else {
          setRkbEditedPeriodsByScope({});
        }
      } catch (error) {
        console.error('Gagal memuat penanda periode edit RKB:', error);
        setRkbEditedPeriodsByScope({});
      }
    };

    void loadRkbEditedPeriods();
  }, [documentScopeUnitId, user?.id]);

  // Helper functions
  const formatRkbAnggaran = (value: number) => {
    const safeValue = Number.isFinite(value) ? value : 0;
    return `Rp ${new Intl.NumberFormat('id-ID', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(safeValue)}`;
  };
  const handleGenerateDocumentPdf = useCallback(
    (documentType: ActivityDocumentType) => {
      if (documentType === 'rkb') {
        const incompleteActivities = rkbSelectedActivitiesInPeriod.filter(activity =>
          getRkbDetailErrors(buildRkbValidationDetailFromActivity(activity)).length > 0
        );

        if (incompleteActivities.length > 0) {
          showWarningConfirmation({
            title: 'Generate PDF RKB Ditolak',
            message: (
              <div className="flex flex-col gap-2 text-left text-gray-700 dark:text-slate-300">
                <p>Masih ada <strong>{incompleteActivities.length} kegiatan</strong> dengan field wajib kosong. Lengkapi lewat tombol Tambah/Edit RKB:</p>
                <ul className="list-disc pl-5 space-y-1">
                  {incompleteActivities.slice(0, 5).map((activity, i) => (
                    <li key={activity.id || i}>{activity.nama || 'Kegiatan tanpa nama'}</li>
                  ))}
                  {incompleteActivities.length > 5 && (
                    <li className="italic text-gray-500 dark:text-slate-400">dan {incompleteActivities.length - 5} lainnya...</li>
                  )}
                </ul>
              </div>
            ),
            showCancel: false,
            confirmText: 'OK',
            onConfirm: () => {},
          });
          return;
        }

        setFormError('');
        handleDownloadPdf('rkb', documentSelections.rkb, rkbPreviewSnapshot || undefined);
        return;
      }

      const mandatoryIdSet = new Set(lkbbMandatoryActivityIds);
      const incompleteActivities = lkbbSelectedActivitiesInPeriod.filter(activity => {
        const fallbackYearSource =
          getStoredRealizedStartDate(activity) ||
          getStoredRealizedEndDate(activity) ||
          getStoredPlannedStartDate(activity) ||
          getStoredPlannedEndDate(activity) ||
          '';

        return (
          getLkbbDetailErrors({
            detail: buildLkbbValidationDetailFromActivity(activity),
            filterMonth: lkbbSelectedMonth as number,
            filterYear: selectedYear,
            isMandatory: mandatoryIdSet.has(activity.id),
            fallbackYearSource,
          }).length > 0
        );
      });

      if (incompleteActivities.length > 0) {
        showWarningConfirmation({
          title: 'Generate PDF LKKB Ditolak',
          message: (
            <div className="flex flex-col gap-2 text-left text-gray-700 dark:text-slate-300">
              <p>Masih ada <strong>{incompleteActivities.length} kegiatan</strong> dengan field wajib kosong. Lengkapi lewat tombol Tambah/Edit LKKB:</p>
              <ul className="list-disc pl-5 space-y-1">
                {incompleteActivities.slice(0, 5).map((activity, i) => (
                  <li key={activity.id || i}>{activity.nama || 'Kegiatan tanpa nama'}</li>
                ))}
                {incompleteActivities.length > 5 && (
                  <li className="italic text-gray-500 dark:text-slate-400">dan {incompleteActivities.length - 5} lainnya...</li>
                )}
              </ul>
            </div>
          ),
          showCancel: false,
          confirmText: 'OK',
          onConfirm: () => {},
        });
        return;
      }

      setFormError('');
      handleDownloadPdf('lkbb', documentSelections.lkbb, lkbbPreviewSnapshot || undefined);
    },
    [
      documentSelections.lkbb,
      documentSelections.rkb,
      handleDownloadPdf,
      lkbbMandatoryActivityIds,
      lkbbPreviewSnapshot,
      lkbbSelectedActivitiesInPeriod,
      lkbbSelectedMonth,
      rkbPreviewSnapshot,
      rkbSelectedActivitiesInPeriod,
      selectedYear,
    ]
  );
  const persistDocumentPreviewTable = useCallback(
    async (_documentType: ActivityDocumentType, table: ActivityDocumentTable) => {
      if (!user?.id) {
        throw new Error('Sesi pengguna tidak valid. Silakan login ulang.');
      }

      return normalizeActivityRowNumbers(table);
    },
    [user?.id]
  );
  const applyRkbOverridesToTable = (
    baseTable: ActivityDocumentTable,
    overrides: RkbOverridesByActivityId
  ): ActivityDocumentTable => {
    return {
      headers: baseTable.headers,
      rows: baseTable.rows.map(row => {
        if (row.type !== 'activity') return row;
        const override = overrides[row.activityId];
        if (!override) return row;
        const nextCells = [...row.cells];
        nextCells[1] = override.nama || nextCells[1];
        nextCells[2] = override.komponenKegiatan || nextCells[2];
        nextCells[3] = override.klUnitTerkait || nextCells[3];
        nextCells[4] = override.tujuan || nextCells[4];
        nextCells[5] = override.rb || nextCells[5];
        nextCells[6] = override.pk?.length ? override.pk.join(', ') : nextCells[6];
        if (override.tanggalMulai) {
          nextCells[7] = formatDateRangeCompact(override.tanggalMulai, override.tanggalAkhir || override.tanggalMulai);
        }
        nextCells[8] = formatRkbAnggaran(override.alokasiAnggaran);
        return { ...row, cells: nextCells };
      }),
    };
  };
  const applyLkbbOverridesToTable = (
    baseTable: ActivityDocumentTable,
    overrides: LkbbOverridesByActivityId,
    pureBaseTable: ActivityDocumentTable
  ): ActivityDocumentTable => {
    const pureRowMap = new Map();
    pureBaseTable.rows.forEach(r => {
      if (r.type === 'activity') pureRowMap.set(r.activityId, r);
    });

    return {
      headers: baseTable.headers,
      rows: baseTable.rows.map(row => {
        if (row.type !== 'activity') return row;
        const override = overrides[row.activityId];
        if (!override) return row;
        const nextCells = [...row.cells];
        nextCells[1] = override.nama || nextCells[1];
        nextCells[2] = override.komponenKegiatan || nextCells[2];
        nextCells[3] = override.rb || nextCells[3];
        nextCells[4] = override.pk?.length ? override.pk.join(', ') : nextCells[4];
        nextCells[5] = override.klUnitTerkait || nextCells[5];

        const pureRow = pureRowMap.get(row.activityId);
        const pureContent = pureRow ? pureRow.cells[6] || '' : nextCells[6] || '';
        const rencanaMatch = pureContent.match(/Rencana:\n([\s\S]*?)(?:\n\nAktual:|$)/);
        const rencanaValue = rencanaMatch ? rencanaMatch[1].trim() : '-';

        const aktualValue = override.tanggalMulai
          ? formatDateRangeCompact(
              override.tanggalMulai,
              override.tanggalAkhir || override.tanggalMulai
            )
          : '-';

        nextCells[6] = `Rencana:\n${rencanaValue}\n\nAktual:\n${aktualValue}`;

        nextCells[7] =
          override.terlaksana === 'tidak'
            ? '-'
            : override.realisasiAnggaran != null
            ? formatRkbAnggaran(override.realisasiAnggaran)
            : nextCells[7];
        nextCells[8] = override.terlaksana === 'tidak' ? '-' : override.capaian || nextCells[8];
        nextCells[9] = override.pendingIssue || nextCells[9];
        nextCells[10] = formatLkbbFollowUpCell(override.rtlItems);
        return { ...row, cells: nextCells };
      }),
    };
  };
  const getAttachmentDownloadUrl = (activityId: string, attachment: ActivityAttachment) => {
    return attachmentService.getAttachmentDownloadUrl(activityId, attachment.attachmentId);
  };

  const isInlinePreview = (fileName: string) => {
    const ext = fileName.split('.').pop()?.toLowerCase();
    return ['pdf', 'jpg', 'jpeg', 'png', 'gif'].includes(ext || '');
  };

  const handleRemoveActivity = (id: string, nama: string) => {
    showConfirmDialog({
      title: 'Hapus Kegiatan',
      message: `Apakah Anda yakin ingin menghapus kegiatan "${nama}"?`,
      onConfirm: async () => {
        try {
          if (user?.id) {
            await removeActivity(id, user.id);
            const updatedActivities = activities.filter(a => a.id !== id);
            setActivities(updatedActivities);
            setDocumentActivities(prev => prev.filter(activity => activity.id !== id));
          }
        } catch (error) {
          console.error('Failed to delete activity:', error);
          // Optionally show error toast here
        }
      },
    });
  };

  const handleConfirmRkbFlowModal = async (
    activityIds: string[],
    overrides: RkbOverridesByActivityId
  ) => {
    if (!user?.id) {
      setFormError('Sesi pengguna tidak valid. Silakan login ulang.');
      return;
    }

    const persistedActivitiesById = new Map<string, Activity>();

    try {
      const updatedActivities = await Promise.all(
        activityIds.map(async activityId => {
          const activity = documentActivityMap.get(activityId) || activityMap.get(activityId);
          const override = overrides[activityId];
          if (!activity || !override) return null;

          const nextActivity: Activity = {
            ...activity,
            nama: override.nama || activity.nama,
            tanggal_mulai: override.tanggalMulai || activity.tanggal_mulai,
            tanggal_akhir: override.tanggalAkhir || activity.tanggal_akhir,
            tanggal_rencana: override.tanggalMulai || activity.tanggal_rencana,
            layanan: override.layanan,
            komponen_kegiatan: override.komponenKegiatan,
            kl_unit_terkait: override.klUnitTerkait,
            tujuan_kegiatan: override.tujuan,
            rb: override.rb,
            kesesuaian_pk: override.pk.join(', '),
            alokasi_anggaran: override.alokasiAnggaran,
          };

          const persisted = await updateActivity(activityId, nextActivity, user.id, true);
          const mergedPersisted: Activity = {
            ...activity,
            ...persisted,
            userName: activity.userName ?? null,
            userEmail: activity.userEmail ?? null,
            unitName: activity.unitName ?? null,
            unitId: activity.unitId ?? null,
          };
          persistedActivitiesById.set(activityId, mergedPersisted);
          return mergedPersisted;
        })
      );

      if (updatedActivities.some(activity => activity === null)) {
        throw new Error('Sebagian kegiatan RKB tidak ditemukan saat akan disimpan.');
      }

      setActivities(prev =>
        prev.map(activity => persistedActivitiesById.get(activity.id) || activity)
      );
      setDocumentActivities(prev => {
        const nextById = new Map(prev.map(activity => [activity.id, activity]));
        persistedActivitiesById.forEach((activity, activityId) => {
          nextById.set(activityId, activity);
        });
        return Array.from(nextById.values());
      });
    } catch (error) {
      console.error('Gagal menyimpan detail RKB ke database:', error);
      setFormError(
        error instanceof Error
          ? error.message
          : 'Gagal menyimpan detail RKB ke database.'
      );
      return;
    }

    const finalIds = [...rkbSelectedActivityIdsOutsidePeriod, ...activityIds];
    const selectedActivities = finalIds
      .map(activityId => {
        const activity =
          persistedActivitiesById.get(activityId) ||
          documentActivityMap.get(activityId) ||
          activityMap.get(activityId);
        if (!activity) return null;
        const override = overrides[activityId];
        if (!override?.layanan) return activity;
        return {
          ...activity,
          layanan: override.layanan,
        };
      })
      .filter((activity): activity is Activity => Boolean(activity));
    const baseTable = buildActivityDocumentTable('rkb', selectedActivities, komponenDisplayMap);
    let nextTable = applyRkbOverridesToTable(baseTable, overrides);

    try {
      nextTable = await persistDocumentPreviewTable('rkb', nextTable);
    } catch (error) {
      console.error('Gagal menyimpan preview RKB ke database:', error);
      setFormError(
        error instanceof Error ? error.message : 'Gagal menyimpan preview RKB ke database.'
      );
      return;
    }

    try {
      await setDocumentSelectedActivityIds('rkb', finalIds);
    } catch (error) {
      console.error('Gagal menyimpan pilihan kegiatan RKB:', error);
      setFormError(
        error instanceof Error ? error.message : 'Gagal menyimpan pilihan kegiatan RKB.'
      );
      return;
    }

    setRkbOverrideTable(nextTable);
    setRkbOverrideKey(prev => prev + 1);
    setRkbOverrideSelection(activityIds);
    setFormError('');

    if (user?.id) {
      const currentRkbPeriodKey = `${typeof selectedYear === 'number' ? selectedYear : 'all'}:${rkbSelectedMonth}`;
      const currentEditedPeriods = rkbEditedPeriodsByScope[documentScopeKey] || [];
      if (!currentEditedPeriods.includes(currentRkbPeriodKey)) {
        const nextEditedPeriodsByScope = {
          ...rkbEditedPeriodsByScope,
          [documentScopeKey]: [...currentEditedPeriods, currentRkbPeriodKey],
        };
        setRkbEditedPeriodsByScope(nextEditedPeriodsByScope);

        try {
          await saveSetting(
            RKB_EDITED_PERIODS_SETTING_KEY,
            JSON.stringify(nextEditedPeriodsByScope),
            user.id,
            { scope: ACTIVITY_DOCUMENT_SETTING_SCOPE, unitId: documentScopeUnitId }
          );
        } catch (error) {
          console.error('Gagal menyimpan penanda periode edit RKB:', error);
        }
      }
    }

    setIsRkbFlowModalOpen(false);
  };

  const handleConfirmLkbbSelectionModal = async (
    activityIds: string[],
    overrides: LkbbOverridesByActivityId
  ) => {
    if (!user?.id) {
      setFormError('Sesi pengguna tidak valid. Silakan login ulang.');
      return;
    }

    const persistedActivitiesById = new Map<string, Activity>();

    try {
      const updatedActivities = await Promise.all(
        activityIds.map(async activityId => {
          const activity = documentActivityMap.get(activityId) || activityMap.get(activityId);
          const override = overrides[activityId];
          if (!activity || !override) return null;

          const nextActivity: Activity = {
            ...activity,
            rtl_items: override.noRtl ? [] : override.rtlItems,
            nama: override.nama || activity.nama,
            tanggal_realisasi: serializeRealizedSchedule({
              tanggal_mulai: override.tanggalMulai,
              tanggal_akhir: override.tanggalAkhir,
            }),
            layanan: override.layanan || activity.layanan,
            komponen_kegiatan: override.komponenKegiatan || activity.komponen_kegiatan,
            kl_unit_terkait: override.klUnitTerkait || activity.kl_unit_terkait,
            rb: override.rb || activity.rb,
            kesesuaian_pk: override.pk.length > 0 ? override.pk.join(', ') : activity.kesesuaian_pk,
            capaian: override.terlaksana === 'tidak' ? '-' : (override.capaian || activity.capaian),
            pending_issue: override.noPendingIssue ? 'Tidak ada pending issue' : (override.pendingIssue || activity.pending_issue),
            rencana_tindak_lanjut: override.noRtl ? 'Tidak ada rencana tindak lanjut' : override.rtlItems.map(item => item.text.trim()).filter(Boolean).join('\n'),
            tanggal_tindak_lanjut: override.noRtl ? null : (override.rtlItems[0]?.targetMonth || null),
            terlaksana: override.terlaksana || null,
            alokasi_anggaran: activity.alokasi_anggaran,
            realisasi_anggaran: override.realisasiAnggaran != null ? override.realisasiAnggaran : activity.realisasi_anggaran,
          };

          const persisted = await updateActivity(activityId, nextActivity, user.id, true);
          const mergedPersisted: Activity = {
            ...activity,
            ...persisted,
            userName: activity.userName ?? null,
            userEmail: activity.userEmail ?? null,
            unitName: activity.unitName ?? null,
            unitId: activity.unitId ?? null,
          };
          persistedActivitiesById.set(activityId, mergedPersisted);
          return mergedPersisted;
        })
      );

      if (updatedActivities.some(a => a === null)) {
        throw new Error('Sebagian kegiatan LKKB tidak ditemukan saat akan disimpan.');
      }

      setActivities(prev =>
        prev.map(activity => persistedActivitiesById.get(activity.id) || activity)
      );
      setDocumentActivities(prev => {
        const nextById = new Map(prev.map(activity => [activity.id, activity]));
        persistedActivitiesById.forEach((activity, activityId) => {
          nextById.set(activityId, activity);
        });
        return Array.from(nextById.values());
      });
    } catch (error) {
      console.error('Gagal menyimpan detail LKKB ke database:', error);
      setFormError(
        error instanceof Error
          ? error.message
          : 'Gagal menyimpan detail LKKB ke database.'
      );
      return;
    }

    const selectedActivities = activityIds
      .map(
        activityId =>
          persistedActivitiesById.get(activityId) ||
          documentActivityMap.get(activityId) ||
          activityMap.get(activityId)
      )
      .filter((activity): activity is Activity => Boolean(activity));
    const baseTable = buildActivityDocumentTable('lkbb', selectedActivities, komponenDisplayMap, lkbbMandatoryActivityIds);
    let nextTable = applyLkbbOverridesToTable(baseTable, overrides, baseTable);

    try {
      nextTable = await persistDocumentPreviewTable('lkbb', nextTable);
    } catch (error) {
      console.error('Gagal menyimpan preview LKKB ke database:', error);
      setFormError(
        error instanceof Error ? error.message : 'Gagal menyimpan preview LKKB ke database.'
      );
      return;
    }

    const finalIds = [...lkbbSelectedActivityIdsOutsidePeriod, ...activityIds];

    try {
      await setDocumentSelectedActivityIds('lkbb', finalIds);
    } catch (error) {
      console.error('Gagal menyimpan pilihan kegiatan LKKB:', error);
      setFormError(
        error instanceof Error ? error.message : 'Gagal menyimpan pilihan kegiatan LKKB.'
      );
      return;
    }

    setLkbbOverrideTable(nextTable);
    setLkbbOverrideKey(prev => prev + 1);
    setLkbbOverrideSelection(activityIds);
    setFormError('');
    setIsLkbbSelectionModalOpen(false);
  };

  const handleMonthFilterChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value;
    if (value === 'all') {
      setSelectedMonth('all');
    } else if (value === 'no-date') {
      setSelectedMonth('no-date');
    } else {
      setSelectedMonth(parseInt(value, 10));
    }
    setActivitiesPage(1);
  };

  const handleRkbMonthFilterChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value;
    if (value !== 'all' && value !== 'no-date') {
      const month = parseInt(value, 10);
      setRkbSelectedMonth(month);
      try {
        localStorage.setItem('rkbSelectedMonth', String(month));
      } catch (err) {}
      if (user?.id) {
        // TODO(security): input is parsed as integer before saving to prevent injection attacks.
        saveSetting('rkbSelectedMonth', String(month), user.id).catch(err => {
          console.error('Failed to save RKB month filter setting:', err);
        });
      }
    }
  };

  const handleLkbbMonthFilterChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const value = e.target.value;
    if (value !== 'all' && value !== 'no-date') {
      const month = parseInt(value, 10);
      setLkbbSelectedMonth(month);
      try {
        localStorage.setItem('lkbbSelectedMonth', String(month));
      } catch (err) {}
      if (user?.id) {
        // TODO(security): input is parsed as integer before saving to prevent injection attacks.
        saveSetting('lkbbSelectedMonth', String(month), user.id).catch(err => {
          console.error('Failed to save LKKB month filter setting:', err);
        });
      }
    }
  };

  const identifiedLayananOptions = useMemo(() => {
    const getNameFromMap = (key: string): string => {
      const map = result?.accountNameMap;
      if (!map) return '';
      if (map instanceof Map) {
        return map.get(key) || '';
      }
      return (map as Record<string, string>)[key] || '';
    };

    const userUnit = units.find(unit => unit.id === formUnitId);
    const unitMapping = (userUnit?.allowed_patterns || '').trim();

    // Match RKB/LKKB behavior: if unit mapping exists, prioritize mapping-based layanan.
    if (unitMapping) {
      const mappingCodes = unitMapping
        .split(/[\n,]+/)
        .map(code => code.trim())
        .filter(Boolean);

      const layananItems = new Set<string>();

      mappingCodes.forEach(code => {
        const parts = code.split('.');
        let l3Code = '';
        let l4Code = '';
        let fullKey = '';

        if (parts.length >= 4) {
          l3Code = parts[2];
          l4Code = parts[3];
          fullKey = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]}`;
        } else if (
          parts.length === 2 &&
          /^[A-Za-z]{2,4}$/.test(parts[0]) &&
          /^\d{3}$/.test(parts[1])
        ) {
          l3Code = parts[0].toUpperCase();
          l4Code = parts[1];
        } else if (
          parts.length === 3 &&
          /^[A-Za-z]{2,4}$/.test(parts[1]) &&
          /^\d{3}$/.test(parts[2])
        ) {
          l3Code = parts[1].toUpperCase();
          l4Code = parts[2];
        } else if (code.length === 3 && !isNaN(Number(code))) {
          l4Code = code;
        }

        if (!l4Code) return;

        let name = '';
        if (fullKey) {
          name = getNameFromMap(fullKey);
        }
        if (!name) {
          name = getNameFromMap(l4Code);
        }
        if (!name && l3Code) {
          name = getNameFromMap(`${l3Code}.${l4Code}`);
        }

        const roDisplayCode = l3Code ? `${l3Code}.${l4Code}` : l4Code;

        if (name) {
          layananItems.add(`${name} (${roDisplayCode})`);
        } else {
          layananItems.add(roDisplayCode);
        }
      });

      return Array.from(layananItems).sort((a, b) => a.localeCompare(b, 'id'));
    }

    // Fallback: derive layanan from selected allocation codes.
    if (!newActivity.allocations || newActivity.allocations.length === 0) return [];

    const level4Keys = new Set<string>();

    newActivity.allocations.forEach(allocation => {
      const code = String(allocation.kode || '').trim();
      if (!code) return;

      const parts = code.split('.');
      if (parts.length >= 4) {
        level4Keys.add(`${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]}`);
        return;
      }

      if (code.length === 3 && !isNaN(Number(code))) {
        level4Keys.add(code);
      }
    });

    const layananItems = new Set<string>();

    level4Keys.forEach(key => {
      if (key.includes('.')) {
        const parts = key.split('.');
        const l3 = parts[2];
        const l4 = parts[3];
        const roDisplayCode = l3 ? `${l3}.${l4}` : l4;

        let name = getNameFromMap(key);
        if (!name) {
          name = getNameFromMap(l4);
        }

        if (name) {
          layananItems.add(`${name} (${roDisplayCode})`);
        } else {
          layananItems.add(`Layanan ${roDisplayCode}`);
        }
      } else {
        const name = getNameFromMap(key);
        if (name) {
          layananItems.add(`${name} (${key})`);
        } else {
          layananItems.add(`Layanan ${key}`);
        }
      }
    });

    return Array.from(layananItems).sort((a, b) => a.localeCompare(b, 'id'));
  }, [formUnitId, newActivity.allocations, result?.accountNameMap, units]);

  const normalizeLayananValue = useCallback(
    (value?: string | null): string => {
      const source = (value || '').trim();
      if (!source || identifiedLayananOptions.length === 0) return source;
      if (identifiedLayananOptions.includes(source)) return source;

      const parseLayananToken = (text: string) => {
        const trimmed = text.trim();
        const match = trimmed.match(/^(.*?)(?:\s*\(([^()]+)\))?\s*$/);
        const rawName = (match?.[1] || trimmed).trim();
        const codePart = (match?.[2] || '').trim().toUpperCase();
        const normalizedName = rawName
          .replace(/^layanan\s+/i, '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();
        const l4Match = codePart.match(/(\d{3})$/);
        return {
          normalizedName,
          l4: l4Match ? l4Match[1] : '',
        };
      };

      const sourceToken = parseLayananToken(source);
      const parsedOptions = identifiedLayananOptions.map(option => ({
        option,
        token: parseLayananToken(option),
      }));

      if (sourceToken.normalizedName && sourceToken.l4) {
        const exactByNameAndCode = parsedOptions.filter(
          item =>
            item.token.normalizedName === sourceToken.normalizedName &&
            item.token.l4 === sourceToken.l4
        );
        if (exactByNameAndCode.length === 1) return exactByNameAndCode[0].option;
      }

      if (sourceToken.l4) {
        const byCode = parsedOptions.filter(item => item.token.l4 === sourceToken.l4);
        if (byCode.length === 1) return byCode[0].option;
      }

      if (sourceToken.normalizedName) {
        const byName = parsedOptions.filter(
          item => item.token.normalizedName === sourceToken.normalizedName
        );
        if (byName.length === 1) return byName[0].option;
      }

      return source;
    },
    [identifiedLayananOptions]
  );

  useEffect(() => {
    if (showActivityForm) {
      setIsStatusDropdownOpen(false);
    }
  }, [showActivityForm]);

  useEffect(() => {
    if (!showActivityForm || isEditing || isDocumentFlowActivityCreate) return;

    const normalizedUnitName = (formUnitName || '').trim().toLowerCase();
    const normalizedPenyelenggara = (newActivity.penyelenggara || '').trim().toLowerCase();
    setActivityOrganizerType(
      Boolean(normalizedUnitName) && normalizedPenyelenggara === normalizedUnitName
        ? 'unit-sendiri'
        : 'undangan-eksternal'
    );
  }, [
    formUnitName,
    isDocumentFlowActivityCreate,
    isEditing,
    newActivity.penyelenggara,
    showActivityForm,
  ]);

  useEffect(() => {
    if (!showActivityForm || !formUnitId) return;

    const unitDefaults = activityDefaultsByUnit[String(formUnitId)];
    if (!unitDefaults) return;

    setNewActivity(prev => {
      const shouldFillRb = !prev.rb && !!unitDefaults.rb;

      if (!shouldFillRb) {
        return prev;
      }

      return {
        ...prev,
        rb: shouldFillRb ? unitDefaults.rb : prev.rb,
      };
    });
  }, [activityDefaultsByUnit, formUnitId, setNewActivity, showActivityForm]);

  useEffect(() => {
    if (!showActivityForm) return;
    if (!newActivity.layanan) return;

    const normalized = normalizeLayananValue(newActivity.layanan);
    if (!normalized || normalized === newActivity.layanan) return;

    setNewActivity(prev => {
      if ((prev.layanan || '') !== (newActivity.layanan || '')) return prev;
      return { ...prev, layanan: normalized };
    });
  }, [newActivity.layanan, normalizeLayananValue, setNewActivity, showActivityForm]);

  const processAiAutofill = async (filesToProcess: File[]) => {
    const processStartMs = window.performance.now();
    const toMs = (value: number) => Number(value.toFixed(2));
    let totalOcrExtractedChars = 0;
    let totalOcrElapsedMs = 0;
    let totalSourcePages = 0;
    let totalExtractedPages = 0;
    let aiElapsedMs = 0;
    let appliedFieldCount = 0;
    let missingFieldCount = 0;
    let extractionCompleted = false;
    logAiAutofillDebug('[AI Autofill] Process started', {
      fileCount: filesToProcess.length,
      files: filesToProcess.map(file => ({
        name: file.name,
        sizeBytes: file.size,
        type: file.type || 'unknown',
      })),
    });

    setIsAiAutofilling(true);
    setAiAutofillSteps([]);
    setAiAutofillMetrics(null);
    setAiAutofillTiming({
      processStartMs: processStartMs,
      processEndMs: null,
      extractStartMs: processStartMs,
      extractEndMs: null,
      analyzeStartMs: null,
      analyzeEndMs: null,
    });
    setAiAutofillNowMs(processStartMs);
    setAiAutofillModal({
      isOpen: true,
      status: 'processing',
      title: 'Memproses Pengisian Otomatis AI',
      model: '',
      message: 'Sistem sedang memproses lampiran dan mengisi field kosong.',
    });

    try {
      const fieldScanStartMs = window.performance.now();
      const missingFieldRequests = getMissingAutofillFieldRequests();
      missingFieldCount = missingFieldRequests.length;
      logAiAutofillDebug('[AI Autofill] Missing field scan', {
        elapsedMs: toMs(window.performance.now() - fieldScanStartMs),
        missingFieldCount: missingFieldRequests.length,
        missingFields: missingFieldRequests.map(item => item.key),
      });
      if (missingFieldRequests.length === 0) {
        setAiAutofillModal({
          isOpen: true,
          status: 'info',
          title: 'Tidak Ada Field Kosong',
          model: '',
          message: 'Semua field form sudah terisi. Tidak ada field kosong untuk diisi AI.',
        });
        return;
      }

      // Step 1: Extract text
      setAiAutofillSteps(prev => [
        ...prev,
        { label: 'Mengekstrak teks dokumen...', status: 'processing' },
      ]);

      const importExtractorStartMs = window.performance.now();
      const { extractTextFromFile } = await import('@/utils/documentExtractor');
      logAiAutofillDebug('[AI Autofill] Extractor imported', {
        elapsedMs: toMs(window.performance.now() - importExtractorStartMs),
      });

      const extractionStartMs = window.performance.now();
      let allText = '';
      let totalExtractedContentChars = 0;
      const extractionFailures: Array<{ fileName: string; reason: string }> = [];
      for (const file of filesToProcess) {
        const fileStartMs = window.performance.now();
        let fileExtractMeta: {
          fileName: string;
          fileType: string;
          usedOcrFallback: boolean;
          rawChars: number;
          extractedChars: number;
          pageCount: number;
          pagesExtracted: number;
          ocrElapsedMs: number;
          totalElapsedMs: number;
        } | null = null;
        try {
          const text = await extractTextFromFile(file, {
            ocrFallbackMinChars: 100,
            maxPdfOcrPages: 5,
            onMeta: meta => {
              fileExtractMeta = meta;
            },
          });
          const extractedChars = text.replace(/\s+/g, '').length;
          allText += `\n--- Dokumen: ${file.name} ---\n${text}`;
          totalExtractedContentChars += extractedChars;
          const filePageCount = fileExtractMeta?.pageCount ?? 1;
          const filePagesExtracted = fileExtractMeta?.pagesExtracted ?? 1;
          totalSourcePages += filePageCount;
          totalExtractedPages += filePagesExtracted;
          if (fileExtractMeta?.usedOcrFallback) {
            totalOcrExtractedChars += fileExtractMeta.extractedChars;
            totalOcrElapsedMs += fileExtractMeta.ocrElapsedMs;
          }
          logAiAutofillDebug('[AI Autofill] File extracted', {
            fileName: file.name,
            fileSizeBytes: file.size,
            pageCount: filePageCount,
            pagesExtracted: filePagesExtracted,
            extractedChars,
            elapsedMs: toMs(window.performance.now() - fileStartMs),
          });
        } catch (err) {
          console.warn(`Gagal ekstrak pada file ${file.name}:`, err);
          allText += `\n--- Dokumen: ${file.name} (Gagal Ekstraksi) ---\n`;
          extractionFailures.push({
            fileName: file.name,
            reason: err instanceof Error ? err.message : 'unknown',
          });
          logAiAutofillDebug('[AI Autofill] File extraction failed', {
            fileName: file.name,
            fileSizeBytes: file.size,
            reason: err instanceof Error ? err.message : 'unknown',
            elapsedMs: toMs(window.performance.now() - fileStartMs),
          });
        }
      }
      logAiAutofillDebug('[AI Autofill] Extraction completed', {
        elapsedMs: toMs(window.performance.now() - extractionStartMs),
        totalExtractedChars: allText.length,
        totalExtractedContentChars,
        totalSourcePages,
        totalExtractedPages,
        extractionFailureCount: extractionFailures.length,
      });
      if (extractionFailures.length > 0) {
        logAiAutofillDebug('[AI Autofill] Extraction failures detail', extractionFailures);
      }
      if (totalExtractedContentChars < 100) {
        throw new Error(
          'Dokumen tidak terbaca. Jika lampiran berupa hasil scan, mohon unggah scan yang lebih jelas agar OCR dapat membaca teks.'
        );
      }

      const extractedPageCount =
        totalExtractedPages > 0 ? totalExtractedPages : filesToProcess.length;
      const extractedPageSummary = `${extractedPageCount} halaman`;
      const extractFinishedAtMs = window.performance.now();
      setAiAutofillTiming(prev => ({
        ...prev,
        extractEndMs: extractFinishedAtMs,
        analyzeStartMs: extractFinishedAtMs,
      }));
      setAiAutofillSteps(prev =>
        prev.map((step, idx) =>
          idx === 0
            ? {
                ...step,
                label: `Mengekstrak teks dari ${extractedPageSummary}...`,
                status: 'success',
                detail: `Ekstraksi selesai. Teks terbaca: ${totalExtractedContentChars} karakter`,
              }
            : step
        )
      );
      extractionCompleted = true;

      // Step 2: Analyze with AI
      setAiAutofillSteps(prev => [
        ...prev,
        { label: 'Menganalisis konten dengan AI...', status: 'processing' },
      ]);

      const requestListText = missingFieldRequests
        .map((item, index) => `${index + 1}. ${item.description}`)
        .join('\n');
      const jsonFormatText = missingFieldRequests
        .map(item => `  "${item.key}": "${item.example}"`)
        .join(',\n');

      const contextStartMs = window.performance.now();
      const truncatedContext = allText.substring(0, 15000);
      const prompt = `
        Saya memiliki teks berikut dari dokumen lampiran kegiatan (TOR/RAB/Surat Tugas/dll):
        
        ${truncatedContext} // Limit context window
        
        Hanya ekstrak FIELD YANG DIMINTA BERIKUT (jangan tambahkan field lain):
        ${requestListText}
        
        Aturan output:
        - Kembalikan JSON valid SAJA (tanpa markdown).
        - Hanya berisi key yang diminta di daftar.
        - Jika nilai tidak ditemukan, isi string kosong "".

        Format output JSON:
        {
        ${jsonFormatText}
        }
      `;
      logAiAutofillDebug('[AI Autofill] Prompt prepared', {
        elapsedMs: toMs(window.performance.now() - contextStartMs),
        originalContextChars: allText.length,
        truncatedContextChars: truncatedContext.length,
        requestListChars: requestListText.length,
        promptChars: prompt.length,
      });

      const aiCallStartMs = window.performance.now();
      const aiResponse = await fetchAiResponse([{ role: 'user', content: prompt }], user?.id, selectedProviderId);
      aiElapsedMs = toMs(window.performance.now() - aiCallStartMs);
      logAiAutofillDebug('[AI Autofill] AI response received', {
        elapsedMs: aiElapsedMs,
        responseChars: aiResponse.length,
        model: getLastSuccessfulModel() || 'backend-model',
      });

      const parseStartMs = window.performance.now();
      const data = parseAiJsonResponse(aiResponse);
      const normalizedData = normalizeAiPreviewData(data);
      logAiAutofillDebug('[AI Autofill] AI response parsed', {
        elapsedMs: toMs(window.performance.now() - parseStartMs),
        normalizedKeys: Object.keys(normalizedData),
        filledKeys: Object.entries(normalizedData)
          .filter(([, value]) => typeof value === 'string' && value.trim().length > 0)
          .map(([key]) => key),
      });
      const applyStartMs = window.performance.now();
      appliedFieldCount = applyAiDataToEmptyFields(normalizedData);
      logAiAutofillDebug('[AI Autofill] Empty fields applied', {
        elapsedMs: toMs(window.performance.now() - applyStartMs),
        appliedFieldCount,
      });

      const analysisFinishedAtMs = window.performance.now();
      setAiAutofillTiming(prev => ({
        ...prev,
        analyzeEndMs: analysisFinishedAtMs,
      }));
      setAiAutofillSteps(prev =>
        prev.map((step, idx) =>
          idx === 1
            ? {
                ...step,
                status: 'success',
                detail: `Analisis selesai. AI mengisi ${appliedFieldCount} field kosong.`,
              }
            : step
        )
      );
      const aiModelUsed = getLastSuccessfulModel() || 'backend-model';
      const totalElapsedMs = toMs(window.performance.now() - processStartMs);
      setAiAutofillMetrics({
        ocrExtractedChars: totalOcrExtractedChars,
        ocrElapsedMs: toMs(totalOcrElapsedMs),
        aiElapsedMs,
        totalElapsedMs,
        appliedFieldCount,
        extractedPages: totalExtractedPages,
        totalPages: totalSourcePages,
        missingFieldCount,
      });
      setAiAutofillTiming(prev => ({
        ...prev,
        processEndMs: window.performance.now(),
      }));
      logAiAutofillDebug('[AI Autofill] Process completed', {
        totalElapsedMs,
        model: aiModelUsed,
      });
      setAiAutofillModal({
        isOpen: true,
        status: 'success',
        title: 'Pengisian AI Berhasil',
        model: aiModelUsed,
        message: 'Field kosong pada form kegiatan berhasil diisi otomatis.',
      });
    } catch (error) {
      console.error('AI Autofill Error:', error);
      let errorMessage =
        error instanceof Error && error.message
          ? error.message
          : 'Terjadi kesalahan saat memproses dokumen.';
      if (extractionCompleted && /504/.test(errorMessage)) {
        errorMessage =
          'Timeout analisis AI (504). OCR sudah berhasil, tetapi server AI tidak merespons. Silakan coba lagi.';
      }
      const failedAtMs = window.performance.now();
      setAiAutofillTiming(prev => ({
        ...prev,
        processEndMs: failedAtMs,
        extractEndMs:
          prev.extractStartMs && !prev.extractEndMs && !prev.analyzeStartMs
            ? failedAtMs
            : prev.extractEndMs,
        analyzeEndMs: prev.analyzeStartMs && !prev.analyzeEndMs ? failedAtMs : prev.analyzeEndMs,
      }));
      logAiAutofillDebug('[AI Autofill] Process failed', {
        totalElapsedMs: toMs(window.performance.now() - processStartMs),
        errorMessage,
      });
      setAiAutofillModal({
        isOpen: true,
        status: 'error',
        title: 'Pengisian AI Gagal',
        model: '',
        message: errorMessage,
      });
      setAiAutofillSteps(prev => {
        const lastIdx = prev.length - 1;
        return prev.map((step, idx) =>
          idx === lastIdx ? { ...step, status: 'error', detail: errorMessage } : step
        );
      });
    } finally {
      setIsAiAutofilling(false);
    }
  };

  const handleInitiateAutoFill = async () => {
    const prepareStartMs = window.performance.now();
    const toMs = (value: number) => Number(value.toFixed(2));

    // Check if there are any files (new or existing saved attachments)
    const existingAttachments = activityAttachments.filter(
      a => !attachmentsToRemove.has(a.attachmentId)
    );
    logAiAutofillDebug('[AI Autofill] Initiate requested', {
      newAttachmentCount: newAttachmentFiles.length,
      existingAttachmentCount: existingAttachments.length,
      editingActivityId: editingActivityId || null,
    });

    if (newAttachmentFiles.length === 0 && existingAttachments.length === 0) {
      setIsLampiranHighlighted(true);
      if (lampiranRef.current) {
        lampiranRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
      setTimeout(() => setIsLampiranHighlighted(false), 5000);
      return;
    }

    // Filter supported files
    const supportedTypes = [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document', // DOCX
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', // XLSX
      'application/vnd.ms-excel', // XLS
      'application/vnd.openxmlformats-officedocument.presentationml.presentation', // PPTX
      'image/jpeg',
      'image/png',
      'image/webp',
    ];

    const supportedExtensions = [
      '.pdf',
      '.docx',
      '.xlsx',
      '.xls',
      '.pptx',
      '.jpg',
      '.jpeg',
      '.png',
      '.webp',
    ];

    // Filter new files
    const validNewFiles = newAttachmentFiles.filter(
      f =>
        supportedTypes.includes(f.type) ||
        f.name.endsWith('.docx') ||
        f.name.endsWith('.xlsx') ||
        f.name.endsWith('.xls') ||
        f.name.endsWith('.pptx') ||
        f.type.startsWith('image/')
    );

    // Filter existing attachments by extension
    const validExistingAttachments = existingAttachments.filter(a => {
      const fileName = a.fileName?.toLowerCase() || '';
      return supportedExtensions.some(ext => fileName.endsWith(ext));
    });
    logAiAutofillDebug('[AI Autofill] File validation completed', {
      elapsedMs: toMs(window.performance.now() - prepareStartMs),
      validNewFiles: validNewFiles.length,
      validExistingAttachments: validExistingAttachments.length,
    });

    if (validNewFiles.length === 0 && validExistingAttachments.length === 0) {
      setAiAutofillModal({
        isOpen: true,
        status: 'error',
        title: 'Format File Tidak Didukung',
        model: '',
        message:
          'Hanya file PDF, Word, Excel, PowerPoint, dan Gambar yang didukung untuk pengisian otomatis.',
      });
      return;
    }

    // If we have existing attachments, we need to fetch them first
    const allFiles: File[] = [...validNewFiles];

    if (validExistingAttachments.length > 0 && editingActivityId) {
      setIsAiAutofilling(true);
      setAiAutofillSteps([{ label: 'Mengambil lampiran tersimpan...', status: 'processing' }]);
      setAiAutofillModal({
        isOpen: true,
        status: 'processing',
        title: 'Memproses Pengisian Otomatis AI',
        model: '',
        message: 'Sistem sedang mengambil lampiran tersimpan.',
      });

      try {
        const fetchExistingStartMs = window.performance.now();
        for (const attachment of validExistingAttachments) {
          const attachmentFetchStartMs = window.performance.now();
          const downloadUrl = attachmentService.getAttachmentDownloadUrl(
            editingActivityId,
            attachment.attachmentId
          );
          const response = await fetch(downloadUrl);
          if (response.ok) {
            const blob = await response.blob();
            const file = new File([blob], attachment.fileName || 'attachment', {
              type: blob.type,
            });
            allFiles.push(file);
            logAiAutofillDebug('[AI Autofill] Existing attachment fetched', {
              attachmentId: attachment.attachmentId,
              fileName: attachment.fileName,
              fetchedSizeBytes: blob.size,
              elapsedMs: toMs(window.performance.now() - attachmentFetchStartMs),
            });
          } else {
            logAiAutofillDebug('[AI Autofill] Existing attachment fetch failed with HTTP status', {
              attachmentId: attachment.attachmentId,
              fileName: attachment.fileName,
              status: response.status,
              elapsedMs: toMs(window.performance.now() - attachmentFetchStartMs),
            });
          }
        }
        logAiAutofillDebug('[AI Autofill] Existing attachments fetch completed', {
          elapsedMs: toMs(window.performance.now() - fetchExistingStartMs),
          totalFilesPrepared: allFiles.length,
        });
        setAiAutofillSteps([]);
        setIsAiAutofilling(false);
      } catch (err) {
        console.error('Error fetching existing attachments:', err);
        setAiAutofillModal({
          isOpen: true,
          status: 'error',
          title: 'Gagal Mengambil Lampiran',
          model: '',
          message: 'Lampiran tersimpan tidak dapat diambil.',
        });
        setAiAutofillSteps([]);
        setIsAiAutofilling(false);
        return;
      }
    }

    if (allFiles.length === 0) {
      setAiAutofillModal({
        isOpen: true,
        status: 'error',
        title: 'File Tidak Valid',
        model: '',
        message: 'Tidak ada file yang valid untuk diproses.',
      });
      return;
    }

    if (allFiles.length === 1) {
      // Only one file, process immediately
      processAiAutofill(allFiles);
    } else {
      // Multiple files, ask user to select
      setAutofillCandidates(allFiles);
      // Select all by default
      const allFileNames = new Set(allFiles.map(f => f.name));
      setSelectedAutofillFiles(allFileNames);
      setShowAutofillFileSelection(true);
    }
  };

  const handleConfirmAutofillSelection = () => {
    const filesToProcess = autofillCandidates.filter(f => selectedAutofillFiles.has(f.name));
    setShowAutofillFileSelection(false);
    if (filesToProcess.length > 0) {
      processAiAutofill(filesToProcess);
    }
  };

  const toggleAutofillFileSelection = (fileName: string) => {
    const newSelection = new Set(selectedAutofillFiles);
    if (newSelection.has(fileName)) {
      newSelection.delete(fileName);
    } else {
      newSelection.add(fileName);
    }
    setSelectedAutofillFiles(newSelection);
  };

  const persistActivityDefaultsForUnit = async (
    unitId: number | null | undefined,
    _layanan: string,
    rb: string,
    _komponenKegiatan: string
  ) => {
    if (!unitId || !user?.id) return;

    const unitKey = String(unitId);
    const nextUnitDefaults: ActivityFormDefaults = { ...(activityDefaultsByUnit[unitKey] || {}) };

    if (rb) {
      nextUnitDefaults.rb = rb;
    }

    delete nextUnitDefaults.layanan;
    delete nextUnitDefaults.komponen_kegiatan;

    if (!nextUnitDefaults.rb) {
      return;
    }

    const nextDefaultsByUnit = {
      ...activityDefaultsByUnit,
      [unitKey]: nextUnitDefaults,
    };
    setActivityDefaultsByUnit(nextDefaultsByUnit);

    try {
      await saveSetting('activityFormDefaultsByUnit', JSON.stringify(nextDefaultsByUnit), user.id);
    } catch (error) {
      console.error('Gagal menyimpan default layanan/RB/komponen per unit:', error);
    }
  };

  const handleOpenNewActivityForm = (context: ActivityCreateContext = 'agenda') => {
    setFormError('');
    setActivityCreateContext(context);
    if (context === 'rkb') {
      openNewActivityForm({
        category: 'agenda',
        penyelenggara: (user?.unit_name || '').trim(),
      });
      return;
    }
    if (context === 'lkbb') {
      openNewActivityForm({
        category: 'agenda',
        penyelenggara: (user?.unit_name || '').trim(),
      });
      return;
    }
    openNewActivityForm({
      category: 'agenda',
    });
  };

  const handleCloseActivityForm = () => {
    setFormError('');
    if (shouldReturnToRkb) {
      setActiveTab('rkb');
      setIsRkbFlowModalOpen(true);
    }
    if (shouldReturnToLkbb) {
      setActiveTab('lkbb');
      setIsLkbbSelectionModalOpen(true);
    }
    setShouldReturnToRkb(false);
    setShouldReturnToLkbb(false);
    setActivityCreateContext('agenda');
    resetForm();
  };

  const handleOpenEditActivityForm = (activity: Activity) => {
    setFormError('');
    setActivityCreateContext('agenda');

    // Determine activity organizer type based on penyelenggara
    const actUnitName = activity.unitName || user?.unit_name || '';
    const penyelenggaraClean = (activity.penyelenggara || '').trim().toLowerCase();
    const unitNameClean = actUnitName.trim().toLowerCase();

    if (penyelenggaraClean && unitNameClean && penyelenggaraClean === unitNameClean) {
      setActivityOrganizerType('unit-sendiri');
    } else {
      setActivityOrganizerType('undangan-eksternal');
    }

    openEditActivityForm(activity);
  };

  const handleSaveActivity = async () => {
    setFormError('');
    const status = (newActivity.status || '').toLowerCase();
    const hasRealisasiData = Boolean(getStoredRealizedStartDate(newActivity));
    if (hasRealisasiData && (status === 'rencana' || status === 'komitmen')) {
      setFormError(
        "Kegiatan dengan status 'Rencana' atau 'Komitmen' tidak boleh memiliki data realisasi. Mohon ubah status kegiatan."
      );
      return;
    }

    const savedActivity = await saveActivity(
      isDocumentFlowActivityCreate
        ? { penyelenggara: (formUnitName || user?.unit_name || '').trim() }
        : {}
    );
    if (!savedActivity) return;

    try {
      if (shouldReturnToRkb) {
        await addDocumentActivityIds('rkb', [savedActivity.id]);
        setPendingRkbActiveActivityId(savedActivity.id);
        setShouldReturnToRkb(false);
        setActiveTab('rkb');
        setIsRkbFlowModalOpen(true);
      }
      if (shouldReturnToLkbb) {
        await addDocumentActivityIds('lkbb', [savedActivity.id]);
        setPendingLkbbActiveActivityId(savedActivity.id);
        setShouldReturnToLkbb(false);
        setActiveTab('lkbb');
        setIsLkbbSelectionModalOpen(true);
      }
    } catch (error) {
      console.error('Gagal menandai kegiatan masuk dokumen:', error);
      setFormError(
        error instanceof Error ? error.message : 'Gagal menandai kegiatan masuk dokumen.'
      );
      return;
    }
    setActivityCreateContext('agenda');

    const layananValue = (savedActivity.layanan || '').trim();
    const rbValue = (savedActivity.rb || '').trim();
    const komponenValue = (savedActivity.komponen_kegiatan || '').trim();
    const targetUnitId = savedActivity.unitId ?? formUnitId;

    if (!layananValue && !rbValue && !komponenValue) return;
    await persistActivityDefaultsForUnit(targetUnitId, layananValue, rbValue, komponenValue);
  };

  const reportYear =
    typeof globalSelectedYear === 'number'
      ? globalSelectedYear
      : result?.reportDate
        ? new Date(result.reportDate).getFullYear()
        : new Date().getFullYear();
  const activityFormSelectedMonth = useMemo(() => {
    if (activityCreateContext === 'rkb') {
      return rkbSelectedMonth;
    }
    if (activityCreateContext === 'lkbb') {
      return lkbbSelectedMonth;
    }
    return selectedMonth;
  }, [activityCreateContext, lkbbSelectedMonth, rkbSelectedMonth, selectedMonth]);
  const activityFormSelectedYear = useMemo(() => {
    if (typeof selectedYear === 'number') {
      return selectedYear;
    }
    return reportYear;
  }, [reportYear, selectedYear]);
  const agendaDateMin = useMemo(() => {
    if (typeof activityFormSelectedMonth === 'number') {
      return `${activityFormSelectedYear}-${String(activityFormSelectedMonth + 1).padStart(2, '0')}-01`;
    }
    return `${reportYear}-01-01`;
  }, [activityFormSelectedMonth, activityFormSelectedYear, reportYear]);
  const agendaDateStartMax = useMemo(() => {
    if (typeof activityFormSelectedMonth === 'number') {
      return `${activityFormSelectedYear}-${String(activityFormSelectedMonth + 1).padStart(2, '0')}-${String(
        new Date(activityFormSelectedYear, activityFormSelectedMonth + 1, 0).getDate()
      ).padStart(2, '0')}`;
    }
    return `${reportYear}-12-31`;
  }, [activityFormSelectedMonth, activityFormSelectedYear, reportYear]);
  const agendaEndDateMin = useMemo(() => {
    if (newActivity.tanggal_mulai && newActivity.tanggal_mulai > agendaDateMin) {
      return newActivity.tanggal_mulai;
    }
    return agendaDateMin;
  }, [agendaDateMin, newActivity.tanggal_mulai]);

  const renderActivityToolbar = (
    title: string,
    extraActions: React.ReactNode,
    showStatusFilter = true,
    summary?: string,
    monthValue: number | 'all' | 'no-date' = selectedMonth,
    onMonthChange: (e: React.ChangeEvent<HTMLSelectElement>) => void = handleMonthFilterChange
  ) => (
    <div className="app-surface-subtle border-b border-slate-200/80 px-4 py-4 dark:border-slate-800">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between">
        <div className="min-w-0 xl:pb-0.5">
          <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
          {summary ? (
            <div className="mt-2 inline-flex items-center rounded-full border border-blue-200/70 bg-blue-50 px-3 py-1 text-sm font-medium text-blue-700 dark:border-blue-900/30 dark:bg-blue-500/10 dark:text-blue-200">
              {summary}
            </div>
          ) : null}
        </div>
        <div className="flex w-full flex-col gap-3 xl:w-auto">
          <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end lg:justify-end">
            <label className="flex-1 lg:min-w-[300px] xl:w-[360px]">
              <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400">
                Cari Kegiatan
              </span>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3 text-slate-400 dark:text-slate-500">
                  <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M21 21l-4.35-4.35m1.6-4.65a6 6 0 11-12 0 6 6 0 0112 0z"
                    />
                  </svg>
                </span>
                <input
                  id="activity-search-inline"
                  type="text"
                  value={activitySearchTerm}
                  onChange={e => setActivitySearchTerm(e.target.value)}
                  placeholder={
                    title === 'RKB' ? 'Cari kegiatan RKB...' : `Cari ${title.toLowerCase()}...`
                  }
                  className="app-input w-full rounded-md py-2 pl-9 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </label>
            <label className="w-full lg:w-[160px]">
              <span className="mb-1 block text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-slate-400">
                Bulan
              </span>
              <select
                value={monthValue.toString()}
                onChange={onMonthChange}
                className="app-input w-full rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                title="Filter Bulan"
              >
                {title !== 'RKB' && title !== 'LKKB' && (
                  <option value="all">Semua Bulan</option>
                )}
                {monthOptions.map(option => (
                  <option key={option.value} value={option.value.toString()}>
                    {option.label}
                  </option>
                ))}
                {hasNoDateActivities && <option value="no-date">Tanpa Tanggal</option>}
              </select>
            </label>
            <div className="flex flex-wrap items-center justify-end gap-2 lg:ml-1 lg:border-l lg:border-gray-200 lg:pl-3 dark:lg:border-slate-700">
              {extraActions}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const renderActivitiesPagination = () => (
    <div className="flex flex-col justify-between gap-3 border-t border-slate-200/80 pt-4 dark:border-slate-800 lg:flex-row lg:items-center">
      <p className="text-sm text-slate-500 dark:text-slate-400">
        Menampilkan {pageRangeStart}-{pageRangeEnd} dari {totalActivities} kegiatan
      </p>
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <div className="flex items-center space-x-2">
          <span className="text-sm text-slate-500 dark:text-slate-300">Baris per halaman</span>
          <select
            value={activitiesPerPage >= 1000000 ? 'all' : String(activitiesPerPage)}
            onChange={handlePageSizeChange}
            className="app-input rounded-md px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
          >
            {PAGE_SIZE_OPTIONS.map(option => (
              <option key={option} value={String(option)}>
                {option === 'all' ? 'Semua' : option}
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={() => setActivitiesPage(prev => Math.max(1, prev - 1))}
            disabled={activitiesPage === 1}
            className={`px-3 py-1.5 rounded-md border text-sm ${
              activitiesPage === 1
                ? 'cursor-not-allowed border-slate-200 text-slate-400 dark:border-slate-800 dark:text-slate-600'
                : 'border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            Sebelumnya
          </button>
          <span className="text-sm text-slate-600 dark:text-slate-300">
            Halaman {activitiesPage} dari {totalPages}
          </span>
          <button
            type="button"
            onClick={() => setActivitiesPage(prev => Math.min(totalPages, prev + 1))}
            disabled={activitiesPage === totalPages}
            className={`px-3 py-1.5 rounded-md border text-sm ${
              activitiesPage === totalPages
                ? 'cursor-not-allowed border-slate-200 text-slate-400 dark:border-slate-800 dark:text-slate-600'
                : 'border-slate-300 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            Selanjutnya
          </button>
        </div>
      </div>
    </div>
  );

  const renderTabIcon = (tab: 'rkb' | 'lkbb' | 'list') => {
    if (tab === 'rkb') {
      return (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.8}
            d="M9 5h6M9 3h6a2 2 0 012 2v1h1a2 2 0 012 2v11a2 2 0 01-2 2H6a2 2 0 01-2-2V8a2 2 0 012-2h1V5a2 2 0 012-2z"
          />
        </svg>
      );
    }

    if (tab === 'lkbb') {
      return (
        <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.8}
            d="M5 5.5A2.5 2.5 0 017.5 3H19v15H7.5A2.5 2.5 0 005 20.5v-15z"
          />
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M9 7h6M9 11h6" />
        </svg>
      );
    }

    return (
      <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth={1.8}
          d="M8 3v3m8-3v3M4 9h16M7 13l2 2 4-4m-7 9h12a2 2 0 002-2V7a2 2 0 00-2-2H6a2 2 0 00-2 2v11a2 2 0 002 2z"
        />
      </svg>
    );
  };

  const rkbIncludedActivityIdSet = new Set(rkbSelectedActivitiesInPeriod.map(activity => activity.id));
  const lkbbIncludedActivityIdSet = new Set(lkbbSelectedActivitiesInPeriod.map(activity => activity.id));
  const rkbRemainingActivityCount = rkbFlowActivities.filter(
    activity => !rkbIncludedActivityIdSet.has(activity.id)
  ).length;
  const lkbbRemainingActivityCount = lkbbFlowActivities.filter(
    activity => !lkbbIncludedActivityIdSet.has(activity.id)
  ).length;

  // Admin global view metrics: count all activities across all units matching the period
  const { adminGlobalRkbTotal, adminGlobalRkbIncluded, adminGlobalLkbbTotal, adminGlobalLkbbIncluded } = useMemo(() => {
    if (!isAdmin || adminDocumentUnitId) return { adminGlobalRkbTotal: 0, adminGlobalRkbIncluded: 0, adminGlobalLkbbTotal: 0, adminGlobalLkbbIncluded: 0 };
    let rkbT = 0, rkbI = 0, lkbbT = 0, lkbbI = 0;

    for (const a of documentActivities) {
      if (matchesCurrentRkbPeriod(a)) { rkbT++; if (a.included_in_rkb) rkbI++; }
      if (matchesLkbbPeriod(a)) { lkbbT++; if (a.included_in_lkbb) lkbbI++; }
    }
    return { adminGlobalRkbTotal: rkbT, adminGlobalRkbIncluded: rkbI, adminGlobalLkbbTotal: lkbbT, adminGlobalLkbbIncluded: lkbbI };
  }, [isAdmin, adminDocumentUnitId, documentActivities, matchesCurrentRkbPeriod, matchesLkbbPeriod]);

  return (
    <div ref={ref} className="space-y-3">
      {/* Sub-tabs Navigation */}
      <div className="border-b border-slate-200/80 dark:border-slate-800">
        <nav className="-mb-px flex space-x-8 overflow-x-auto" aria-label="Tabs">
          <button
            type="button"
            onClick={() => setActiveTab('rkb')}
            className={`${
              activeTab === 'rkb'
                ? 'border-blue-500 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:border-slate-600'
            } inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-1 py-2 text-sm font-medium transition-colors duration-200`}
          >
            {renderTabIcon('rkb')}
            <span>Rencana Kerja Bulanan</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('lkbb')}
            className={`${
              activeTab === 'lkbb'
                ? 'border-blue-500 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:border-slate-600'
            } inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-1 py-2 text-sm font-medium transition-colors duration-200`}
          >
            {renderTabIcon('lkbb')}
            <span>Laporan Kemajuan Kegiatan Bulanan</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('list')}
            className={`${
              activeTab === 'list'
                ? 'border-blue-500 text-blue-600'
                : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:border-slate-600'
            } inline-flex items-center gap-2 whitespace-nowrap border-b-2 px-1 py-2 text-sm font-medium transition-colors duration-200`}
          >
            {renderTabIcon('list')}
            <span>Agenda</span>
          </button>
        </nav>
      </div>

      {activeTab === 'list' && (
        <div className="app-surface mt-4 overflow-hidden rounded-2xl border border-slate-200/80 shadow-xl dark:border-slate-800">
          <div>
            <div className="space-y-6 p-6">
              <div className="border-b border-slate-200/80 pb-6 dark:border-slate-800">
                <div className="mb-4">
                  <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                    Kalender Kegiatan
                  </h2>
                </div>
                <Suspense
                  fallback={
                    <div className="py-10 text-center text-sm text-gray-500 dark:text-slate-400">
                      Memuat kalender kegiatan...
                    </div>
                  }
                >
                  <ActivityCalendarPanel
                    activities={filteredActivities}
                    formatActivityDate={formatActivityDate}
                    onActivityClick={activity => setSelectedActivity(activity)}
                    calendarYear={typeof selectedYear === 'number' ? selectedYear : new Date().getFullYear()}
                    calendarMonth={typeof selectedMonth === 'number' ? selectedMonth : new Date().getMonth()}
                    onNavigate={(year, month) => {
                      setSelectedYear(year);
                      setSelectedMonth(month);
                    }}
                  />
                </Suspense>
              </div>
              {renderActivityToolbar(
                'Agenda',
                <button
                  onClick={e => {
                    e.stopPropagation();
                    handleOpenNewActivityForm();
                  }}
                  className="whitespace-nowrap rounded-md bg-blue-600 px-3 py-1.5 text-sm text-white hover:bg-blue-700"
                >
                  Tambah
                </button>,
                true,
                `${filteredActivities.length} kegiatan pada hasil saat ini`
              )}

              {/* Loading indicator when data is still being fetched */}
              {isLoading && activities.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16 space-y-4">
                  <div className="animate-spin rounded-full h-10 w-10 border-4 border-blue-500 border-t-transparent"></div>
                  <p className="text-gray-500 dark:text-slate-400">Memuat data kegiatan...</p>
                </div>
              ) : totalActivities > 0 ? (
                <>
                  <div className="space-y-8">
                    <div className="space-y-3">
                      <div className="app-table overflow-hidden rounded-xl border border-slate-200/80 shadow-sm dark:border-slate-800">
                        <div className="overflow-x-auto">
                          <table className="min-w-full table-fixed divide-y divide-slate-200 dark:divide-slate-800">
                            <thead className="app-surface-subtle">
                              <tr className="text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-200">
                                <th
                                  className="group min-w-[200px] w-[36%] cursor-pointer select-none px-3 py-2.5 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                                  onClick={() => handleSort('nama')}
                                >
                                  <div className="flex items-center gap-1">
                                    Nama Kegiatan
                                    {sortConfig?.key === 'nama' && (
                                      <span className="text-blue-500">
                                        {sortConfig.direction === 'asc' ? '↑' : '↓'}
                                      </span>
                                    )}
                                  </div>
                                </th>
                                {isAdmin && (
                                  <th
                                    className="w-24 cursor-pointer select-none whitespace-nowrap px-3 py-2.5 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                                    onClick={() => handleSort('unitName')}
                                  >
                                    <div className="flex items-center gap-1">
                                      Unit/PIC
                                      {sortConfig?.key === 'unitName' && (
                                        <span className="text-blue-500">
                                          {sortConfig.direction === 'asc' ? '↑' : '↓'}
                                        </span>
                                      )}
                                    </div>
                                  </th>
                                )}
                                <th
                                  className="w-[10%] cursor-pointer select-none whitespace-nowrap px-3 py-2.5 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                                  onClick={() => handleSort('tanggal')}
                                >
                                  <div className="flex items-center gap-1">
                                    Tanggal
                                    {sortConfig?.key === 'tanggal' && (
                                      <span className="text-blue-500">
                                        {sortConfig.direction === 'asc' ? '↑' : '↓'}
                                      </span>
                                    )}
                                  </div>
                                </th>
                                <th
                                  className="w-[12%] cursor-pointer select-none px-3 py-2.5 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                                  onClick={() => handleSort('lokasi')}
                                >
                                  <div className="flex items-center gap-1">
                                    Lokasi
                                    {sortConfig?.key === 'lokasi' && (
                                      <span className="text-blue-500">
                                        {sortConfig.direction === 'asc' ? '↑' : '↓'}
                                      </span>
                                    )}
                                  </div>
                                </th>
                                <th
                                  className="w-[18%] cursor-pointer select-none px-3 py-2.5 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                                  onClick={() => handleSort('penyelenggara')}
                                >
                                  <div className="flex items-center gap-1">
                                    Penyelenggara
                                    {sortConfig?.key === 'penyelenggara' && (
                                      <span className="text-blue-500">
                                        {sortConfig.direction === 'asc' ? '↑' : '↓'}
                                      </span>
                                    )}
                                  </div>
                                </th>
                                <th
                                  className="w-[9%] cursor-pointer select-none px-3 py-2.5 transition-colors hover:bg-slate-100 dark:hover:bg-slate-800"
                                  onClick={() => handleSort('penanggung_jawab')}
                                >
                                  <div className="flex items-center gap-1">
                                    PIC/Dispo
                                    {sortConfig?.key === 'penanggung_jawab' && (
                                      <span className="text-blue-500">
                                        {sortConfig.direction === 'asc' ? '↑' : '↓'}
                                      </span>
                                    )}
                                  </div>
                                </th>
                                <th className="px-3 py-2.5 w-[8%] whitespace-nowrap text-center">
                                  Lampiran
                                </th>
                                <th className="px-3 py-2.5 text-right w-[7%] whitespace-nowrap">
                                  Aksi
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 bg-white dark:divide-slate-800/60 dark:bg-slate-900">
                              {paginatedActivities.map(activity => {
                                const scheduledDate = formatActivitySchedule(activity);
                                const executionTime = formatActivityExecutionTime(activity);
                                return (
                                  <tr
                                    key={activity.id}
                                    className="odd:bg-white even:bg-slate-50 hover:bg-blue-50 transition-colors dark:odd:bg-slate-900 dark:even:bg-slate-800/70 dark:hover:bg-slate-800/90"
                                  >
                                    <td className="px-3 py-2 align-top">
                                      <div className="flex flex-col gap-1.5">
                                        <span className="break-words text-[13px] font-medium leading-snug text-slate-900 dark:text-slate-100">
                                          {activity.nama}
                                        </span>
                                        {activity.keterangan && (
                                          <div className="mt-1 space-y-1 border-t border-slate-100 pt-1.5 text-[13px] text-slate-600 dark:border-slate-700/50 dark:text-slate-400">
                                            <div className="flex gap-1.5">
                                              <span className="min-w-[35px] font-semibold text-slate-700 dark:text-slate-300">
                                                Ket:
                                              </span>
                                              <span className="break-words whitespace-pre-wrap leading-relaxed">
                                                {activity.keterangan}
                                              </span>
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    </td>
                                    {isAdmin && (
                                      <td className="px-3 py-2 align-top">
                                        <div className="flex flex-col space-y-0.5">
                                          <span
                                            className="text-[13px] font-medium text-indigo-600 dark:text-indigo-400 truncate max-w-[120px]"
                                            title={activity.unitName || ''}
                                          >
                                            {activity.unitName || '-'}
                                          </span>
                                          <span
                                            className="text-[13px] text-gray-500 dark:text-slate-400 truncate max-w-[120px]"
                                            title={activity.userName || ''}
                                          >
                                            {activity.userName || '-'}
                                          </span>
                                        </div>
                                      </td>
                                    )}
                                    <td className="px-3 py-2 align-top text-[13px] text-gray-600 whitespace-nowrap dark:text-slate-300">
                                      <div className="leading-tight">
                                        <p>{scheduledDate}</p>
                                        {executionTime !== '-' && (
                                          <p className="text-[13px] text-gray-500 mt-0.5">
                                            {executionTime}
                                          </p>
                                        )}
                                      </div>
                                    </td>
                                    <td className="px-3 py-2 align-top text-[13px] leading-snug text-gray-700 dark:text-slate-200 break-words">
                                      {activity.lokasi?.trim() || '-'}
                                    </td>
                                    <td className="px-3 py-2 align-top text-[13px] leading-snug text-gray-700 dark:text-slate-200 break-words">
                                      {activity.penyelenggara?.trim() || '-'}
                                    </td>
                                    <td className="px-3 py-2 align-top text-[13px] leading-snug text-gray-700 dark:text-slate-200 break-words">
                                      {activity.penanggung_jawab?.trim() || '-'}
                                    </td>
                                    <td className="px-3 py-2 align-top text-[13px] text-gray-600 dark:text-slate-300">
                                      {activity.attachments && activity.attachments.length > 0 ? (
                                        <div className="flex flex-col space-y-1.5">
                                          {activity.attachments.map((attachment, index) => {
                                            const inlinePreview = isInlinePreview(
                                              attachment.fileName || ''
                                            );
                                            let href = '#';
                                            if (inlinePreview && attachment.filePath) {
                                              href = attachment.filePath;
                                            } else if (attachment.attachmentId) {
                                              href = getAttachmentDownloadUrl(
                                                activity.id,
                                                attachment
                                              );
                                            }
                                            return (
                                              <a
                                                key={attachment.attachmentId || index}
                                                href={href}
                                                target={inlinePreview ? '_blank' : undefined}
                                                rel={
                                                  inlinePreview ? 'noopener noreferrer' : undefined
                                                }
                                                download={
                                                  !inlinePreview
                                                    ? attachment.fileName || 'download'
                                                    : undefined
                                                }
                                                className="inline-flex items-center gap-1.5 rounded bg-slate-100 px-2 py-1 transition hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
                                                onClick={e => {
                                                  e.stopPropagation();
                                                  if (href === '#') {
                                                    e.preventDefault();
                                                  }
                                                }}
                                                title={attachment.fileName || 'File Lampiran'}
                                              >
                                                <svg
                                                  className="w-3.5 h-3.5 flex-shrink-0 text-blue-500"
                                                  fill="none"
                                                  stroke="currentColor"
                                                  viewBox="0 0 24 24"
                                                >
                                                  <path
                                                    strokeLinecap="round"
                                                    strokeLinejoin="round"
                                                    strokeWidth={2}
                                                    d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13"
                                                  />
                                                </svg>
                                                <span className="truncate max-w-[120px]">
                                                  {attachment.fileName || 'Lampiran'}
                                                </span>
                                              </a>
                                            );
                                          })}
                                        </div>
                                      ) : (
                                        <span className="text-gray-400 italic text-center block">
                                          Tidak ada
                                        </span>
                                      )}
                                    </td>
                                    <td className="px-3 py-2 align-top text-right">
                                      <div className="flex justify-end space-x-2">
                                        <button
                                          onClick={e => {
                                            e.stopPropagation();
                                            handleOpenEditActivityForm(activity);
                                          }}
                                          className="text-blue-500 hover:text-blue-700"
                                          title="Edit kegiatan"
                                        >
                                          <svg
                                            className="w-5 h-5"
                                            fill="none"
                                            stroke="currentColor"
                                            viewBox="0 0 24 24"
                                            xmlns="http://www.w3.org/2000/svg"
                                          >
                                            <path
                                              strokeLinecap="round"
                                              strokeLinejoin="round"
                                              strokeWidth={2}
                                              d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                                            ></path>
                                          </svg>
                                        </button>
                                        <button
                                          onClick={e => {
                                            e.stopPropagation();
                                            handleRemoveActivity(activity.id, activity.nama);
                                          }}
                                          className="text-red-500 hover:text-red-700"
                                          title="Hapus kegiatan"
                                        >
                                          <svg
                                            className="w-5 h-5"
                                            fill="none"
                                            stroke="currentColor"
                                            viewBox="0 0 24 24"
                                            xmlns="http://www.w3.org/2000/svg"
                                          >
                                            <path
                                              strokeLinecap="round"
                                              strokeLinejoin="round"
                                              strokeWidth={2}
                                              d="M19 7l-.867 12.142A2 2 0 0116.138 22H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                            ></path>
                                          </svg>
                                        </button>
                                      </div>
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  </div>
                  {renderActivitiesPagination()}
                </>
              ) : (
                <p className="text-gray-500 text-center py-4 dark:text-slate-400">
                  {activities.length === 0
                    ? 'Belum ada kegiatan. Tambahkan kegiatan baru untuk memulai.'
                    : 'Tidak ada kegiatan untuk filter yang dipilih.'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'rkb' && (
        <div className="mt-0 space-y-5">
          <Suspense fallback={null}>
            <ActivityDocumentHeader
              title="Rencana Kerja Bulanan"
              searchPlaceholder="Cari Kegiatan RKB"
              searchTerm={activitySearchTerm}
              onSearchChange={setActivitySearchTerm}
              monthValue={rkbSelectedMonth}
              onMonthChange={handleRkbMonthFilterChange}
              monthOptions={monthOptions}
              hasNoDateActivities={hasNoDateActivities}
              totalCount={isAdmin && !adminDocumentUnitId ? adminGlobalRkbTotal : rkbFlowActivities.length}
              includedCount={isAdmin && !adminDocumentUnitId ? adminGlobalRkbIncluded : rkbSelectedActivitiesInPeriod.length}
              remainingCount={isAdmin && !adminDocumentUnitId ? adminGlobalRkbTotal - adminGlobalRkbIncluded : rkbRemainingActivityCount}
              includedLabel="Masuk RKB"
              remainingLabel="Belum Masuk RKB"
              editLabel="Tambah / Edit RKB"
              onEdit={() => {
                setFormError('');
                setPendingRkbActiveActivityId(null);
                setIsRkbFlowModalOpen(true);
              }}
              editDisabled={isAdmin || !isRkbEditAllowed || Boolean(rkbSnapshot)}
              editTitle={
                rkbSnapshot
                  ? 'Dokumen RKB bulan ini telah disahkan dan dikunci.'
                  : isAdmin
                    ? 'Admin hanya dapat melihat data'
                    : !isRkbEditAllowed
                      ? `Pengisian RKB dibatasi sampai tanggal ${rkbMaxDate} setiap bulan.`
                      : undefined
              }
              onGeneratePdf={() => handleGenerateDocumentPdf('rkb')}
              onImportPdf={() => handleImportPdfClick('rkb')}
              importPdfDisabled={isAdmin || Boolean(rkbSnapshot)}
              pdfDisabled={isAdmin || rkbSelectedActivities.length === 0 || isGeneratingPdf}
              isGeneratingPdf={isGeneratingPdf}
              isAdmin={isAdmin}
              units={units}
              adminDocumentUnitId={adminDocumentUnitId}
              onAdminDocumentUnitIdChange={setAdminDocumentUnitId}
            />
          </Suspense>

          {rkbSnapshot && (
            <Suspense fallback={<div className="h-16 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />}>
              <DocumentLockBanner
                documentLabel="RKB"
                snapshot={rkbSnapshot}
                onUnlock={() => handleUnlockDocument('rkb')}
                isAdmin={isAdmin}
              />
            </Suspense>
          )}

          {isAdmin && !adminDocumentUnitId ? (
            <div className="space-y-3">
              {units.filter(u => documentActivities.some(a => a.unitId === u.id)).map(unit => (
                <Suspense key={unit.id} fallback={null}>
                  <AdminUnitAccordion
                    unit={unit}
                    documentType="rkb"
                    allActivities={documentScopedActivities}
                    selectedActivities={getUnitSelectedActivities(unit.id, 'rkb')}
                    komponenDisplayMap={komponenDisplayMap}
                    searchTerm={activitySearchTerm}
                    filterMonth={rkbSelectedMonth}
                    filterYear={selectedYear}
                    onToggleActivity={toggleDocumentActivitySelection}
                    userId={user?.id}
                    scopeKey={documentScopeKey}
                    matchesPeriod={matchesCurrentRkbPeriod}
                  />
                </Suspense>
              ))}
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  Memuat panel RKB...
                </div>
              }
            >
              {formError ? (
                <div className="border-b border-amber-200 bg-amber-50 px-6 py-3 text-sm text-amber-700 dark:border-amber-900/30 dark:bg-amber-500/10 dark:text-amber-200">
                  {formError}
                </div>
              ) : null}
              <ActivityDocumentWorkspace
                documentType="rkb"
                allActivities={documentScopedActivities}
                selectedActivities={rkbSelectedActivities}
                basePreviewTable={rkbSnapshot?.snapshot_data || rkbBasePreviewTable}
                overridePreviewTable={rkbSnapshot ? null : rkbOverrideTable}
                overridePreviewKey={rkbOverrideKey}
                onPreviewTableChange={setRkbPreviewSnapshot}
                searchTerm={activitySearchTerm}
                filterMonth={rkbSelectedMonth}
                filterYear={selectedYear}
                onToggleActivity={toggleDocumentActivitySelection}
                userId={user?.id}
                scopeKey={documentScopeKey}
                scopeUnitId={documentScopeUnitId}
                isAdmin={isAdmin}
                isGlobalView={false}
              />
            </Suspense>
          )}
        </div>
      )}

      {activeTab === 'lkbb' && (
        <div className="mt-0 space-y-5">
          <Suspense fallback={null}>
            <ActivityDocumentHeader
              title="Laporan Kemajuan Kegiatan Bulanan"
              searchPlaceholder="Cari Kegiatan LKKB"
              searchTerm={activitySearchTerm}
              onSearchChange={setActivitySearchTerm}
              monthValue={lkbbPeriod.month}
              onMonthChange={handleLkbbMonthFilterChange}
              monthOptions={monthOptions}
              hasNoDateActivities={hasNoDateActivities}
              totalCount={isAdmin && !adminDocumentUnitId ? adminGlobalLkbbTotal : lkbbFlowActivities.length}
              includedCount={isAdmin && !adminDocumentUnitId ? adminGlobalLkbbIncluded : lkbbSelectedActivitiesInPeriod.length}
              remainingCount={isAdmin && !adminDocumentUnitId ? adminGlobalLkbbTotal - adminGlobalLkbbIncluded : lkbbRemainingActivityCount}
              includedLabel="Masuk LKKB"
              remainingLabel="Belum Masuk LKKB"
              editLabel="Tambah / Edit LKKB"
              onEdit={() => {
                setFormError('');
                setPendingLkbbActiveActivityId(null);
                setIsLkbbSelectionModalOpen(true);
              }}
              editDisabled={isAdmin || Boolean(lkbbSnapshot)}
              editTitle={
                lkbbSnapshot
                  ? 'Dokumen LKKB bulan ini telah disahkan dan dikunci.'
                  : isAdmin
                    ? 'Admin hanya dapat melihat data'
                    : undefined
              }
              onGeneratePdf={() => handleGenerateDocumentPdf('lkbb')}
              onImportPdf={() => handleImportPdfClick('lkbb')}
              importPdfDisabled={isAdmin || Boolean(lkbbSnapshot)}
              pdfDisabled={isAdmin || lkbbSelectedActivities.length === 0 || isGeneratingPdf}
              isGeneratingPdf={isGeneratingPdf}
              isAdmin={isAdmin}
              units={units}
              adminDocumentUnitId={adminDocumentUnitId}
              onAdminDocumentUnitIdChange={setAdminDocumentUnitId}
            />
          </Suspense>

          {lkbbSnapshot && (
            <Suspense fallback={<div className="h-16 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />}>
              <DocumentLockBanner
                documentLabel="LKKB"
                snapshot={lkbbSnapshot}
                onUnlock={() => handleUnlockDocument('lkbb')}
                isAdmin={isAdmin}
              />
            </Suspense>
          )}

          {isAdmin && !adminDocumentUnitId ? (
            <div className="space-y-3">
              {units.filter(u => documentActivities.some(a => a.unitId === u.id)).map(unit => (
                <Suspense key={unit.id} fallback={null}>
                  <AdminUnitAccordion
                    unit={unit}
                    documentType="lkbb"
                    allActivities={documentScopedActivities}
                    selectedActivities={getUnitSelectedActivities(unit.id, 'lkbb')}
                    mandatoryActivityIds={lkbbMandatoryActivityIds}
                    komponenDisplayMap={komponenDisplayMap}
                    searchTerm={activitySearchTerm}
                    filterMonth={lkbbPeriod.month}
                    filterYear={lkbbPeriod.year}
                    onToggleActivity={toggleDocumentActivitySelection}
                    userId={user?.id}
                    scopeKey={documentScopeKey}
                    matchesPeriod={matchesLkbbPeriod}
                  />
                </Suspense>
              ))}
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">
                  Memuat panel LKKB...
                </div>
              }
            >
              {formError ? (
                <div className="border-b border-amber-200 bg-amber-50 px-6 py-3 text-sm text-amber-700 dark:border-amber-900/30 dark:bg-amber-500/10 dark:text-amber-200">
                  {formError}
                </div>
              ) : null}
              <ActivityDocumentWorkspace
                documentType="lkbb"
                allActivities={documentScopedActivities}
                selectedActivities={lkbbSelectedActivities}
                basePreviewTable={lkbbSnapshot?.snapshot_data || lkbbBasePreviewTable}
                overridePreviewTable={lkbbSnapshot ? null : lkbbOverrideTable}
                overridePreviewKey={lkbbOverrideKey}
                onPreviewTableChange={setLkbbPreviewSnapshot}
                searchTerm={activitySearchTerm}
                filterMonth={lkbbPeriod.month}
                filterYear={lkbbPeriod.year}
                onToggleActivity={toggleDocumentActivitySelection}
                lockedActivityIds={lkbbMandatoryActivityIds}
                userId={user?.id}
                scopeKey={documentScopeKey}
                scopeUnitId={documentScopeUnitId}
                isAdmin={isAdmin}
                isGlobalView={false}
              />
            </Suspense>
          )}
        </div>
      )}

      <Suspense fallback={null}>
        <ActivityDetailModal
          activity={selectedActivity}
          onClose={() => setSelectedActivity(null)}
          formatOptionalText={formatOptionalText}
          formatActivitySchedule={formatActivitySchedule}
          formatActivityExecutionTime={formatActivityExecutionTime}
          isInlinePreview={isInlinePreview}
          getAttachmentDownloadUrl={getAttachmentDownloadUrl}
        />
      </Suspense>

      {/* Add Activity Modal */}
      {showActivityForm &&
        createPortal(
          <div className="app-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4">
            <div
              className="app-modal flex max-h-[90vh] w-full max-w-3xl flex-col rounded-2xl shadow-2xl"
              onClick={e => e.stopPropagation()}
            >
              <div className="app-surface-subtle flex items-center justify-between border-b border-slate-200/80 p-6 dark:border-slate-800">
                <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
                  {isEditing ? 'Edit Kegiatan' : 'Tambah Kegiatan Baru'}
                </h2>
                <div className="flex items-center gap-3">
                  {activeProviders && activeProviders.length > 0 && (
                    <select
                      value={selectedProviderId || ''}
                      onChange={e => setSelectedProviderId(e.target.value ? Number(e.target.value) : null)}
                      className="text-xs bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-1.5 outline-none text-slate-700 dark:text-slate-200 shadow-sm focus:ring-1 focus:ring-blue-500 max-w-[150px] sm:max-w-[200px]"
                      title="Pilih model AI untuk pengisian otomatis"
                    >
                      <option value="">Default (Prioritas)</option>
                      {activeProviders.map(p => (
                        <option key={p.id} value={p.id}>
                          {p.provider_type === 'openrouter' ? 'OpenRouter' : (p.provider_type ? p.provider_type.charAt(0).toUpperCase() + p.provider_type.slice(1) : '')} / {p.model}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={handleInitiateAutoFill}
                    disabled={isAiAutofilling}
                    className={`inline-flex items-center gap-2 px-3 py-1.5 text-sm font-medium rounded-md border ${
                      isAiAutofilling
                        ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-600'
                        : 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                    }`}
                  >
                    {isAiAutofilling ? (
                      <>
                        <svg
                          className="h-4 w-4 animate-spin"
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
                            d="M4 12a8 8 0 018-8V2a10 10 0 100 20 10 10 0 01-8-10z"
                          ></path>
                        </svg>
                        <span>Memproses...</span>
                      </>
                    ) : (
                      <>
                        <svg
                          className="h-4 w-4"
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
                        <span>Isi dengan AI</span>
                      </>
                    )}
                  </button>
                  <button
                    onClick={handleCloseActivityForm}
                    className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                  >
                    <svg
                      className="w-6 h-6"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth="2"
                        d="M6 18L18 6M6 6l12 12"
                      ></path>
                    </svg>
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-6">
                <div className="app-surface space-y-6 rounded-2xl border border-slate-200/80 p-6 shadow-sm dark:border-slate-800">
                  {/* Lampiran */}
                  <div
                    ref={lampiranRef}
                    className={`-mx-4 space-y-3 rounded-xl border-2 p-4 transition-all duration-500 ${
                      isLampiranHighlighted
                        ? 'border-blue-400 bg-blue-50/50 shadow-sm ring-4 ring-blue-50 dark:bg-blue-500/10 dark:ring-blue-500/10'
                        : 'border-transparent'
                    }`}
                  >
                    {isLampiranHighlighted && (
                      <div className="flex animate-pulse items-center gap-2 rounded-lg bg-blue-100 p-3 text-sm text-blue-800 dark:bg-blue-500/15 dark:text-blue-200">
                        <svg
                          className="w-5 h-5 flex-shrink-0"
                          fill="none"
                          stroke="currentColor"
                          viewBox="0 0 24 24"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                          />
                        </svg>
                        <span>
                          Harap unggah lampiran terlebih dahulu sebelum bisa menggunakan{' '}
                          <strong>Isi dengan AI</strong>.
                        </span>
                      </div>
                    )}
                    <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                      Lampiran Kegiatan
                    </label>

                    {activityAttachments.length > 0 && (
                      <div className="space-y-2">
                        {activityAttachments
                          .filter(a => a && a.attachmentId)
                          .map((attachment, index) => {
                            const isMarked = attachmentsToRemove.has(attachment.attachmentId);
                            const inlinePreview = isInlinePreview(attachment.fileName || '');
                            let href = '#';
                            if (inlinePreview && attachment.filePath) {
                              href = attachment.filePath;
                            } else if (editingActivityId && attachment.attachmentId) {
                              href = getAttachmentDownloadUrl(editingActivityId, attachment);
                            }
                            return (
                              <div
                                key={attachment.attachmentId || index}
                                className={`flex flex-col gap-3 rounded-md border p-3 text-sm sm:flex-row sm:items-center sm:justify-between ${
                                  isMarked
                                    ? 'border-red-300 bg-red-50 dark:border-red-500/40 dark:bg-red-500/10'
                                    : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60'
                                }`}
                              >
                                <div className="space-y-1">
                                  <p
                                    className={`break-all ${isMarked ? 'text-red-600 line-through dark:text-red-300' : 'text-slate-700 dark:text-slate-200'}`}
                                  >
                                    {attachment.fileName || 'File Tanpa Nama'}
                                  </p>
                                  <p className="text-xs text-slate-500 dark:text-slate-400">
                                    Diunggah{' '}
                                    {attachment.uploadedAt
                                      ? new Date(attachment.uploadedAt).toLocaleString('id-ID')
                                      : '-'}
                                  </p>
                                </div>
                                <div className="flex items-center gap-2">
                                  <a
                                    href={href}
                                    className="inline-flex items-center rounded-md border border-blue-500 px-3 py-1.5 text-blue-600 transition hover:bg-blue-100 dark:border-blue-500/60 dark:text-blue-300 dark:hover:bg-blue-500/10"
                                    {...(inlinePreview
                                      ? { target: '_blank', rel: 'noopener noreferrer' }
                                      : { download: attachment.fileName || 'download' })}
                                    onClick={e => {
                                      if (href === '#') {
                                        e.preventDefault();
                                      }
                                    }}
                                  >
                                    {inlinePreview ? 'Buka' : 'Unduh'}
                                  </a>
                                  <button
                                    type="button"
                                    onClick={() => toggleAttachmentRemoval(attachment.attachmentId)}
                                    className={`text-xs font-medium ${isMarked ? 'text-slate-600 hover:text-slate-700 dark:text-slate-300 dark:hover:text-slate-100' : 'text-red-600 hover:text-red-700 dark:text-red-300 dark:hover:text-red-200'}`}
                                  >
                                    {isMarked ? 'Batalkan' : 'Hapus'}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    )}

                    {attachmentsToRemove.size > 0 && (
                      <p className="text-xs text-yellow-600 dark:text-yellow-300">
                        Lampiran bertanda akan dihapus setelah Anda menyimpan perubahan.
                      </p>
                    )}

                    {newAttachmentFiles.length > 0 && (
                      <div className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                        <p className="font-medium text-slate-700 dark:text-slate-200">
                          Lampiran baru:
                        </p>
                        {newAttachmentFiles.map((file, index) => (
                          <div
                            key={`${file.name}-${file.lastModified}`}
                            className="flex items-center justify-between gap-3 rounded-md border border-dashed border-blue-200 bg-blue-50/60 px-3 py-2 dark:border-blue-900/30 dark:bg-blue-500/10"
                          >
                            <span className="break-all">{file.name}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveNewAttachment(index)}
                              className="text-red-500 hover:text-red-600"
                            >
                              Hapus
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <div>
                      <input
                        id="activity-attachment"
                        type="file"
                        multiple
                        className="block w-full text-sm text-slate-700 file:mr-4 file:rounded-md file:border-0 file:bg-blue-50 file:px-4 file:py-2 file:text-sm file:font-semibold file:text-blue-700 hover:file:bg-blue-100 dark:text-slate-300 dark:file:bg-blue-500/15 dark:file:text-blue-200"
                        onChange={e => {
                          handleAttachmentSelection(e.target.files);
                          if (e.target) {
                            e.target.value = '';
                          }
                        }}
                      />
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Anda dapat memilih beberapa file sekaligus. Semua format file dapat diunggah
                        sebagai lampiran.
                      </p>
                    </div>
                  </div>

                  {/* Admin Unit Selector */}
                  {isAdmin && !isEditing && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="admin-unit-select"
                        className="block text-sm font-medium text-slate-700 dark:text-slate-200"
                      >
                        Unit Tujuan
                      </label>
                      <select
                        id="admin-unit-select"
                        value={adminSelectedUnitId ?? ''}
                        onChange={e => {
                          const val = e.target.value;
                          setAdminSelectedUnitId(val ? parseInt(val, 10) : null);
                        }}
                        className="app-input block w-full rounded-md p-2.5 sm:text-sm"
                      >
                        <option value="">— Pilih unit tujuan —</option>
                        {units
                          .filter(u => u.id != null)
                          .map(u => (
                            <option key={u.id} value={u.id}>
                              {u.name}
                            </option>
                          ))}
                      </select>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Sebagai admin, pilih unit yang akan menjadi pemilik kegiatan ini.
                      </p>
                    </div>
                  )}

                  {/* Nama Kegiatan */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="nama-kegiatan"
                        className="block text-sm font-medium text-slate-700 dark:text-slate-200"
                      >
                        Nama Kegiatan
                      </label>
                      <span className="text-xs text-red-500">*Wajib diisi</span>
                    </div>
                    <div className="mt-1 relative rounded-md shadow-sm">
                      <input
                        id="nama-kegiatan"
                        type="text"
                        value={newActivity.nama}
                        onChange={e => setNewActivity({ ...newActivity, nama: e.target.value })}
                        className="app-input block w-full rounded-md p-2.5 pr-10 sm:text-sm"
                        placeholder="Contoh: Pembangunan Jalan Desa"
                        aria-required="true"
                      />
                      {!newActivity.nama && (
                        <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                          <svg
                            className="h-5 w-5 text-red-500"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                            />
                          </svg>
                        </div>
                      )}
                    </div>
                    {!newActivity.nama && (
                      <p className="mt-1 text-xs text-red-600">Nama kegiatan harus diisi</p>
                    )}
                  </div>

                  <div className="space-y-3">
                    <label
                      htmlFor="tanggal-mulai"
                      className="block text-sm font-medium text-slate-700 dark:text-slate-200"
                    >
                      Jadwal Pelaksanaan
                    </label>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label
                          htmlFor="tanggal-mulai"
                          className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                        >
                          Tanggal Mulai
                        </label>
                        <DateInputDDMMYYYY
                          id="tanggal-mulai"
                          value={newActivity.tanggal_mulai || ''}
                          onChange={value =>
                            setNewActivity(prev => ({
                              ...prev,
                              tanggal_mulai: value,
                              tanggal_rencana: value,
                              tanggal_akhir: prev.tanggal_akhir || value,
                            }))
                          }
                          min={agendaDateMin}
                          max={agendaDateStartMax}
                          className="app-input block w-full rounded-md p-2.5 sm:text-sm"
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="tanggal-akhir"
                          className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                        >
                          Tanggal Akhir
                        </label>
                        <DateInputDDMMYYYY
                          id="tanggal-akhir"
                          value={newActivity.tanggal_akhir || ''}
                          onChange={value =>
                            setNewActivity(prev => ({ ...prev, tanggal_akhir: value }))
                          }
                          min={agendaEndDateMin}
                          className="app-input block w-full rounded-md p-2.5 sm:text-sm"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label
                          htmlFor="waktu-mulai"
                          className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                        >
                          Waktu Mulai
                        </label>
                        <TimeInput24
                          id="waktu-mulai"
                          value={newActivity.waktu_mulai || ''}
                          onChange={value =>
                            setNewActivity(prev => ({ ...prev, waktu_mulai: value }))
                          }
                        />
                      </div>

                      <div className="space-y-1">
                        <label
                          htmlFor="waktu-akhir"
                          className="block text-xs font-medium text-slate-600 dark:text-slate-300"
                        >
                          Waktu Akhir
                        </label>
                        <TimeInput24
                          id="waktu-akhir"
                          value={newActivity.waktu_akhir || ''}
                          onChange={value =>
                            setNewActivity(prev => ({ ...prev, waktu_akhir: value }))
                          }
                        />
                      </div>
                    </div>

                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Isi tanggal mulai/akhir dan waktu mulai/akhir pelaksanaan. Jika kegiatan 1
                      hari, samakan tanggal mulai dan tanggal akhir.
                    </p>
                  </div>

                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="lokasi-kegiatan"
                        className="block text-sm font-medium text-slate-700 dark:text-slate-200"
                      >
                        Lokasi
                      </label>
                      <textarea
                        id="lokasi-kegiatan"
                        value={newActivity.lokasi || ''}
                        onChange={e =>
                          setNewActivity(prev => ({ ...prev, lokasi: e.target.value }))
                        }
                        rows={3}
                        placeholder="Contoh:\nRuang Rapat Lt. 3, Gedung A\nJl. Contoh No. 12"
                        className="app-input block w-full resize-y rounded-md p-2.5 sm:text-sm"
                      />
                    </div>

                    {isDocumentFlowActivityCreate && !isEditing ? (
                      <div className="rounded-xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-sm text-blue-900 dark:border-blue-900/40 dark:bg-blue-500/10 dark:text-blue-100">
                        <p className="font-medium">Diselenggarakan oleh unit sendiri</p>
                        <p className="mt-1 text-xs text-blue-700 dark:text-blue-200">
                          Penyelenggara otomatis diisi sebagai{' '}
                          <span className="font-semibold">
                            {(formUnitName || '').trim() || 'unit pengguna'}
                          </span>
                          .
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="space-y-1.5">
                          <div className="space-y-2">
                            <label className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                              Jenis Kegiatan
                            </label>
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <label
                                className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-3 transition ${
                                  activityOrganizerType === 'unit-sendiri'
                                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/10'
                                    : 'border-slate-300 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name="activity-organizer-type"
                                  value="unit-sendiri"
                                  checked={activityOrganizerType === 'unit-sendiri'}
                                  onChange={() => {
                                    setActivityOrganizerType('unit-sendiri');
                                    if ((formUnitName || '').trim()) {
                                      setNewActivity(prev => ({
                                        ...prev,
                                        penyelenggara: formUnitName.trim(),
                                      }));
                                    }
                                  }}
                                  className="mt-0.5 h-4 w-4 border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600"
                                />
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    Diselenggarakan unit ini
                                  </div>
                                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                    Gunakan nama unit Anda sebagai penyelenggara kegiatan.
                                  </p>
                                </div>
                              </label>

                              <label
                                className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3.5 py-3 transition ${
                                  activityOrganizerType === 'undangan-eksternal'
                                    ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/10'
                                    : 'border-slate-300 bg-white hover:border-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600'
                                }`}
                              >
                                <input
                                  type="radio"
                                  name="activity-organizer-type"
                                  value="undangan-eksternal"
                                  checked={activityOrganizerType === 'undangan-eksternal'}
                                  onChange={() => {
                                    setActivityOrganizerType('undangan-eksternal');
                                    if ((formUnitName || '').trim()) {
                                      setNewActivity(prev => {
                                        const normalizedPenyelenggara = (
                                          prev.penyelenggara || ''
                                        ).trim();
                                        if (
                                          normalizedPenyelenggara &&
                                          normalizedPenyelenggara.toLowerCase() ===
                                            formUnitName.trim().toLowerCase()
                                        ) {
                                          return { ...prev, penyelenggara: '' };
                                        }
                                        return prev;
                                      });
                                    }
                                  }}
                                  className="mt-0.5 h-4 w-4 border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600"
                                />
                                <div className="min-w-0">
                                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                                    Undangan pihak lain
                                  </div>
                                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                    Isi penyelenggara eksternal sesuai sumber undangan kegiatan.
                                  </p>
                                </div>
                              </label>
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor="penyelenggara-kegiatan"
                              className="block text-sm font-medium text-slate-700 dark:text-slate-200"
                            >
                              Penyelenggara
                            </label>
                            {activityOrganizerType === 'unit-sendiri' &&
                            (formUnitName || '').trim() ? (
                              <span className="text-xs text-blue-600">
                                Otomatis diisi dari unit pengguna
                              </span>
                            ) : null}
                          </div>
                          <input
                            id="penyelenggara-kegiatan"
                            type="text"
                            value={newActivity.penyelenggara || ''}
                            onChange={e =>
                              setNewActivity(prev => ({ ...prev, penyelenggara: e.target.value }))
                            }
                            placeholder={
                              activityOrganizerType === 'unit-sendiri'
                                ? 'Nama unit akan diisi otomatis'
                                : 'Contoh: Biro MKKSDM'
                            }
                            disabled={activityOrganizerType === 'unit-sendiri'}
                            className="app-input block w-full rounded-md p-2.5 disabled:bg-slate-100 disabled:text-slate-400 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 sm:text-sm"
                          />
                        </div>
                      </div>
                    )}



                    <div className="space-y-1.5">
                      <label
                        htmlFor="pic-dispo-kepada"
                        className="block text-sm font-medium text-slate-700 dark:text-slate-200"
                      >
                        PIC/ Dispo Kepada
                      </label>
                      <input
                        id="pic-dispo-kepada"
                        type="text"
                        value={newActivity.penanggung_jawab || ''}
                        onChange={e =>
                          setNewActivity({ ...newActivity, penanggung_jawab: e.target.value })
                        }
                        className="app-input block w-full rounded-md p-2.5 sm:text-sm"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="keterangan-kegiatan"
                        className="block text-sm font-medium text-slate-700 dark:text-slate-200"
                      >
                        Keterangan
                      </label>
                      <textarea
                        id="keterangan-kegiatan"
                        rows={2}
                        value={newActivity.keterangan || ''}
                        onChange={e =>
                          setNewActivity(prev => ({ ...prev, keterangan: e.target.value }))
                        }
                        placeholder="Tambahkan keterangan singkat jika diperlukan"
                        className="app-input block w-full rounded-md p-2.5 sm:text-sm"
                      />
                    </div>
                  </div>
                </div>


              </div>
              <div className="app-surface-subtle flex justify-end space-x-3 rounded-b-2xl border-t border-slate-200/80 p-6 dark:border-slate-800">
                <button
                  onClick={handleCloseActivityForm}
                  className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  onClick={handleSaveActivity}
                  disabled={isSaving || !newActivity.nama}
                  className={`px-4 py-2 border border-transparent rounded-md shadow-sm text-sm font-medium text-white ${
                    isSaving || !newActivity.nama
                      ? 'bg-blue-400 cursor-not-allowed'
                      : 'bg-blue-600 hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-blue-500'
                  }`}
                >
                  {isSaving ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* Select Activities Modal for PDF Export */}
      {showSelectActivitiesModal && (
        <Suspense fallback={null}>
          <SelectActivitiesModal
            isOpen={showSelectActivitiesModal}
            activities={selectedActivitiesForExport}
            exportType={exportType}
            initialSignatoryInput={signatoryDefaultsForUnit}
            isSubmitting={isGeneratingPdf}
            onClose={() => setShowSelectActivitiesModal(false)}
            onConfirm={handleDownloadWithSelectedActivities}
          />
        </Suspense>
      )}

      {isRkbFlowModalOpen && (
        <Suspense fallback={null}>
          <RkbActivityFlowModal
            isOpen={isRkbFlowModalOpen}
            activities={rkbFlowActivities}
            initialIncludedIds={rkbInitialIncludedIds}
            initialActiveId={pendingRkbActiveActivityId}
            initialPreviewTable={rkbPreviewSnapshot}
            filterMonth={rkbSelectedMonth}
            filterYear={selectedYear}
            unitName={formUnitName}
            layananOptions={identifiedLayananOptions}
            komponenOptions={filteredKomponenOptions}
            rbOptions={filteredRbOptions}
            unitPks={unitPks}
            onClose={() => {
              setPendingRkbActiveActivityId(null);
              setIsRkbFlowModalOpen(false);
            }}
            onConfirm={handleConfirmRkbFlowModal}
            onAddActivity={() => {
              setIsRkbFlowModalOpen(false);
              setShouldReturnToRkb(true);
              handleOpenNewActivityForm('rkb');
            }}
            onDeleteActivity={(activityId, activityName) => {
              handleRemoveActivity(activityId, activityName);
            }}
          />
        </Suspense>
      )}

      {isLkbbSelectionModalOpen && (
        <Suspense fallback={null}>
          <LkbbActivityFlowModal
            isOpen={isLkbbSelectionModalOpen}
            activities={lkbbFlowActivities}
            mandatoryActivityIds={lkbbMandatoryActivityIds}
            initialIncludedIds={lkbbInitialIncludedIds}
            initialActiveId={pendingLkbbActiveActivityId}
            initialPreviewTable={lkbbPreviewSnapshot}
            filterMonth={lkbbSelectedMonth}
            filterYear={selectedYear}
            unitName={formUnitName}
            layananOptions={identifiedLayananOptions}
            komponenOptions={filteredKomponenOptions}
            rbOptions={filteredRbOptions}
            unitPks={unitPks}
            onClose={() => {
              setPendingLkbbActiveActivityId(null);
              setIsLkbbSelectionModalOpen(false);
            }}
            onConfirm={handleConfirmLkbbSelectionModal}
            onAddActivity={() => {
              setIsLkbbSelectionModalOpen(false);
              setShouldReturnToLkbb(true);
              handleOpenNewActivityForm('lkbb');
            }}
            onDeleteActivity={(activityId, activityName) => {
              handleRemoveActivity(activityId, activityName);
            }}
          />
        </Suspense>
      )}

      {/* Confirm Dialog for Delete */}
      <Suspense fallback={null}>
        <ConfirmDialog
          isOpen={confirmDialog.isOpen}
          title={confirmDialog.title}
          message={confirmDialog.message}
          type={confirmDialog.type}
          onConfirm={handleConfirm}
          onCancel={closeConfirmDialog}
          showCancel={confirmDialog.showCancel}
          confirmText={confirmDialog.confirmText}
        />
        <ConfirmDialog
          isOpen={!!formError}
          title="Terjadi Kesalahan"
          message={formError}
          onConfirm={() => setFormError('')}
          onCancel={() => setFormError('')}
          type="danger"
          confirmText="Tutup"
          showCancel={false}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ActivityAutofillSelectionModal
          isOpen={showAutofillFileSelection}
          fileNames={autofillCandidates.map(file => file.name)}
          selectedCount={selectedAutofillFiles.size}
          selectedFileNames={selectedAutofillFiles}
          onClose={() => setShowAutofillFileSelection(false)}
          onToggleFile={toggleAutofillFileSelection}
          onConfirm={handleConfirmAutofillSelection}
        />
      </Suspense>

      <Suspense fallback={null}>
        <ActivityAiAutofillStatusModal
          isOpen={aiAutofillModal.isOpen}
          status={aiAutofillModal.status}
          title={aiAutofillModal.title}
          message={aiAutofillModal.message}
          stages={aiAutofillStageItems}
          totalDuration={getElapsedText(
            aiAutofillTiming.processStartMs,
            aiAutofillTiming.processEndMs
          )}
          onClose={resetAiAutofillDisplay}
        />
      </Suspense>

      <input
        type="file"
        ref={pdfImportInputRef}
        onChange={handlePdfImportFileChange}
        accept="application/pdf"
        className="hidden"
      />
    </div>
  );
});

ActivitiesSection.displayName = 'ActivitiesSection';

export default ActivitiesSection;
