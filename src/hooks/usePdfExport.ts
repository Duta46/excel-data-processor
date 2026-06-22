import { useState, useCallback, useEffect, useMemo, useRef } from 'react';
import { Activity, ProcessingResult } from '@/types';
import {
  getUnits,
  getSetting,
  saveSetting,
  getMasterOptions,
  updateRkbLkkbInclusion,
} from '@/services/apiService';
import {
  buildKomponenDisplayMap,
  buildRkbDocumentTable,
  filterPreviewTableByActivityIds,
} from '@/utils/activityDocumentTables';
import {
  getActivityPlannedEndDate,
  getActivityPlannedStartDate,
  getActivityRealizedStartDate,
} from '@/utils/activitySchedule';
import type { ActivityDocumentTable } from '@/utils/activityDocumentTables';

export interface PdfSignatoryInput {
  preparedBy?: string;
  acknowledgedBy?: string;
  preparedByName?: string;
  preparedByPosition?: string;
  acknowledgedByName?: string;
  acknowledgedByPosition?: string;
  signatureType?: 'elektronik' | 'konvensional';
}

type SignatoryDefaultsByUnit = Record<string, PdfSignatoryInput>;
const SIGNATORY_DEFAULTS_SETTING_KEY = 'pdfSignatoryDefaultsByUnit';

type DocumentType = 'rkb' | 'lkbb';
type ActivityDocumentSelections = Record<DocumentType, string[]>;
type ActivityDocumentSelectionsByScope = Record<string, ActivityDocumentSelections>;
type PdfExportUser = {
  id?: string;
  unit_id?: number | null;
  unit_name?: string;
};

const getDocumentPeriod = (
  documentType: DocumentType,
  selectedMonth: number | 'all' | 'no-date',
  selectedYear: number | 'all'
) => {
  return {
    month: selectedMonth,
    year: selectedYear,
  };
};

const getActivityEffectiveDate = (activity: Activity, documentType: DocumentType): string => {
  if (documentType === 'lkbb') {
    return (
      getActivityRealizedStartDate(activity) ||
      getActivityPlannedStartDate(activity) ||
      getActivityPlannedEndDate(activity) ||
      ''
    );
  }

  const normalizedStatus = (activity.status || '').toLowerCase();
  if (['outstanding', 'terbayar'].includes(normalizedStatus)) {
    return (
      getActivityRealizedStartDate(activity) ||
      getActivityPlannedEndDate(activity) ||
      getActivityPlannedStartDate(activity) ||
      ''
    );
  }

  return (
    getActivityPlannedStartDate(activity) ||
    getActivityPlannedEndDate(activity) ||
    getActivityRealizedStartDate(activity) ||
    ''
  );
};

const matchesDocumentPeriod = (
  activity: Activity,
  documentType: DocumentType,
  selectedMonth: number | 'all' | 'no-date',
  selectedYear: number | 'all'
) => {
  const category = activity.category || 'agenda';
  if (documentType === 'rkb') {
    if (category !== 'rkb' && category !== 'agenda') {
      return false;
    }
  } else if (documentType === 'lkbb') {
    if (category !== 'lkbb' && category !== 'rkb' && category !== 'agenda') {
      return false;
    }
  }
  const documentPeriod = getDocumentPeriod(documentType, selectedMonth, selectedYear);
  const effectiveDate = getActivityEffectiveDate(activity, documentType);

  if (documentPeriod.month === 'all') {
    if (documentPeriod.year === 'all') return true;
    if (!effectiveDate) return false;
    return new Date(effectiveDate).getFullYear() === documentPeriod.year;
  }

  if (documentPeriod.month === 'no-date') {
    return !effectiveDate;
  }

  if (!effectiveDate) {
    return false;
  }

  const activityDate = new Date(effectiveDate);
  if (Number.isNaN(activityDate.getTime())) {
    return false;
  }

  const matchesMonth = activityDate.getMonth() === documentPeriod.month;
  const matchesYear =
    documentPeriod.year === 'all' || activityDate.getFullYear() === documentPeriod.year;

  return matchesMonth && matchesYear;
};

const sortActivitiesForRkbExport = (activities: Activity[]): Activity[] => {
  return [...activities].sort((a, b) => {
    const dateA = getActivityPlannedStartDate(a);
    const dateB = getActivityPlannedStartDate(b);

    if (!dateA && !dateB) return 0;
    if (!dateA) return 1;
    if (!dateB) return -1;

    return new Date(dateA).getTime() - new Date(dateB).getTime();
  });
};

