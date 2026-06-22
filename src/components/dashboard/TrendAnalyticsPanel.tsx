import React, { useState, useMemo, useEffect } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import ChartDataLabels from 'chartjs-plugin-datalabels';
import { Bar, Line } from 'react-chartjs-2';
import {
  MonthlyReport,
  createMonthlyTrendData,
  createAccountTrendData,
  getAllLevel7Accounts,
  createMonthlyCompositionData,
  extractLevel7Data,
} from '@/services/historicalDataService';
import { AccountLevel7Data, ProcessingResult } from '@/types';
import { useTheme } from '@/contexts/ThemeContext';
import { formatDateIndonesian } from '@/utils/formatUtils';

// Register Chart.js components
ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  LineElement,
  PointElement,
  Title,
  Tooltip,
  Legend,
  Filler,
  ChartDataLabels
);

interface TrendAnalyticsPanelProps {
  allReports: MonthlyReport[];
  currentResult?: ProcessingResult | null;
  isAdminUpload?: boolean;
  onAIAnalysis: (analysis: string) => void;
  selectedYear: number;
}

const formatShortCurrency = (value: number): string => {
  const absoluteValue = Math.abs(value);
  if (absoluteValue >= 1_000_000_000_000) {
    return `Rp ${(value / 1_000_000_000_000).toFixed(1).replace(/\.0$/, '')}TRN`;
  }
  if (absoluteValue >= 1_000_000_000) {
    return `Rp ${(value / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}MLR`;
  }
  if (absoluteValue >= 1_000_000) {
    return `Rp ${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}JT`;
  }
  if (absoluteValue >= 1_000) {
    return `Rp ${(value / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  }
  return `Rp ${value.toLocaleString('id-ID')}`;
};

const getFormattedLabel = (d: { month: string; year: number; reportDate?: string | null }): string => {
  if (d.reportDate) {
    try {
      return formatDateIndonesian(d.reportDate, { shortMonth: true });
    } catch (e) {
      // Fallback
    }
  }
  return d.month && d.year ? `${d.month} ${d.year}` : 'Saat Ini';
};

const TrendAnalyticsPanel: React.FC<TrendAnalyticsPanelProps> = ({
  allReports,
  currentResult,
  isAdminUpload,
  onAIAnalysis,
  selectedYear,
}) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const [selectedUraian, setSelectedUraian] = useState<string>('');
  const [viewType, setViewType] = useState<'total' | 'account'>('total');
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const chartTextColor = isDark ? '#CBD5E1' : '#374151';
  const chartMutedColor = isDark ? '#94A3B8' : '#6B7280';
  const chartGridColor = isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(0, 0, 0, 0.05)';
  const chartTooltipBg = isDark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(0, 0, 0, 0.8)';
  const chartTooltipBorder = isDark ? '#334155' : '#DDDDDD';

  // State for toggled report type in the trend panel (SP2D vs Akrual)
  const [selectedReportType, setSelectedReportType] = useState<'Akrual' | 'SP2D'>(
    currentResult?.reportType === 'SP2D' ? 'SP2D' : 'Akrual'
  );

  // Sync selectedReportType when currentResult's reportType changes
  useEffect(() => {
    if (currentResult?.reportType) {
      setSelectedReportType(currentResult.reportType === 'SP2D' ? 'SP2D' : 'Akrual');
    }
  }, [currentResult]);

  // Filter reports by selected year and toggled report type
  const filteredReports = useMemo(() => {
    return allReports.filter(
      report => report.year === selectedYear && report.reportType === selectedReportType
    );
  }, [allReports, selectedYear, selectedReportType]);

  // Get current month data from currentResult if available (already pre-filtered)
  const currentMonthLevel7Data = useMemo(() => {
    if (currentResult?.finalData) {
      return extractLevel7Data(currentResult);
    }
    return [];
  }, [currentResult]);

  // Process data untuk tren - use currentResult data if available
  const monthlyTrendData = useMemo(() => {
    // Ambil data tren historis terlebih dahulu
    const historicalTrend = filteredReports.length
      ? createMonthlyTrendData(filteredReports).map((item, index) => ({
          ...item,
          reportDate: filteredReports[index]?.reportDate,
        }))
      : [];

    // Jika ada data bulan berjalan (real-time), gabungkan di akhir tren jika tipe laporan cocok
    const currentType = currentResult?.reportType === 'SP2D' ? 'SP2D' : 'Akrual';
    if (currentMonthLevel7Data.length > 0 && currentResult && currentType === selectedReportType) {
      const totalPagu = currentMonthLevel7Data.reduce((sum, item) => sum + (item.pagu || 0), 0);
      const totalRealisasi = currentMonthLevel7Data.reduce(
        (sum, item) => sum + (item.realisasi || 0),
        0
      );
      const persentase = totalPagu > 0 ? (totalRealisasi / totalPagu) * 100 : 0;

      const currentPoint = {
        month: '',
        year: 0,
        totalPagu,
        totalRealisasi,
        persentase,
        reportType: 'Current',
        reportDate: currentResult.reportDate || undefined,
      };

      return [...historicalTrend, currentPoint];
    }
    
    return historicalTrend;
  }, [currentMonthLevel7Data, currentResult, filteredReports, selectedReportType]);

  const accountTrendData = useMemo(() => {
    if (!selectedUraian) return null;

    // Ambil data tren historis untuk akun terpilih
    const historicalData = filteredReports.length ? createAccountTrendData(filteredReports, selectedUraian) : null;

    let updatedHistoricalData = historicalData;
    if (historicalData) {
      updatedHistoricalData = {
        ...historicalData,
        data: historicalData.data.map((item, index) => ({
          ...item,
          reportDate: filteredReports[index]?.reportDate,
        })),
      };
    }

    // Jika ada data bulan berjalan (real-time), gabungkan di akhir tren jika tipe laporan cocok
    const currentType = currentResult?.reportType === 'SP2D' ? 'SP2D' : 'Akrual';
    if (currentMonthLevel7Data.length > 0 && currentType === selectedReportType) {
      const matchingAccounts = currentMonthLevel7Data.filter(item => item.uraian === selectedUraian);
      const totalPagu = matchingAccounts.reduce((sum, item) => sum + (item.pagu || 0), 0);
      const totalRealisasi = matchingAccounts.reduce((sum, item) => sum + (item.realisasi || 0), 0);

      const currentPoint = {
        month: '',
        year: 0,
        pagu: totalPagu,
        realisasi: totalRealisasi,
        persentase: totalPagu > 0 ? (totalRealisasi / totalPagu) * 100 : 0,
        reportDate: currentResult?.reportDate || undefined,
      };

      if (updatedHistoricalData) {
        return {
          ...updatedHistoricalData,
          data: [...updatedHistoricalData.data, currentPoint],
        };
      } else if (totalRealisasi > 0 || totalPagu > 0) {
        return {
          kode: selectedUraian,
          uraian: selectedUraian,
          data: [currentPoint],
        };
      }
    }

    return updatedHistoricalData;
  }, [currentMonthLevel7Data, filteredReports, selectedUraian, selectedReportType, currentResult]);

  // Get available accounts - prioritize currentResult if available
  const availableAccounts = useMemo(() => {
    // If we have currentResult, use its accounts
    if (currentMonthLevel7Data.length > 0) {
      const accountsMap = new Map<string, number>();
      currentMonthLevel7Data.forEach(item => {
        if (item.realisasi > 0) {
          const existing = accountsMap.get(item.uraian) || 0;
          accountsMap.set(item.uraian, existing + item.realisasi);
        }
      });
      return Array.from(accountsMap.entries())
        .map(([uraian, totalRealisasi]) => ({ uraian, totalRealisasi }))
        .sort((a, b) => b.totalRealisasi - a.totalRealisasi);
    }
    // Fallback to filtered reports
    if (!filteredReports.length) return [];
    return getAllLevel7Accounts(filteredReports);
  }, [currentMonthLevel7Data, filteredReports]);

  // Composition data - use currentResult if available for current month
  const compositionData = useMemo(() => {
    // Ambil data komposisi historis terlebih dahulu
    const historicalComposition = filteredReports.length
      ? createMonthlyCompositionData(filteredReports).map((item, index) => ({
          ...item,
          reportDate: filteredReports[index]?.reportDate,
        }))
      : [];

    // Jika ada data bulan berjalan (real-time), gabungkan di akhir tren jika tipe laporan cocok
    const currentType = currentResult?.reportType === 'SP2D' ? 'SP2D' : 'Akrual';
    if (currentMonthLevel7Data.length > 0 && currentType === selectedReportType) {
      const composition = new Map<string, number>();
      currentMonthLevel7Data.forEach(item => {
        if (item.realisasiBulanIni > 0) {
          const existing = composition.get(item.uraian) || 0;
          composition.set(item.uraian, existing + item.realisasiBulanIni);
        }
      });

      const sortedComposition = Array.from(composition.entries()).sort(([, a], [, b]) => b - a);
      const totalRealisasiBulanIni = Array.from(composition.values()).reduce(
        (sum, value) => sum + value,
        0
      );

      const currentPoint = {
        month: '',
        year: 0,
        composition: sortedComposition,
        totalRealisasi: totalRealisasiBulanIni,
        totalRealisasiBulanIni,
        reportDate: currentResult?.reportDate || undefined,
      };

      return [...historicalComposition, currentPoint];
    }
    
    return historicalComposition;
  }, [currentMonthLevel7Data, filteredReports, selectedReportType, currentResult]);

  // Generate AI analysis untuk tren
  const generateTrendAnalysis = () => {
    if (!filteredReports.length) {
      const analysis = 'Tidak ada data historis untuk dianalisis.';
      setAiAnalysis(analysis);
      onAIAnalysis(analysis);
      return;
    }

    if (filteredReports.length < 2) {
      const analysis = 'Membutuhkan minimal 2 bulan data untuk analisis tren.';
      setAiAnalysis(analysis);
      onAIAnalysis(analysis);
      return;
    }

    // Analisis tren penyerapan
    const trendAnalysis = monthlyTrendData.map((data, index) => {
      if (index === 0) return { ...data, change: 0, changePercent: 0 };
      const prevData = monthlyTrendData[index - 1];
      const change = data.totalRealisasi - prevData.totalRealisasi;
      const changePercent =
        prevData.totalRealisasi > 0 ? (change / prevData.totalRealisasi) * 100 : 0;
      return { ...data, change, changePercent };
    });

    // Identifikasi pola belanja
    const spendingPattern = trendAnalysis.map(data => ({
      month: data.month,
      year: data.year,
      realisasi: data.totalRealisasi,
      persentase: data.persentase,
    }));

    // Hitung velocity (kecepatan penyerapan)
    const avgMonthlyAbsorption =
      trendAnalysis.reduce((sum, data) => sum + data.totalRealisasi, 0) / trendAnalysis.length;
    const maxAbsorption = Math.max(...trendAnalysis.map(data => data.totalRealisasi));
    const minAbsorption = Math.min(...trendAnalysis.map(data => data.totalRealisasi));
    const volatility = ((maxAbsorption - minAbsorption) / avgMonthlyAbsorption) * 100;

    // Forecast sederhana (linear trend)
    const lastThreeMonths = trendAnalysis.slice(-3);
    const avgGrowth =
      lastThreeMonths.length > 1
        ? (lastThreeMonths[lastThreeMonths.length - 1].totalRealisasi -
            lastThreeMonths[0].totalRealisasi) /
          (lastThreeMonths.length - 1)
        : 0;

    const nextMonthForecast =
      trendAnalysis.length > 0
        ? trendAnalysis[trendAnalysis.length - 1].totalRealisasi + avgGrowth
        : 0;

    // Identifikasi dormant items
    const dormantAccounts = availableAccounts.filter(account => {
      const accountData = createAccountTrendData(filteredReports, account.uraian);
      if (!accountData) return true;
      return accountData.data.every(d => d.realisasi === 0);
    });

    const analysis = `
📈 **ANALISIS TREN BULANAN - ${filteredReports.length} BULAN DATA**

📊 **Tren Penyerapan Anggaran:**
- Rata-rata Penyerapan/Bulan: Rp ${avgMonthlyAbsorption.toLocaleString('id-ID')}
- Penyerapan Tertinggi: Rp ${maxAbsorption.toLocaleString('id-ID')}
- Penyerapan Terendah: Rp ${minAbsorption.toLocaleString('id-ID')}
- Volatilitas: ${volatility.toFixed(1)}% ${volatility > 50 ? '(Tinggi)' : volatility > 25 ? '(Sedang)' : '(Rendah)'}

🔍 **Pola Belanja (Spending Pattern):**
${spendingPattern
  .map(
    data =>
      `- ${data.month} ${data.year}: Rp ${data.realisasi.toLocaleString('id-ID')} (${data.persentase.toFixed(1)}%)`
  )
  .join('\n')}

📈 **Analisis Kecepatan Penyerapan (Absorption Velocity):**
- ${avgGrowth > 0 ? '📈 Tren Positif' : avgGrowth < 0 ? '📉 Tren Negatif' : '➡️ Tren Stabil'}
- Pertumbuhan rata-rata: Rp ${avgGrowth.toLocaleString('id-ID')}/bulan
- ${
      volatility > 50
        ? '⚠️ Volatilitas tinggi - pola belanja tidak konsisten'
        : volatility > 25
          ? '⚠️ Volatilitas sedang - perlu monitoring'
          : '✅ Volatilitas rendah - pola belanja stabil'
    }

🎯 **Peramalan Sederhana:**
- Forecast bulan depan: Rp ${nextMonthForecast.toLocaleString('id-ID')}
- ${
      nextMonthForecast > avgMonthlyAbsorption
        ? '📈 Diperkirakan meningkat'
        : nextMonthForecast < avgMonthlyAbsorption
          ? '📉 Diperkirakan menurun'
          : '➡️ Diperkirakan stabil'
    }

🔕 **Akun "Tidur" (Dormant Items):**
- Total akun tanpa realisasi: ${dormantAccounts.length} dari ${availableAccounts.length} akun
- ${
      dormantAccounts.length > 0
        ? `⚠️ Perlu review: ${dormantAccounts
            .slice(0, 5)
            .map(a => a.uraian)
            .join(', ')}${dormantAccounts.length > 5 ? '...' : ''}`
        : '✅ Tidak ada akun tidur signifikan'
    }

💡 **Rekomendasi Strategis:**
- ${
      volatility > 50
        ? '🎯 Prioritaskan stabilisasi pola belanja bulanan'
        : volatility > 25
          ? '🎯 Monitoring lebih ketat pada fluktuasi belanja'
          : '✅ Pertahankan konsistensi belanja'
    }
- ${
      avgGrowth < 0
        ? '🚨 Segera evaluasi penyebab penurunan tren'
        : avgGrowth > 0
          ? '📈 Manfaatkan momentum tren positif'
          : '🎯 Cari opportunities untuk meningkatkan penyerapan'
    }
- ${
      dormantAccounts.length > availableAccounts.length * 0.3
        ? '🔍 Review ulang akun-akun yang tidak pernah terpakai'
        : '✅ Utilisasi akun sudah optimal'
    }
    `.trim();

    setAiAnalysis(analysis);
    onAIAnalysis(analysis);
  };

  // Chart configurations
  const lineChartOptions = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      mode: 'index' as const,
      intersect: false,
    },
    plugins: {
      legend: {
        position: 'top' as const,
        labels: {
          usePointStyle: true,
          padding: 20,
          color: chartTextColor,
          font: {
            size: 12,
            weight: 500 as any,
          },
        },
      },
      tooltip: {
        backgroundColor: chartTooltipBg,
        titleColor: '#fff',
        bodyColor: '#fff',
        borderColor: chartTooltipBorder,
        borderWidth: 1,
        padding: 12,
        displayColors: true,
        callbacks: {
          label: (context: any) => {
            const label = context.dataset.label || '';
            const value = context.parsed.y;
            if (label.includes('Rp')) {
              return `${label}: Rp ${value.toLocaleString('id-ID')}`;
            }
            return `${label}: ${value.toFixed(1)}%`;
          },
        },
      },
      datalabels: {
        display: true,
        align: 'top' as const,
        anchor: 'end' as const,
        offset: 8,
        font: {
          size: 10,
          weight: 'bold' as any,
        },
        formatter: (value: number) => {
          return formatShortCurrency(value);
        },
        color: (context: any) => {
          return context.dataset.borderColor;
        },
        backgroundColor: isDark ? 'rgba(15, 23, 42, 0.78)' : 'rgba(255, 255, 255, 0.8)',
        borderRadius: 4,
        padding: 4,
      },
    },
    scales: {
      x: {
        grid: {
          display: false,
        },
        ticks: {
          font: {
            size: 11,
          },
          color: chartMutedColor,
        },
      },
      y: {
        beginAtZero: true,
        grid: {
          color: chartGridColor,
        },
        ticks: {
          callback: (value: any) => {
            return formatShortCurrency(Number(value));
          },
          font: {
            size: 11,
          },
          color: chartMutedColor,
        },
      },
    },
    elements: {
      point: {
        radius: 4,
        hoverRadius: 6,
        borderWidth: 2,
      },
      line: {
        borderWidth: 3,
        tension: 0.3,
      },
    },
  };

  const stackedBarOptions = {
    responsive: true,
    maintainAspectRatio: false,
    layout: {
      padding: {
        top: 28,
      },
    },
    plugins: {
      legend: {
        position: 'top' as const,
        labels: {
          color: chartTextColor,
          usePointStyle: true,
          padding: 16,
        },
      },
      tooltip: {
        backgroundColor: chartTooltipBg,
        titleColor: '#fff',
        bodyColor: '#fff',
        borderColor: chartTooltipBorder,
        borderWidth: 1,
        callbacks: {
          label: (context: any) => {
            const value = context.parsed.y;
            return `${context.dataset.label}: Rp ${value.toLocaleString('id-ID')}`;
          },
        },
      },
      datalabels: {
        display: (context: any) => {
          const datasets = context?.chart?.data?.datasets || [];
          const total = compositionData?.[context.dataIndex]?.totalRealisasiBulanIni || 0;
          return datasets.length > 0 && context.datasetIndex === datasets.length - 1 && total > 0;
        },
        formatter: (_value: number, context: any) => {
          const total = compositionData?.[context.dataIndex]?.totalRealisasiBulanIni || 0;
          return total > 0 ? formatShortCurrency(total) : '';
        },
        anchor: 'end' as const,
        align: 'top' as const,
        offset: 10,
        color: isDark ? '#FCD34D' : '#7C2D12',
        backgroundColor: isDark ? 'rgba(15, 23, 42, 0.86)' : 'rgba(255, 255, 255, 0.92)',
        borderColor: isDark ? '#78350F' : '#FDBA74',
        borderWidth: 1,
        borderRadius: 6,
        padding: {
          top: 4,
          bottom: 4,
          left: 8,
          right: 8,
        },
        font: {
          weight: 'bold' as const,
          size: 11,
        },
        clip: false,
        clamp: true,
        textAlign: 'center' as const,
      },
    },
    scales: {
      x: {
        stacked: true,
        ticks: {
          color: chartMutedColor,
        },
        grid: {
          color: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(0, 0, 0, 0.04)',
        },
      },
      y: {
        stacked: true,
        beginAtZero: true,
        grid: {
          color: chartGridColor,
        },
        ticks: {
          callback: (value: any) => formatShortCurrency(Number(value)),
          color: chartMutedColor,
        },
      },
    },
  };

  // Data untuk grafik garis tren realisasi
  const trendLineData =
    viewType === 'total'
      ? {
          labels: monthlyTrendData.map(getFormattedLabel),
          datasets: [
            {
              label: 'Total Realisasi (Rp)',
              data: monthlyTrendData.map(d => d.totalRealisasi),
              borderColor: '#3B82F6',
              backgroundColor: 'rgba(59, 130, 246, 0.1)',
              borderWidth: 3,
              pointBackgroundColor: '#3B82F6',
              pointBorderColor: '#fff',
              pointHoverBackgroundColor: '#fff',
              pointHoverBorderColor: '#3B82F6',
              tension: 0.3,
              fill: true,
            },
          ],
        }
      : accountTrendData
        ? {
            labels: accountTrendData.data.map(getFormattedLabel),
            datasets: [
              {
                label: 'Realisasi Akun (Rp)',
                data: accountTrendData.data.map(d => d.realisasi),
                borderColor: '#22C55E',
                backgroundColor: 'rgba(34, 197, 94, 0.1)',
                borderWidth: 3,
                pointBackgroundColor: '#22C55E',
                pointBorderColor: '#fff',
                pointHoverBackgroundColor: '#fff',
                pointHoverBorderColor: '#22C55E',
                tension: 0.3,
                fill: true,
              },
            ],
          }
        : null;

  // Data untuk stacked bar komposisi belanja
  const stackedBarData = useMemo(() => {
    if (!compositionData.length) return null;

    // Get all unique categories across all months
    const allCategories = new Set<string>();
    compositionData.forEach(month => {
      month.composition.forEach(([category]) => {
        allCategories.add(category);
      });
    });

    const categories = Array.from(allCategories);
    const colors = [
      '#3B82F6',
      '#10B981',
      '#F59E0B',
      '#EF4444',
      '#8B5CF6',
      '#EC4899',
      '#14B8A6',
      '#F97316',
      '#6B7280',
      '#84CC16',
    ];

    return {
      labels: compositionData.map(getFormattedLabel),
      datasets: categories.map((category, index) => ({
        label: category,
        data: compositionData.map(month => {
          const found = month.composition.find(([cat]) => cat === category);
          return found ? found[1] : 0;
        }),
        backgroundColor: colors[index % colors.length],
        borderColor: colors[index % colors.length],
        borderWidth: 1,
      })),
    };
  }, [compositionData]);

  return (
    <div className="app-surface rounded-2xl border border-slate-200/80 shadow-sm dark:border-slate-800">
      <div className="border-b border-slate-200/80 p-6 dark:border-slate-800">
        <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
          📈 Analisis Tren Bulanan ({selectedReportType} - {filteredReports.length} bulan)
        </h3>
      </div>

      <div className="p-6 space-y-6">
        {/* View Selector */}
        <div className="app-surface-subtle flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200/80 p-4 dark:border-slate-800">
          <div className="flex flex-wrap items-center gap-6">


            <div className="flex items-center gap-2">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-200">
                Tampilkan:
              </label>
              <select
                value={viewType}
                onChange={e => setViewType(e.target.value as 'total' | 'account')}
                className="app-input rounded-md px-3 py-1 text-sm bg-white dark:bg-slate-800"
              >
                <option value="total">Total Anggaran</option>
                <option value="account">Akun Tertentu</option>
              </select>
            </div>

            {viewType === 'account' && (
              <>
                <div className="h-6 w-px bg-slate-200 dark:bg-slate-700" />
                <div className="flex items-center gap-2">
                  <label className="text-sm font-medium text-slate-700 dark:text-slate-200">
                    Akun:
                  </label>
                  <select
                    value={selectedUraian}
                    onChange={e => setSelectedUraian(e.target.value)}
                    className="app-input min-w-[300px] rounded-md px-3 py-1 text-sm bg-white dark:bg-slate-800"
                  >
                    <option value="">Pilih akun...</option>
                    {availableAccounts.map(account => (
                      <option key={account.uraian} value={account.uraian}>
                        {account.uraian}
                      </option>
                    ))}
                  </select>
                </div>
              </>
            )}
          </div>
        </div>

        {filteredReports.length < 1 ? (
          <div className="flex h-96 items-center justify-center rounded-2xl border border-dashed border-slate-200/80 p-6 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/10">
            <div className="text-center text-slate-500 dark:text-slate-400">
              <svg className="mx-auto h-12 w-12 text-slate-400 mb-3" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              <h5 className="font-semibold text-slate-700 dark:text-slate-300 mb-1">Data Tren Historis Belum Tersedia</h5>
              <p className="text-sm max-w-md">
                Membutuhkan laporan bulanan dengan tipe <strong>{selectedReportType}</strong> pada tahun {selectedYear} untuk menampilkan grafik analisis tren.
              </p>
            </div>
          </div>
        ) : (
          <>
            {/* Grafik Garis: Tren Realisasi Bulanan */}
            <div className="rounded-2xl border border-blue-200/70 bg-blue-50/85 p-4 dark:border-blue-900/30 dark:bg-blue-500/10">
              <h4 className="text-md mb-4 font-semibold text-blue-800 dark:text-blue-200">
                📈 Tren Realisasi Bulanan
                <span className="ml-2 text-sm font-normal text-slate-600 dark:text-slate-300">
                  ({viewType === 'total' ? 'Total anggaran' : 'Akun tertentu'})
                </span>
              </h4>
              {trendLineData && (
                <div className="h-[500px]">
                  <Line
                    data={trendLineData}
                    options={lineChartOptions}
                    plugins={[ChartDataLabels]}
                    key={`trend-line-chart-${monthlyTrendData.length}`}
                  />
                </div>
              )}
            </div>

            {/* Grafik Batang Bertumpuk: Komposisi Belanja Bulanan */}
            <div className="rounded-2xl border border-amber-200/70 bg-amber-50/85 p-4 dark:border-amber-900/30 dark:bg-amber-500/10">
              <h4 className="text-md mb-4 font-semibold text-amber-800 dark:text-amber-200">
                🍰 Komposisi Belanja Bulanan
                <span className="ml-2 text-sm font-normal text-slate-600 dark:text-slate-300">
                  (Realisasi tiap bulan)
                </span>
              </h4>
              {stackedBarData ? (
                <div className="h-[500px]">
                  <Bar
                    data={stackedBarData}
                    options={stackedBarOptions}
                    plugins={[ChartDataLabels]}
                    key={`stacked-bar-chart-${compositionData.length}`}
                  />
                </div>
              ) : (
                <div className="flex h-[500px] items-center justify-center text-slate-500 dark:text-slate-400">
                  <p>Tidak ada data komposisi</p>
                </div>
              )}
            </div>

            {/* AI Analysis Button */}
            <div className="flex justify-center">
              <button
                onClick={generateTrendAnalysis}
                className="flex items-center gap-2 rounded-lg bg-indigo-600 px-6 py-3 text-white transition-colors hover:bg-indigo-700"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
                  />
                </svg>
                Analisis Tren dengan AI
              </button>
            </div>
          </>
        )}

        {/* AI Analysis Result */}
        {aiAnalysis && (
          <div className="mt-6 max-h-96 overflow-y-auto rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-50 to-slate-50 p-4 shadow-sm dark:border-indigo-900/30 dark:from-indigo-500/10 dark:to-slate-500/10">
            <div className="flex items-start gap-3">
              <div className="flex-shrink-0">
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-indigo-600">
                  <svg
                    className="w-4 h-4 text-white"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
                    />
                  </svg>
                </div>
              </div>
              <div className="flex-1">
                <h4 className="mb-2 text-base font-semibold text-slate-800 dark:text-slate-100">
                  Hasil Analisis AI
                </h4>
                <div className="text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                  {aiAnalysis.split('\n').map((line, index) => {
                    // Process bold text (**text**)
                    const processedLine = line.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');

                    // Check if line contains bullet points
                    if (line.trim().startsWith('-')) {
                      return (
                        <div
                          key={index}
                          className="mb-1"
                          dangerouslySetInnerHTML={{
                            __html: `• ${processedLine.substring(1).trim()}`,
                          }}
                        />
                      );
                    }

                    // Check if line is a header (contains ** at start and end)
                    if (line.includes('**') && !line.trim().startsWith('-')) {
                      return (
                        <div
                          key={index}
                          className="mb-2 font-semibold text-slate-900 dark:text-slate-100"
                          dangerouslySetInnerHTML={{ __html: processedLine }}
                        />
                      );
                    }

                    // Regular line
                    return (
                      <div
                        key={index}
                        className="mb-1"
                        dangerouslySetInnerHTML={{ __html: processedLine }}
                      />
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default TrendAnalyticsPanel;
