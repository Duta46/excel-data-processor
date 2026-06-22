import React, { useState, useMemo } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
} from 'chart.js';
import ChartDataLabels from 'chartjs-plugin-datalabels';
import { Bar, Doughnut } from 'react-chartjs-2';
import {
  MonthlyReport,
  getLevel7DataForMonth,
  extractLevel7Data,
} from '@/services/historicalDataService';
import { AccountLevel7Data, ProcessingResult } from '@/types';
import { getAIExplanation } from '@/services/aiExplanationService';
import { useTheme } from '@/contexts/ThemeContext';

// Import komponen XAI

// Register Chart.js components
ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  PointElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  ChartDataLabels
);

const formatToShortCurrency = (value: number): string => {
  if (!Number.isFinite(value)) {
    return 'Rp 0';
  }

  const absValue = Math.abs(value);

  if (absValue >= 1_000_000_000) {
    const normalized = value / 1_000_000_000;
    const formatted = normalized.toLocaleString('id-ID', {
      minimumFractionDigits: Math.abs(normalized) < 10 ? 1 : 0,
      maximumFractionDigits: Math.abs(normalized) < 10 ? 1 : 0,
    });
    return `Rp ${formatted} M`;
  }

  if (absValue >= 1_000_000) {
    const normalized = value / 1_000_000;
    const formatted = normalized.toLocaleString('id-ID', {
      minimumFractionDigits: Math.abs(normalized) < 10 ? 1 : 0,
      maximumFractionDigits: Math.abs(normalized) < 10 ? 1 : 0,
    });
    return `Rp ${formatted} Jt`;
  }

  if (absValue >= 1_000) {
    const normalized = value / 1_000;
    const formatted = normalized.toLocaleString('id-ID', {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
    return `Rp ${formatted} Rb`;
  }

  return `Rp ${value.toLocaleString('id-ID')}`;
};

interface MonthlyAnalyticsPanelProps {
  currentReport: MonthlyReport | null;
  allReports?: MonthlyReport[];
  _allReports?: MonthlyReport[];
  currentResult?: ProcessingResult | null;
  selectedYear: number;
  onAIAnalysis: (analysis: string) => void;
}

const MonthlyAnalyticsPanel: React.FC<MonthlyAnalyticsPanelProps> = ({
  currentReport,
  allReports: allReportsProp,
  _allReports: legacyAllReports,
  currentResult,
  selectedYear,
  onAIAnalysis,
}) => {
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const [compositionView, setCompositionView] = useState<'realisasi' | 'pagu'>('realisasi');
  const [aiAnalysis, setAiAnalysis] = useState<string | null>(null);
  const [aiExplanation, setAiExplanation] = useState<any | null>(null);
  const [anggaranSortOrder, setAnggaranSortOrder] = useState<
    'pagu-desc' | 'pagu-asc' | 'realisasi-desc' | 'realisasi-asc'
  >('pagu-desc');
  const chartTextColor = isDark ? '#CBD5E1' : '#374151';
  const chartMutedColor = isDark ? '#94A3B8' : '#6B7280';
  const chartGridColor = isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(156, 163, 175, 0.1)';
  const chartTooltipBg = isDark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(17, 24, 39, 0.95)';
  const chartTooltipBorder = isDark ? '#334155' : '#374151';

  // Removed process steps state for AI Processing Flow

  const allAvailableReports = allReportsProp ?? legacyAllReports ?? [];
  const availableReports = useMemo(
    () => allAvailableReports.filter(report => report.year === selectedYear),
    [allAvailableReports, selectedYear]
  );
  const selectedHistoryId =
    typeof window !== 'undefined' ? window.localStorage.getItem('lastSelectedHistoryId') : null;
  const currentReportInSelectedYear =
    currentReport && currentReport.year === selectedYear ? currentReport : null;
  const activeReport =
    (selectedHistoryId && availableReports.find(report => report.id === selectedHistoryId)) ??
    currentReportInSelectedYear ??
    (availableReports.length ? availableReports[availableReports.length - 1] : null);

  // Data untuk bulan ini saja - gunakan currentResult jika tersedia (already pre-filtered)
  const currentMonthData = useMemo(() => {
    // Prioritaskan currentResult (data yang sudah di-filter di parent level)
    if (currentResult?.finalData) {
      return extractLevel7Data(currentResult);
    }
    // Fallback ke activeReport jika currentResult tidak tersedia
    if (!activeReport) return [];
    return getLevel7DataForMonth(activeReport);
  }, [currentResult, activeReport]);

  // Data untuk pie chart komposisi (realisasi atau pagu berdasarkan pilihan user)
  const compositionData = useMemo(() => {
    if (!currentMonthData.length) return null;

    // Group by uraian dan ambil top 8
    const composition = new Map<string, number>();
    currentMonthData.forEach(item => {
      if (!item || !item.uraian) return;

      let value = 0;
      if (compositionView === 'realisasi') {
        value = item.realisasi || 0;
        if (value <= 0) return; // Skip yang tidak ada realisasi
      } else {
        value = item.pagu || 0;
        if (value <= 0) return; // Skip yang tidak ada pagu
      }

      const existing = composition.get(item.uraian) || 0;
      composition.set(item.uraian, existing + value);
    });

    // Ambil semua data yang sudah diurutkan
    const allSorted = Array.from(composition.entries()).sort(([, a], [, b]) => b - a);

    // Ambil 10 teratas untuk ditampilkan
    const top10 = allSorted.slice(0, 10);

    // Hitung "Lainnya" dari sisa data yang sudah diurutkan
    const others = allSorted.slice(10).reduce((sum, [, value]) => sum + value, 0);

    // Gabungkan 10 teratas dengan "Lainnya"
    const finalData = [...top10];
    if (others > 0) {
      finalData.push(['Lainnya', others]);
    }

    return finalData;
  }, [currentMonthData, compositionView]);

  // Data agregasi anggaran per uraian akun - Tampilkan semua uraian tanpa pembatasan
  const sisaAnggaranTerbanyak = useMemo(() => {
    if (!currentMonthData.length) return [];

    const groupedByUraian = new Map<
      string,
      {
        uraian: string;
        pagu: number;
        realisasi: number;
        sisa: number;
        persentase: number;
      }
    >();

    currentMonthData.forEach(item => {
      if (!item || !item.uraian) return;

      const pagu = item.pagu || 0;
      const realisasi = item.realisasi || 0;

      const existing = groupedByUraian.get(item.uraian);
      if (existing) {
        existing.pagu += pagu;
        existing.realisasi += realisasi;
      } else {
        groupedByUraian.set(item.uraian, {
          uraian: item.uraian,
          pagu,
          realisasi,
          sisa: 0,
          persentase: 0,
        });
      }
    });

    // Tampilkan semua uraian tanpa pembatasan, hanya filter yang memiliki pagu > 0
    return Array.from(groupedByUraian.values())
      .map(item => {
        const sisa = item.pagu - item.realisasi;
        const persentase = item.pagu > 0 ? (item.realisasi / item.pagu) * 100 : 0;
        return {
          ...item,
          sisa: sisa > 0 ? sisa : 0,
          persentase,
        };
      })
      .filter(item => item.pagu > 0)
      .sort((a, b) => {
        switch (anggaranSortOrder) {
          case 'pagu-desc':
            return b.pagu - a.pagu;
          case 'pagu-asc':
            return a.pagu - b.pagu;
          case 'realisasi-desc':
            return b.realisasi - a.realisasi;
          case 'realisasi-asc':
            return a.realisasi - b.realisasi;
          default:
            return b.pagu - a.pagu;
        }
      })
      .slice(0, 20); // Batasi 20 uraian teratas
  }, [currentMonthData, anggaranSortOrder]);

  // Alias agar nama variabel lama tetap ada jika masih dipakai di bagian lain
  const anggaranPerUraian = sisaAnggaranTerbanyak;

  // Generate AI analysis untuk bulan ini
  const generateMonthlyAnalysis = async () => {
    if (!activeReport || !currentMonthData.length) {
      const analysis = 'Tidak ada data untuk dianalisis pada bulan ini.';
      setAiAnalysis(analysis);
      onAIAnalysis(analysis);
      return;
    }

    const totalPagu = currentMonthData.reduce((sum, item) => sum + (item?.pagu || 0), 0);
    const totalRealisasi = currentMonthData.reduce((sum, item) => sum + (item?.realisasi || 0), 0);
    const totalSisa = totalPagu - totalRealisasi;
    const avgPersentase =
      currentMonthData.reduce((sum, item) => sum + (item?.persentase || 0), 0) /
      currentMonthData.length;

    // Kategorisasi kesehatan penyerapan berdasarkan uraian akun (sudah dikelompokkan di sisaAnggaranTerbanyak)
    const healthyItems = sisaAnggaranTerbanyak.filter(item => item.persentase >= 75).length;
    const warningItems = sisaAnggaranTerbanyak.filter(
      item => item.persentase >= 50 && item.persentase < 75
    ).length;
    const criticalItems = sisaAnggaranTerbanyak.filter(item => item.persentase < 50).length;

    // Identifikasi kantong sisa besar
    const largeSisa = currentMonthData
      .filter(item => item && item.sisa > 10000000) // > 10 juta
      .sort((a, b) => (b?.sisa || 0) - (a?.sisa || 0))
      .slice(0, 5);

    const analysis = `
📊 **ANALISIS PENYERAPAN ANGGARAN - ${activeReport.reportType} ${new Date(activeReport.reportDate).toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}**

🔍 **Tingkat Kesehatan Penyerapan:**
- Total Pagu: Rp ${totalPagu.toLocaleString('id-ID')}
- Total Realisasi: Rp ${totalRealisasi.toLocaleString('id-ID')} (${((totalRealisasi / totalPagu) * 100).toFixed(1)}%)
- Sisa Anggaran: Rp ${totalSisa.toLocaleString('id-ID')}
- Rata-rata Persentase: ${avgPersentase.toFixed(1)}%

📈 **Distribusi Kesehatan Uraian Akun:**
- Sehat (≥75%): ${healthyItems} uraian
- Perhatian (50-74%): ${warningItems} uraian  
- Kritis (&lt;50%): ${criticalItems} uraian

💰 **Kantong Sisa Anggaran Terbesar:**
${largeSisa
  .map(
    (item, index) =>
      `${index + 1}. ${item.uraian || 'N/A'}: Rp ${(item.sisa || 0).toLocaleString('id-ID')} (${(((item.sisa || 0) / (item.pagu || 1)) * 100).toFixed(1)}% sisa)`
  )
  .join('\n')}

🎯 **Insight & Rekomendasi:**
- ${
      avgPersentase >= 75
        ? '✅ Penyerapan anggaran overall SANGAT BAIK'
        : avgPersentase >= 50
          ? '⚠️ Penyerapan anggaran cukup baik, namun perlu ditingkatkan'
          : '❌ Penyerapan anggaran perlu perhatian serius'
    }
- ${criticalItems > 0 ? `🚨 Ada ${criticalItems} uraian akun dengan penyerapan kritis yang perlu immediate action` : '✅ Tidak ada uraian akun dengan penyerapan kritis'}
- ${largeSisa.length > 0 ? `💡 Fokus pada optimasi ${largeSisa.length} uraian akun dengan sisa anggaran terbesar` : '✅ Tidak ada kantong sisa anggaran yang signifikan'}
    `.trim();

    setAiAnalysis(analysis);
    onAIAnalysis(analysis);

    // Ambil penjelasan XAI
    try {
      const explanation = await getAIExplanation({
        totalPagu,
        totalRealisasi,
        avgPersentase,
        healthyItems,
        warningItems,
        criticalItems,
        largeSisa: largeSisa.length,
      });

      setAiExplanation(explanation);
    } catch (error) {
      console.error('Error getting AI explanation:', error);
    }
  };

  // Chart configurations dengan datalabel plugin
  const topBottomChartOptions: any = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        display: true,
        position: 'top' as const,
        labels: {
          boxWidth: 12,
          padding: 15,
          font: {
            size: 11,
          },
        },
      },
      datalabels: {
        // Tampilkan datalabel hanya untuk dataset Realisasi
        display: (context: any) => context.datasetIndex === 1,
        // Formatter untuk datalabel
        formatter: (value: any, context: any) => {
          const originalData = context.chart.data.originalData as any[];
          if (originalData && originalData[context.dataIndex]) {
            const dataItem = originalData[context.dataIndex];
            const nominalJT = (value / 1000000).toFixed(1);
            const persentase = dataItem.persentase || 0;
            const countInfo = dataItem.count > 1 ? ` (${dataItem.count} item)` : '';
            return `Rp ${nominalJT}JT\n(${persentase}%)${countInfo}`;
          }
          return '';
        },
        // Posisi datalabel di atas batang
        anchor: 'end',
        align: 'top',
        // Styling
        font: {
          weight: 'bold',
          size: 11,
        },
        // Warna teks
        color: chartTextColor,
        // Background datalabel
        backgroundColor: 'rgba(34, 197, 94, 0.8)',
        borderRadius: 4,
        padding: 4,
      },
      tooltip: {
        callbacks: {
          label: (context: any) => {
            const label = context.dataset.label || '';
            const rawValue = context.parsed.y;
            const originalData = context.chart.data.originalData as any[];
            const dataItem = originalData && originalData[context.dataIndex];

            if (label === 'Target (Pagu)') {
              return `Target: Rp ${rawValue.toLocaleString('id-ID')}`;
            } else if (label === 'Realisasi' && dataItem) {
              const persentase = dataItem.persentase || 0;
              const countInfo = dataItem.count > 1 ? ` (${dataItem.count} item digabung)` : '';
              return [
                `Realisasi: Rp ${rawValue.toLocaleString('id-ID')} (${persentase.toFixed(1)}%)${countInfo}`,
              ];
            }
            return `${label}: Rp ${rawValue.toLocaleString('id-ID')}`;
          },
        },
      },
    },
    scales: {
      y: {
        beginAtZero: true,
        ticks: {
          callback: function (value: any) {
            // Format dalam jutaan untuk readability
            if (value >= 1000000000) {
              return `Rp ${(value / 1000000000).toFixed(1)}M`;
            } else if (value >= 1000000) {
              return `Rp ${(value / 1000000).toFixed(0)}JT`;
            }
            return `Rp ${(value / 1000).toFixed(0)}K`;
          },
          color: chartMutedColor,
        },
      },
      x: {
        // Kosongkan label sumbu X karena info sudah di atas batang
        ticks: {
          callback: function (_value: any, index: number, _values: any[]) {
            // Di sini `values` adalah array nilai sumbu X, bukan data AccountLevel7Data
            // Kita harus mengakses data dari chart object
            const chart = this.chart;
            if (chart && chart.data && chart.data.originalData) {
              const originalData = chart.data.originalData as any[];
              if (originalData && originalData[index]) {
                const item = originalData[index];
                // Truncate nama jika terlalu panjang
                return item.uraian && item.uraian.length > 20
                  ? item.uraian.substring(0, 20) + '...'
                  : item.uraian || '';
              }
            }
            // Jika tidak ada data original, fallback ke string kosong
            return '';
          },
          color: chartMutedColor,
        },
      },
    },
  };

  const topBottomChartData = (data: any[], label: string) => {
    const isTop = label.includes('Top');
    return {
      labels: data.map(item => {
        // Kosongkan label karena info akan ditampilkan di atas batang
        // Tambahkan pengecekan agar tidak mengakses properti dari item yang null/undefined
        return item && item.uraian && item.uraian.length > 20
          ? item.uraian.substring(0, 20) + '...'
          : item?.uraian || '';
      }),
      datasets: [
        {
          label: 'Target (Pagu)',
          data: data.map(item => item.pagu),
          backgroundColor: isTop ? 'rgba(156, 163, 175, 0.7)' : 'rgba(156, 163, 175, 0.7)',
          borderColor: isTop ? 'rgb(156, 163, 175)' : 'rgb(156, 163, 175)',
          borderWidth: 1,
          order: 2,
        },
        {
          label: 'Realisasi',
          data: data.map(item => item.realisasi),
          backgroundColor: isTop ? 'rgba(34, 197, 94, 0.8)' : 'rgba(239, 68, 68, 0.8)',
          borderColor: isTop ? 'rgb(34, 197, 94)' : 'rgb(239, 68, 68)',
          borderWidth: 1,
          order: 1,
        },
      ],
      // Store original data for tooltip calculations
      originalData: data,
    } as any;
  };

  const compositionChartData = compositionData
    ? {
        labels: compositionData.map(([name]) => name),
        datasets: [
          {
            data: compositionData.map(([, value]) => value),
            backgroundColor: [
              '#3B82F6',
              '#10B981',
              '#F59E0B',
              '#EF4444',
              '#8B5CF6',
              '#EC4899',
              '#14B8A6',
              '#F97316',
              '#6B7280',
              '#FCD34D',
            ],
            borderWidth: 1,
          },
        ],
      }
    : null;

  const compositionChartOptions: any = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'right' as const,
        labels: {
          color: chartTextColor,
          boxWidth: 12,
          padding: 14,
          font: {
            size: 11,
            weight: '600',
          },
        },
      },
      tooltip: {
        backgroundColor: chartTooltipBg,
        titleColor: '#FFFFFF',
        bodyColor: '#E5E7EB',
        borderColor: chartTooltipBorder,
        borderWidth: 1,
        callbacks: {
          label: (context: any) => {
            const value = context.raw as number;
            const total = context.dataset.data.reduce((sum: number, val: number) => sum + val, 0);
            const percentage = ((value / total) * 100).toFixed(1);
            return `Rp ${value.toLocaleString('id-ID')} (${percentage}%)`;
          },
        },
      },
      datalabels: {
        // Tampilkan persentase di tengah potongan pie
        display: true,
        formatter: (value: any, context: any) => {
          const total = context.dataset.data.reduce((sum: number, val: number) => sum + val, 0);
          const percentage = ((value / total) * 100).toFixed(1);
          return `${percentage}%`;
        },
        // Posisi di tengah potongan pie
        align: 'center',
        anchor: 'center',
        // Styling
        font: {
          weight: 'bold',
          size: 12,
        },
        // Warna teks
        color: '#FFFFFF',
        // Background datalabel
        backgroundColor: isDark ? 'rgba(15, 23, 42, 0.78)' : 'rgba(0, 0, 0, 0.6)',
        borderRadius: 4,
        padding: 4,
        // Konfigurasi untuk menampilkan garis penghubung jika label tidak muat
        // Jika potongan terlalu kecil, label akan ditampilkan di luar dengan garis penghubung
        shouldDisplay: (context: any) => {
          // Hitung persentase untuk menentukan apakah potongan cukup besar
          const value = context.raw as number;
          const total = context.dataset.data.reduce((sum: number, val: number) => sum + val, 0);
          const percentage = (value / total) * 100;

          // Jika persentase < 5%, tampilkan di luar dengan garis penghubung
          if (percentage < 5) {
            return false;
          }
          return true;
        },
        // Fallback untuk label yang tidak muat di tengah
        // Jika shouldDisplay: false, Chart.js akan otomatis menampilkan di luar dengan garis penghubung
        // Kita perlu mengatur warna garis penghubung
        connectorColor: chartTextColor,
        connectorWidth: 1,
      },
    },
  };

  const anggaranChartData = useMemo(() => {
    if (!anggaranPerUraian.length) return null;

    // Function to determine color based on percentage
    const getHealthColor = (percentage: number) => {
      if (percentage >= 75) return '#10B981'; // Green - Sehat
      if (percentage >= 50) return '#F59E0B'; // Yellow - Warning
      return '#EF4444'; // Red - Kritis
    };

    const getHealthColorLight = (percentage: number) => {
      if (percentage >= 75) return '#34D399'; // Light Green
      if (percentage >= 50) return '#FCD34D'; // Light Yellow
      return '#F87171'; // Light Red
    };

    // Tampilkan semua uraian tanpa batasan
    return {
      labels: anggaranPerUraian.map(item => item.uraian),
      datasets: [
        {
          label: 'Realisasi',
          data: anggaranPerUraian.map(item => item.realisasi),
          backgroundColor: anggaranPerUraian.map(item => getHealthColorLight(item.persentase)),
          borderColor: anggaranPerUraian.map(item => getHealthColor(item.persentase)),
          hoverBackgroundColor: anggaranPerUraian.map(item => getHealthColor(item.persentase)),
          hoverBorderColor: anggaranPerUraian.map(item => getHealthColor(item.persentase)),
          hoverBorderWidth: 1.5,
          borderWidth: 0,
          borderRadius: 8,
          borderSkipped: false,
          maxBarThickness: 32,
          datalabels: {
            display: (context: any) => {
              const value = context.dataset.data[context.dataIndex] as number;
              return value > 0;
            },
            formatter: (_value: number, context: any) => {
              const originalData = (context.chart.data as any).originalData?.[context.dataIndex];
              if (!originalData || !originalData.pagu) {
                return '';
              }
              const percentage =
                originalData.pagu > 0 ? (originalData.realisasi / originalData.pagu) * 100 : 0;
              const formatted = Number.isFinite(percentage) ? percentage.toFixed(1) : '0.0';
              return `${formatted}%`;
            },
            color: isDark ? '#E2E8F0' : '#111827',
            anchor: 'end',
            align: 'left',
            offset: 12,
            clamp: true,
            font: {
              weight: '600',
              size: 12,
              family: 'Inter, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
            },
            padding: {
              left: 8,
              right: 8,
            },
            clip: false,
          },
        },
        {
          label: 'Sisa',
          data: anggaranPerUraian.map(item => item.sisa),
          backgroundColor: isDark ? '#334155' : '#E5E7EB',
          borderColor: isDark ? '#475569' : '#9CA3AF',
          borderWidth: 0,
          borderRadius: 0,
          borderSkipped: false,
          maxBarThickness: 32,
          datalabels: {
            display: false, // Hide labels for better readability
          },
        },
      ],
      originalData: anggaranPerUraian,
    } as any;
  }, [anggaranPerUraian, isDark]);

  const anggaranChartOptions = useMemo(() => {
    const longestPercentageCharacters = anggaranPerUraian.reduce((max, item) => {
      if (!item) {
        return max;
      }
      const pagu = item.pagu ?? 0;
      const realisasi = item.realisasi ?? 0;
      const percentage = pagu > 0 ? (realisasi / pagu) * 100 : 0;
      const formattedLength = Number.isFinite(percentage) ? percentage.toFixed(1).length : 3;
      return Math.max(max, formattedLength);
    }, 0);
    const rightPadding = Math.min(160, Math.max(90, longestPercentageCharacters * 10));

    return {
      indexAxis: 'y' as const,
      responsive: true,
      maintainAspectRatio: false,
      layout: {
        padding: {
          right: rightPadding,
          left: 16,
          top: 10,
          bottom: 10,
        },
      },
      scales: {
        x: {
          stacked: true,
          beginAtZero: true,
          grid: {
            drawBorder: false,
            color: chartGridColor,
          },
          ticks: {
            padding: 12,
            callback: (value: any) => {
              const numericValue =
                typeof value === 'string' ? parseFloat(value) : (value as number);
              if (!Number.isFinite(numericValue)) {
                return value;
              }
              return formatToShortCurrency(numericValue);
            },
            font: {
              size: 11,
              weight: '500',
            },
            color: chartMutedColor,
          },
        },
        y: {
          stacked: true,
          grid: {
            display: false,
            drawBorder: false,
          },
          ticks: {
            callback: (_value: any, index: number) => {
              const label = anggaranPerUraian[index]?.uraian || '';
              // Tampilkan label lengkap tanpa pemotongan untuk memastikan semua uraian terlihat
              return label;
            },
            font: {
              size: 11, // Sedikit lebih kecil untuk mengakomodasi lebih banyak data
              weight: '500',
            },
            color: chartTextColor,
            // Auto-skip dinonaktifkan untuk memastikan semua label ditampilkan
            autoSkip: false,
            maxRotation: 0,
            minRotation: 0,
          },
        },
      },
      plugins: {
        legend: {
          position: 'top' as const,
          labels: {
            usePointStyle: true,
            boxWidth: 12,
            padding: 20,
            color: chartTextColor,
            font: {
              size: 12,
              weight: '600',
              family: 'Inter, "Segoe UI", "Helvetica Neue", Arial, sans-serif',
            },
            // Add custom legend items for health status
            generateLabels: function (chart: any) {
              const data = chart.data;
              return [
                {
                  text: 'Realisasi',
                  fillStyle: '#22C55E',
                  strokeStyle: '#16A34A',
                  lineWidth: 2,
                  pointStyle: 'rect',
                  hidden: false,
                  index: 0,
                },
                {
                  text: 'Sisa Anggaran',
                  fillStyle: isDark ? '#334155' : '#E5E7EB',
                  strokeStyle: isDark ? '#475569' : '#9CA3AF',
                  lineWidth: 1,
                  pointStyle: 'rect',
                  hidden: false,
                  index: 1,
                },
              ];
            },
          },
        },
        datalabels: {
          display: false, // We'll handle this in the dataset
        },
        tooltip: {
          enabled: true,
          backgroundColor: chartTooltipBg,
          titleColor: '#FFFFFF',
          bodyColor: '#E5E7EB',
          borderColor: chartTooltipBorder,
          borderWidth: 1,
          padding: 12,
          cornerRadius: 8,
          displayColors: true,
          callbacks: {
            title: (items: any[]) => {
              const firstItem = items[0];
              const original = firstItem?.chart?.data?.originalData?.[firstItem.dataIndex] || null;
              if (!original) return '';
              const healthStatus =
                original.persentase >= 75
                  ? '🟢 Sehat'
                  : original.persentase >= 50
                    ? '🟡 Perhatian'
                    : '🔴 Kritis';
              return `${original.uraian} (${healthStatus})`;
            },
            label: (context: any) => {
              const label = context.dataset.label || '';
              const value = context.parsed.x;
              const original = context.chart.data?.originalData?.[context.dataIndex] || null;
              if (!original) return `${label}: Rp ${value.toLocaleString('id-ID')}`;
              const percentage = original.pagu > 0 ? (value / original.pagu) * 100 : 0;
              if (label === 'Realisasi') {
                return `Realisasi: Rp ${value.toLocaleString('id-ID')} (${percentage.toFixed(1)}%)`;
              }
              return `Sisa: Rp ${value.toLocaleString('id-ID')} (${percentage.toFixed(1)}%)`;
            },
            footer: (items: any[]) => {
              const firstItem = items[0];
              const original = firstItem?.chart?.data?.originalData?.[firstItem.dataIndex] || null;
              if (!original) return '';
              return `Pagu (Target): Rp ${original.pagu.toLocaleString('id-ID')}`;
            },
          },
        },
      },
      interaction: {
        intersect: false,
        mode: 'index',
        axis: 'y',
      },
      animation: {
        duration: 750,
        easing: 'easeInOutQuart' as const,
      },
    } as any;
  }, [
    anggaranPerUraian,
    chartGridColor,
    chartMutedColor,
    chartTextColor,
    chartTooltipBg,
    chartTooltipBorder,
    isDark,
  ]);

  if (!activeReport) {
    return (
      <div className="app-surface rounded-2xl border border-slate-200/80 p-6 shadow-sm dark:border-slate-800">
        <div className="text-center text-slate-500 dark:text-slate-400">
          <p>Tidak ada data analitik untuk tahun {selectedYear}.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app-surface rounded-2xl border border-slate-200/80 shadow-sm dark:border-slate-800">
      <div className="border-b border-slate-200/80 p-6 dark:border-slate-800">
        <div className="flex justify-between items-center">
          <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            📊 Analisis Bulanan: {activeReport.reportType}{' '}
            {new Date(activeReport.reportDate).toLocaleDateString('id-ID', {
              month: 'long',
              year: 'numeric',
            })}
          </h3>
        </div>
      </div>

      <div className="p-6 space-y-6">
        {/* Visualisasi Anggaran per Uraian */}
        <div className="app-surface-subtle rounded-2xl border border-slate-200/80 p-6 shadow-sm dark:border-slate-800">
          <div className="flex justify-between items-center mb-6">
            <div>
              <h4 className="mb-1 text-lg font-semibold text-slate-900 dark:text-slate-100">
                📊 Penyerapan Anggaran per Uraian
              </h4>
              <p className="text-sm text-slate-600 dark:text-slate-300">
                Monitoring realisasi anggaran dengan indikator kesehatan penyerapan
                {anggaranPerUraian.length > 0 && (
                  <span className="ml-2 font-medium text-blue-600 dark:text-blue-300">
                    (Menampilkan {anggaranPerUraian.length} uraian)
                  </span>
                )}
              </p>
            </div>
            <div className="flex items-center space-x-4">
              {/* Sort Order Dropdown */}
              <div className="flex items-center space-x-2">
                <label
                  htmlFor="anggaran-sort"
                  className="whitespace-nowrap text-xs text-slate-600 dark:text-slate-300"
                >
                  Urutkan:
                </label>
                <select
                  id="anggaran-sort"
                  value={anggaranSortOrder}
                  onChange={e => setAnggaranSortOrder(e.target.value as any)}
                  className="app-input rounded-md px-2 py-1 text-xs focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="pagu-desc">Pagu Terbesar</option>
                  <option value="pagu-asc">Pagu Terkecil</option>
                  <option value="realisasi-desc">Realisasi Terbesar</option>
                  <option value="realisasi-asc">Realisasi Terkecil</option>
                </select>
              </div>
              <div className="flex items-center space-x-2 text-xs">
                <div className="flex items-center">
                  <div className="w-3 h-3 bg-green-500 rounded-full mr-1"></div>
                  <span className="text-slate-600 dark:text-slate-300">Sehat (≥75%)</span>
                </div>
                <div className="flex items-center">
                  <div className="w-3 h-3 bg-yellow-500 rounded-full mr-1"></div>
                  <span className="text-slate-600 dark:text-slate-300">Warning (50-74%)</span>
                </div>
                <div className="flex items-center">
                  <div className="w-3 h-3 bg-red-500 rounded-full mr-1"></div>
                  <span className="text-slate-600 dark:text-slate-300">Kritis (&lt;50%)</span>
                </div>
              </div>
            </div>
          </div>

          {anggaranChartData ? (
            <div className="relative">
              <div className="h-[600px] overflow-auto rounded-xl border border-slate-200/70 bg-gradient-to-br from-slate-50 to-white p-4 dark:border-slate-800 dark:from-slate-950/70 dark:to-slate-900/40">
                <Bar
                  data={anggaranChartData}
                  options={anggaranChartOptions}
                  key={`anggaran-chart-${activeReport?.id ?? 'none'}-${anggaranPerUraian.length}`}
                />
              </div>
            </div>
          ) : (
            <div className="flex h-80 flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/80 text-slate-500 dark:border-slate-700 dark:bg-slate-950/30 dark:text-slate-400">
              <svg
                className="mb-4 h-16 w-16 text-slate-400 dark:text-slate-500"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1.5}
                  d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                />
              </svg>
              <p className="mb-1 text-lg font-medium text-slate-600 dark:text-slate-300">
                Tidak ada data anggaran
              </p>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Upload file laporan untuk melihat visualisasi penyerapan anggaran
              </p>
            </div>
          )}
        </div>

        {/* Komposisi Anggaran */}
        <div className="rounded-2xl border border-blue-200/70 bg-blue-50/85 p-4 dark:border-blue-900/30 dark:bg-blue-500/10">
          <div className="flex justify-between items-center mb-4">
            <h4 className="text-md font-semibold text-blue-800 dark:text-blue-200">
              💰 Komposisi {compositionView === 'realisasi' ? 'Realisasi' : 'Pagu'} Anggaran
              <span className="ml-2 text-sm font-normal text-slate-600 dark:text-slate-300">
                (
                {compositionView === 'realisasi'
                  ? 'Uang kita paling banyak habis untuk apa?'
                  : 'Uang kita dialokasikan untuk apa?'}
                )
              </span>
            </h4>
            <div className="flex items-center space-x-2">
              <label className="text-sm font-medium text-slate-700 dark:text-slate-200">
                Tampilkan:
              </label>
              <select
                value={compositionView}
                onChange={e => setCompositionView(e.target.value as 'realisasi' | 'pagu')}
                className="app-input rounded-md px-3 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
              >
                <option value="realisasi">Realisasi</option>
                <option value="pagu">Pagu</option>
              </select>
            </div>
          </div>
          {compositionChartData ? (
            <div className="h-80">
              <Doughnut
                data={compositionChartData}
                options={compositionChartOptions}
                key={`composition-chart-${compositionData?.length || 0}-${compositionView}`}
              />
            </div>
          ) : (
            <div className="flex h-80 items-center justify-center text-slate-500 dark:text-slate-400">
              <p>Tidak ada data {compositionView}</p>
            </div>
          )}
        </div>

        {/* AI Analysis Button */}
        <div className="flex justify-center">
          <button
            onClick={generateMonthlyAnalysis}
            className="px-6 py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors flex items-center gap-2"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
              />
            </svg>
            Analisis dengan AI
          </button>
        </div>

        {/* AI Analysis Result */}
        {aiAnalysis && (
          <div className="mt-6 max-h-96 overflow-y-auto rounded-2xl border border-blue-200 bg-gradient-to-br from-blue-50 to-indigo-50 p-4 shadow-sm dark:border-blue-900/30 dark:from-blue-500/10 dark:to-indigo-500/10">
            <div className="flex items-start gap-3">
              <div className="flex-shrink-0">
                <div className="w-6 h-6 bg-blue-600 rounded-full flex items-center justify-center">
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

        {/* XAI Components - Tampilkan jika ada penjelasan AI */}
      </div>
    </div>
  );
};

export default MonthlyAnalyticsPanel;
