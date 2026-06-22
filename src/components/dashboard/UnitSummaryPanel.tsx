import React, { useState, useEffect } from 'react';

interface UnitSummary {
  unitId: number;
  unitName: string;
  parentId: number | null;
  parentName: string | null;
  resultId: string | null;
  reportDate: string | null;
  paguRevisi: number;
  realisasi: number;
  sisaAnggaran: number;
  persentase: number;
  hasData: boolean;
  // Aggregated totals (sum of self + all children)
  aggPaguRevisi?: number;
  aggRealisasi?: number;
  aggSisaAnggaran?: number;
  aggPersentase?: number;
  // Children units
  children?: UnitSummary[];
}

interface UnitSummaryPanelProps {
  unitSummaries: UnitSummary[];
  formatCurrency: (value: number) => string;
  isLoading?: boolean;
  onUnitClick?: (unitId: number) => void;
  selectedUnitId?: number | null;
}

const getHealthBadge = (persentase: number) => {
  if (persentase >= 75)
    return {
      color: 'bg-green-100 text-green-800 dark:bg-green-700/60 dark:text-green-100',
      label: 'Sehat',
    };
  if (persentase >= 50)
    return {
      color: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-700/60 dark:text-yellow-100',
      label: 'Perhatian',
    };
  return { color: 'bg-red-100 text-red-800 dark:bg-red-700/60 dark:text-red-100', label: 'Kritis' };
};

const getProgressBarColor = (persentase: number) => {
  if (persentase >= 75) return 'bg-green-500 dark:bg-emerald-400';
  if (persentase >= 50) return 'bg-yellow-500 dark:bg-yellow-400';
  return 'bg-red-500 dark:bg-red-400';
};

// Helper to count all units recursively
const countAllUnits = (units: UnitSummary[]): number => {
  let count = units.length;
  units.forEach(unit => {
    if (unit.children && unit.children.length > 0) {
      count += countAllUnits(unit.children);
    }
  });
  return count;
};

// Helper to calculate grand totals from hierarchical structure
const calculateGrandTotals = (units: UnitSummary[]) => {
  let totalPagu = 0;
  let totalRealisasi = 0;

  units.forEach(unit => {
    totalPagu += unit.aggPaguRevisi ?? unit.paguRevisi;
    totalRealisasi += unit.aggRealisasi ?? unit.realisasi;
  });

  return {
    totalPagu,
    totalRealisasi,
    totalSisa: totalPagu - totalRealisasi,
    avgPersentase: totalPagu > 0 ? (totalRealisasi / totalPagu) * 100 : 0,
  };
};

// Helper to sort units by pagu (highest to lowest)
const sortByPaguDescending = (units: UnitSummary[]): UnitSummary[] => {
  return [...units].sort((a, b) => {
    const paguA = a.aggPaguRevisi ?? a.paguRevisi;
    const paguB = b.aggPaguRevisi ?? b.paguRevisi;
    return paguB - paguA; // Descending order (largest first)
  });
};

// Table Row Component for a single unit
interface UnitTableRowProps {
  unit: UnitSummary;
  formatCurrency: (value: number) => string;
  depth?: number;
  isExpanded?: boolean;
  hasChildren?: boolean;
  onToggleExpand?: () => void;
}

