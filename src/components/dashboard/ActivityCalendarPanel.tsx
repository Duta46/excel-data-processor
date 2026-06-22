import React, { useState, useMemo, useRef } from 'react';
import { Activity } from '@/types';
import { formatCurrency } from '@/utils/formatUtils';
import { getActivityPlannedStartDate } from '@/utils/activitySchedule';
import { useAuth } from '@/contexts/AuthContext';

interface ActivityCalendarPanelProps {
  activities: Activity[];
  formatActivityDate: (date?: string) => string;
  onActivityClick: (activity: Activity) => void;
  calendarYear?: number;
  calendarMonth?: number;
  onNavigate?: (year: number, month: number) => void;
}

interface CalendarDay {
  date: Date;
  isCurrentMonth: boolean;
  activities: Activity[];
  isToday: boolean;
}

const getDateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const parseActivityDate = (value?: string): Date | null => {
  if (!value) return null;

  // Handle plain YYYY-MM-DD without timezone shift.
  const yyyyMmDdMatch = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (yyyyMmDdMatch) {
    const year = Number(yyyyMmDdMatch[1]);
    const month = Number(yyyyMmDdMatch[2]) - 1;
    const day = Number(yyyyMmDdMatch[3]);
    const date = new Date(year, month, day);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const isUnitHostedActivity = (activity: Activity, fallbackUnitName?: string | null) => {
  const normalizedPenyelenggara = (activity.penyelenggara || '').trim().toLowerCase();
  const normalizedUnitName = (activity.unitName || fallbackUnitName || '').trim().toLowerCase();

  if (!normalizedPenyelenggara || !normalizedUnitName) {
    return false;
  }

  return normalizedPenyelenggara === normalizedUnitName;
};

const ActivityCalendarPanel: React.FC<ActivityCalendarPanelProps> = ({
  activities,
  onActivityClick,
  calendarYear,
  calendarMonth,
  onNavigate,
}) => {
  const { user } = useAuth();
  const [internalDate, setInternalDate] = useState(new Date());

  const currentYear = calendarYear ?? internalDate.getFullYear();
  const currentMonth = calendarMonth ?? internalDate.getMonth();
  const currentDate = useMemo(
    () => new Date(currentYear, currentMonth, 1),
    [currentMonth, currentYear]
  );

  const [selectedDate, setSelectedDate] = useState<Date | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const [hoveredDay, setHoveredDay] = useState<CalendarDay | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ top: number; left: number } | null>(null);
  const [arrowOffset, setArrowOffset] = useState<number | null>(null);

  const handleMouseEnter = (e: React.MouseEvent<HTMLDivElement>, day: CalendarDay) => {
    if (day.activities.length === 0) return;
    
    setHoveredDay(day);
    
    if (containerRef.current) {
      const cellRect = e.currentTarget.getBoundingClientRect();
      const containerRect = containerRef.current.getBoundingClientRect();
      
      const cellCenter = cellRect.left - containerRect.left + cellRect.width / 2;
      const cellTop = cellRect.top - containerRect.top;
      
      const tooltipWidth = 288; // w-72 matches 288px
      const minLeft = tooltipWidth / 2 + 8;
      const maxLeft = containerRect.width - tooltipWidth / 2 - 8;
      
      let clampedLeft = cellCenter;
      if (clampedLeft < minLeft) {
        clampedLeft = minLeft;
      } else if (clampedLeft > maxLeft) {
        clampedLeft = maxLeft;
      }
      
      const tooltipLeftEdge = clampedLeft - tooltipWidth / 2;
      let arrowLeft = cellCenter - tooltipLeftEdge;
      
      // Clamp arrow to keep it within tooltip bounds (min 16px from edges)
      const minArrow = 16;
      const maxArrow = tooltipWidth - 16;
      if (arrowLeft < minArrow) {
        arrowLeft = minArrow;
      } else if (arrowLeft > maxArrow) {
        arrowLeft = maxArrow;
      }
      
      setTooltipPos({ top: cellTop, left: clampedLeft });
      setArrowOffset(arrowLeft);
    }
  };

  const handleMouseLeave = () => {
    setHoveredDay(null);
    setTooltipPos(null);
    setArrowOffset(null);
  };

  // Get activities mapped by date for efficient lookup
  const activitiesByDate = useMemo(() => {
    const map = new Map<string, Activity[]>();

    activities.forEach(activity => {
      const dateValue = getActivityPlannedStartDate(activity) || activity.tanggal_realisasi;

      const date = parseActivityDate(dateValue);
      if (!date) return;

      const dateKey = getDateKey(date);
      if (!map.has(dateKey)) {
        map.set(dateKey, []);
      }
      map.get(dateKey)!.push(activity);
    });

    return map;
  }, [activities]);

  // Generate calendar days for current month view
  const calendarDays = useMemo(() => {
    const year = currentDate.getFullYear();
    const month = currentDate.getMonth();

    const firstDay = new Date(year, month, 1);
    const startDate = new Date(firstDay);
    startDate.setDate(startDate.getDate() - firstDay.getDay());

    const days: CalendarDay[] = [];
    const today = new Date();

    for (let i = 0; i < 42; i++) {
      const date = new Date(startDate);
      date.setDate(startDate.getDate() + i);

      const dateKey = getDateKey(date);
      const dayActivities = activitiesByDate.get(dateKey) || [];

      days.push({
        date,
        isCurrentMonth: date.getMonth() === month,
        activities: dayActivities,
        isToday: date.toDateString() === today.toDateString(),
      });
    }

    return days;
  }, [currentDate, activitiesByDate]);

  // Navigation functions
  const handleNavigate = (newDate: Date) => {
    if (onNavigate) {
      onNavigate(newDate.getFullYear(), newDate.getMonth());
    } else {
      setInternalDate(newDate);
    }
    setSelectedDate(null);
  };

  const previousMonth = () => {
    handleNavigate(new Date(currentYear, currentMonth - 1, 1));
  };

  const nextMonth = () => {
    handleNavigate(new Date(currentYear, currentMonth + 1, 1));
  };

  const goToToday = () => {
    const today = new Date();
    if (onNavigate) {
      onNavigate(today.getFullYear(), today.getMonth());
    } else {
      setInternalDate(today);
    }
    setSelectedDate(today);
  };

  const getActivityColor = (activity: Activity) => {
    if (isUnitHostedActivity(activity, user?.unit_name)) {
      return 'border-emerald-200 bg-emerald-100 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200';
    }

    return 'border-amber-200 bg-amber-100 text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-200';
  };

  // Month and year display
  const monthYear = currentDate.toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
  });

  // Get activities for selected date
  const selectedDateActivities = selectedDate
    ? activitiesByDate.get(getDateKey(selectedDate)) || []
    : [];

  return (
    <div ref={containerRef} className="relative">
      <style>{`
        @keyframes tooltipFadeIn {
          from { opacity: 0; transform: translate(-50%, calc(-100% - 4px)); }
          to { opacity: 1; transform: translate(-50%, calc(-100% - 12px)); }
        }
        .animate-tooltip-fade {
          animation: tooltipFadeIn 0.15s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }
      `}</style>
      <div className="app-surface overflow-hidden rounded-2xl border border-slate-200/80 shadow-md dark:border-slate-800">
      <div className="p-6">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Kalender Kegiatan
            </h2>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                Kegiatan unit
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                Undangan
              </span>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            <button
              onClick={goToToday}
              className="px-3 py-1 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 transition-colors"
            >
              Hari Ini
            </button>
            <div className="flex items-center space-x-1">
              <button
                onClick={previousMonth}
                className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                title="Bulan sebelumnya"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M15 19l-7-7 7-7"
                  />
                </svg>
              </button>
              <span className="min-w-[120px] px-3 py-1 text-center text-sm font-medium text-slate-700 dark:text-slate-200">
                {monthYear}
              </span>
              <button
                onClick={nextMonth}
                className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                title="Bulan berikutnya"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 5l7 7-7 7"
                  />
                </svg>
              </button>
            </div>
          </div>
        </div>

        {/* Calendar Grid */}
        <div className="grid grid-cols-7 gap-px overflow-hidden rounded-xl border border-slate-200/80 bg-slate-200 dark:border-slate-800 dark:bg-slate-800">
          {/* Day headers */}
          {['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'].map(day => (
            <div
              key={day}
              className="app-surface-subtle p-2 text-center text-xs font-semibold text-slate-700 dark:text-slate-200"
            >
              {day}
            </div>
          ))}

          {/* Calendar days */}
          {calendarDays.map((day, index) => (
            <div
              key={index}
              className={`min-h-[80px] cursor-pointer p-2 transition-colors ${
                !day.isCurrentMonth
                  ? 'bg-slate-50 text-slate-400 dark:bg-slate-900/80 dark:text-slate-600'
                  : 'bg-white hover:bg-blue-50/80 dark:bg-slate-900/55 dark:hover:bg-slate-800/90'
              } ${day.isToday ? 'bg-blue-50 dark:bg-blue-500/10' : ''} ${
                selectedDate && day.date.toDateString() === selectedDate.toDateString()
                  ? 'ring-2 ring-inset ring-blue-500 dark:ring-blue-400'
                  : ''
              }`}
              onClick={() => setSelectedDate(day.isCurrentMonth ? day.date : null)}
              onMouseEnter={(e) => handleMouseEnter(e, day)}
              onMouseLeave={handleMouseLeave}
            >
              <div className="flex flex-col h-full">
                <div
                  className={`text-sm font-medium mb-1 ${
                    day.isToday
                      ? 'font-bold text-blue-600 dark:text-blue-300'
                      : 'text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {day.date.getDate()}
                </div>

                {/* Activities indicator */}
                {day.activities.length > 0 && (
                  <div className="flex-1 space-y-1">
                    {day.activities.slice(0, 3).map((activity, actIndex) => (
                      <div
                        key={actIndex}
                        className={`text-xs px-1 py-0.5 rounded truncate border ${getActivityColor(activity)}`}
                        title={`${activity.nama}`}
                        onClick={e => {
                          e.stopPropagation();
                          onActivityClick(activity);
                        }}
                      >
                        {activity.nama.length > 15
                          ? activity.nama.substring(0, 15) + '...'
                          : activity.nama}
                      </div>
                    ))}
                    {day.activities.length > 3 && (
                      <div className="text-xs italic text-slate-500 dark:text-slate-400">
                        +{day.activities.length - 3} lagi
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Selected Date Activities */}
        {selectedDate && selectedDateActivities.length > 0 && (
          <div className="app-surface-subtle mt-6 rounded-2xl border border-slate-200/80 p-4 dark:border-slate-800">
            <h3 className="mb-3 font-semibold text-slate-900 dark:text-slate-100">
              Kegiatan pada{' '}
              {selectedDate.toLocaleDateString('id-ID', {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
            </h3>
            <div className="space-y-2">
              {selectedDateActivities.map(activity => (
                <div
                  key={activity.id}
                  className="app-surface flex cursor-pointer items-center justify-between rounded-xl border border-slate-200/80 p-3 transition-colors hover:border-blue-300 dark:border-slate-800 dark:hover:border-blue-500/40"
                  onClick={() => onActivityClick(activity)}
                >
                  <div className="flex-1">
                    <div className="font-medium text-slate-800 dark:text-slate-100">
                      {activity.nama}
                    </div>
                    <div className="text-sm text-slate-500 dark:text-slate-400">
                      Total:{' '}
                      {formatCurrency(
                        activity.allocations.reduce(
                          (sum, alloc) => sum + (Number(alloc.jumlah) || 0),
                          0
                        )
                      )}
                    </div>
                  </div>
                  <div className="flex items-center space-x-2">
                    <svg
                      className="h-4 w-4 text-slate-400 dark:text-slate-500"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M9 5l7 7-7 7"
                      />
                    </svg>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* No activities for selected date */}
        {selectedDate && selectedDateActivities.length === 0 && (
          <div className="app-surface-subtle mt-6 rounded-2xl border border-slate-200/80 p-4 text-center dark:border-slate-800">
            <p className="text-slate-500 dark:text-slate-400">
              Tidak ada kegiatan pada{' '}
              {selectedDate.toLocaleDateString('id-ID', {
                weekday: 'long',
                year: 'numeric',
                month: 'long',
                day: 'numeric',
              })}
            </p>
          </div>
        )}
      </div>
      </div>
      
      {/* Custom Tooltip */}
      {hoveredDay && tooltipPos && arrowOffset !== null && hoveredDay.activities.length > 0 && (
        <div
          className="absolute z-50 w-72 rounded-xl border border-slate-200/80 bg-white/95 p-3 shadow-xl backdrop-blur-md dark:border-slate-800 dark:bg-slate-950/95 animate-tooltip-fade"
          style={{
            top: `${tooltipPos.top}px`,
            left: `${tooltipPos.left}px`,
            pointerEvents: 'none',
          }}
        >
          <div className="mb-2 pb-1.5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              {hoveredDay.date.toLocaleDateString('id-ID', {
                weekday: 'long',
                day: 'numeric',
                month: 'short',
              })}
            </span>
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/50 dark:text-blue-400">
              {hoveredDay.activities.length} Kegiatan
            </span>
          </div>
          <div className="max-h-48 overflow-y-auto space-y-2 pr-0.5 scrollbar-thin">
            {hoveredDay.activities.map((activity, idx) => {
              const isUnit = isUnitHostedActivity(activity, user?.unit_name);
              return (
                <div key={activity.id || idx} className="text-xs flex gap-2 items-start leading-normal">
                  <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${isUnit ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-slate-700 dark:text-slate-200 break-words line-clamp-2">
                      {activity.nama}
                    </div>
                    {activity.penyelenggara && (
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {activity.penyelenggara}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div 
            className="absolute h-2.5 w-2.5 rotate-45 border-r border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950" 
            style={{ 
              bottom: '-5px', 
              left: `${arrowOffset}px`,
              transform: 'translateX(-50%) rotate(45deg)'
            }}
          />
        </div>
      )}
    </div>
  );
};

export default ActivityCalendarPanel;
