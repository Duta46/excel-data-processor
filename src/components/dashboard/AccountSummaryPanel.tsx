import React, { useState } from 'react';
import type { Level7SummaryItem } from '../../hooks/useProcessedMetrics';
import { getLevel7Segment, isSixDigitSegment } from '@/utils/dataNormalization';

interface UnitOption {
  id: number;
  name: string;
  allowedPatterns: string[];
  displayName?: string;
  depth?: number;
}

interface AccountSummaryPanelProps {
  totals: Level7SummaryItem[];
  budgetView: string;
  show: boolean;
  onToggle: () => void;
  formatCurrency: (value: number) => string;
  isAdmin?: boolean;
  units?: UnitOption[];
  selectedUnitId?: number | null;
  onUnitChange?: (unitId: number | null) => void;
  rawData?: any[]; // For filtering by unit patterns
  accountNameMap?: Map<string, string>;
}

type SortColumn =
  | 'code'
  | 'uraian'
  | 'paguRevisi'
  | 'realisasi'
  | 'sisa'
  | 'outstanding'
  | 'komitmen'
  | 'persentase';
type SortDirection = 'asc' | 'desc';

const AccountSummaryPanel: React.FC<AccountSummaryPanelProps> = ({
  totals,
  budgetView,
  show,
  onToggle,
  formatCurrency,
  isAdmin = false,
  units = [],
  selectedUnitId = null,
  onUnitChange,
  rawData = [],
  accountNameMap,
}) => {
  const [sortColumn, setSortColumn] = useState<SortColumn>('paguRevisi');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');

  const handleSort = (column: SortColumn) => {
    if (sortColumn === column) {
      setSortDirection(prev => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortColumn(column);
      setSortDirection('desc');
    }
  };

  const SortIcon = ({ column }: { column: SortColumn }) => {
    if (sortColumn !== column) {
      return (
        <svg
          className="ml-1 h-3 w-3 text-slate-400 dark:text-slate-500"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M7 16V4m0 0L3 8m4-4l4 4m6 0v12m0 0l4-4m-4 4l-4-4"
          />
        </svg>
      );
    }
    return (
      <svg
        className="w-3 h-3 ml-1 text-indigo-600 dark:text-indigo-400"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
      >
        {sortDirection === 'asc' ? (
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 15l7-7 7 7" />
        ) : (
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        )}
      </svg>
    );
  };
  // Compute filtered totals based on selected unit's allowed patterns
  const filteredTotals = React.useMemo(() => {
    // If no unit selected or not admin, return original totals
    if (!selectedUnitId || !isAdmin) return totals;

    const selectedUnit = units.find(u => u.id === selectedUnitId);
    if (!selectedUnit || selectedUnit.allowedPatterns.length === 0) return totals;

    // If we have raw data, filter it and compute level7 totals
    if (rawData && rawData.length > 0) {
      // Filter raw data by unit's allowed patterns
      const filteredData = rawData.filter(row => {
        const code = String(row[0] || '');
        return selectedUnit.allowedPatterns.some(pattern => code.startsWith(pattern));
      });

      // Compute level7 totals from filtered data
      const totalsMap = new Map<string, Level7SummaryItem>();

      filteredData.forEach(row => {
        const kode = row[0];
        if (typeof kode !== 'string') return;

        const accountCode = getLevel7Segment(kode);
        if (!accountCode || !isSixDigitSegment(accountCode)) return;

        const paguRevisi = Number(row[2]) || 0;
        const realisasi = Number(row[6]) || 0;

        if (totalsMap.has(accountCode)) {
          const current = totalsMap.get(accountCode)!;
          current.paguRevisi += paguRevisi;
          current.realisasi += realisasi;
          current.sisa = current.paguRevisi - current.realisasi;
          current.persentase =
            current.paguRevisi > 0 ? (current.realisasi / current.paguRevisi) * 100 : 0;
        } else {
          const accountName =
            accountNameMap?.get(accountCode) || String(row[1]) || `Akun ${accountCode}`;
          totalsMap.set(accountCode, {
            code: accountCode,
            uraian: accountName,
            paguRevisi,
            realisasi,
            outstanding: 0,
            komitmen: 0,
            persentase: paguRevisi > 0 ? (realisasi / paguRevisi) * 100 : 0,
            sisa: paguRevisi - realisasi,
          });
        }
      });

      return Array.from(totalsMap.values());
    }

    // Fallback: return empty if no raw data available
    return [];
  }, [totals, selectedUnitId, units, isAdmin, rawData, accountNameMap]);

  if (totals.length === 0 && !selectedUnitId) {
    return null;
  }

  // Check if we need to show outstanding/komitmen columns
  const showOutstanding =
    budgetView.includes('outstanding') && filteredTotals.some(item => item.outstanding > 0);
  const showKomitmen =
    budgetView.includes('komitmen') && filteredTotals.some(item => item.komitmen > 0);

  return (
    <div className="app-surface overflow-hidden rounded-2xl border border-slate-200/80 shadow-md dark:border-slate-800">
      <div className="border-b border-slate-200/80 px-5 py-3 dark:border-slate-800">
        <h3 className="text-base font-medium text-slate-900 dark:text-slate-100">
          Rekapitulasi per Akun
        </h3>
      </div>

      <div>
        {filteredTotals.length === 0 ? (
          <div className="py-6 text-center text-slate-500 dark:text-slate-400">
            <svg
              className="mx-auto mb-3 h-12 w-12 text-slate-300 dark:text-slate-600"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
              />
            </svg>
            <p>Tidak ada data untuk unit yang dipilih</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80">
                  <th
                    className="cursor-pointer py-2.5 pl-4 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-600 transition-colors hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                    onClick={() => handleSort('code')}
                  >
                    <div className="flex items-center">
                      Kode
                      <SortIcon column="code" />
                    </div>
                  </th>
                  <th
                    className="cursor-pointer px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-600 transition-colors hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                    onClick={() => handleSort('uraian')}
                  >
                    <div className="flex items-center">
                      Uraian
                      <SortIcon column="uraian" />
                    </div>
                  </th>
                  <th
                    className="cursor-pointer px-3 py-2.5 text-right text-xs font-semibold uppercase tracking-wide text-slate-600 transition-colors hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                    onClick={() => handleSort('paguRevisi')}
                  >
                    <div className="flex items-center justify-end">
                      Pagu Revisi
                      <SortIcon column="paguRevisi" />
                    </div>
                  </th>
                  <th
                    className="cursor-pointer px-3 py-2.5 text-right text-xs font-semibold uppercase tracking-wide text-slate-600 transition-colors hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                    onClick={() => handleSort('realisasi')}
                  >
                    <div className="flex items-center justify-end">
                      Realisasi
                      <SortIcon column="realisasi" />
                    </div>
                  </th>
                  <th
                    className="cursor-pointer px-3 py-2.5 text-right text-xs font-semibold uppercase tracking-wide text-slate-600 transition-colors hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                    onClick={() => handleSort('sisa')}
                  >
                    <div className="flex items-center justify-end">
                      Sisa
                      <SortIcon column="sisa" />
                    </div>
                  </th>
                  {showOutstanding && (
                    <th
                      className="cursor-pointer px-3 py-2.5 text-right text-xs font-semibold uppercase tracking-wide text-slate-600 transition-colors hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                      onClick={() => handleSort('outstanding')}
                    >
                      <div className="flex items-center justify-end">
                        Outstanding
                        <SortIcon column="outstanding" />
                      </div>
                    </th>
                  )}
                  {showKomitmen && (
                    <th
                      className="cursor-pointer px-3 py-2.5 text-right text-xs font-semibold uppercase tracking-wide text-slate-600 transition-colors hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                      onClick={() => handleSort('komitmen')}
                    >
                      <div className="flex items-center justify-end">
                        Komitmen
                        <SortIcon column="komitmen" />
                      </div>
                    </th>
                  )}
                  <th
                    className="cursor-pointer px-4 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-600 transition-colors hover:bg-slate-200 dark:text-slate-300 dark:hover:bg-slate-700"
                    onClick={() => handleSort('persentase')}
                  >
                    <div className="flex items-center">
                      Capaian
                      <SortIcon column="persentase" />
                    </div>
                  </th>
                </tr>
              </thead>
              <tbody>
                {[...filteredTotals]
                  .sort((a, b) => {
                    let aVal: string | number;
                    let bVal: string | number;

                    switch (sortColumn) {
                      case 'code':
                        aVal = a.code;
                        bVal = b.code;
                        break;
                      case 'uraian':
                        aVal = a.uraian;
                        bVal = b.uraian;
                        break;
                      case 'paguRevisi':
                        aVal = a.paguRevisi;
                        bVal = b.paguRevisi;
                        break;
                      case 'realisasi':
                        aVal = a.realisasi;
                        bVal = b.realisasi;
                        break;
                      case 'sisa':
                        aVal = a.sisa;
                        bVal = b.sisa;
                        break;
                      case 'outstanding':
                        aVal = a.outstanding;
                        bVal = b.outstanding;
                        break;
                      case 'komitmen':
                        aVal = a.komitmen;
                        bVal = b.komitmen;
                        break;
                      case 'persentase':
                        aVal = a.paguRevisi > 0 ? (a.realisasi / a.paguRevisi) * 100 : 0;
                        bVal = b.paguRevisi > 0 ? (b.realisasi / b.paguRevisi) * 100 : 0;
                        break;
                      default:
                        aVal = a.paguRevisi;
                        bVal = b.paguRevisi;
                    }

                    if (typeof aVal === 'string' && typeof bVal === 'string') {
                      return sortDirection === 'asc'
                        ? aVal.localeCompare(bVal, 'id-ID')
                        : bVal.localeCompare(aVal, 'id-ID');
                    }

                    return sortDirection === 'asc'
                      ? (aVal as number) - (bVal as number)
                      : (bVal as number) - (aVal as number);
                  })
                  .map(item => {
                    const realisasiPercent =
                      item.paguRevisi > 0
                        ? Math.min(100, (item.realisasi / item.paguRevisi) * 100)
                        : 0;

                    return (
                      <tr
                        key={item.code}
                        className="border-b border-slate-100 bg-white transition-colors hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:bg-slate-800/70"
                      >
                        {/* Kode */}
                        <td className="py-2 pl-4 pr-3">
                          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                            {item.code}
                          </span>
                        </td>

                        {/* Uraian */}
                        <td className="py-2 px-3">
                          <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {item.uraian}
                          </span>
                        </td>

                        {/* Pagu */}
                        <td className="py-2 px-3 text-right">
                          <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                            {item.paguRevisi?.toLocaleString('id-ID') || '0'}
                          </span>
                        </td>

                        {/* Realisasi */}
                        <td className="py-2 px-3 text-right">
                          <span className="text-sm font-medium text-green-600 dark:text-emerald-400">
                            {item.realisasi?.toLocaleString('id-ID') || '0'}
                          </span>
                        </td>

                        {/* Sisa */}
                        <td className="py-2 px-3 text-right">
                          <span className="text-sm font-medium text-blue-600 dark:text-cyan-400">
                            {item.sisa?.toLocaleString('id-ID') || '0'}
                          </span>
                        </td>

                        {/* Outstanding (optional) */}
                        {showOutstanding && (
                          <td className="py-2 px-3 text-right">
                            <span className="text-sm font-medium text-yellow-700 dark:text-yellow-300">
                              {item.outstanding > 0
                                ? item.outstanding.toLocaleString('id-ID')
                                : '-'}
                            </span>
                          </td>
                        )}

                        {/* Komitmen (optional) */}
                        {showKomitmen && (
                          <td className="py-2 px-3 text-right">
                            <span className="text-sm font-medium text-orange-700 dark:text-orange-300">
                              {item.komitmen > 0 ? item.komitmen.toLocaleString('id-ID') : '-'}
                            </span>
                          </td>
                        )}

                        {/* Capaian */}
                        <td className="py-2 px-4">
                          <div className="flex items-center gap-1.5">
                            <div className="flex h-1.5 max-w-[72px] flex-1 rounded-full bg-slate-200 dark:bg-slate-700">
                              <div
                                className="h-1.5 rounded-full transition-all bg-blue-500 dark:bg-blue-400"
                                style={{ width: `${Math.min(realisasiPercent, 100)}%` }}
                              ></div>
                            </div>
                            <span className="min-w-[46px] text-right text-sm font-semibold text-slate-900 dark:text-slate-100">
                              {realisasiPercent.toFixed(1)}%
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default AccountSummaryPanel;
