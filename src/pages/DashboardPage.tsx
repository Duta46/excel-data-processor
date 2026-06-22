import React, { Suspense, useState, useCallback, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ProcessingResult, Activity, ActivityAttachment, BudgetAllocation } from '@/types';
import * as apiService from '@/services/apiService';
import { useAuth } from '@/contexts/AuthContext';
import { useYear } from '@/contexts/YearContext';
import { useDashboard } from '@/contexts/DashboardContext';
import * as attachmentService from '@/services/activityAttachmentService';
import FloatingAIButton from '@/components/FloatingAIButton';
import { useHierarchyTable } from '@/hooks/useHierarchyTable';
import { useProcessedMetrics } from '@/hooks/useProcessedMetrics';
import { useFileUpload } from '@/hooks/useFileUpload';
import { useAiChat } from '@/hooks/useAiChat';
import DashboardHeader from '@/components/dashboard/DashboardHeader';
import { useHistoricalData } from '@/hooks/useHistoricalData';
import { useConfirmDialog } from '@/hooks/useConfirmDialog';
import type { AiMessage } from '@/components/AiAssistantPanel';
import InitializingSpinner from '@/components/InitializingSpinner';
import Spinner from '@/components/Spinner';

// Import constants
import {
  PAGE_SIZE_OPTIONS,
  AI_QUICK_PROMPTS,
  HEADER_TABS,
  type HeaderTabKey,
  type AiAutofillStep,
  type AiAutofillStepStatus,
} from '@/constants/app';

// Import utilities
import {
  formatCurrency,
  formatNumber,
  parseFormattedNumber,
  generateMessageId,
  formatActivityDate,
  toLocalDateString,
  getMonthNameIndonesian,
  getYearJakarta,
  getMonthJakarta,
} from '@/utils/formatUtils';

const ActivitiesSection = React.lazy(() => import('@/components/dashboard/ActivitiesSection'));
const AiAssistantPanel = React.lazy(() => import('@/components/AiAssistantPanel'));
const FileUploadSection = React.lazy(() => import('@/components/sections/FileUploadSection'));
const BudgetSection = React.lazy(() => import('@/components/dashboard/BudgetSection'));
const ConfirmDialog = React.lazy(() => import('@/components/ConfirmDialog'));
const HistoryDropdown = React.lazy(() => import('@/components/HistoryDropdown'));
const UploadMetadataModal = React.lazy(() => import('@/components/modals/UploadMetadataModal'));
const UploadConfirmationModal = React.lazy(
  () => import('@/components/modals/UploadConfirmationModal')
);
const SearchableSelect = React.lazy(() => import('@/components/SearchableSelect'));
const InformasiSection = React.lazy(() => import('@/components/dashboard/InformasiSection'));

