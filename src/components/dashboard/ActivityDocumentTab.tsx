import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ActivityFollowUpItem } from '@/types';
import { ActivityDocumentTable, ActivityDocumentType } from '@/utils/activityDocumentTables';
import { formatYearMonthIndonesian } from '@/utils/formatUtils';
import { formatDateRangeCompact } from '@/utils/activityDocumentTables';
import {
  getActivityPlannedEndDate,
  getActivityPlannedStartDate,
  getActivityRealizedEndDate,
  getActivityRealizedStartDate,
} from '@/utils/activitySchedule';
import { generateRtlDocumentPdf } from '@/utils/rtlGenerator';

interface ActivityDocumentTabProps {
  documentType: ActivityDocumentType;
  allActivities?: Activity[];
  selectedActivities: Activity[];
  previewTable: ActivityDocumentTable;
  searchTerm?: string;
  filterMonth: number | 'all' | 'no-date';
  filterYear: number | 'all';
  onToggleActivity: (documentType: ActivityDocumentType, activityId: string) => void;
  lockedActivityIds?: string[];
  rtlStatusMap?: Record<string, boolean>;
  onToggleRtlStatus?: (rtlItemKey: string) => void;
  rtlNotesMap?: Record<string, string>;
  onRtlNoteChange?: (rtlItemKey: string, note: string) => void | Promise<void>;
  isAdmin?: boolean;
  isGlobalView?: boolean;
  onUnitSelect?: (unitId: number) => void;
}

