import { useMemo, useState, useEffect } from 'react';
import { Activity } from '@/types';
import { MONTH_NAMES_ID } from '@/constants/app';
import { getActivityPlannedStartDate, getActivityRealizedStartDate } from '@/utils/activitySchedule';

export function useActivityFilters(
  activities: Activity[],
  currentYear: number,
  currentMonthIndex: number,
  globalAvailableYears: number[] = [],
  options: { statusFilterEnabled?: boolean; periodFilterEnabled?: boolean } = {}
) {
  // Default to current year and month
  const [selectedYear, setSelectedYear] = useState<number | 'all'>(currentYear);
  const [selectedMonth, setSelectedMonth] = useState<number | 'all' | 'no-date'>(currentMonthIndex);
  const [selectedStatus, setSelectedStatus] = useState<Set<string>>(new Set(['all']));
  const [activitySearchTerm, setActivitySearchTerm] = useState('');
  const [showAllActivities, setShowAllActivities] = useState(false); // Filter active by default
  const statusFilterEnabled = options.statusFilterEnabled ?? true;
  const periodFilterEnabled = options.periodFilterEnabled ?? true;

  // Sync filters when year/month context changes (e.g. user selects different year in header)
  useEffect(() => {
    setSelectedYear(currentYear);
    setSelectedMonth(currentMonthIndex);
  }, [currentYear, currentMonthIndex]);

  const getEffectiveDate = (activity: Activity): Date | null => {
    const status = (activity.status || '').toLowerCase();
    const isRealized = ['outstanding', 'terbayar'].includes(status);
    const dateStr = isRealized
      ? getActivityRealizedStartDate(activity) || getActivityPlannedStartDate(activity)
      : getActivityPlannedStartDate(activity);
    if (!dateStr) return null;
    const date = new Date(dateStr);
    return Number.isNaN(date.getTime()) ? null : date;
  };

  const availableYears = useMemo(() => {
    // If we have global years, use them as the base range.
    // We sort them descending to match usual UX.
    if (globalAvailableYears.length > 0) {
      return [...globalAvailableYears].sort((a, b) => b - a);
    }

    const years = new Set<number>();
    activities.forEach(activity => {
      const date = getEffectiveDate(activity);
      if (date) {
        years.add(date.getFullYear());
      }
    });
    if (!years.size) {
      years.add(currentYear);
    } else if (!years.has(currentYear)) {
      years.add(currentYear);
    }
    return Array.from(years).sort((a, b) => b - a);
  }, [activities, currentYear, globalAvailableYears]);

  const hasNoDateActivities = useMemo(
    () => activities.some(activity => !getEffectiveDate(activity)),
    [activities]
  );

  const monthOptions = useMemo(
    () => MONTH_NAMES_ID.map((label, index) => ({ label, value: index })),
    []
  );

  const filteredActivities = useMemo(() => {
    if (!activities.length) return [];

    const normalizedSearch = activitySearchTerm.trim().toLowerCase();
    const matchesSearch = (activity: Activity) => {
      if (!normalizedSearch) return true;
      const fields = [
        activity.nama,
        activity.layanan,
        activity.unitName || '',
        activity.kl_unit_terkait,
        activity.tujuan_kegiatan,
        activity.rb,
        activity.komponen_kegiatan,
      ];
      return fields.some(value => String(value || '').toLowerCase().includes(normalizedSearch));
    };

    const matchesStatus = (activity: Activity) => {
      if (!statusFilterEnabled) {
        return true;
      }
      if (selectedStatus.has('all')) {
        return true;
      }
      const activityStatus = (activity.status || 'tanpa-status').toLowerCase();
      return selectedStatus.has(activityStatus);
    };

    const matchesPeriod = (activity: Activity) => {
      if (!periodFilterEnabled) return true;
      if (showAllActivities) return true;

      const date = getEffectiveDate(activity);
      const hasValidDate = date !== null;

      if (selectedMonth === 'no-date') {
        return !hasValidDate;
      }

      if (!hasValidDate) {
        return selectedMonth === 'all' && selectedYear === 'all';
      }

      const activityMonth = date.getMonth();
      const activityYear = date.getFullYear();

      const monthMatches = selectedMonth === 'all' || activityMonth === selectedMonth;
      const yearMatches = selectedYear === 'all' || activityYear === selectedYear;

      return monthMatches && yearMatches;
    };

    const sortedActivities = [...activities].sort((a, b) => {
      const dateA = getEffectiveDate(a)?.getTime() || 0;
      const dateB = getEffectiveDate(b)?.getTime() || 0;

      if (dateA && dateB) {
        return dateB - dateA;
      }
      if (dateA) return -1;
      if (dateB) return 1;
      return a.nama.localeCompare(b.nama);
    });

    return sortedActivities.filter(
      activity => matchesSearch(activity) && matchesStatus(activity) && matchesPeriod(activity)
    );
  }, [
    activities,
    activitySearchTerm,
    selectedStatus,
    statusFilterEnabled,
    periodFilterEnabled,
    showAllActivities,
    selectedMonth,
    selectedYear,
  ]);

  return {
    // Filters
    selectedYear,
    setSelectedYear,
    selectedMonth,
    setSelectedMonth,
    selectedStatus,
    setSelectedStatus,
    activitySearchTerm,
    setActivitySearchTerm,
    showAllActivities,
    setShowAllActivities,
    // Data
    availableYears,
    hasNoDateActivities,
    monthOptions,
    filteredActivities,
  };
}

export type UseActivityFiltersReturn = ReturnType<typeof useActivityFilters>;