const UnitTableRow: React.FC<UnitTableRowProps> = ({
  unit,
  formatCurrency,
  depth = 0,
  isExpanded = false,
  hasChildren = false,
  onToggleExpand,
}) => {
  const persentase = unit.aggPersentase ?? unit.persentase;
  const healthBadge = getHealthBadge(persentase);
  const pagu = unit.aggPaguRevisi ?? unit.paguRevisi;
  const realisasi = unit.aggRealisasi ?? unit.realisasi;
  const sisa = unit.aggSisaAnggaran ?? unit.sisaAnggaran;

  // Calculate padding based on depth (16px base + 24px per depth level)
  const paddingLeft = `${depth * 24 + 16}px`;

  return (
    <tr
      className={`
                border-b border-slate-200 transition-colors dark:border-slate-700
                ${depth > 0 ? 'bg-slate-50/70 dark:bg-slate-900/60' : 'bg-white dark:bg-slate-900/80'}
                hover:bg-slate-100 dark:hover:bg-slate-800/80
            `}
    >
      {/* Unit Name */}
      <td className="py-3 pr-3" style={{ paddingLeft }}>
        <div className="flex items-center gap-2">
          {hasChildren && (
            <button
              onClick={e => {
                e.stopPropagation();
                onToggleExpand?.();
              }}
              className="rounded p-1 transition-colors hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className={`transform text-slate-500 transition-transform dark:text-slate-400 ${isExpanded ? 'rotate-90' : ''}`}
              >
                <polyline points="9 18 15 12 9 6"></polyline>
              </svg>
            </button>
          )}
          {depth > 0 && !hasChildren && <span className="w-6"></span>}
          <span
            className={`text-sm ${depth > 0 ? 'text-slate-600 dark:text-slate-300' : 'font-medium text-slate-900 dark:text-slate-100'}`}
          >
            {unit.unitName}
          </span>
          {hasChildren && (
            <span className="text-xs text-slate-400 dark:text-slate-500">
              ({unit.children?.length || 0})
            </span>
          )}
        </div>
      </td>

      {/* Pagu */}
      <td className="py-3 px-3 text-right">
        <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
          {formatCurrency(pagu)}
        </span>
      </td>

      {/* Realisasi */}
      <td className="py-3 px-3 text-right">
        <span className="text-sm font-medium text-green-600 dark:text-emerald-400">
          {formatCurrency(realisasi)}
        </span>
      </td>

      {/* Sisa */}
      <td className="py-3 px-3 text-right">
        <span className="text-sm font-medium text-blue-600 dark:text-cyan-400">
          {formatCurrency(sisa)}
        </span>
      </td>

      {/* Capaian */}
      <td className="py-3 px-3">
        <div className="flex items-center gap-2">
          <div className="h-2 max-w-[80px] flex-1 rounded-full bg-slate-200 dark:bg-slate-700">
            <div
              className={`h-2 rounded-full transition-all ${getProgressBarColor(persentase)}`}
              style={{ width: `${Math.min(persentase, 100)}%` }}
            ></div>
          </div>
          <span className="min-w-[50px] text-right text-sm font-semibold text-slate-900 dark:text-slate-100">
            {persentase.toFixed(1)}%
          </span>
        </div>
      </td>

      {/* Status */}
      <td className="py-3 px-4 text-center">
        <span className={`text-xs px-2 py-1 rounded-full font-semibold ${healthBadge.color}`}>
          {healthBadge.label}
        </span>
      </td>
    </tr>
  );
};

// Expandable Parent Row with Children
interface ExpandableUnitRowProps {
  unit: UnitSummary;
  formatCurrency: (value: number) => string;
  isDefaultExpanded?: boolean;
  depth?: number;
}

const ExpandableUnitRow: React.FC<ExpandableUnitRowProps> = ({
  unit,
  formatCurrency,
  isDefaultExpanded = false,
  depth = 0,
}) => {
  const [isExpanded, setIsExpanded] = useState(isDefaultExpanded);

  useEffect(() => {
    setIsExpanded(isDefaultExpanded);
  }, [isDefaultExpanded]);

  const directChildren = sortByPaguDescending(unit.children ?? []);

  return (
    <>
      <UnitTableRow
        unit={unit}
        formatCurrency={formatCurrency}
        hasChildren={directChildren.length > 0}
        isExpanded={isExpanded}
        onToggleExpand={() => setIsExpanded(!isExpanded)}
        depth={depth}
      />
      {isExpanded &&
        directChildren.map(child => {
          const hasGrandChildren = child.children && child.children.length > 0;

          if (hasGrandChildren) {
            return (
              <ExpandableUnitRow
                key={child.unitId}
                unit={child}
                formatCurrency={formatCurrency}
                depth={depth + 1}
              />
            );
          }

          return (
            <UnitTableRow
              key={child.unitId}
              unit={child}
              formatCurrency={formatCurrency}
              depth={depth + 1}
            />
          );
        })}
    </>
  );
};

