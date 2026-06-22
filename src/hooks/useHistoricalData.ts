import { useState, useEffect, useCallback } from 'react';
import {
  getMonthlyReports,
  MonthlyReport,
  getAllLevel7Accounts,
  getLevel7DataForMonth,
} from '@/services/historicalDataService';
import { AccountLevel7Data } from '@/types';
import { toLocalDateString } from '@/utils/formatUtils';

export interface UseHistoricalDataReturn {
  monthlyReports: MonthlyReport[];
  currentReport: MonthlyReport | null;
  allReports: MonthlyReport[];
  isLoading: boolean;
  error: string | null;
  setCurrentReport: (report: MonthlyReport | null) => void;
  refreshData: () => Promise<void>;
  availableAccounts: Array<{ uraian: string; totalRealisasi: number }>;
  currentMonthData: AccountLevel7Data[];
}

export const useHistoricalData = (
  userId: string | undefined,
  reportType?: string | null,
  isAdminUpload?: boolean | null,
  reportDate?: string | null
): UseHistoricalDataReturn => {
  const [monthlyReports, setMonthlyReports] = useState<MonthlyReport[]>([]);
  const [currentReport, setCurrentReport] = useState<MonthlyReport | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshData = useCallback(async () => {
    if (!userId) return;

    setIsLoading(true);
    setError(null);

    try {
      const reports = await getMonthlyReports(userId, isAdminUpload);
      setMonthlyReports(reports);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data historis');
    } finally {
      setIsLoading(false);
    }
  }, [userId, isAdminUpload]);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  // Sinkronisasi currentReport dengan laporan aktif saat ini
  useEffect(() => {
    if (monthlyReports.length > 0) {
      if (reportDate && reportType) {
        const match = monthlyReports.find(
          r =>
            toLocalDateString(r.reportDate) === toLocalDateString(reportDate) &&
            r.reportType === reportType
        );
        if (match) {
          setCurrentReport(match);
        } else {
          setCurrentReport(monthlyReports[monthlyReports.length - 1]);
        }
      } else {
        setCurrentReport(monthlyReports[monthlyReports.length - 1]);
      }
    } else {
      setCurrentReport(null);
    }
  }, [monthlyReports, reportDate, reportType]);

  // Get all reports for trend analysis
  const allReports = monthlyReports;

  // Get available accounts across all reports
  const availableAccounts = getAllLevel7Accounts(allReports);

  // Get current month data
  const currentMonthData = currentReport ? getLevel7DataForMonth(currentReport) : [];

  return {
    monthlyReports,
    currentReport,
    allReports,
    isLoading,
    error,
    setCurrentReport,
    refreshData,
    availableAccounts,
    currentMonthData,
  };
};
