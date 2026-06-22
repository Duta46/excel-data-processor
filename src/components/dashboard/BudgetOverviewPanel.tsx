import React from 'react';

interface BudgetOverviewPanelProps {
  activeTotals: number[];
  progressPercentage: number;
  additionalTotals: { outstanding: number; komitmen: number };
  budgetView: string;
  formatCurrency: (value: number) => string;
  jumlahSeluruhnya?: { paguRevisi: number; realisasi: number; sisaAnggaran: number } | null;
}

const BudgetOverviewPanel: React.FC<BudgetOverviewPanelProps> = ({
  activeTotals,
  progressPercentage,
  additionalTotals,
  budgetView,
  formatCurrency,
  jumlahSeluruhnya,
}) => {
  const paguRevisi = activeTotals[0] || 0;
  const realisasi = activeTotals[4] || 0;
  const sisa = paguRevisi - realisasi;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="app-surface rounded-lg border border-slate-200/80 p-3 shadow-sm dark:border-slate-800">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm text-slate-500 dark:text-slate-300">Pagu Revisi</p>
              <p className="mt-4 text-xl font-semibold text-slate-950 dark:text-white">
                {formatCurrency(paguRevisi)}
              </p>
            </div>
            <svg className="mt-0.5 h-5 w-5 text-blue-600" viewBox="0 0 24 24" fill="currentColor">
              <path d="M4 5.5A2.5 2.5 0 016.5 3h11A2.5 2.5 0 0120 5.5v13a1 1 0 01-1.447.894L16 18.118l-2.553 1.276a1 1 0 01-.894 0L10 18.118l-2.553 1.276A1 1 0 016 18.5v-13A.5.5 0 005.5 5H5a1 1 0 00-1 1v1h1.5a1 1 0 010 2H3a1 1 0 01-1-1V6a3 3 0 013-3h.5A2.48 2.48 0 004 5.5zM8 7a1 1 0 000 2h8a1 1 0 100-2H8zm0 4a1 1 0 100 2h8a1 1 0 100-2H8z" />
            </svg>
          </div>
        </div>
        <div className="app-surface rounded-lg border border-slate-200/80 p-3 shadow-sm dark:border-slate-800">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm text-slate-500 dark:text-slate-300">Realisasi</p>
              <p className="mt-4 text-xl font-semibold text-slate-950 dark:text-white">
                {formatCurrency(realisasi)}
              </p>
            </div>
            <svg className="mt-0.5 h-5 w-5 text-blue-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 17l6-6 4 4 8-8" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M14 7h7v7" />
            </svg>
          </div>
        </div>
        <div className="app-surface rounded-lg border border-slate-200/80 p-3 shadow-sm dark:border-slate-800">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm text-slate-500 dark:text-slate-300">Sisa Anggaran</p>
              <p className="mt-4 text-xl font-semibold text-slate-950 dark:text-white">
                {formatCurrency(sisa)}
              </p>
            </div>
            <svg className="mt-0.5 h-5 w-5 text-blue-600" viewBox="0 0 24 24" fill="currentColor">
              <path d="M12 3L3 8v2h18V8l-9-5zm0 2.2L16.7 8H7.3L12 5.2zM5 11v7H3v2h18v-2h-2v-7h-2v7h-3v-7h-2v7H9v-7H7v7H5v-7z" />
            </svg>
          </div>
        </div>
        <div className="app-surface rounded-lg border border-slate-200/80 p-3 shadow-sm dark:border-slate-800">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm text-slate-500 dark:text-slate-300">Capaian Realisasi</p>
              <p className="mt-4 text-xl font-semibold text-slate-950 dark:text-white">
                {progressPercentage.toFixed(2)}%
              </p>
            </div>
            <svg className="mt-0.5 h-5 w-5 text-blue-600" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 5L5 19" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M7 7h.01M17 17h.01" />
            </svg>
          </div>
        </div>
      </div>
      {(budgetView.includes('outstanding') || budgetView.includes('komitmen')) &&
        (additionalTotals.outstanding > 0 || additionalTotals.komitmen > 0) && (
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-sm text-slate-600 dark:text-slate-300">
            {budgetView.includes('outstanding') && additionalTotals.outstanding > 0 && (
              <div>
                <span className="font-semibold text-yellow-800 dark:text-yellow-300">
                  Outstanding:
                </span>{' '}
                {formatCurrency(additionalTotals.outstanding)}
              </div>
            )}
            {budgetView.includes('komitmen') && additionalTotals.komitmen > 0 && (
              <div>
                <span className="font-semibold text-orange-800 dark:text-orange-300">
                  Komitmen:
                </span>{' '}
                {formatCurrency(additionalTotals.komitmen)}
              </div>
            )}
          </div>
        )}
    </div>
  );
};

export default BudgetOverviewPanel;