const UnitSummaryPanel: React.FC<UnitSummaryPanelProps> = ({
  unitSummaries,
  formatCurrency,
  isLoading = false,
  onUnitClick,
  selectedUnitId,
}) => {
  if (isLoading) {
    return (
      <div className="app-surface rounded-2xl p-6 shadow-sm">
        <div className="animate-pulse">
          <div className="mb-4 h-6 w-1/3 rounded bg-slate-200 dark:bg-slate-700"></div>
          <div className="space-y-2">
            {[1, 2, 3, 4, 5].map(i => (
              <div key={i} className="h-10 rounded bg-slate-100 dark:bg-slate-800"></div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (unitSummaries.length === 0) {
    return (
      <div className="app-surface overflow-hidden rounded-2xl shadow-sm">
        <div className="p-4 bg-gradient-to-r from-indigo-600 to-purple-600 text-white">
          <h3 className="text-lg font-semibold flex items-center gap-2">
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
              />
            </svg>
            Kemenko PMK
          </h3>
        </div>
        <div className="p-6 text-center text-slate-500 dark:text-slate-400">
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
          <p className="font-medium text-slate-700 dark:text-slate-300">Belum ada data unit</p>
          <p className="text-sm mt-1">Unit kerja belum mengunggah laporan realisasi anggaran.</p>
        </div>
      </div>
    );
  }

  // Calculate totals from all data (no filtering - always show all units)
  const totalUnitCount = countAllUnits(unitSummaries);
  const { totalPagu, totalRealisasi, totalSisa, avgPersentase } =
    calculateGrandTotals(unitSummaries);

  // All units sorted by pagu (highest first)
  const allUnits = sortByPaguDescending(unitSummaries);

  return (
    <div className="app-surface overflow-hidden rounded-2xl shadow-sm">
      {/* Header */}
      <div className="p-4 bg-gradient-to-r from-indigo-600 to-purple-600 text-white">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold flex items-center gap-2">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
                />
              </svg>
              Kemenko PMK
            </h3>
            <p className="text-indigo-100 text-sm mt-1">Menampilkan {totalUnitCount} unit kerja</p>
          </div>
          <div className="text-right">
            <p className="text-sm text-indigo-100">Total Realisasi</p>
            <p className="text-2xl font-bold">{avgPersentase.toFixed(1)}%</p>
          </div>
        </div>
      </div>

      {/* Summary Bar */}
      <div className="grid grid-cols-3 divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/80 dark:divide-slate-700 dark:border-slate-700 dark:bg-slate-900/70">
        <div className="p-3 text-center">
          <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-300">
            Total Pagu Revisi
          </p>
          <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            {formatCurrency(totalPagu)}
          </p>
        </div>
        <div className="p-3 text-center">
          <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-300">
            Total Realisasi
          </p>
          <p className="text-sm font-semibold text-green-600 dark:text-emerald-400">
            {formatCurrency(totalRealisasi)}
          </p>
        </div>
        <div className="p-3 text-center">
          <p className="text-xs uppercase tracking-wide text-slate-500 dark:text-slate-300">
            Total Sisa
          </p>
          <p className="text-sm font-semibold text-blue-600 dark:text-cyan-400">
            {formatCurrency(totalSisa)}
          </p>
        </div>
      </div>

      {/* Legend */}
      <div className="border-b border-slate-200 bg-slate-50/70 px-4 py-2 dark:border-slate-700 dark:bg-slate-900/50">
        <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Keterangan:
          </span>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-green-500 dark:bg-emerald-400"></div>
            <span className="text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-green-700 dark:text-emerald-400">Sehat</span> (≥
              75%)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-yellow-500 dark:bg-yellow-400"></div>
            <span className="text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-yellow-700 dark:text-yellow-400">Perhatian</span>{' '}
              (50% - 74%)
            </span>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-3 h-3 rounded-full bg-red-500 dark:bg-red-400"></div>
            <span className="text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-red-700 dark:text-red-400">Kritis</span> (&lt;
              50%)
            </span>
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="app-table overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800">
              <th className="py-3 pl-4 pr-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Unit Kerja
              </th>
              <th className="py-3 px-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Pagu Revisi
              </th>
              <th className="py-3 px-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Realisasi
              </th>
              <th className="py-3 px-3 text-right text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Sisa
              </th>
              <th className="py-3 px-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Capaian
              </th>
              <th className="py-3 px-4 text-center text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
                Status
              </th>
            </tr>
          </thead>
          <tbody>
            {allUnits.map(unit => {
              const hasChildren = unit.children && unit.children.length > 0;
              if (hasChildren) {
                return (
                  <ExpandableUnitRow
                    key={unit.unitId}
                    unit={unit}
                    formatCurrency={formatCurrency}
                  />
                );
              }
              return (
                <UnitTableRow
                  key={unit.unitId}
                  unit={unit}
                  formatCurrency={formatCurrency}
                  depth={0}
                />
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default UnitSummaryPanel;