const normalizeSelectionIds = (activityIds: Iterable<string>) =>
  Array.from(new Set(Array.from(activityIds).filter(Boolean)));

const buildEffectiveDocumentSelections = (
  selections: ActivityDocumentSelections
): ActivityDocumentSelections => {
  return {
    rkb: normalizeSelectionIds(selections.rkb),
    lkbb: normalizeSelectionIds(selections.lkbb),
  };
};

const EMPTY_DOCUMENT_SELECTIONS: ActivityDocumentSelections = {
  rkb: [],
  lkbb: [],
};

interface UsePdfExportOptions {
  activities: Activity[];
  result: ProcessingResult | null;
  selectedYear: number | 'all';
  selectedMonth: number | 'all' | 'no-date';
  selectedStatus: Set<string>;
  // Remove filteredActivities as we will filter based on document logic internally
  setError: (error: string) => void;
  unitName?: string;
  user?: PdfExportUser;
  documentScopeUnitId?: number | null;
  komponenOptions?: Array<{
    value?: string;
    label?: string;
    description?: string;
    keterangan?: string;
  }>;
  onPdfGenerated?: (
    docType: 'rkb' | 'lkbb',
    snapshotData: any,
    signedBy?: string
  ) => void | Promise<void>;
  onDocumentInclusionChange?: (
    documentType: DocumentType,
    changes: Array<{ activityId: string; included: boolean }>
  ) => void;
}

