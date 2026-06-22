import React, { useState, useMemo, useEffect } from 'react';

interface HistoryItem {
  id: string;
  reportDate: string | null;
  createdAt: string;
  reportType?: string | null;
}

interface DateInfo {
  items: HistoryItem[];
  hasSP2D: boolean;
  hasAkrual: boolean;
}

interface HistoryCalendarProps {
  items: HistoryItem[];
  onSelectDate: (date: Date, items: HistoryItem[]) => void;
  selectedDate?: Date | null;
  initialYear?: number; // Year to show when calendar opens
  initialMonth?: number; // Month (0-11) to show when calendar opens
}

const DAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
const MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export const HistoryCalendar: React.FC<HistoryCalendarProps> = ({
  items,
  onSelectDate,
  selectedDate,
  initialYear,
  initialMonth,
}) => {
  // Initialize with initialYear/initialMonth or current date
  const getInitialDate = () => {
    if (initialYear !== undefined) {
      // Use initialMonth if provided, otherwise use current month
      const month = initialMonth !== undefined ? initialMonth : new Date().getMonth();
      return new Date(initialYear, month, 1);
    }
    return new Date();
  };

  const [currentDate, setCurrentDate] = useState(getInitialDate);

  // Update calendar when initialYear or initialMonth changes
  useEffect(() => {
    if (initialYear !== undefined) {
      const month = initialMonth !== undefined ? initialMonth : new Date().getMonth();
      setCurrentDate(new Date(initialYear, month, 1));
    }
  }, [initialYear, initialMonth]);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, DateInfo>();
    items.forEach(item => {
      let dateStr = '';
      if (item.reportDate) {
        const parts = item.reportDate.split('-');
        if (parts.length === 3) {
          const y = parseInt(parts[0], 10);
          const m = parseInt(parts[1], 10) - 1;
          const d = parseInt(parts[2], 10);
          dateStr = new Date(y, m, d).toDateString();
        }
      }
      if (!dateStr) {
        dateStr = new Date(item.createdAt).toDateString();
      }

      if (!map.has(dateStr)) {
        map.set(dateStr, { items: [], hasSP2D: false, hasAkrual: false });
      }
      const dateInfo = map.get(dateStr)!;
      dateInfo.items.push(item);

      // Check report type
      const type = (item.reportType || '').toUpperCase();
      if (type === 'SP2D') {
        dateInfo.hasSP2D = true;
      } else if (type === 'AKRUAL') {
        dateInfo.hasAkrual = true;
      }
    });
    return map;
  }, [items]);

  const getDaysInMonth = (date: Date) => {
    const year = date.getFullYear();
    const month = date.getMonth();
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();
    const startingDay = firstDay.getDay(); // 0 = Sunday

    const days: (Date | null)[] = [];

    // Add empty slots for previous month
    for (let i = 0; i < startingDay; i++) {
      days.push(null);
    }

    // Add days of current month
    for (let i = 1; i <= daysInMonth; i++) {
      days.push(new Date(year, month, i));
    }

    return days;
  };

  const days = getDaysInMonth(currentDate);

  // Check if we can navigate to previous/next month based on initialYear restriction
  const canGoPrevMonth = !initialYear || currentDate.getMonth() > 0;
  const canGoNextMonth = !initialYear || currentDate.getMonth() < 11;

  const handlePrevMonth = () => {
    if (!canGoPrevMonth) return;
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() - 1));
  };

  const handleNextMonth = () => {
    if (!canGoNextMonth) return;
    setCurrentDate(new Date(currentDate.getFullYear(), currentDate.getMonth() + 1));
  };

  const isSameDay = (d1: Date, d2: Date) => {
    return d1.toDateString() === d2.toDateString();
  };

  return (
    <div className="app-surface-subtle rounded-xl p-4">
      {/* Header */}
      <div className="flex justify-between items-center mb-4">
        <button
          type="button"
          onClick={handlePrevMonth}
          disabled={!canGoPrevMonth}
          className={`rounded-full p-1 transition-colors ${
            canGoPrevMonth
              ? 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80'
              : 'cursor-not-allowed text-slate-300 dark:text-slate-600'
          }`}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M15 19l-7-7 7-7"
            />
          </svg>
        </button>
        <span className="font-semibold text-slate-800 dark:text-slate-100">
          {MONTHS[currentDate.getMonth()]} {currentDate.getFullYear()}
        </span>
        <button
          type="button"
          onClick={handleNextMonth}
          disabled={!canGoNextMonth}
          className={`rounded-full p-1 transition-colors ${
            canGoNextMonth
              ? 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80'
              : 'cursor-not-allowed text-slate-300 dark:text-slate-600'
          }`}
        >
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
          </svg>
        </button>
      </div>

      {/* Days Header */}
      <div className="grid grid-cols-7 gap-1 mb-2">
        {DAYS.map(day => (
          <div
            key={day}
            className="py-1 text-center text-xs font-medium text-slate-500 dark:text-slate-400"
          >
            {day}
          </div>
        ))}
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7 gap-1">
        {days.map((date, index) => {
          if (!date) return <div key={`empty-${index}`} className="h-10 w-10" />;

          const dateInfo = itemsByDate.get(date.toDateString());
          const hasData = !!dateInfo;
          const isSelected = selectedDate && isSameDay(date, selectedDate);
          const isToday = isSameDay(date, new Date());

          // Determine tooltip text
          let tooltipText = '';
          if (dateInfo) {
            const types = [];
            if (dateInfo.hasSP2D) types.push('SP2D');
            if (dateInfo.hasAkrual) types.push('Akrual');
            tooltipText = types.length > 0 ? types.join(' & ') : 'Data';
          }

          return (
            <button
              type="button"
              key={date.toISOString()}
              onClick={() => hasData && onSelectDate(date, dateInfo?.items ?? [])}
              disabled={!hasData}
              title={hasData ? tooltipText : undefined}
              className={`
                relative flex h-10 w-10 flex-col items-center justify-center rounded-xl transition-all
                ${isSelected ? 'bg-indigo-600 text-white shadow-md shadow-indigo-500/20' : ''}
                ${
                  !isSelected && hasData
                    ? 'cursor-pointer font-medium text-slate-900 hover:bg-slate-100 dark:text-slate-100 dark:hover:bg-slate-800/80'
                    : ''
                }
                ${
                  !isSelected && !hasData ? 'cursor-default text-slate-400/50 dark:text-slate-600' : ''
                }
                ${isToday && !isSelected ? 'ring-2 ring-inset ring-indigo-200 dark:ring-indigo-500/40' : ''}
              `}
            >
              <span className="text-sm">{date.getDate()}</span>
              {hasData && !isSelected && dateInfo && (
                <div className="flex gap-0.5 mt-0.5">
                  {dateInfo.hasSP2D && (
                    <span className="w-1.5 h-1.5 bg-blue-500 rounded-full"></span>
                  )}
                  {dateInfo.hasAkrual && (
                    <span className="w-1.5 h-1.5 bg-green-500 rounded-full"></span>
                  )}
                  {!dateInfo.hasSP2D && !dateInfo.hasAkrual && (
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400 dark:bg-slate-500"></span>
                  )}
                </div>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-xs text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-blue-500"></span>
          <span>SP2D</span>
        </div>
        <div className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full bg-green-500"></span>
          <span>Akrual</span>
        </div>
        <div className="flex items-center gap-1">
          <span className="h-2 w-2 rounded-full border border-indigo-300 dark:border-indigo-500/50"></span>
          <span>Hari Ini</span>
        </div>
      </div>
    </div>
  );
};