const DashboardPage: React.FC = () => {
  // Auth and navigation hooks (must be called before any conditional returns)
  const { user, logout, isAdmin } = useAuth();
  const { selectedYear } = useYear();
  const navigate = useNavigate();

  // State for activity management
  // State from DashboardContext
  const {
    activities,
    setActivities,
    selectedActivity,
    setSelectedActivity,
    result,
    setResult,
    budgetView,
    setBudgetView,
    error,
    setError,
    isProcessing,
    setIsProcessing,
    isInitializing,
    setIsInitializing,
    maxDepth,
    setMaxDepth,
    searchTerm,
    setSearchTerm,
  } = useDashboard();

  const [latestReportMeta, setLatestReportMeta] = useState<{
    reportType: string | null;
    reportDate: string | null;
    processedAt: string | null;
    isAdminUpload: boolean;
  }>({
    reportType: null,
    reportDate: null,
    processedAt: null,
    isAdminUpload: false,
  });

  // State for file processing & hierarchy
  const [file, setFile] = useState<File | null>(null);
  const [isTableExpanded, setIsTableExpanded] = useState(true);
  const [showAccountSummary, setShowAccountSummary] = useState(true);
  const [showActivities, setShowActivities] = useState(true);
  const [showCalendar, setShowCalendar] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [history, setHistory] = useState<any[]>([]);
  const [lastUpdated, setLastUpdated] = useState('');
  const [currentResultId, setCurrentResultId] = useState<string | null>(null);
  const [isDataInstansiMenuOpen, setIsDataInstansiMenuOpen] = useState(false);
  const [isToolbarExpanded, setIsToolbarExpanded] = useState(false);

  // Filter States (for filtering activities within the selected global year)
  const [activityFilterYear, setActivityFilterYear] = useState<number | 'all'>('all');
  const [selectedMonth, setSelectedMonth] = useState<number | 'all' | 'no-date'>('all');
  const [selectedStatus, setSelectedStatus] = useState<Set<string>>(new Set(['all']));
  const [showAllActivities, setShowAllActivities] = useState(false);
  const [activitiesPerPage, setActivitiesPerPage] = useState<number | 'all'>(10);
  const [isSaving, setIsSaving] = useState(false);

  // Background loading states for progressive loading
  const [isLoadingActivities, setIsLoadingActivities] = useState(true);
  const [isLoadingHistory, setIsLoadingHistory] = useState(true);

  // Unit Summaries for Admin
  const [unitSummaries, setUnitSummaries] = useState<apiService.UnitSummary[]>([]);
  const [isLoadingUnitSummaries, setIsLoadingUnitSummaries] = useState(false);
  const [unitOptions, setUnitOptions] = useState<
    { id: number; name: string; allowedPatterns: string[]; displayName?: string; depth?: number }[]
  >([]);
  const [selectedAccountFilterUnit, setSelectedAccountFilterUnit] = useState<number | null>(null);

  // Warning State for missing mappings
  const [showMappingWarning, setShowMappingWarning] = useState(false);

  const currentYear = useMemo(() => new Date().getFullYear(), []);
  const currentMonthIndex = useMemo(() => new Date().getMonth(), []);

  const [activeHeaderTab, setActiveHeaderTab] = useState<HeaderTabKey>(() => {
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('sapa_activeHeaderTab');
      if (saved === 'overview' || saved === 'activities' || saved === 'informasi') {
        return saved;
      }
    }
    return 'overview';
  });
  const [showAiChat, setShowAiChat] = useState(false);

  // Pre-compute allowed patterns for the selected unit - only calculated when filter changes
  const allowedPatterns = useMemo(() => {
    if (!selectedAccountFilterUnit || unitOptions.length === 0) return null;
    const selectedUnit = unitOptions.find(u => u.id === selectedAccountFilterUnit);
    if (!selectedUnit || selectedUnit.allowedPatterns.length === 0) return null;
    return selectedUnit.allowedPatterns;
  }, [selectedAccountFilterUnit, unitOptions]);

  // Pre-filtered result - calculated once, used by all components
  const filteredResult = useMemo<ProcessingResult | null>(() => {
    if (!result) return null;
    if (!allowedPatterns) return result; // No filter active, return original

    // Filter the finalData based on allowed patterns
    const filteredData = result.finalData.filter(row => {
      const code = String(row[0] || '');
      return allowedPatterns.some(pattern => code.startsWith(pattern));
    });

    return {
      ...result,
      finalData: filteredData,
    };
  }, [result, allowedPatterns]);

  const { activeData, activeTotals, additionalTotals, progressPercentage, level7Totals } =
    useProcessedMetrics({
      result: filteredResult, // Use pre-filtered result
      activities,
      budgetView,
      // No need for unitFilter/unitOptions here anymore - already filtered
    });

  // Historical data for analytics
  const {
    monthlyReports,
    currentReport,
    allReports,
    isLoading: isHistoricalLoading,
    error: historicalError,
    setCurrentReport,
    refreshData,
  } = useHistoricalData(
    user?.id,
    latestReportMeta.reportType,
    latestReportMeta.isAdminUpload,
    latestReportMeta.reportDate
  );

  // Filter all reports for trend analysis on the frontend if a unit filter is active (primarily for Admin unit filtering)
  const filteredAllReports = useMemo(() => {
    if (!allowedPatterns || allReports.length === 0) return allReports;

    return allReports.map(report => {
      if (!report.result?.finalData) return report;

      const filteredData = report.result.finalData.filter(row => {
        const code = String(row[0] || '');
        return allowedPatterns.some(pattern => code.startsWith(pattern));
      });

      // Recalculate totals based on filtered data (same column mapping as useProcessedMetrics)
      const newTotals = [0, 0, 0, 0, 0];
      const columnsToSum = [2, 3, 4, 5, 6];
      columnsToSum.forEach((colIndex, idx) => {
        newTotals[idx] = filteredData.reduce((sum, row) => sum + (Number(row[colIndex]) || 0), 0);
      });

      return {
        ...report,
        totals: newTotals,
        result: {
          ...report.result,
          finalData: filteredData,
          totals: newTotals,
        },
      };
    });
  }, [allReports, allowedPatterns]);

  // Filter current report on the frontend if a unit filter is active (primarily for Admin unit filtering)
  const filteredCurrentReport = useMemo(() => {
    if (!allowedPatterns || !currentReport || !currentReport.result?.finalData) return currentReport;

    const filteredData = currentReport.result.finalData.filter(row => {
      const code = String(row[0] || '');
      return allowedPatterns.some(pattern => code.startsWith(pattern));
    });

    const newTotals = [0, 0, 0, 0, 0];
    const columnsToSum = [2, 3, 4, 5, 6];
    columnsToSum.forEach((colIndex, idx) => {
      newTotals[idx] = filteredData.reduce((sum, row) => sum + (Number(row[colIndex]) || 0), 0);
    });

    return {
      ...currentReport,
      totals: newTotals,
      result: {
        ...currentReport.result,
        finalData: filteredData,
        totals: newTotals,
      },
    };
  }, [currentReport, allowedPatterns]);

  // Confirmation dialog for delete history
  const { confirmDialog, showDeleteConfirmation, closeConfirmDialog, handleConfirm } =
    useConfirmDialog();

  // Fetch unit summaries for admin
  const loadUnitSummaries = useCallback(async () => {
    if (!isAdmin || !user?.id) return;

    setIsLoadingUnitSummaries(true);
    try {
      // Convert ISO timestamp to local date format (YYYY-MM-DD)
      // This fixes timezone issues where UTC date differs from local date
      const localDateStr = latestReportMeta.reportDate
        ? toLocalDateString(latestReportMeta.reportDate)
        : undefined;

      const summaries = await apiService.getUnitSummaries(
        user.id,
        localDateStr,
        latestReportMeta.reportType || undefined
      );
      setUnitSummaries(summaries);
    } catch (error) {
      console.error('Error loading unit summaries:', error);
    } finally {
      setIsLoadingUnitSummaries(false);
    }
  }, [isAdmin, user?.id, latestReportMeta.reportDate, latestReportMeta.reportType]);

  useEffect(() => {
    loadUnitSummaries();
  }, [loadUnitSummaries]);

  // Check mapping status for user
  useEffect(() => {
    async function verifyMapping() {
      if (!user?.id || isAdmin) {
        setShowMappingWarning(false);
        return;
      }

      const { hasMapping } = await apiService.checkMappingStatus(user.id, selectedYear);
      // Show warning if no mapping found for the selected year
      setShowMappingWarning(!hasMapping);
    }

    verifyMapping();
  }, [user?.id, isAdmin, selectedYear]);

  // Fetch units for account filter dropdown (Admin only)
  useEffect(() => {
    if (!isAdmin) return;

    const fetchUnits = async () => {
      try {
        const units = await apiService.getUnits(selectedYear);

        type UnitNode = Omit<apiService.Unit, 'children'> & {
          id: number;
          children: UnitNode[];
          aggregatedPatterns?: string[];
        };

        const normalizePatterns = (patterns?: string) =>
          patterns
            ?.split(',')
            .map(p => p.trim())
            .filter(Boolean) ?? [];

        // Build a map of unit id to node for easy lookup
        const unitMap = new Map<number, UnitNode>();
        units.forEach(u => {
          if (u.id == null) return;
          unitMap.set(u.id, { ...u, id: u.id, children: [] });
        });

        // Attach children to their parents
        unitMap.forEach(unit => {
          if (unit.parent_id != null && unit.parent_id !== unit.id && unitMap.has(unit.parent_id)) {
            unitMap.get(unit.parent_id)!.children.push(unit);
          }
        });

        // Identify root units (no parent or missing parent record)
        const roots = Array.from(unitMap.values()).filter(
          unit =>
            unit.parent_id == null || unit.parent_id === unit.id || !unitMap.has(unit.parent_id)
        ) as UnitNode[];

        const sortTree = (nodes: UnitNode[]) => {
          nodes.sort((a, b) => a.name.localeCompare(b.name, 'id'));
          nodes.forEach(child => sortTree(child.children));
        };

        const aggregatePatterns = (unit: UnitNode): string[] => {
          const patterns = [
            ...normalizePatterns(unit.allowed_patterns),
            ...unit.children.flatMap(child => aggregatePatterns(child)),
          ];
          const uniquePatterns = [...new Set(patterns)];
          unit.aggregatedPatterns = uniquePatterns;
          return uniquePatterns;
        };

        sortTree(roots);
        roots.forEach(aggregatePatterns);

        const flattenTree = (
          nodes: UnitNode[],
          depth = 0
        ): {
          id: number;
          name: string;
          allowedPatterns: string[];
          displayName: string;
          depth: number;
        }[] => {
          return nodes.flatMap(node => [
            {
              id: node.id,
              name: node.name,
              allowedPatterns: node.aggregatedPatterns ?? [],
              displayName: depth > 0 ? `${'--'.repeat(depth)} ${node.name}` : node.name,
              depth,
            },
            ...flattenTree(node.children, depth + 1),
          ]);
        };

        setUnitOptions(flattenTree(roots));
      } catch (error) {
        console.error('Error fetching units:', error);
      }
    };

    fetchUnits();
  }, [isAdmin, selectedYear]);

  const { hierarchicalData, displayedData, setDisplayedData, toggleNode, resetExpansion } =
    useHierarchyTable({
      data: activeData,
      maxDepth,
      accountNameMap: result?.accountNameMap,
    });

  // State for file processing
  const applyProcessedResult = useCallback(
    (data: {
      id: string;
      result: ProcessingResult;
      lastUpdated: string;
      reportType: string | null;
      reportDate: string | null;
      createdAt?: string;
      isAdminUpload?: boolean;
    }) => {
      setResult(data.result);
      setLastUpdated(data.lastUpdated);
      setLatestReportMeta({
        reportType: data.reportType,
        reportDate: data.reportDate,
        processedAt: data.createdAt || null,
        isAdminUpload: data.isAdminUpload || false,
      });
      if (typeof window !== 'undefined') {
        localStorage.setItem('lastSelectedHistoryId', data.id);
      }
    },
    []
  );

  const reportYear = useMemo(() => {
    return latestReportMeta.reportDate
      ? getYearJakarta(latestReportMeta.reportDate)
      : new Date().getFullYear();
  }, [latestReportMeta.reportDate]);

  const reportMonthName = useMemo(() => {
    if (!latestReportMeta.reportDate) return null;
    return getMonthNameIndonesian(latestReportMeta.reportDate);
  }, [latestReportMeta.reportDate]);

  // Get month index (0-11) from report date for calendar initial month
  const reportMonthIndex = useMemo(() => {
    if (!latestReportMeta.reportDate) return undefined;
    return getMonthJakarta(latestReportMeta.reportDate);
  }, [latestReportMeta.reportDate]);

  const previousReportMonthName = useMemo(() => {
    if (!latestReportMeta.reportDate) return null;
    const monthIndex = getMonthJakarta(latestReportMeta.reportDate);
    if (monthIndex === 0) return null; // January has no previous month in same year
    const year = getYearJakarta(latestReportMeta.reportDate);
    const prevMonthDate = new Date(Date.UTC(year, monthIndex - 1, 15));
    return getMonthNameIndonesian(prevMonthDate);
  }, [latestReportMeta.reportDate]);

  const isReportJanuary = useMemo(
    () => reportMonthName?.toLowerCase() === 'januari',
    [reportMonthName]
  );

  const periodeLaluLabel = useMemo(() => {
    if (!reportMonthName || isReportJanuary || !previousReportMonthName) return 'Periode Lalu';
    return `Realisasi Januari s.d. ${previousReportMonthName}`;
  }, [reportMonthName, isReportJanuary, previousReportMonthName]);

  const periodeIniLabel = useMemo(() => {
    if (!reportMonthName) return 'Periode Ini';
    return `Realisasi Bulan ${reportMonthName}`;
  }, [reportMonthName]);

  const sdPeriodeLabel = useMemo(() => {
    if (!reportMonthName) return 's.d. Periode';
    if (isReportJanuary) return 'Realisasi Januari';
    return `Realisasi Januari s.d. ${reportMonthName}`;
  }, [reportMonthName, isReportJanuary]);

  const aiScopedActivities = useMemo(() => {
    // For admin without an active unit filter, scope AI context to the admin's own unit.
    if (!isAdmin || selectedAccountFilterUnit || !user?.unit_id) {
      return activities;
    }
    return activities.filter(activity => activity.unitId === user.unit_id);
  }, [activities, isAdmin, selectedAccountFilterUnit, user?.unit_id]);

  const aiUnitName = useMemo(() => {
    if (isAdmin && selectedAccountFilterUnit) {
      const selectedUnit = unitOptions.find(unit => unit.id === selectedAccountFilterUnit);
      return selectedUnit?.name || user?.unit_name || 'Unit Kerja';
    }
    return user?.unit_name || 'Unit Kerja';
  }, [isAdmin, selectedAccountFilterUnit, unitOptions, user?.unit_name]);

  const {
    aiMessages,
    setAiMessages,
    aiInput,
    setAiInput,
    isAiProcessing,
    aiError,
    handleAiSubmit,
    handleQuickPrompt,
    clearChat,
    activeProviders,
    selectedProviderId,
    setSelectedProviderId,
  } = useAiChat({
    activities: aiScopedActivities,
    activeTotals,
    result,
    activeData,
    periodeLaluLabel,
    periodeIniLabel,
    sdPeriodeLabel,
    unitName: aiUnitName,
    userId: user?.id,
  });

  // Refs
  const headerRef = useRef<HTMLElement>(null);
  const historyRef = useRef<HTMLDivElement>(null);
  const dataInstansiMenuRef = useRef<HTMLDivElement>(null);

  const currentDisplayedHistoryItem = useMemo(() => {
    if (currentResultId) {
      const itemById = history.find(item => item.id === currentResultId);
      if (itemById) return itemById;
    }

    if (!latestReportMeta.reportDate) return null;

    return (
      history.find(
        item =>
          item.isAdminUpload === latestReportMeta.isAdminUpload &&
          item.reportDate === latestReportMeta.reportDate &&
          (item.reportType || '').toLowerCase() ===
            (latestReportMeta.reportType || '').toLowerCase()
      ) || null
    );
  }, [
    currentResultId,
    history,
    latestReportMeta.isAdminUpload,
    latestReportMeta.reportDate,
    latestReportMeta.reportType,
  ]);

  useEffect(() => {
    if (!isDataInstansiMenuOpen) return;

    const handleOutsideClick = (event: MouseEvent) => {
      if (!dataInstansiMenuRef.current?.contains(event.target as Node)) {
        setIsDataInstansiMenuOpen(false);
      }
    };

    const handleEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsDataInstansiMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEsc);

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [isDataInstansiMenuOpen]);

  useEffect(() => {
    setIsDataInstansiMenuOpen(false);
  }, [latestReportMeta.isAdminUpload, latestReportMeta.reportDate, latestReportMeta.reportType]);

  const handleHeaderTabClick = (tabId: HeaderTabKey) => {
    setActiveHeaderTab(tabId);
    if (typeof window !== 'undefined') {
      localStorage.setItem('sapa_activeHeaderTab', tabId);
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  };

  // Load history from API
  const loadHistory = useCallback(async () => {
    if (!user?.id) {
      setHistory([]);
      return;
    }

    try {
      const historyData = await apiService.getAllProcessedResults(user.id);
      setHistory(
        historyData.map(item => ({
          id: item.id,
          fileName: item.fileName,
          formattedDate: item.formattedDate,
          createdAt: item.createdAt,
          reportType: item.reportType ?? null,
          reportDate: item.reportDate ?? null,
          isAdminUpload: item.isAdminUpload,
        }))
      );
    } catch (err) {
      console.error('Error loading history:', err);
      setError('Gagal memuat riwayat pemrosesan.');
    }
  }, [user?.id]);

  // Delete a history item
  const deleteHistoryItem = useCallback(
    async (id: string) => {
      // Find the history item to get its details
      const historyItem = history.find(item => item.id === id);
      const fileName = historyItem?.fileName || 'riwayat ini';
      const reportDate = historyItem?.reportDate
        ? new Date(historyItem.reportDate).toLocaleDateString('id-ID', {
            day: 'numeric',
            month: 'long',
            year: 'numeric',
          })
        : '';

      showDeleteConfirmation({
        itemName: fileName,
        itemType: 'riwayat',
        additionalInfo: reportDate ? `dari ${reportDate}` : undefined,
        onConfirm: async () => {
          if (!user?.id) {
            setError('Sesi pengguna tidak valid. Silakan login ulang.');
            return;
          }

          try {
            // First, try to fetch record to ensure it exists
            const response = await apiService.getProcessedResultById(id, user.id);
            const existing = response;

            if (!existing) {
              throw new Error('Data tidak ditemukan');
            }

            // If we get here, record exists - proceed with deletion
            await apiService.deleteProcessedResult(id, user.id);

            // Update local state directly for immediate UI update
            setHistory(prev => prev.filter(item => item.id !== id));

            const storedId =
              typeof window !== 'undefined' ? localStorage.getItem('lastSelectedHistoryId') : null;

            if (storedId === id) {
              if (typeof window !== 'undefined') {
                localStorage.removeItem('lastSelectedHistoryId');
              }
              const latestData = await apiService.getLatestProcessedResultByReportDate(
                user.id,
                selectedYear
              );
              if (latestData) {
                applyProcessedResult(latestData);
              } else {
                setResult(null);
                setLatestReportMeta({
                  reportType: null,
                  reportDate: null,
                  processedAt: null,
                  isAdminUpload: false,
                });
                setLastUpdated('');
              }
              clearChat();
              setFile(null);
            }

            // Also refresh from server to ensure consistency
            loadHistory().catch(err => {
              console.error('Error refreshing history after delete:', err);
            });
          } catch (err) {
            console.error('Error in deleteHistoryItem:', err);
            setError('Gagal menghapus riwayat');
          }
        },
      });
    },
    [
      showDeleteConfirmation,
      history,
      user?.id,
      applyProcessedResult,
      loadHistory,
      clearChat,
      selectedYear,
    ]
  );

  // Load a specific historical result
  const loadHistoricalResult = useCallback(
    async (id: string) => {
      if (!user?.id) {
        setError('Sesi pengguna tidak valid. Silakan login ulang.');
        return;
      }

      try {
        const data = await apiService.getProcessedResultById(id, user.id, selectedYear);
        if (!data) {
          throw new Error('Data tidak ditemukan');
        }

        applyProcessedResult(data);
        setFile(null);
        setShowHistory(false);
        clearChat();
        setCurrentResultId(id);
        if (typeof window !== 'undefined') {
          localStorage.setItem('lastSelectedHistoryId', id);
        }
      } catch (err) {
        console.error('Error loading historical result:', err);
        setLatestReportMeta({
          reportType: null,
          reportDate: null,
          processedAt: null,
          isAdminUpload: false,
        });
        setError('Gagal memuat data riwayat yang dipilih.');
        if (typeof window !== 'undefined') {
          localStorage.removeItem('lastSelectedHistoryId');
        }
      }
    },
    [applyProcessedResult, clearChat, user?.id, selectedYear]
  );

  const {
    pendingUploadFile,
    uploadReportType,
    setUploadReportType,
    uploadReportDate,
    setUploadReportDate,
    uploadMetadataError,
    showUploadMetadataModal,
    handleFileSelection,
    handleCancelUpload,
    handleConfirmUpload,
    detectedMetadata,
    isDetecting,
    // Styled confirmation dialog
    uploadConfirmation,
    handleUploadConfirmationConfirm,
    handleUploadConfirmationCancel,
  } = useFileUpload({
    userId: user?.id,
    applyProcessedResult,
    loadHistory,
    refreshData,
    setIsProcessing,
    setError,
    setResult,
    setFile,
  });

  // Close history dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (historyRef.current && !historyRef.current.contains(event.target as Node)) {
        setShowHistory(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, []);

  // Initial data loading from API - Ultra Progressive Loading
  // Reload when selectedYear changes
  useEffect(() => {
    async function loadInitialData() {
      if (!user?.id) return; // Don't load if user is not logged in
      setIsInitializing(true);
      setIsLoadingActivities(true);

      try {
        // === PHASE 1: ULTRA MINIMAL - Only budget summary data ===

        const processedResultData = await apiService.getLatestProcessedResultByReportDate(
          user.id,
          selectedYear
        );

        // Apply immediately - show dashboard with latest data
        if (processedResultData) {
          applyProcessedResult(processedResultData);
        } else {
          setResult(null);
          setLatestReportMeta({
            reportType: null,
            reportDate: null,
            processedAt: null,
            isAdminUpload: false,
          });
          setLastUpdated('');
        }

        // === END PHASE 1: Dashboard visible NOW! ===
        setIsInitializing(false);

        // === PHASE 2: Everything else in background ===

        // Start all background tasks in parallel
        const backgroundPromises = [
          // Settings
          (async () => {
            const maxDepthSetting = await apiService.getSetting('hierarchyMaxDepth', user.id);
            if (maxDepthSetting) {
              setMaxDepth(parseInt(maxDepthSetting, 10));
            }
          })(),

          // Check stored history selection and swap if different
          (async () => {
            const storedHistoryId =
              typeof window !== 'undefined' ? localStorage.getItem('lastSelectedHistoryId') : null;

            if (storedHistoryId && storedHistoryId !== processedResultData?.id) {
              const storedData = await apiService.getProcessedResultById(
                storedHistoryId,
                user.id,
                selectedYear
              );
              if (storedData) {
                applyProcessedResult(storedData);
              } else if (typeof window !== 'undefined') {
                localStorage.removeItem('lastSelectedHistoryId');
              }
            }
          })(),

          // Activities and attachments - filtered by year
          (async () => {
            const [activitiesData, attachmentsMap] = await Promise.all([
              apiService.getActivities(user.id, undefined, selectedYear),
              attachmentService.fetchActivityAttachments().catch(err => {
                console.error('Error loading attachments:', err);
                return {} as Record<string, ActivityAttachment[]>;
              }),
            ]);

            const attachmentsLookup: Record<string, ActivityAttachment[]> = attachmentsMap ?? {};
            const mergedActivities = activitiesData.map(activity => ({
              ...activity,
              attachments: attachmentsLookup[activity.id] ?? [],
            }));
            setActivities(mergedActivities);
            setIsLoadingActivities(false);
          })(),

          // History (will also populate cache for monthly reports)
          (async () => {
            await loadHistory();
            setIsLoadingHistory(false);
          })(),
        ];

        // Wait for all background tasks
        await Promise.all(backgroundPromises);
      } catch (err) {
        console.error('Error loading initial data:', err);
        setError('Gagal memuat data dari server. Silakan segarkan halaman.');
        setIsInitializing(false);
      }
    }
    loadInitialData();
  }, [applyProcessedResult, user?.id, loadHistory, selectedYear]);

  useEffect(() => {
    if (!user?.id) {
      setHistory([]);
      setActivities([]);
      setResult(null);
      setLatestReportMeta({
        reportType: null,
        reportDate: null,
        processedAt: null,
        isAdminUpload: false,
      });
      setLastUpdated('');
    }
  }, [user?.id]);

  // Reload activities when unit filter changes (Admin only)
  useEffect(() => {
    if (!isAdmin || !user?.id) return;

    const loadActivitiesWithFilter = async () => {
      try {
        const activitiesData = await apiService.getActivities(
          user.id,
          selectedAccountFilterUnit,
          selectedYear
        );
        const attachmentsMap = await attachmentService.fetchActivityAttachments().catch(err => {
          console.error('Error loading attachments:', err);
          return {} as Record<string, ActivityAttachment[]>;
        });

        const attachmentsLookup: Record<string, ActivityAttachment[]> = attachmentsMap ?? {};
        const mergedActivities = activitiesData.map(activity => ({
          ...activity,
          attachments: attachmentsLookup[activity.id] ?? [],
        }));
        setActivities(mergedActivities);
      } catch (err) {
        console.error('Error loading filtered activities:', err);
      }
    };

    loadActivitiesWithFilter();
  }, [isAdmin, user?.id, selectedAccountFilterUnit, selectedYear, setActivities]);

  // Effect for form reset is now handled by useActivityForm's openNewActivityForm/resetForm
  // But we might need to sync if showActivityForm is toggled externally?
  // The hook handles reset on open/close mostly.
  // We can remove the useEffect that resets form on showActivityForm change if the hook handles it.
  // The hook has resetForm which clears state.
  // App.tsx had:
  /*
  useEffect(() => {
    if (showActivityForm && !isEditing) {
       // reset logic
    }
  }, [showActivityForm, isEditing]);
  */
  // We will rely on openNewActivityForm calling resetForm.
  // If showActivityForm is set to true manually (e.g. by button), we should ensure resetForm is called.
  // The button in App.tsx calls setShowActivityForm(true). We should change it to call openNewActivityForm().

  const handleYearFilterChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const value = event.target.value;
    setActivityFilterYear(value === 'all' ? 'all' : Number(value));
  };

  const handleMonthFilterChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const value = event.target.value;
    if (value === 'all' || value === 'no-date') {
      setSelectedMonth(value);
    } else {
      const monthNumber = Number(value);
      if (!Number.isNaN(monthNumber)) {
        setSelectedMonth(monthNumber);
      }
    }
    setShowAllActivities(false);
  };

  const handleStatusChange = (status: string) => {
    setSelectedStatus(prev => {
      const newSet = new Set(prev);

      if (status === 'all') {
        return new Set(['all']);
      }

      newSet.delete('all');

      if (newSet.has(status)) {
        newSet.delete(status);
      } else {
        newSet.add(status);
      }

      if (newSet.size === 0) {
        return new Set(['all']);
      }

      return newSet;
    });
  };

  const handleResetFilters = () => {
    setActivityFilterYear('all');
    setSelectedMonth('all');
    setShowAllActivities(false);
    setSelectedStatus(new Set(['all']));
  };

  const handleShowAllToggle = (event: React.ChangeEvent<HTMLInputElement>) => {
    setShowAllActivities(event.target.checked);
  };

  const handlePageSizeChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const value = event.target.value;
    if (value === 'all') {
      setActivitiesPerPage('all');
    } else {
      const parsed = Number(value);
      setActivitiesPerPage(Number.isNaN(parsed) ? 10 : parsed);
    }
  };

  const formatMonthLabel = useCallback((date: Date) => {
    return date.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
  }, []);

  const handleRemoveActivity = async (id: string, activityName: string) => {
    showDeleteConfirmation({
      itemName: activityName,
      itemType: 'kegiatan',
      onConfirm: async () => {
        setIsSaving(true);
        try {
          if (!user?.id) {
            throw new Error('Sesi pengguna tidak valid. Silakan login ulang.');
          }
          await apiService.removeActivity(id, user.id);
          await attachmentService.deleteActivityAttachment(id).catch(err => {
            console.warn('Failed to remove attachment for activity:', err);
          });
          setActivities(prev => prev.filter(activity => activity.id !== id));
          if (selectedActivity?.id === id) {
            setSelectedActivity(null);
          }
        } catch (err) {
          setError('Gagal menghapus kegiatan.');
        } finally {
          setIsSaving(false);
        }
      },
    });
  };

  const handleDepthChange = async (depth: number) => {
    if (!user?.id) return;
    setMaxDepth(depth);
    resetExpansion();
    try {
      await apiService.saveSetting('hierarchyMaxDepth', depth.toString(), user.id);
    } catch (err) {
      setError('Gagal menyimpan pengaturan level.');
    }
  };

  const handleDownload = async () => {
    if (!result) return;
    const originalFileName = file?.name.replace(/\.(xlsx|xls)$/, '') || 'laporan';
    const newFileName = `${originalFileName}_processed.xlsx`;
    try {
      const { downloadExcelFile } = await import('@/services/excelProcessor');
      downloadExcelFile(result.finalData, newFileName, {
        periodeLaluLabel,
        periodeIniLabel,
        sdPeriodeLabel,
      });
    } catch (err) {
      console.error('Error downloading processed excel:', err);
      setError('Gagal mengunduh file hasil olahan.');
    }
  };

  // --- Search Logic ---
  // Debounce search term
  const [debouncedSearchTerm, setDebouncedSearchTerm] = useState(searchTerm);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearchTerm(searchTerm);
    }, 300);

    return () => {
      clearTimeout(handler);
    };
  }, [searchTerm]);

  const searchMatches = useMemo(() => {
    if (!debouncedSearchTerm.trim()) return [];

    const orGroups = debouncedSearchTerm
      .split(/\s+OR\s+/i)
      .map(g => g.trim())
      .filter(Boolean);
    if (!orGroups.length) return [];

    const matches: any[] = [];

    // Single pass filter and map
    activeData.forEach((row, rowIndex) => {
      const kode = typeof row?.[0] === 'string' ? row[0].trim() : '';
      const segments = kode
        .split('.')
        .map(segment => segment.trim())
        .filter(Boolean);

      if (segments.length < 8) return;

      // Generate hierarchy descriptions FIRST to include in search
      const hierarchyDescriptions: string[] = [];
      if (kode && result?.accountNameMap) {
        const parts = kode.split('.');
        let currentPath = '';

        parts.forEach((part, index) => {
          // Skip the last part (the item itself)
          if (index === parts.length - 1) return;

          currentPath = currentPath ? `${currentPath}.${part}` : part;

          let name = '';
          // Level 7 (index 6) uses just the segment as key
          if (index === 6) {
            name = result.accountNameMap.get(part) || '';
          } else {
            // Levels 1-6 use full path
            name = result.accountNameMap.get(currentPath) || '';
          }

          if (name) {
            hierarchyDescriptions.push(name);
          }
        });
      }

      const kodeLower = kode.toLowerCase();
      const uraianLower = typeof row?.[1] === 'string' ? row[1].toLowerCase() : '';
      const hierarchyLower = hierarchyDescriptions.join(' ').toLowerCase();

      const isMatch = orGroups.some(group => {
        const andTerms = group
          .split(/\s+AND\s+/i)
          .map(t => t.trim().toLowerCase())
          .filter(Boolean);
        if (!andTerms.length) return false;

        // Check match against code, uraian, OR hierarchy
        return andTerms.every(
          term =>
            kodeLower.includes(term) || uraianLower.includes(term) || hierarchyLower.includes(term)
        );
      });

      if (isMatch) {
        const clonedRow: any = Array.isArray(row) ? [...row] : [];

        if (hierarchyDescriptions.length > 0) {
          const fullContext = hierarchyDescriptions.join(' > ');
          const lastTwo = hierarchyDescriptions.slice(-2);

          clonedRow.__fullSearchContext = fullContext;
          clonedRow.__searchContext = `... ${lastTwo.join(' > ')}`;
        }

        clonedRow.__hasChildren = false;
        clonedRow.__isDataGroup = false;
        clonedRow.__isLeaf = true;
        clonedRow.__isVisible = true;
        clonedRow.__level = 7;
        clonedRow.__path = kode || `search-${rowIndex}`;

        matches.push(clonedRow);
      }
    });

    return matches;
  }, [debouncedSearchTerm, activeData, result]);

  useEffect(() => {
    if (!searchTerm.trim()) {
      setDisplayedData(hierarchicalData);
      return;
    }
    if (!searchMatches.length) {
      setDisplayedData([]);
      return;
    }
    if (maxDepth < 8) setMaxDepth(8);

    setDisplayedData(searchMatches);
  }, [searchTerm, searchMatches, hierarchicalData, maxDepth]);

  const searchTotals = useMemo(() => {
    if (!searchTerm.trim() || !searchMatches.length) return null;

    const dataRows = searchMatches.filter(row => !row.__hasChildren && !row.__isDataGroup);
    const totalPagu = dataRows.reduce((sum, row) => sum + (Number(row[2]) || 0), 0);
    const totalRealisasi = dataRows.reduce((sum, row) => sum + (Number(row[6]) || 0), 0);
    const persentase = totalPagu > 0 ? (totalRealisasi / totalPagu) * 100 : 0;

    return {
      totalPagu,
      totalRealisasi,
      persentase,
      sisa: totalPagu - totalRealisasi,
    };
  }, [searchTerm, searchMatches]);

  const renderToolbar = () => {
    return (
      <div
        onClick={
          !isToolbarExpanded
            ? (e) => {
                const target = e.target as HTMLElement;
                if (
                  target.closest('button') ||
                  target.closest('a') ||
                  target.closest('input') ||
                  target.closest('select')
                ) {
                  return;
                }
                setIsToolbarExpanded(true);
              }
            : undefined
        }
        className={`app-surface relative z-20 rounded-lg px-4 border border-slate-200/60 dark:border-slate-800/60 transition-all duration-300 ${
          isToolbarExpanded
            ? 'py-3'
            : 'py-2 cursor-pointer select-none hover:bg-slate-50/60 dark:hover:bg-slate-800/20'
        }`}
      >
        <div className="flex flex-col gap-2.5">
          {/* Header Row - Always Visible */}
          <div
            onClick={
              isToolbarExpanded
                ? (e) => {
                    const target = e.target as HTMLElement;
                    if (
                      target.closest('button') ||
                      target.closest('a') ||
                      target.closest('input') ||
                      target.closest('select')
                    ) {
                      return;
                    }
                    setIsToolbarExpanded(false);
                  }
                : undefined
            }
            className={
              isToolbarExpanded
                ? 'flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between cursor-pointer select-none rounded-md hover:bg-slate-50/40 dark:hover:bg-slate-800/10 p-1 -m-1 transition-colors duration-200'
                : 'flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between'
            }
          >
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <h2 className="truncate text-lg font-semibold text-slate-950 dark:text-slate-100">
                {isAdmin ? 'Dashboard Admin' : user?.unit_name || 'Dashboard'}
              </h2>
              {isAdmin && selectedAccountFilterUnit && isToolbarExpanded && (
                <div className="flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-100 px-3 py-1 dark:border-indigo-700 dark:bg-indigo-900/50">
                  <span className="max-w-[220px] truncate text-sm font-medium text-indigo-800 dark:text-indigo-200">
                    {unitOptions.find(u => u.id === selectedAccountFilterUnit)?.name ||
                      'Unit'}
                  </span>
                  <button
                    onClick={() => setSelectedAccountFilterUnit(null)}
                    className="ml-1 rounded-full p-0.5 transition-colors hover:bg-indigo-200 dark:hover:bg-indigo-800"
                    title="Hapus filter unit"
                  >
                    <svg className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  </button>
                </div>
              )}

              {/* Status Ringkas saat collapsed */}
              {!isToolbarExpanded && latestReportMeta.reportDate && (
                <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-600 border border-slate-200/50 dark:bg-slate-900/40 dark:text-slate-300 dark:border-slate-800/50">
                  <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse"></span>
                  <span>
                    {latestReportMeta.isAdminUpload ? 'Data Instansi' : 'Data Unit'}
                    {latestReportMeta.reportType ? ` (${latestReportMeta.reportType})` : ''}
                    {' per '}
                    {new Date(latestReportMeta.reportDate).toLocaleDateString('id-ID', {
                      day: 'numeric',
                      month: 'long',
                      year: 'numeric',
                      timeZone: 'UTC',
                    })}
                  </span>
                </div>
              )}
            </div>

            {/* Aksi Kanan: Tombol Expand/Collapse dan tombol Unggah saat Expanded */}
            <div className="flex items-center gap-3 self-end sm:self-auto">
              {isToolbarExpanded && (
                <div className="relative group">
                  <button
                    onClick={() => document.getElementById('file-upload-hidden')?.click()}
                    className="inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 px-4 text-sm font-medium text-white shadow-sm transition-colors hover:bg-blue-700"
                  >
                    Unggah Realisasi SAKTI
                    <span className="text-lg leading-none">+</span>
                  </button>
                  <div className="app-modal invisible absolute right-0 z-10 mt-2 w-64 rounded-lg p-3 text-xs text-slate-600 shadow-xl group-hover:visible dark:text-slate-200">
                    Unggah file Excel hasil realisasi SAKTI level item. Pastikan format file
                    sesuai dengan template yang disediakan.
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => setIsToolbarExpanded(prev => !prev)}
                className="inline-flex h-9 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-900"
              >
                <span>{isToolbarExpanded ? 'Sembunyikan' : 'Atur Data & Filter'}</span>
                <svg
                  className={`h-4 w-4 text-slate-500 transition-transform duration-200 ${isToolbarExpanded ? 'rotate-180' : ''}`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                >
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                </svg>
              </button>
            </div>
          </div>

          {/* Hidden Input Upload */}
          <input
            id="file-upload-hidden"
            type="file"
            className="hidden"
            accept=".xls,.xlsx"
            onChange={e => {
              const selected = e.target.files?.[0] ?? null;
              if (selected) {
                handleFileSelection(selected);
              }
              e.target.value = '';
            }}
          />

          {/* Expanded Content (Dropdowns, Filters, etc.) */}
          {isToolbarExpanded && (
            <div className="flex flex-col gap-3 border-t border-slate-200/70 pt-3 dark:border-slate-700/70 xl:flex-row xl:items-center xl:justify-between animate-fade-in">
              <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-center">
                <Suspense
                  fallback={
                    <div className="h-10 w-36 rounded-lg bg-slate-100 dark:bg-slate-800/70" />
                  }
                >
                  <HistoryDropdown
                    items={history.filter(item => item.isAdminUpload)}
                    label="Data Instansi"
                    onLoadHistory={loadHistoricalResult}
                    onDeleteHistory={deleteHistoryItem}
                    onRefresh={loadHistory}
                    enableCalendar={true}
                    forceCalendar={true}
                    allowDelete={false}
                    initialYear={selectedYear}
                    initialMonth={reportMonthIndex}
                  />
                </Suspense>
                {!isAdmin && (
                  <Suspense
                    fallback={
                      <div className="h-10 w-32 rounded-lg bg-slate-100 dark:bg-slate-800/70" />
                    }
                  >
                    <HistoryDropdown
                      items={history.filter(item => !item.isAdminUpload)}
                      label="Data Unit"
                      onLoadHistory={loadHistoricalResult}
                      onDeleteHistory={deleteHistoryItem}
                      onRefresh={loadHistory}
                      enableCalendar={false}
                      allowDelete={true}
                      initialYear={selectedYear}
                      initialMonth={reportMonthIndex}
                    />
                  </Suspense>
                )}
                {isAdmin && unitOptions.length > 0 && (
                  <div className="w-full md:w-[220px]">
                    <Suspense
                      fallback={
                        <div className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800/70" />
                      }
                    >
                      <SearchableSelect
                        options={[
                          {
                            value: '',
                            label: 'Semua Unit',
                            className: 'text-slate-500',
                          },
                          ...unitOptions.map(unit => ({
                            value: unit.id,
                            label: unit.displayName || unit.name,
                            className: unit.depth === 0 ? 'font-bold' : '',
                          })),
                        ]}
                        value={selectedAccountFilterUnit || ''}
                        onChange={val =>
                          setSelectedAccountFilterUnit(val ? Number(val) : null)
                        }
                        placeholder="Data Unit"
                        className="w-full"
                      />
                    </Suspense>
                  </div>
                )}
                <div className="h-10 rounded-lg border border-slate-200 bg-white p-1 shadow-sm dark:border-slate-700 dark:bg-slate-900">
                  {['Akrual', 'SP2D'].map(type => {
                    const isSelected = latestReportMeta.reportType === type;
                    return (
                      <button
                        key={type}
                        onClick={() => {
                          if (isSelected) return;
                          const targetDate = latestReportMeta.reportDate;
                          if (!targetDate) return;

                          const matchingReport = history.find(
                            h =>
                              h.reportDate === targetDate &&
                              (h.reportType || '').toLowerCase() === type.toLowerCase() &&
                              h.isAdminUpload === latestReportMeta.isAdminUpload
                          );

                          if (matchingReport) {
                            loadHistoricalResult(matchingReport.id);
                          } else {
                            setError(`Data ${type} tidak tersedia untuk tanggal ini.`);
                            setTimeout(() => setError(null), 3000);
                          }
                        }}
                        className={`h-8 min-w-24 rounded-md px-4 text-sm font-medium transition-all ${
                          isSelected
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {type}
                      </button>
                    );
                  })}
                </div>
              </div>

              {latestReportMeta.reportDate ? (
                <div ref={dataInstansiMenuRef} className="relative shrink-0">
                  <div className="relative group cursor-help">
                    <button
                      type="button"
                      onClick={() => {
                        if (!latestReportMeta.isAdminUpload) return;
                        setIsDataInstansiMenuOpen(prev => !prev);
                      }}
                    >
                      <p className="text-sm font-medium text-slate-500 hover:text-blue-700 dark:text-slate-300 dark:hover:text-blue-300">
                        {latestReportMeta.isAdminUpload ? 'Data Instansi' : 'Data Unit'}
                        {latestReportMeta.reportType
                          ? ` (${latestReportMeta.reportType})`
                          : ''}{' '}
                        per{' '}
                        {new Date(latestReportMeta.reportDate).toLocaleDateString('id-ID', {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                          timeZone: 'UTC',
                        })}
                      </p>
                    </button>

                    {latestReportMeta.processedAt && (
                      <div className="app-modal invisible absolute bottom-full right-0 z-10 mb-2 w-max max-w-xs rounded-lg p-2.5 text-xs text-slate-600 shadow-xl group-hover:visible dark:text-slate-200">
                        Data diproses:{' '}
                        {new Date(latestReportMeta.processedAt).toLocaleDateString(
                          'id-ID',
                          {
                            weekday: 'long',
                            day: 'numeric',
                            month: 'long',
                            year: 'numeric',
                          }
                        )}{' '}
                        pukul{' '}
                        {new Date(latestReportMeta.processedAt).toLocaleTimeString(
                          'id-ID',
                          {
                            hour: '2-digit',
                            minute: '2-digit',
                            second: '2-digit',
                            hour12: false,
                          }
                        )}
                      </div>
                    )}
                  </div>

                  {latestReportMeta.isAdminUpload && isDataInstansiMenuOpen && (
                    <div className="app-modal absolute right-0 top-full z-20 mt-2 min-w-[180px] rounded-lg p-1">
                      {currentDisplayedHistoryItem ? (
                        <button
                          type="button"
                          onClick={() => {
                            setIsDataInstansiMenuOpen(false);
                            deleteHistoryItem(currentDisplayedHistoryItem.id);
                          }}
                          className="w-full rounded-md px-3 py-2 text-left text-sm text-red-600 hover:bg-red-50 dark:text-red-200 dark:hover:bg-red-500/10"
                        >
                          Hapus data ini
                        </button>
                      ) : (
                        <p className="px-3 py-2 text-sm text-slate-500 dark:text-slate-400">
                          Data tidak ditemukan.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Informasi Pagu dan Realisasi
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  // --- Render Logic ---
  if (isInitializing) {
    return <InitializingSpinner />;
  }

  return (
    <div className="app-page flex min-h-screen flex-col bg-gray-50 text-slate-900 dark:bg-transparent dark:text-slate-100">
      {/* Header */}
      {/* Header */}
      <DashboardHeader
        ref={headerRef}
        activeTab={activeHeaderTab}
        onTabChange={handleHeaderTabClick}
      />

      <Suspense fallback={null}>
        <UploadMetadataModal
          isOpen={showUploadMetadataModal}
          fileName={pendingUploadFile?.name}
          reportType={uploadReportType}
          reportDate={uploadReportDate}
          error={uploadMetadataError}
          onReportTypeChange={value => setUploadReportType(value)}
          onReportDateChange={setUploadReportDate}
          onCancel={handleCancelUpload}
          onConfirm={handleConfirmUpload}
          isDetecting={isDetecting}
          detectedMetadata={detectedMetadata}
        />
      </Suspense>

      <Suspense fallback={null}>
        <UploadConfirmationModal
          confirmation={uploadConfirmation}
          onConfirm={handleUploadConfirmationConfirm}
          onCancel={handleUploadConfirmationCancel}
        />
      </Suspense>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-1 pb-6 sm:px-6 lg:px-8 space-y-8">
        {/* MAPPING WARNING BANNER */}
        {showMappingWarning && (
          <div className="bg-yellow-50 border-l-4 border-yellow-400 p-4 rounded-md shadow-sm animate-fade-in-down">
            <div className="flex items-start">
              <div className="flex-shrink-0">
                <svg className="h-5 w-5 text-yellow-400" viewBox="0 0 20 20" fill="currentColor">
                  <path
                    fillRule="evenodd"
                    d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z"
                    clipRule="evenodd"
                  />
                </svg>
              </div>
              <div className="ml-3">
                <h3 className="text-sm font-medium text-yellow-800">
                  Perhatian: Tidak Ada Mapping Anggaran
                </h3>
                <div className="mt-2 text-sm text-yellow-700">
                  <p>
                    Anda belum memiliki mapping kode anggaran untuk tahun {selectedYear}. Data
                    dashboard mungkin tidak muncul dengan benar atau kosong. Silakan hubungi
                    administrator untuk konfigurasi mapping unit Anda.
                  </p>
                </div>
              </div>
              <div className="ml-auto pl-3">
                <div className="-mx-1.5 -my-1.5">
                  <button
                    onClick={() => setShowMappingWarning(false)}
                    className="inline-flex rounded-md p-1.5 text-yellow-500 hover:bg-yellow-100 focus:outline-none"
                  >
                    <span className="sr-only">Tutup</span>
                    <svg className="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                      <path
                        fillRule="evenodd"
                        d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                        clipRule="evenodd"
                      />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* UPLOAD VIEW (only for Anggaran tab when no budget result) */}
        {!result && activeHeaderTab === 'overview' && (
          <div className="space-y-4">
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
              <h3 className="text-sm font-semibold text-amber-900">
                Data anggaran tahun {selectedYear} belum tersedia
              </h3>
              <p className="mt-1 text-sm text-amber-800">
                {activities.length > 0
                  ? `Data Program tetap tersedia (${activities.length} kegiatan total) untuk tahun ${selectedYear}.`
                  : `Data Program tetap dapat dikelola pada tab Program untuk tahun ${selectedYear}.`}
              </p>
              <div className="mt-3">
                <button
                  type="button"
                  onClick={() => handleHeaderTabClick('activities')}
                  className="inline-flex items-center rounded-md bg-amber-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-800 transition-colors"
                >
                  Lihat Tab Program
                </button>
              </div>
            </div>

            <Suspense fallback={<InitializingSpinner />}>
              <FileUploadSection
                isProcessing={isProcessing}
                error={error}
                onFileSelected={handleFileSelection}
              />
            </Suspense>
          </div>
        )}

        {/* PROCESSING VIEW (when re-uploading while result already shown) */}
        {isProcessing && result && (
          <div className="text-center mt-8">
            <div className="inline-flex items-center px-6 py-3 text-lg font-medium text-blue-800 bg-blue-100 rounded-lg shadow">
              <Spinner /> Memproses dan menyimpan file...
            </div>
          </div>
        )}


        {/* DASHBOARD VIEW
            - Anggaran tab still depends on budget result
            - Program / Data Analitik can render without budget result */}
        {!isProcessing && (result || activeHeaderTab !== 'overview') && (
          <div className="space-y-3">
            {activeHeaderTab === 'overview' && (
              <Suspense fallback={<InitializingSpinner />}>
                <BudgetSection
                  activeTotals={activeTotals}
                  progressPercentage={progressPercentage}
                  additionalTotals={additionalTotals}
                  budgetView={budgetView}
                  level7Totals={level7Totals}
                  setBudgetView={setBudgetView}
                  showAccountSummary={showAccountSummary}
                  setShowAccountSummary={setShowAccountSummary}
                  displayedData={displayedData}
                  searchTerm={searchTerm}
                  maxDepth={maxDepth}
                  isTableExpanded={isTableExpanded}
                  setIsTableExpanded={setIsTableExpanded}
                  setSearchTerm={setSearchTerm}
                  handleDepthChange={handleDepthChange}
                  handleDownload={handleDownload}
                  toggleNode={toggleNode}
                  isAdmin={isAdmin}
                  unitSummaries={unitSummaries}
                  isLoadingUnitSummaries={isLoadingUnitSummaries}
                  unitOptions={unitOptions}
                  selectedAccountFilterUnit={selectedAccountFilterUnit}
                  onAccountFilterUnitChange={setSelectedAccountFilterUnit}
                  rawData={result?.finalData || []}
                  accountNameMap={result?.accountNameMap}
                  toolbar={renderToolbar()}
                  currentReport={filteredCurrentReport}
                  allReports={filteredAllReports}
                  currentResult={filteredResult}
                  isAdminUpload={latestReportMeta.isAdminUpload}
                  selectedYear={selectedYear}
                  isLoadingAnalytics={isLoadingHistory}
                  onAIAnalysis={analysis => {
                    const aiMessage: AiMessage = {
                      id: generateMessageId(),
                      sender: 'assistant',
                      content: analysis,
                      timestamp: new Date().toISOString(),
                    };
                    setAiMessages(prev => [...prev, aiMessage]);
                  }}
                />
              </Suspense>
            )}

            {/* Activities Section */}
            {activeHeaderTab === 'activities' && (
              <Suspense fallback={<InitializingSpinner />}>
                <ActivitiesSection
                  showActivities={showActivities}
                  setShowActivities={setShowActivities}
                  isLoading={isLoadingActivities}
                />
              </Suspense>
            )}

            {/* Informasi Section */}
            {activeHeaderTab === 'informasi' && (
              <Suspense fallback={<InitializingSpinner />}>
                <InformasiSection />
              </Suspense>
            )}
          </div>
        )}
      </main>

      <footer className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        <p className="text-right text-sm font-medium text-slate-500 dark:text-slate-400">
          © 2026 Biro Digitalisasi dan Pengelolaan Informasi Kemenko PMK
        </p>
      </footer>

      {/* Chat AI Modal (near full page) */}
      {showAiChat && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center"
          aria-labelledby="ai-chat-title"
          role="dialog"
          aria-modal="true"
        >
          <div
            className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm transition-opacity"
            onClick={() => setShowAiChat(false)}
          ></div>
          <div className="relative w-full h-full max-w-5xl max-h-[calc(100vh-2rem)] m-4 bg-white dark:bg-slate-800 rounded-2xl shadow-2xl flex flex-col overflow-hidden z-50">
            {/* Close button */}
            <button
              type="button"
              className="absolute top-3 right-3 z-10 p-1.5 rounded-lg text-gray-400 hover:text-gray-600 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-slate-700 transition"
              onClick={() => setShowAiChat(false)}
            >
              <svg
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth="2"
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
            <div className="h-full flex flex-col">
              <Suspense fallback={<InitializingSpinner />}>
                <AiAssistantPanel
                  messages={aiMessages}
                  input={aiInput}
                  isProcessing={isAiProcessing}
                  error={aiError}
                  onInputChange={setAiInput}
                  onSendMessage={event => {
                    void handleAiSubmit(event as React.FormEvent<HTMLFormElement>);
                  }}
                  onQuickPrompt={handleQuickPrompt}
                  onClearChat={clearChat}
                  quickPrompts={AI_QUICK_PROMPTS}
                  activeProviders={activeProviders}
                  selectedProviderId={selectedProviderId}
                  onProviderChange={setSelectedProviderId}
                />
              </Suspense>
            </div>
          </div>
        </div>
      )}

      <FloatingAIButton onOpenAiPanel={() => setShowAiChat(prev => !prev)} isOpen={showAiChat} />

      {/* Document Generation is now handled directly in the activity selection modal */}

      {/* Confirmation Dialog for History Delete */}
      <Suspense fallback={null}>
        <ConfirmDialog
          isOpen={confirmDialog.isOpen}
          title={confirmDialog.title}
          message={confirmDialog.message}
          onConfirm={handleConfirm}
          onCancel={closeConfirmDialog}
          type={confirmDialog.type}
        />
      </Suspense>

      {/* Global Error Dialog */}
      <Suspense fallback={null}>
        <ConfirmDialog
          isOpen={!!error}
          title="Terjadi Kesalahan"
          message={error || ''}
          onConfirm={() => setError(null)}
          onCancel={() => setError(null)}
          type="danger"
          confirmText="Tutup"
          showCancel={false}
        />
      </Suspense>
    </div>
  );
};

export default DashboardPage;
