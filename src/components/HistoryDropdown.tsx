import React, { useRef, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { HistoryCalendar } from './HistoryCalendar';

interface HistoryItem {
  id: string;
  fileName: string;
  formattedDate: string;
  createdAt: string;
  reportType: string | null;
  reportDate: string | null;
  isAdminUpload?: boolean;
}

interface HistoryDropdownProps {
  items: HistoryItem[];
  label: string;
  onLoadHistory: (id: string) => void;
  onDeleteHistory: (id: string) => void;
  onRefresh: () => void;
  enableCalendar?: boolean;
  allowDelete?: boolean;
  forceCalendar?: boolean;
  initialYear?: number; // Year to show when calendar opens
  initialMonth?: number; // Month (0-11) to show when calendar opens
}

const HistoryDropdown: React.FC<HistoryDropdownProps> = ({
  items,
  label,
  onLoadHistory,
  onDeleteHistory,
  onRefresh,
  enableCalendar = false,
  allowDelete = false,
  forceCalendar = false,
  initialYear,
  initialMonth,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [expandedMonths, setExpandedMonths] = useState<Set<string>>(new Set());
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>(
    forceCalendar ? 'calendar' : 'list'
  );
  const [selectedDate, setSelectedDate] = useState<Date | null>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [menuPosition, setMenuPosition] = useState<{ top: number; left: number } | null>(null);

  const updateMenuPosition = () => {
    if (!dropdownRef.current) return;

    const triggerRect = dropdownRef.current.getBoundingClientRect();
    const menuWidth = 320;
    const viewportPadding = 12;
    const left = Math.min(
      Math.max(triggerRect.right - menuWidth, viewportPadding),
      window.innerWidth - menuWidth - viewportPadding
    );
    const top = triggerRect.bottom + 8;

    setMenuPosition({ top, left });
  };

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      const isTriggerClick = dropdownRef.current?.contains(target);
      const isMenuClick = menuRef.current?.contains(target);

      if (!isTriggerClick && !isMenuClick) {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    updateMenuPosition();
    window.addEventListener('resize', updateMenuPosition);
    window.addEventListener('scroll', updateMenuPosition, true);

    return () => {
      window.removeEventListener('resize', updateMenuPosition);
      window.removeEventListener('scroll', updateMenuPosition, true);
    };
  }, [isOpen]);

  // Helper to parse date to a local Date object timezone-safely
  const getLocalDate = (item: HistoryItem) => {
    if (item.reportDate) {
      const parts = item.reportDate.split('-');
      if (parts.length === 3) {
        const y = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10) - 1;
        const d = parseInt(parts[2], 10);
        return new Date(y, m, d);
      }
    }
    return new Date(item.createdAt);
  };

  // Group items by month-year
  const groupItemsByMonth = (historyItems: HistoryItem[]) => {
    const groups: { [key: string]: HistoryItem[] } = {};
    historyItems.forEach(item => {
      const date = getLocalDate(item);
      const key = date.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
      if (!groups[key]) {
        groups[key] = [];
      }
      groups[key].push(item);
    });
    return groups;
  };

  // Group items by exact date within a month
  const groupItemsByDate = (historyItems: HistoryItem[]) => {
    const monthGroups: { [monthKey: string]: { [dateKey: string]: HistoryItem[] } } = {};

    historyItems.forEach(item => {
      const date = getLocalDate(item);
      const monthKey = date.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
      const dateKey = date.toLocaleDateString('id-ID', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });

      if (!monthGroups[monthKey]) {
        monthGroups[monthKey] = {};
      }
      if (!monthGroups[monthKey][dateKey]) {
        monthGroups[monthKey][dateKey] = [];
      }
      monthGroups[monthKey][dateKey].push(item);
    });

    return monthGroups;
  };

  // Initialize expanded months with the first month of items
  useEffect(() => {
    if (isOpen && items.length > 0 && expandedMonths.size === 0) {
      const grouped = groupItemsByMonth(items);
      const firstMonth = Object.keys(grouped)[0];
      if (firstMonth) {
        setExpandedMonths(new Set([firstMonth]));
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const toggleMonth = (month: string) => {
    setExpandedMonths(prev => {
      const newSet = new Set(prev);
      if (newSet.has(month)) {
        newSet.delete(month);
      } else {
        newSet.add(month);
      }
      return newSet;
    });
  };

  const handleToggle = () => {
    if (!isOpen) {
      onRefresh();
      updateMenuPosition();
    }
    setIsOpen(!isOpen);
  };

  const handleDateSelect = (date: Date, calendarItems?: HistoryItem[]) => {
    setSelectedDate(date);
    const dateItems =
      calendarItems && calendarItems.length > 0
        ? calendarItems
        : items.filter(item => {
            return getLocalDate(item).toDateString() === date.toDateString();
          });

    if (dateItems.length > 0) {
      // Sort items: Akrual first, then by creation time (newest first)
      const sortedItems = [...dateItems].sort((a, b) => {
        const typeA = (a.reportType || '').toUpperCase();
        const typeB = (b.reportType || '').toUpperCase();

        // Priority 1: Report Type (Akrual > SP2D)
        if (typeA === 'AKRUAL' && typeB !== 'AKRUAL') return -1;
        if (typeA !== 'AKRUAL' && typeB === 'AKRUAL') return 1;

        // Priority 2: Creation Time (Newest first)
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });

      // Load the first item (highest priority)
      onLoadHistory(sortedItems[0].id);
      setIsOpen(false);
    }
  };

  const renderList = () => {
    if (items.length === 0) {
      return (
        <div className="px-4 py-3 text-sm text-slate-500 dark:text-slate-400">
          Tidak ada riwayat
        </div>
      );
    }

    return (
      <div className="mb-2">
        {enableCalendar && !forceCalendar && (
          <div className="app-surface-subtle flex items-center justify-between border-b px-4 py-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Tampilan
            </div>
            <div className="flex rounded-md bg-slate-200/80 p-0.5 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`rounded p-1 transition-colors ${
                  viewMode === 'list'
                    ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-700 dark:text-indigo-300'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
                title="List View"
              >
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M4 6h16M4 12h16M4 18h16"
                  />
                </svg>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                className={`rounded p-1 transition-colors ${
                  viewMode === 'calendar'
                    ? 'bg-white text-indigo-600 shadow-sm dark:bg-slate-700 dark:text-indigo-300'
                    : 'text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
                title="Calendar View"
              >
                <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                  />
                </svg>
              </button>
            </div>
          </div>
        )}

        {(enableCalendar && viewMode === 'calendar') || forceCalendar ? (
          <div className="px-2 py-2">
            <HistoryCalendar
              items={items}
              onSelectDate={handleDateSelect}
              selectedDate={selectedDate}
              initialYear={initialYear}
              initialMonth={initialMonth}
            />
          </div>
        ) : (
          (() => {
            const dateGrouped = groupItemsByDate(items);
            return Object.entries(dateGrouped).map(([month, dateGroups]) => (
              <div
                key={month}
                className="border-b border-slate-200/70 last:border-0 dark:border-slate-800"
              >
                <button
                  type="button"
                  onClick={() => toggleMonth(month)}
                  className="app-surface-subtle flex w-full items-center justify-between px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80"
                >
                  <span>{month}</span>
                  <svg
                    className={`w-3 h-3 transition-transform ${expandedMonths.has(month) ? 'rotate-180' : ''}`}
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M19 9l-7 7-7-7"
                    />
                  </svg>
                </button>
                {expandedMonths.has(month) && (
                  <div>
                    {Object.entries(dateGroups).map(([dateKey, dateItems]) => {
                      // Get unique report types for this date, sorted with Akrual first
                      const reportTypes = [
                        ...new Set(dateItems.map(item => item.reportType || 'Laporan')),
                      ].sort((a, b) => {
                        if (a === 'Akrual' && b !== 'Akrual') return -1;
                        if (a !== 'Akrual' && b === 'Akrual') return 1;
                        return 0;
                      });
                      const reportTypeLabel = reportTypes.join(', ');

                      // Find the best item to load (Akrual first, then newest)
                      const sortedItems = [...dateItems].sort((a, b) => {
                        const typeA = (a.reportType || '').toUpperCase();
                        const typeB = (b.reportType || '').toUpperCase();

                        if (typeA === 'AKRUAL' && typeB !== 'AKRUAL') return -1;
                        if (typeA !== 'AKRUAL' && typeB === 'AKRUAL') return 1;
                        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
                      });
                      const itemToLoad = sortedItems[0];

                      return (
                        <div key={`${dateKey}-${itemToLoad.id}`} className="group relative">
                          <button
                            type="button"
                            onClick={() => {
                              onLoadHistory(itemToLoad.id);
                              setIsOpen(false);
                            }}
                            className="block w-full pr-8 px-4 py-2.5 text-left text-sm text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-200 dark:hover:bg-slate-800/80 dark:hover:text-slate-50"
                          >
                            <div className="font-medium">
                              {reportTypeLabel} {dateKey}
                            </div>
                          </button>
                          {allowDelete && (
                            <div
                              className="absolute right-2 top-1/2 -translate-y-1/2 z-50"
                              onClick={async e => {
                                e.stopPropagation();
                                e.preventDefault();

                                // Delete all reports for this date
                                for (const item of dateItems) {
                                  await onDeleteHistory(item.id);
                                }
                              }}
                            >
                              <button
                                type="button"
                                className="rounded p-1 text-slate-400 opacity-0 transition-opacity hover:bg-red-50 hover:text-red-500 focus:opacity-100 focus:outline-none group-hover:opacity-100 dark:text-slate-500 dark:hover:bg-red-500/10 dark:hover:text-red-300"
                                title="Hapus dari riwayat"
                              >
                                <svg
                                  className="w-4 h-4"
                                  fill="none"
                                  stroke="currentColor"
                                  viewBox="0 0 24 24"
                                  xmlns="http://www.w3.org/2000/svg"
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
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ));
          })()
        )}
      </div>
    );
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button
        type="button"
        onClick={handleToggle}
        className="app-surface-subtle flex items-center space-x-1 rounded-md px-3 py-1.5 text-xs text-slate-600 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80"
      >
        <span>{label}</span>
        <svg
          className={`w-3 h-3 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          xmlns="http://www.w3.org/2000/svg"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {isOpen &&
        createPortal(
        <>
          <div className="fixed inset-0 z-40" onClick={() => setIsOpen(false)} />
          <div
            ref={menuRef}
            className="app-modal fixed z-50 w-80 overflow-hidden rounded-xl border border-slate-200 shadow-2xl dark:border-slate-700"
            style={{
              top: menuPosition?.top ?? 0,
              left: menuPosition?.left ?? 12,
            }}
          >
            <div className="py-1 max-h-[500px] overflow-y-auto">{renderList()}</div>
          </div>
        </>,
        document.body
        )}
    </div>
  );
};

export default HistoryDropdown;