const ActivityDocumentTab: React.FC<ActivityDocumentTabProps> = ({
  documentType,
  allActivities,
  selectedActivities,
  previewTable,
  searchTerm,
  filterMonth,
  filterYear,
  onToggleActivity,
  lockedActivityIds = [],
  rtlStatusMap = {},
  onToggleRtlStatus,
  rtlNotesMap = {},
  onRtlNoteChange,
  isAdmin,
  isGlobalView,
  onUnitSelect,
}) => {
  const isRkb = documentType === 'rkb';
  const documentLabel = isRkb ? 'RKB' : 'LKKB';
  const previewMinWidthClass = isRkb ? 'min-w-[1360px]' : 'min-w-[1890px]';
  const getPreviewColumnWidthClass = (columnIndex: number) => {
    if (isRkb) {
      const rkbColumnWidths = [
        'w-[52px] min-w-[52px]',      // No.
        'w-[220px] min-w-[220px]',    // Judul Kegiatan
        'w-[140px] min-w-[140px]',    // Komponen Kegiatan
        'w-[180px] min-w-[180px]',    // K/L/Unit Terkait
        'w-[300px] min-w-[300px]',    // Tujuan
        'w-[50px] min-w-[50px]',      // RB
        'w-[80px] min-w-[80px]',      // PK
        'w-[180px] min-w-[180px]',    // Tanggal Pelaksanaan
        'w-[150px] min-w-[150px]',    // Rencana Anggaran (Rp)
      ];
      return rkbColumnWidths[columnIndex] || '';
    }

    const lkkbColumnWidths = [
      'w-[52px] min-w-[52px]',      // No.
      'w-[220px] min-w-[220px]',    // Judul Kegiatan
      'w-[140px] min-w-[140px]',    // Komponen Kegiatan
      'w-[50px] min-w-[50px]',      // RB
      'w-[80px] min-w-[80px]',      // PK
      'w-[180px] min-w-[180px]',    // K/L/Unit Terkait
      'w-[180px] min-w-[180px]',    // Tanggal Pelaksanaan (Rencana / Aktual)
      'w-[150px] min-w-[150px]',    // Realisasi Anggaran
      'w-[300px] min-w-[300px]',    // Capaian
      'w-[250px] min-w-[250px]',    // Pending Issue
      'w-[280px] min-w-[280px]',    // Rencana Tindak Lanjut
    ];

    return lkkbColumnWidths[columnIndex] || '';
  };
  const getStickyColumnStyles = (columnIndex: number) => {
    if (columnIndex > 1) return undefined;

    let left = 0;
    if (columnIndex === 1) {
      left = 52;
    }

    return {
      left: `${left}px`,
    };
  };
  const showRowActions = false;
  const [currentPage, setCurrentPage] = useState(1);
  const [rowsPerPage, setRowsPerPage] = useState(10);
  const [rtlDraftNotes, setRtlDraftNotes] = useState<Record<string, string>>({});
  const [activeRtlNoteItemKey, setActiveRtlNoteItemKey] = useState<string | null>(null);
  const [expandedSummaryUnitId, setExpandedSummaryUnitId] = useState<number | null>(null);
  const [rtlNoteSaveState, setRtlNoteSaveState] = useState<
    Record<string, 'idle' | 'saving' | 'saved' | 'error'>
  >({});
  const rtlNoteSaveTimeoutRef = useRef<number | null>(null);
  const rtlNoteStatusTimeoutRef = useRef<number | null>(null);
  const lockedActivityIdSet = useMemo(() => new Set(lockedActivityIds), [lockedActivityIds]);
  const [isGeneratingRtlPdf, setIsGeneratingRtlPdf] = useState(false);
  const [selectedCellText, setSelectedCellText] = useState<{ title: string; content: string } | null>(null);

  const topScrollRef = useRef<HTMLDivElement>(null);
  const tableContainerRef = useRef<HTMLDivElement>(null);
  const isScrollingTop = useRef(false);
  const isScrollingTable = useRef(false);

  const handleTopScroll = () => {
    if (isScrollingTable.current) {
      isScrollingTable.current = false;
      return;
    }
    if (topScrollRef.current && tableContainerRef.current) {
      isScrollingTop.current = true;
      tableContainerRef.current.scrollLeft = topScrollRef.current.scrollLeft;
    }
  };

  const handleTableScroll = () => {
    if (isScrollingTop.current) {
      isScrollingTop.current = false;
      return;
    }
    if (topScrollRef.current && tableContainerRef.current) {
      isScrollingTable.current = true;
      topScrollRef.current.scrollLeft = tableContainerRef.current.scrollLeft;
    }
  };

  const hasSelectedActivities = selectedActivities.length > 0;
  const normalizedSearchTerm = useMemo(() => (searchTerm || '').trim().toLowerCase(), [searchTerm]);
  const currentRkbPeriodKey = useMemo(() => {
    if (!isRkb || typeof filterYear !== 'number' || typeof filterMonth !== 'number') return '';
    return `${filterYear}-${String(filterMonth + 1).padStart(2, '0')}`;
  }, [filterMonth, filterYear, isRkb]);
  const activityById = useMemo(
    () => new Map(selectedActivities.map(activity => [activity.id, activity])),
    [selectedActivities]
  );
  useEffect(
    () => () => {
      if (rtlNoteSaveTimeoutRef.current !== null) {
        window.clearTimeout(rtlNoteSaveTimeoutRef.current);
      }
      if (rtlNoteStatusTimeoutRef.current !== null) {
        window.clearTimeout(rtlNoteStatusTimeoutRef.current);
      }
    },
    []
  );
  const getRtlNoteValue = (itemKey: string) =>
    Object.prototype.hasOwnProperty.call(rtlDraftNotes, itemKey)
      ? rtlDraftNotes[itemKey]
      : rtlNotesMap[itemKey] || '';
  const isRtlNoteEditorOpen = (itemKey: string) => activeRtlNoteItemKey === itemKey;
  const getRtlNotePreview = (itemKey: string) => {
    const note = (rtlNotesMap[itemKey] || '').trim();
    if (!note) return '';
    return note.length > 36 ? `${note.slice(0, 36).trim()}...` : note;
  };
  const markRtlNoteSaved = (itemKey: string) => {
    setRtlNoteSaveState(prev => ({
      ...prev,
      [itemKey]: 'saved',
    }));
    if (rtlNoteStatusTimeoutRef.current !== null) {
      window.clearTimeout(rtlNoteStatusTimeoutRef.current);
    }
    rtlNoteStatusTimeoutRef.current = window.setTimeout(() => {
      setRtlNoteSaveState(prev => ({
        ...prev,
        [itemKey]: prev[itemKey] === 'saved' ? 'idle' : prev[itemKey],
      }));
    }, 1200);
  };
  const persistRtlNote = (itemKey: string, note: string) => {
    if (rtlNoteSaveTimeoutRef.current !== null) {
      window.clearTimeout(rtlNoteSaveTimeoutRef.current);
      rtlNoteSaveTimeoutRef.current = null;
    }
    setRtlNoteSaveState(prev => ({
      ...prev,
      [itemKey]: 'saving',
    }));
    Promise.resolve(onRtlNoteChange?.(itemKey, note))
      .then(() => {
        markRtlNoteSaved(itemKey);
      })
      .catch(() => {
        setRtlNoteSaveState(prev => ({
          ...prev,
          [itemKey]: 'error',
        }));
      });
  };
  const scheduleRtlNoteSave = (itemKey: string, note: string) => {
    if (rtlNoteSaveTimeoutRef.current !== null) {
      window.clearTimeout(rtlNoteSaveTimeoutRef.current);
    }
    setRtlNoteSaveState(prev => ({
      ...prev,
      [itemKey]: 'idle',
    }));
    rtlNoteSaveTimeoutRef.current = window.setTimeout(() => {
      persistRtlNote(itemKey, note);
    }, 650);
  };
  const flushActiveRtlNote = (itemKey: string | null) => {
    if (!itemKey) return;
    const draftNote = getRtlNoteValue(itemKey);
    const persistedNote = rtlNotesMap[itemKey] || '';
    if (draftNote === persistedNote) return;
    persistRtlNote(itemKey, draftNote);
  };
  const closeRtlNoteEditor = (itemKey: string) => {
    flushActiveRtlNote(itemKey);
    setActiveRtlNoteItemKey(current => (current === itemKey ? null : current));
  };
  const { visibleRowIndices, visibleActivityCount } = useMemo(() => {
    const shouldFilter =
      Boolean(normalizedSearchTerm) || filterMonth !== 'all' || filterYear !== 'all';

    if (!shouldFilter) {
      return { visibleRowIndices: null as Set<number> | null, visibleActivityCount: 0 };
    }

    const getEffectiveDate = (activity?: Activity): Date | null => {
      if (!activity) return null;
      const dateStr =
        getActivityRealizedStartDate(activity) || getActivityPlannedStartDate(activity);
      if (!dateStr) return null;
      const date = new Date(dateStr);
      return Number.isNaN(date.getTime()) ? null : date;
    };

    const matchesPeriod = (activity?: Activity): boolean => {
      const date = getEffectiveDate(activity);
      const hasValidDate = date !== null;

      if (filterMonth === 'no-date') {
        return !hasValidDate;
      }

      if (!hasValidDate) {
        return filterMonth === 'all' && filterYear === 'all';
      }

      const activityMonth = date.getMonth();
      const activityYear = date.getFullYear();

      const monthMatches = filterMonth === 'all' || activityMonth === filterMonth;
      const yearMatches = filterYear === 'all' || activityYear === filterYear;

      return monthMatches && yearMatches;
    };

    const visible = new Set<number>();
    let pendingGroupIndex: number | null = null;
    let matchCount = 0;

    previewTable.rows.forEach((row, rowIndex) => {
      if (row.type === 'group') {
        pendingGroupIndex = rowIndex;
        return;
      }

      const activity = activityById.get(row.activityId);
      const activityFields = [
        activity?.nama,
        activity?.layanan,
        activity?.unitName || '',
        activity?.kl_unit_terkait,
        activity?.tujuan_kegiatan,
        activity?.rb,
        activity?.komponen_kegiatan,
        activity?.status,
      ];
      const rowText = `${row.cells.join(' ')} ${activityFields.join(' ')}`.toLowerCase();
      const matchesSearch = normalizedSearchTerm ? rowText.includes(normalizedSearchTerm) : true;
      const matches = matchesSearch && matchesPeriod(activity);

      if (matches) {
        visible.add(rowIndex);
        matchCount += 1;
        if (pendingGroupIndex !== null) {
          visible.add(pendingGroupIndex);
          pendingGroupIndex = null;
        }
      }
    });

    return { visibleRowIndices: visible, visibleActivityCount: matchCount };
  }, [activityById, filterMonth, filterYear, normalizedSearchTerm, previewTable.rows]);
  const isFilterActive = Boolean(visibleRowIndices);
  const hasVisibleActivities = isFilterActive ? visibleActivityCount > 0 : hasSelectedActivities;

  const filteredRows = useMemo(() => {
    return previewTable.rows.filter((row, rowIndex) => {
      if (visibleRowIndices && !visibleRowIndices.has(rowIndex)) {
        return false;
      }
      return true;
    });
  }, [previewTable.rows, visibleRowIndices]);

  const rowsWithIndexes = useMemo(() => {
    let activityIndex = 0;
    return filteredRows.map(row => {
      if (row.type === 'activity') {
        return { ...row, globalIndex: activityIndex++ };
      }
      return { ...row, globalIndex: -1 };
    });
  }, [filteredRows]);

  const totalActivitiesCount = useMemo(() => {
    return filteredRows.filter(row => row.type === 'activity').length;
  }, [filteredRows]);

  const totalPages = Math.max(1, Math.ceil(totalActivitiesCount / rowsPerPage));

  useEffect(() => {
    if (currentPage > totalPages) {
      setCurrentPage(totalPages);
    }
  }, [currentPage, totalPages]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterMonth, filterYear]);

  const paginatedRows = useMemo(() => {
    const startIndex = (currentPage - 1) * rowsPerPage;
    const endIndex = startIndex + rowsPerPage;

    const result: typeof rowsWithIndexes = [];

    for (let i = 0; i < rowsWithIndexes.length; i++) {
      const row = rowsWithIndexes[i];
      if (row.type === 'activity') {
        if (row.globalIndex >= startIndex && row.globalIndex < endIndex) {
          result.push(row);
        }
      } else if (row.type === 'group') {
        let hasPageActivities = false;
        for (let j = i + 1; j < rowsWithIndexes.length; j++) {
          const nextRow = rowsWithIndexes[j];
          if (nextRow.type === 'group') {
            break;
          }
          if (
            nextRow.type === 'activity' &&
            nextRow.globalIndex >= startIndex &&
            nextRow.globalIndex < endIndex
          ) {
            hasPageActivities = true;
            break;
          }
        }
        if (hasPageActivities) {
          result.push(row);
        }
      }
    }
    return result;
  }, [rowsWithIndexes, currentPage, rowsPerPage]);
  const rkbFollowUpSections = useMemo(() => {
    if (!isRkb || !currentRkbPeriodKey) return [];

    const normalizeFollowUpItems = (activity: Activity): ActivityFollowUpItem[] => {
      const rawItems = activity.rtl_items;
      if (Array.isArray(rawItems) && rawItems.length > 0) {
        return rawItems
          .map(item => ({
            text: (item?.text || '').trim(),
            targetMonth: (item?.targetMonth || '').trim().slice(0, 7),
          }))
          .filter(item => item.text || item.targetMonth);
      }

      const fallbackText = (activity.rencana_tindak_lanjut || '').trim();
      const fallbackMonth = (activity.tanggal_tindak_lanjut || '').trim().slice(0, 7);
      return fallbackText || fallbackMonth
        ? [{ text: fallbackText, targetMonth: fallbackMonth }]
        : [];
    };

    const sourceActivities = allActivities || selectedActivities;

    return sourceActivities
      .map(activity => {
        const matchingItems = normalizeFollowUpItems(activity).filter((item, index) => {
          const itemKey = `${activity.id}::${item.targetMonth}::${index}::${item.text.trim()}`;
          const isCurrentPeriod = item.targetMonth === currentRkbPeriodKey;
          const isPastDueOpen =
            Boolean(item.targetMonth) &&
            item.targetMonth < currentRkbPeriodKey &&
            !rtlStatusMap[itemKey];

          return isCurrentPeriod || isPastDueOpen;
        });

        if (matchingItems.length === 0) return null;

        return {
          activityId: activity.id,
          activityName: activity.nama || 'Kegiatan tanpa nama',
          unitId: activity.unitId || null,
          unitName: activity.unitName || 'Unit tidak diketahui',
          terlaksana: activity.terlaksana || null,
          scheduleLabel: (() => {
            const realizedStart = getActivityRealizedStartDate(activity);
            const realizedEnd = getActivityRealizedEndDate(activity);
            if (realizedStart || realizedEnd) {
              return formatDateRangeCompact(realizedStart || undefined, realizedEnd || undefined);
            }

            const plannedStart = getActivityPlannedStartDate(activity);
            const plannedEnd = getActivityPlannedEndDate(activity);
            if (plannedStart || plannedEnd) {
              return formatDateRangeCompact(plannedStart || undefined, plannedEnd || undefined);
            }

            return '';
          })(),
          items: matchingItems.map((item, index) => ({
            ...item,
            itemKey: `${activity.id}::${item.targetMonth}::${index}::${item.text.trim()}`,
            isOverdue:
              Boolean(item.targetMonth) &&
              item.targetMonth < currentRkbPeriodKey &&
              !rtlStatusMap[`${activity.id}::${item.targetMonth}::${index}::${item.text.trim()}`],
          })),
        };
      })
      .filter(
        (
          section
        ): section is {
          activityId: string;
          activityName: string;
          terlaksana: string | null;
          scheduleLabel: string;
          items: (ActivityFollowUpItem & { itemKey: string; isOverdue: boolean })[];
          unitId: number | null;
          unitName: string;
        } => section !== null
      );
  }, [allActivities, currentRkbPeriodKey, isRkb, rtlStatusMap, selectedActivities]);
  const renderPreviewCell = (cellIndex: number, cell: string) => {
    if (cellIndex === 0) {
      return <div className="px-1.5 py-1 leading-snug whitespace-pre-line">{cell}</div>;
    }

    const cellText = cell || '';
    const isLongText = cellText && (cellText.includes('\n') || cellText.length > 50);
    const headerName = previewTable.headers[cellIndex] || 'Detail';

    if (isLongText) {
      return (
        <div
          title={`${cellText}\n\n(Klik untuk melihat selengkapnya)`}
          onClick={() => setSelectedCellText({ title: headerName, content: cellText })}
          className="group relative cursor-pointer px-1.5 py-1"
        >
          <div className="line-clamp-3 overflow-hidden text-ellipsis leading-snug whitespace-pre-line group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
            {cellText}
          </div>
          <span className="absolute bottom-0 right-1.5 text-[9px] text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity">
            🔍 lihat semua
          </span>
        </div>
      );
    }

    return <div className="px-1.5 py-1 leading-snug whitespace-pre-line">{cellText || '-'}</div>;
  };

  const renderRtlSectionsList = (sections: typeof rkbFollowUpSections) => {
    return (
      <div className="space-y-3">
        {sections.map(section => (
          <div
            key={`${documentType}-rtl-${section.activityId}`}
            className="rounded-lg border border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900/70"
          >
            <div className="flex flex-col gap-2 rounded-t-lg border-b border-slate-100 bg-slate-50 px-4 py-3 dark:border-slate-800 dark:bg-slate-800/60 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {section.activityName}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  {section.scheduleLabel ? (
                    <span className="text-[11px] font-medium text-sky-700 dark:text-sky-300">
                      {section.scheduleLabel}
                    </span>
                  ) : null}
                  {section.terlaksana ? (
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap ${
                        section.terlaksana === 'ya'
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                          : 'bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300'
                      }`}
                    >
                      {section.terlaksana === 'ya' ? 'Terlaksana' : 'Tidak terlaksana'}
                    </span>
                  ) : null}
                </div>
              </div>
            </div>
            <ol className="space-y-2 p-3 text-sm text-slate-700 dark:text-slate-200">
              {section.items.map((item, index) => (
                <li
                  key={item.itemKey}
                  className="relative grid gap-3 rounded-md border border-slate-200 bg-white px-3 py-3 dark:border-slate-700 dark:bg-slate-950/40 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="leading-snug break-words">
                      <span className="font-medium">{index + 1}.</span>{' '}
                      {item.text || 'RTL belum diisi'}
                    </div>
                    {item.isOverdue ? (
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="inline-flex items-center rounded-full bg-rose-100 px-2 py-0.5 font-semibold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                          Overdue
                        </span>
                        <span className="text-rose-700 dark:text-rose-300">
                          Target TL:{' '}
                          {formatYearMonthIndonesian(item.targetMonth) || item.targetMonth}
                        </span>
                      </div>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        flushActiveRtlNote(activeRtlNoteItemKey);
                        setRtlDraftNotes(prev => ({
                          ...prev,
                          [item.itemKey]: getRtlNoteValue(item.itemKey),
                        }));
                        setActiveRtlNoteItemKey(item.itemKey);
                        setRtlNoteSaveState(prev => ({
                          ...prev,
                          [item.itemKey]: 'idle',
                        }));
                      }}
                      className={`inline-flex max-w-[180px] items-center rounded-full border px-2 py-1 text-[11px] font-medium transition-colors ${
                        getRtlNotePreview(item.itemKey)
                          ? 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100 hover:text-sky-800 dark:border-sky-800 dark:bg-sky-950/30 dark:text-sky-300 dark:hover:bg-sky-950/50 dark:hover:text-sky-100'
                          : 'border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                      }`}
                      title={
                        getRtlNotePreview(item.itemKey)
                          ? rtlNotesMap[item.itemKey]
                          : 'Tambah catatan'
                      }
                      aria-label={
                        getRtlNotePreview(item.itemKey) ? 'Ubah catatan' : 'Tambah catatan'
                      }
                    >
                      <span className="truncate">
                        {getRtlNotePreview(item.itemKey) || 'Catatan'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleRtlStatus?.(item.itemKey)}
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                        rtlStatusMap[item.itemKey]
                          ? 'border border-emerald-500 bg-emerald-500 text-white hover:bg-emerald-600 dark:border-emerald-600 dark:bg-emerald-600 dark:text-white dark:hover:bg-emerald-700'
                          : 'border border-slate-300 bg-white text-slate-400 hover:border-slate-400 hover:text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-500 dark:hover:border-slate-600 dark:hover:text-slate-300'
                      }`}
                      title={
                        rtlStatusMap[item.itemKey]
                          ? 'Tandai belum ditindaklanjuti'
                          : 'Tandai sudah ditindaklanjuti'
                      }
                      aria-label={
                        rtlStatusMap[item.itemKey]
                          ? 'Tandai belum ditindaklanjuti'
                          : 'Tandai sudah ditindaklanjuti'
                      }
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
                          strokeWidth={2.5}
                          d="M5 13l4 4L19 7"
                        />
                      </svg>
                    </button>
                  </div>
                  {isRtlNoteEditorOpen(item.itemKey) ? (
                    <div className="absolute right-0 bottom-full z-20 mb-2 w-full max-w-sm rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-slate-900">
                      <textarea
                        value={getRtlNoteValue(item.itemKey)}
                        onChange={event => {
                          const nextValue = event.target.value;
                          setRtlDraftNotes(prev => ({
                            ...prev,
                            [item.itemKey]: nextValue,
                          }));
                          scheduleRtlNoteSave(item.itemKey, nextValue);
                        }}
                        rows={4}
                        placeholder="Tambahkan catatan"
                        className="w-full rounded-md border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs text-slate-700 placeholder:text-slate-400 focus:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-100 dark:border-slate-700 dark:bg-slate-950/60 dark:text-slate-200 dark:placeholder:text-slate-500 dark:focus:border-sky-500 dark:focus:ring-sky-950/40"
                      />
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <span className="text-[11px] text-slate-500 dark:text-slate-400">
                          {rtlNoteSaveState[item.itemKey] === 'saving'
                            ? 'Menyimpan...'
                            : rtlNoteSaveState[item.itemKey] === 'saved'
                              ? 'Tersimpan'
                              : rtlNoteSaveState[item.itemKey] === 'error'
                                ? 'Gagal menyimpan'
                                : 'Autosave aktif'}
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setRtlDraftNotes(prev => ({
                                ...prev,
                                [item.itemKey]: '',
                              }));
                              persistRtlNote(item.itemKey, '');
                              setActiveRtlNoteItemKey(null);
                            }}
                            className="inline-flex items-center rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                          >
                            Hapus
                          </button>
                          <button
                            type="button"
                            onClick={() => closeRtlNoteEditor(item.itemKey)}
                            className="inline-flex items-center rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                          >
                            Tutup
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>
    );
  };

  return (
    <div className="p-0">
      <div className="app-table mt-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
        {hasVisibleActivities ? (
          <>
            {/* Top scrollbar helper */}
            <div
              ref={topScrollRef}
              onScroll={handleTopScroll}
              className="overflow-x-auto border-b border-slate-100 bg-slate-50/50 dark:border-slate-800/80 dark:bg-slate-900/20 [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-200 dark:[&::-webkit-scrollbar-thumb]:bg-slate-800 hover:[&::-webkit-scrollbar-thumb]:bg-slate-300 dark:hover:[&::-webkit-scrollbar-thumb]:bg-slate-700"
            >
              <div style={{ width: isRkb ? '1360px' : '1890px', height: '1px' }} />
            </div>

            <div
              ref={tableContainerRef}
              onScroll={handleTableScroll}
              className="overflow-x-auto [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar-track]:bg-transparent [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-slate-200 dark:[&::-webkit-scrollbar-thumb]:bg-slate-800 hover:[&::-webkit-scrollbar-thumb]:bg-slate-300 dark:hover:[&::-webkit-scrollbar-thumb]:bg-slate-700"
            >
              <table
                className={`${previewMinWidthClass} w-full divide-y divide-slate-200 dark:divide-slate-700`}
              >
              <thead className="sticky top-0 z-10 bg-slate-950">
                <tr>
                  {showRowActions && (
                    <th className="sticky top-0 left-0 z-30 w-10 bg-slate-950 px-2 py-3 text-center text-xs font-semibold uppercase tracking-wide text-white whitespace-nowrap">
                      Hapus
                    </th>
                  )}
                  {showRowActions && (
                    <th className="sticky top-0 left-10 z-30 w-12 bg-slate-950 px-2 py-3 text-center text-xs font-semibold uppercase tracking-wide text-white whitespace-nowrap">
                      Edit
                    </th>
                  )}
                  {previewTable.headers.map((header, headerIndex) => {
                    const isSticky = headerIndex <= 1;
                    return (
                      <th
                        key={`${documentType}-${header}`}
                        style={getStickyColumnStyles(headerIndex)}
                        className={`sticky top-0 bg-slate-950 px-3 py-3 text-left text-xs font-semibold uppercase tracking-wide text-white whitespace-nowrap ${
                          isSticky
                            ? `z-30 ${headerIndex === 1 ? 'border-r border-slate-800' : ''}`
                            : 'z-20'
                        } ${getPreviewColumnWidthClass(headerIndex)}`}
                      >
                        {header}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {(() => {
                  let visibleRowNumber = (currentPage - 1) * rowsPerPage + 1;

                  return paginatedRows.map((row, rowIndex) => {
                    let currentVisibleNumber = 0;
                    if (row.type === 'activity') {
                      currentVisibleNumber = visibleRowNumber++;
                    }

                    return row.type === 'group' ? (
                      <tr
                        key={`${documentType}-group-${row.label}-${rowIndex}`}
                        className="bg-slate-100 dark:bg-slate-800/80"
                      >
                        <td
                          colSpan={previewTable.headers.length + (showRowActions ? 2 : 0)}
                          className="px-3 py-2 text-sm font-semibold text-slate-900 dark:text-slate-100"
                        >
                          {row.label}
                        </td>
                      </tr>
                    ) : (
                      <tr
                        key={`${documentType}-row-${row.activityId}`}
                        className="odd:bg-white even:bg-slate-50 dark:odd:bg-slate-900 dark:even:bg-slate-800/50"
                      >
                        {(() => {
                          const isLocked = lockedActivityIdSet.has(row.activityId);

                          return (
                            <>
                              {showRowActions && (
                                <td className="sticky left-0 z-[2] bg-inherit px-2 py-2 text-center align-top text-sm text-slate-800 dark:text-slate-100">
                                  <button
                                    type="button"
                                    disabled={isLocked}
                                    onClick={() => {
                                      if (isLocked) return;
                                      onToggleActivity(documentType, row.activityId);
                                    }}
                                    className={`inline-flex h-7 w-7 items-center justify-center rounded-md border ${
                                      isLocked
                                        ? 'cursor-not-allowed border-amber-200 bg-amber-50 text-amber-600 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300'
                                        : 'border-slate-200 text-slate-500 hover:border-red-200 hover:text-red-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-red-900/60 dark:hover:text-red-400'
                                    }`}
                                    aria-label={
                                      isLocked
                                        ? `Kegiatan dari RKB wajib tetap ada di ${documentLabel}`
                                        : `Hapus kegiatan dari ${documentLabel}`
                                    }
                                    title={
                                      isLocked
                                        ? `Kegiatan dari RKB wajib tetap ada di ${documentLabel}`
                                        : `Hapus dari ${documentLabel}`
                                    }
                                  >
                                    {isLocked ? (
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
                                          d="M12 11c1.657 0 3-1.343 3-3S13.657 5 12 5 9 6.343 9 8s1.343 3 3 3z"
                                        />
                                        <path
                                          strokeLinecap="round"
                                          strokeLinejoin="round"
                                          strokeWidth={2}
                                          d="M7 11V9a5 5 0 0110 0v2m-8 0h6a2 2 0 012 2v4a2 2 0 01-2 2H9a2 2 0 01-2-2v-4a2 2 0 012-2z"
                                        />
                                      </svg>
                                    ) : (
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
                                          d="M6 18L18 6M6 6l12 12"
                                        />
                                      </svg>
                                    )}
                                  </button>
                                </td>
                              )}
                              {showRowActions && (
                                <td className="sticky left-10 z-[2] bg-inherit px-2 py-2 text-center align-top text-sm text-slate-800 dark:text-slate-100">
                                  <button
                                    type="button"
                                    onClick={() => {}}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 text-slate-500 hover:border-blue-200 hover:text-blue-600 dark:border-slate-700 dark:text-slate-400 dark:hover:border-blue-900/60 dark:hover:text-blue-400"
                                    aria-label={`Edit kegiatan ${documentLabel}`}
                                    title="Edit"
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
                                        d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"
                                      />
                                      <path
                                        strokeLinecap="round"
                                        strokeLinejoin="round"
                                        strokeWidth={2}
                                        d="M18.5 2.5a2.121 2.121 0 113 3L12 15l-4 1 1-4 9.5-9.5z"
                                      />
                                    </svg>
                                  </button>
                                </td>
                              )}
                            </>
                          );
                        })()}
                        {row.cells.map((cell, cellIndex) => {
                          const cellContent = cellIndex === 0 ? `${currentVisibleNumber}.` : cell;
                          const isSticky = cellIndex <= 1;
                          return (
                            <td
                              key={`${documentType}-${row.activityId}-${cellIndex}`}
                              style={getStickyColumnStyles(cellIndex)}
                              className={`px-2 py-2 text-sm text-slate-800 align-top dark:text-slate-100 ${
                                isSticky
                                  ? `sticky bg-inherit z-[2] ${cellIndex === 0 ? 'text-center' : ''} ${
                                      cellIndex === 1
                                        ? 'border-r border-slate-200 dark:border-slate-800/80 shadow-[1px_0_0_0_rgba(0,0,0,0.05)] dark:shadow-[1px_0_0_0_rgba(255,255,255,0.05)]'
                                        : ''
                                    }`
                                  : ''
                              } ${getPreviewColumnWidthClass(cellIndex)}`}
                            >
                              {renderPreviewCell(cellIndex, cellContent)}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
            
            {/* Pagination Controls */}
            {totalActivitiesCount > 0 && (
              <div className="flex flex-col justify-between gap-3 border-t border-slate-100 bg-slate-50/50 p-3 dark:border-slate-800/50 dark:bg-slate-900/30 sm:flex-row sm:items-center">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Menampilkan <span className="font-medium text-slate-900 dark:text-white">{(currentPage - 1) * rowsPerPage + 1}</span> hingga{' '}
                  <span className="font-medium text-slate-900 dark:text-white">
                    {Math.min(currentPage * rowsPerPage, totalActivitiesCount)}
                  </span>{' '}
                  dari <span className="font-medium text-slate-900 dark:text-white">{totalActivitiesCount}</span> kegiatan
                </p>
                <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                  <div className="flex items-center space-x-2">
                    <span className="text-xs text-slate-500 dark:text-slate-400">Baris per halaman:</span>
                    <select
                      value={rowsPerPage}
                      onChange={e => {
                        setRowsPerPage(Number(e.target.value));
                        setCurrentPage(1);
                      }}
                      className="app-input h-8 rounded-md bg-white px-2 py-0.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 dark:bg-slate-950"
                    >
                      {[10, 25, 50, 100].map(size => (
                        <option key={size} value={size}>
                          {size}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center space-x-2">
                    <button
                      type="button"
                      onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
                      disabled={currentPage === 1}
                      className={`inline-flex h-8 items-center justify-center rounded-md border px-3 text-xs font-medium transition-colors ${
                        currentPage === 1
                          ? 'cursor-not-allowed border-slate-100 text-slate-300 dark:border-slate-800/80 dark:text-slate-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-900'
                      }`}
                    >
                      Sebelumnya
                    </button>
                    <span className="text-xs text-slate-600 dark:text-slate-400">
                      Halaman <span className="font-medium text-slate-900 dark:text-white">{currentPage}</span> dari{' '}
                      <span className="font-medium text-slate-900 dark:text-white">{totalPages}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
                      disabled={currentPage === totalPages}
                      className={`inline-flex h-8 items-center justify-center rounded-md border px-3 text-xs font-medium transition-colors ${
                        currentPage === totalPages
                          ? 'cursor-not-allowed border-slate-100 text-slate-300 dark:border-slate-800/80 dark:text-slate-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-900'
                      }`}
                    >
                      Selanjutnya
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Hint for shift + scroll */}
          <div className="flex items-center gap-1.5 border-t border-slate-100 bg-slate-50/40 px-3 py-1.5 text-[11px] text-slate-500 dark:border-slate-850 dark:bg-slate-900/10">
            <svg
              className="h-3.5 w-3.5 text-blue-500 dark:text-blue-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <span>
              <strong>Tips:</strong> Anda juga bisa menekan tombol{' '}
              <kbd className="inline-block rounded border border-slate-300 bg-slate-100 px-1 text-[10px] font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-850 dark:text-slate-200">
                Shift
              </kbd>{' '}
              + scroll mouse pada area tabel untuk menggeser secara horizontal.
            </span>
          </div>
        </>
        ) : (
          <div className="px-6 py-16 text-center">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {isFilterActive
                ? `Tidak ada kegiatan ${documentLabel} pada bulan ini.`
                : `Belum ada kegiatan di ${documentLabel}.`}
            </p>
          </div>
        )}
      </div>

      {isRkb && currentRkbPeriodKey ? (
        <div className="app-surface mt-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-700 dark:bg-slate-900/70">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Rencana Tindak Lanjut
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Periode {formatYearMonthIndonesian(currentRkbPeriodKey) || currentRkbPeriodKey}.
              </p>
            </div>
            {!isGlobalView && rkbFollowUpSections.length > 0 && (
              <button
                type="button"
                disabled={isGeneratingRtlPdf}
                onClick={async () => {
                  setIsGeneratingRtlPdf(true);
                  try {
                    const blob = await generateRtlDocumentPdf(
                      currentRkbPeriodKey,
                      rkbFollowUpSections,
                      rtlStatusMap,
                      rtlNotesMap
                    );
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    link.href = url;
                    link.download = `RTL_${currentRkbPeriodKey}.pdf`;
                    document.body.appendChild(link);
                    link.click();
                    document.body.removeChild(link);
                    URL.revokeObjectURL(url);
                  } catch (error) {
                    console.error('Error generating RTL PDF:', error);
                    alert('Terjadi kesalahan saat membuat PDF RTL.');
                  } finally {
                    setIsGeneratingRtlPdf(false);
                  }
                }}
                className={`inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-semibold transition-colors ${
                  isGeneratingRtlPdf
                    ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-500'
                    : 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-900/50 dark:bg-blue-900/20 dark:text-blue-300 dark:hover:bg-blue-900/40'
                }`}
              >
                {isGeneratingRtlPdf ? (
                  <>
                    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none">
                      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                    </svg>
                    Membuat PDF...
                  </>
                ) : (
                  <>
                    <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    Unduh RTL
                  </>
                )}
              </button>
            )}
          </div>

          {isGlobalView ? (
            rkbFollowUpSections.length > 0 ? (
              <div className="mt-4 space-y-3">
                {(() => {
                  const summaryMap = new Map<number, { unitName: string; count: number; sections: typeof rkbFollowUpSections }>();
                  rkbFollowUpSections.forEach(section => {
                    if (!section.unitId) return;
                    const existing = summaryMap.get(section.unitId) || { unitName: section.unitName, count: 0, sections: [] };
                    existing.count += section.items.length;
                    existing.sections.push(section);
                    summaryMap.set(section.unitId, existing);
                  });
                  return Array.from(summaryMap.entries()).map(([unitId, data]) => (
                    <div
                      key={unitId}
                      className={`rounded-xl border transition-colors ${
                        expandedSummaryUnitId === unitId
                          ? 'border-blue-300 bg-white shadow-sm dark:border-blue-800 dark:bg-slate-900/60'
                          : 'border-slate-200 bg-slate-50 hover:border-blue-300 hover:bg-blue-50/50 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-blue-900 dark:hover:bg-blue-900/20'
                      }`}
                    >
                      <button
                        onClick={() => setExpandedSummaryUnitId(prev => (prev === unitId ? null : unitId))}
                        className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors"
                      >
                        <div className="flex flex-col gap-1">
                          <div className={`text-sm font-semibold transition-colors ${
                            expandedSummaryUnitId === unitId
                              ? 'text-blue-700 dark:text-blue-400'
                              : 'text-slate-800 dark:text-slate-200 group-hover:text-blue-700 dark:group-hover:text-blue-400'
                          }`}>
                            {data.unitName}
                          </div>
                          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            {data.count} Rencana Tindak Lanjut
                          </div>
                        </div>
                        <svg
                          className={`h-5 w-5 text-slate-400 transition-transform duration-200 ${
                            expandedSummaryUnitId === unitId ? 'rotate-180 text-blue-500' : ''
                          }`}
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                        </svg>
                      </button>
                      {expandedSummaryUnitId === unitId && (
                        <div className="border-t border-slate-100 p-4 dark:border-slate-800">
                          {renderRtlSectionsList(data.sections)}
                        </div>
                      )}
                    </div>
                  ));
                })()}
              </div>
            ) : (
              <div className="mt-3 rounded-lg border border-dashed border-slate-300 px-4 py-4 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
                Belum ada RTL untuk periode ini dari semua unit.
              </div>
            )
          ) : rkbFollowUpSections.length > 0 ? (
            <div className="mt-3">
              {renderRtlSectionsList(rkbFollowUpSections)}
            </div>
          ) : (
            <div className="mt-3 rounded-lg border border-dashed border-slate-300 px-4 py-4 text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">
              Belum ada RTL untuk periode ini.
            </div>
          )}
        </div>
      ) : null}

      {/* Detail Cell Modal */}
      {selectedCellText && (
        <div 
          onClick={() => setSelectedCellText(null)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in"
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900"
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Detail {selectedCellText.title}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedCellText(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            {/* Content */}
            <div className="max-h-[60vh] overflow-y-auto p-4 text-sm text-slate-700 dark:text-slate-200 whitespace-pre-line leading-relaxed">
              {selectedCellText.content}
            </div>
            {/* Footer */}
            <div className="flex justify-end border-t border-slate-100 px-4 py-3 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/20">
              <button
                type="button"
                onClick={() => setSelectedCellText(null)}
                className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-500 transition-colors"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default ActivityDocumentTab;