export function usePdfExport({
  activities,
  result,
  selectedYear,
  selectedMonth,
  selectedStatus,
  setError,
  unitName,
  user,
  documentScopeUnitId,
  komponenOptions = [],
  onPdfGenerated,
  onDocumentInclusionChange,
}: UsePdfExportOptions) {
  const [showSelectActivitiesModal, setShowSelectActivitiesModal] = useState(false);
  const [selectedActivityIds, setSelectedActivityIds] = useState<Set<string>>(new Set());
  const [exportType, setExportType] = useState<'rkb' | 'lkbb'>('rkb');
  const [previewTableOverrides, setPreviewTableOverrides] = useState<
    Partial<Record<DocumentType, ActivityDocumentTable>>
  >({});
  const [signatoryDefaultsByUnit, setSignatoryDefaultsByUnit] = useState<SignatoryDefaultsByUnit>(
    {}
  );
  const [documentSelectionsByScope, setDocumentSelectionsByScope] =
    useState<ActivityDocumentSelectionsByScope>({});
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const lastOpenedPdfUrlRef = useRef<string | null>(null);
  const unitMappingCacheRef = useRef<Record<string, string>>({});

  const currentUnitKey =
    documentScopeUnitId != null
      ? String(documentScopeUnitId)
      : user?.unit_id != null
        ? String(user.unit_id)
        : 'global';
  const currentSelectionScopeKey = `${currentUnitKey}:${typeof selectedYear === 'number' ? selectedYear : 'all'}`;
  const hasCurrentSelectionScope = Object.prototype.hasOwnProperty.call(
    documentSelectionsByScope,
    currentSelectionScopeKey
  );
  const fallbackDocumentSelections = useMemo<ActivityDocumentSelections>(
    () => ({
      rkb: activities
        .filter(activity => activity.included_in_rkb)
        .map(activity => activity.id),
      lkbb: activities
        .filter(activity => activity.included_in_lkbb)
        .map(activity => activity.id),
    }),
    [activities]
  );
  const currentRawDocumentSelections = hasCurrentSelectionScope
    ? documentSelectionsByScope[currentSelectionScopeKey] || EMPTY_DOCUMENT_SELECTIONS
    : fallbackDocumentSelections;
  const currentDocumentSelections = useMemo(
    () => buildEffectiveDocumentSelections(currentRawDocumentSelections),
    [currentRawDocumentSelections]
  );
  const activityMap = useMemo(
    () => new Map(activities.map(activity => [activity.id, activity])),
    [activities]
  );
  const selectedActivitiesForExport = useMemo(
    () =>
      Array.from(selectedActivityIds)
        .map(activityId => activityMap.get(activityId))
        .filter(
          (activity): activity is Activity =>
            Boolean(activity) &&
            matchesDocumentPeriod(activity, exportType, selectedMonth, selectedYear)
        ),
    [activityMap, exportType, selectedActivityIds, selectedMonth, selectedYear]
  );

  useEffect(() => {
    return () => {
      if (lastOpenedPdfUrlRef.current) {
        URL.revokeObjectURL(lastOpenedPdfUrlRef.current);
        lastOpenedPdfUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const loadSignatoryDefaults = async () => {
      if (!user?.id) {
        setSignatoryDefaultsByUnit({});
        return;
      }

      try {
        const rawDefaults = await getSetting(SIGNATORY_DEFAULTS_SETTING_KEY, user.id);
        if (!rawDefaults) {
          setSignatoryDefaultsByUnit({});
          return;
        }

        const parsed = JSON.parse(rawDefaults);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          setSignatoryDefaultsByUnit(parsed as SignatoryDefaultsByUnit);
        } else {
          setSignatoryDefaultsByUnit({});
        }
      } catch (error) {
        console.error('Failed to load signatory defaults by unit:', error);
        setSignatoryDefaultsByUnit({});
      }
    };

    loadSignatoryDefaults();
  }, [user?.id]);

  const updateDocumentSelections = useCallback(
    async (documentType: DocumentType, updater: (previousIds: string[]) => string[]) => {
      if (!user?.id) {
        throw new Error('Sesi pengguna tidak valid. Silakan login ulang.');
      }

      const currentSelections = hasCurrentSelectionScope
        ? documentSelectionsByScope[currentSelectionScopeKey] || EMPTY_DOCUMENT_SELECTIONS
        : fallbackDocumentSelections;
      const currentEffectiveSelections = buildEffectiveDocumentSelections(currentSelections);
      const previousIds = currentEffectiveSelections[documentType];
      const nextIds = normalizeSelectionIds(updater(currentEffectiveSelections[documentType]));
      const nextSelectionsByScope: ActivityDocumentSelectionsByScope = {
        ...documentSelectionsByScope,
        [currentSelectionScopeKey]: {
          ...currentSelections,
          [documentType]: nextIds,
        },
      };

      const previousIdSet = new Set(previousIds);
      const nextIdSet = new Set(nextIds);
      const addedIds = nextIds.filter(activityId => !previousIdSet.has(activityId));
      const removedIds = previousIds.filter(activityId => !nextIdSet.has(activityId));

      await Promise.all([
        ...addedIds.map(activityId =>
          updateRkbLkkbInclusion(activityId, documentType, true, user.id as string)
        ),
        ...removedIds.map(activityId =>
          updateRkbLkkbInclusion(activityId, documentType, false, user.id as string)
        ),
      ]);
      onDocumentInclusionChange?.(documentType, [
        ...addedIds.map(activityId => ({ activityId, included: true })),
        ...removedIds.map(activityId => ({ activityId, included: false })),
      ]);
      setDocumentSelectionsByScope(nextSelectionsByScope);
    },
    [
      currentSelectionScopeKey,
      documentSelectionsByScope,
      fallbackDocumentSelections,
      hasCurrentSelectionScope,
      onDocumentInclusionChange,
      user?.id,
    ]
  );

  const setDocumentSelectedActivityIds = useCallback(
    (documentType: DocumentType, activityIds: Iterable<string>) => {
      return updateDocumentSelections(documentType, () => Array.from(activityIds));
    },
    [updateDocumentSelections]
  );

  const toggleDocumentActivitySelection = useCallback(
    (documentType: DocumentType, activityId: string) => {
      void updateDocumentSelections(documentType, previousIds => {
        if (previousIds.includes(activityId)) {
          return previousIds.filter(id => id !== activityId);
        }
        return [...previousIds, activityId];
      }).catch(error => {
        console.error('Failed to toggle activity document inclusion:', error);
        setError(
          error instanceof Error ? error.message : 'Gagal mengubah pilihan kegiatan dokumen.'
        );
      });
    },
    [setError, updateDocumentSelections]
  );

  const addDocumentActivityIds = useCallback(
    (documentType: DocumentType, activityIds: Iterable<string>) => {
      return updateDocumentSelections(documentType, previousIds => [
        ...previousIds,
        ...Array.from(activityIds),
      ]);
    },
    [updateDocumentSelections]
  );

  const removeDocumentActivitySelection = useCallback(
    (documentType: DocumentType, activityId: string) => {
      void updateDocumentSelections(documentType, previousIds =>
        previousIds.filter(id => id !== activityId)
      ).catch(error => {
        console.error('Failed to remove activity document inclusion:', error);
        setError(
          error instanceof Error ? error.message : 'Gagal menghapus pilihan kegiatan dokumen.'
        );
      });
    },
    [setError, updateDocumentSelections]
  );

  const clearDocumentActivitySelection = useCallback(
    (documentType: DocumentType) => {
      void updateDocumentSelections(documentType, () => []).catch(error => {
        console.error('Failed to clear activity document inclusions:', error);
        setError(
          error instanceof Error ? error.message : 'Gagal mengosongkan pilihan kegiatan dokumen.'
        );
      });
    },
    [setError, updateDocumentSelections]
  );

  const openPdfInNewTab = useCallback((pdfBlob: Blob) => {
    if (lastOpenedPdfUrlRef.current) {
      URL.revokeObjectURL(lastOpenedPdfUrlRef.current);
      lastOpenedPdfUrlRef.current = null;
    }

    const url = URL.createObjectURL(pdfBlob);
    lastOpenedPdfUrlRef.current = url;
    const link = document.createElement('a');
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    window.setTimeout(() => {
      if (lastOpenedPdfUrlRef.current === url) {
        URL.revokeObjectURL(url);
        lastOpenedPdfUrlRef.current = null;
      }
    }, 60000);
  }, []);

  const handleDownloadPdf = useCallback(
    (
      type: 'rkb' | 'lkbb' = 'rkb',
      initialIds?: Iterable<string>,
      previewTableOverride?: ActivityDocumentTable
    ) => {
      const fallbackDocumentPeriodIds = activities
        .filter(activity => matchesDocumentPeriod(activity, type, selectedMonth, selectedYear))
        .map(activity => activity.id);
      const fallbackIds =
        currentDocumentSelections[type].length > 0
          ? currentDocumentSelections[type].filter(activityId => {
              const activity = activityMap.get(activityId);
              return Boolean(activity && matchesDocumentPeriod(activity, type, selectedMonth, selectedYear));
            })
          : fallbackDocumentPeriodIds;
      const initialSelectedIds = new Set(
        (initialIds ? Array.from(initialIds) : fallbackIds).filter(activityId => {
          const activity = activityMap.get(activityId);
          return Boolean(activity && matchesDocumentPeriod(activity, type, selectedMonth, selectedYear));
        })
      );
      setSelectedActivityIds(initialSelectedIds);
      setPreviewTableOverrides(prev => ({
        ...prev,
        [type]: previewTableOverride,
      }));
      setExportType(type);
      setShowSelectActivitiesModal(true);
    },
    [activityMap, currentDocumentSelections, activities, selectedMonth, selectedYear]
  );

  const toggleActivitySelection = useCallback((activityId: string) => {
    setSelectedActivityIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(activityId)) {
        newSet.delete(activityId);
      } else {
        newSet.add(activityId);
      }
      return newSet;
    });
  }, []);

  const toggleAllActivities = useCallback(
    (selectAll: boolean) => {
      if (selectAll) {
        const allIds = new Set(
          activities
            .filter(activity =>
              matchesDocumentPeriod(activity, exportType, selectedMonth, selectedYear)
            )
            .map(activity => activity.id)
        );
        setSelectedActivityIds(allIds);
      } else {
        setSelectedActivityIds(new Set());
      }
    },
    [activities, matchesDocumentPeriod, exportType, selectedMonth, selectedYear]
  );

  const handleDownloadWithSelectedActivities = useCallback(
    async (docType: 'rkb' | 'lkbb', signatoryInput?: PdfSignatoryInput) => {
      setIsGeneratingPdf(true);

      try {
        const selectedActivities = Array.from(selectedActivityIds)
          .map(activityId => activityMap.get(activityId))
          .filter(
            (activity): activity is Activity =>
              Boolean(activity) &&
              matchesDocumentPeriod(activity, docType, selectedMonth, selectedYear)
          );

        if (selectedActivities.length === 0) {
          setError('Belum ada kegiatan yang dipilih untuk dibuatkan PDF.');
          return;
        }

        let unitMapping = '';
        const sourceKomponenOptions =
          komponenOptions.length > 0 ? komponenOptions : await getMasterOptions('komponen');
        const komponenDisplayMap = buildKomponenDisplayMap(sourceKomponenOptions);

        const effectiveUnitId = documentScopeUnitId ?? user?.unit_id ?? null;

        if (effectiveUnitId) {
          try {
            const yearToUse =
              typeof selectedYear === 'number' ? selectedYear : new Date().getFullYear();
            const cacheKey = `${effectiveUnitId}:${yearToUse}`;
            const cachedUnitMapping = unitMappingCacheRef.current[cacheKey];

            if (typeof cachedUnitMapping === 'string') {
              unitMapping = cachedUnitMapping;
            } else {
              const units = await getUnits(yearToUse);
              const userUnit = units.find(u => u.id === effectiveUnitId);
              unitMapping = userUnit?.allowed_patterns || '';
              unitMappingCacheRef.current[cacheKey] = unitMapping;
            }
          } catch (err) {
            console.error('Failed to fetch unit mapping:', err);
          }
        }

        const documentPeriod = getDocumentPeriod(docType, selectedMonth, selectedYear);
        const activitiesForPdf =
          docType === 'rkb' ? sortActivitiesForRkbExport(selectedActivities) : selectedActivities;
        const previewTableForPdf = (() => {
          if (docType === 'rkb') {
            return buildRkbDocumentTable(activitiesForPdf, komponenDisplayMap);
          }
          // For LKKB, the preview table snapshot may contain activities from all months.
          // Filter it to only include activities that match the current period.
          const overrideTable = previewTableOverrides[docType];
          if (!overrideTable) return undefined;
          const periodActivityIds = new Set(activitiesForPdf.map(a => a.id));
          return filterPreviewTableByActivityIds(overrideTable, periodActivityIds);
        })();

        if (docType === 'rkb') {
          const { generateRkbDocumentPdf } = await import('@/utils/rkbGenerator');
          const pdfBlob = await generateRkbDocumentPdf(
            activitiesForPdf,
            documentPeriod.year,
            documentPeriod.month,
            selectedStatus,
            result,
            unitName,
            unitMapping,
            signatoryInput,
            komponenDisplayMap,
            previewTableForPdf
          );

          openPdfInNewTab(pdfBlob);
        } else if (docType === 'lkbb') {
          const { generateRkbPdf } = await import('@/utils/lkkbGenerator');
          const pdfBlob = await generateRkbPdf(
            activitiesForPdf,
            documentPeriod.year,
            documentPeriod.month,
            selectedStatus,
            result,
            unitName,
            unitMapping, // Pass the mapping
            signatoryInput,
            komponenDisplayMap,
            previewTableForPdf
          );

          openPdfInNewTab(pdfBlob);
        }

        if (onPdfGenerated && previewTableForPdf) {
          void onPdfGenerated(
            docType,
            previewTableForPdf,
            signatoryInput?.preparedByName || undefined
          );
        }

        await setDocumentSelectedActivityIds(docType, selectedActivityIds);

        if (user?.id) {
          const nextSignatoryValue: PdfSignatoryInput = {
            preparedByPosition: (signatoryInput?.preparedByPosition || '').trim(),
            preparedByName: (signatoryInput?.preparedByName || '').trim(),
            acknowledgedByPosition: (signatoryInput?.acknowledgedByPosition || '').trim(),
            acknowledgedByName: (signatoryInput?.acknowledgedByName || '').trim(),
            signatureType: signatoryInput?.signatureType || 'elektronik',
          };

          const nextDefaultsByUnit: SignatoryDefaultsByUnit = {
            ...signatoryDefaultsByUnit,
            [currentUnitKey]: nextSignatoryValue,
          };

          setSignatoryDefaultsByUnit(nextDefaultsByUnit);
          await saveSetting(
            SIGNATORY_DEFAULTS_SETTING_KEY,
            JSON.stringify(nextDefaultsByUnit),
            user.id
          );
        }

        setShowSelectActivitiesModal(false);
      } catch (error) {
        console.error('Error generating PDF:', error);
        setError('Gagal membuat file PDF. Silakan coba lagi.');
      } finally {
        setIsGeneratingPdf(false);
      }
    },
    [
      activityMap,
      currentUnitKey,
      documentScopeUnitId,
      komponenOptions,
      openPdfInNewTab,
      previewTableOverrides.lkbb,
      previewTableOverrides.rkb,
      result,
      selectedActivityIds,
      selectedMonth,
      selectedStatus,
      selectedYear,
      setDocumentSelectedActivityIds,
      setError,
      signatoryDefaultsByUnit,
      unitName,
      user,
    ]
  );

  return {
    showSelectActivitiesModal,
    setShowSelectActivitiesModal,
    selectedActivityIds,
    setSelectedActivityIds,
    selectedActivitiesForExport,
    exportType,
    isGeneratingPdf,
    signatoryDefaultsForUnit: signatoryDefaultsByUnit[currentUnitKey],
    documentSelections: currentDocumentSelections,
    handleDownloadPdf,
    toggleActivitySelection,
    toggleAllActivities,
    handleDownloadWithSelectedActivities,
    toggleDocumentActivitySelection,
    addDocumentActivityIds,
    removeDocumentActivitySelection,
    clearDocumentActivitySelection,
    setDocumentSelectedActivityIds,
  };
}
