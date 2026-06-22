import React from 'react';

type MonthValue = number | 'all' | 'no-date';

interface ActivityDocumentHeaderProps {
  title: string;
  searchPlaceholder: string;
  searchTerm: string;
  onSearchChange: (value: string) => void;
  monthValue: MonthValue;
  onMonthChange: (event: React.ChangeEvent<HTMLSelectElement>) => void;
  monthOptions: { label: string; value: number }[];
  hasNoDateActivities: boolean;
  totalCount: number;
  includedCount: number;
  remainingCount: number;
  includedLabel: string;
  remainingLabel: string;
  editLabel: string;
  onEdit: () => void;
  editDisabled?: boolean;
  editTitle?: string;
  onImportPdf?: () => void;
  importPdfDisabled?: boolean;
  onGeneratePdf: () => void;
  pdfDisabled?: boolean;
  isGeneratingPdf?: boolean;
  isAdmin?: boolean;
  units?: { id?: number; name: string }[];
  adminDocumentUnitId?: number | null;
  onAdminDocumentUnitIdChange?: (id: number | null) => void;
}

const MetricCard = ({
  label,
  value,
  tone,
  icon,
}: {
  label: string;
  value: number;
  tone: 'blue' | 'green' | 'amber';
  icon: React.ReactNode;
}) => {
  const toneClasses = {
    blue: 'bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300',
    green: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/10 dark:text-amber-300',
  }[tone];

  return (
    <div className="app-surface rounded-lg border border-slate-200/80 p-3 shadow-sm dark:border-slate-800">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm text-slate-500 dark:text-slate-300">{label}</p>
          <p className="mt-4 text-xl font-semibold leading-none text-slate-950 dark:text-white">
            {value}
          </p>
        </div>
        <div className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full ${toneClasses}`}>
          {icon}
        </div>
      </div>
    </div>
  );
};

const ActivityDocumentHeader: React.FC<ActivityDocumentHeaderProps> = ({
  title,
  searchPlaceholder,
  searchTerm,
  onSearchChange,
  monthValue,
  onMonthChange,
  monthOptions,
  hasNoDateActivities,
  totalCount,
  includedCount,
  remainingCount,
  includedLabel,
  remainingLabel,
  editLabel,
  onEdit,
  editDisabled,
  editTitle,
  onImportPdf,
  importPdfDisabled,
  onGeneratePdf,
  pdfDisabled,
  isGeneratingPdf,
  isAdmin,
  units,
  adminDocumentUnitId,
  onAdminDocumentUnitIdChange,
}) => (
  <>
    <div className="rounded-lg border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900/80">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-2.5 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="text-lg font-medium text-slate-950 dark:text-slate-100">{title}</h2>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <button
            type="button"
            onClick={onEdit}
            disabled={editDisabled}
            title={editTitle}
            className="inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-blue-600 px-3.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span>{editLabel}</span>
            <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 5v14M5 12h14" />
            </svg>
          </button>
          <button
            type="button"
            onClick={onImportPdf}
            disabled={importPdfDisabled}
            className="inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <span>Import PDF</span>
            <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-8l-4-4m0 0L8 8m4-4v12" />
            </svg>
          </button>
          <button
            type="button"
            onClick={onGeneratePdf}
            disabled={pdfDisabled}
            className="inline-flex h-9 items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-red-400 bg-white px-3.5 text-sm font-medium text-red-500 transition-colors hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-red-500/70 dark:bg-slate-900 dark:text-red-300 dark:hover:bg-red-950/20"
          >
            <span>{isGeneratingPdf ? 'Membuat PDF...' : 'Generate PDF'}</span>
            <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M14 3H7a2 2 0 00-2 2v14a2 2 0 002 2h10a2 2 0 002-2V8l-5-5z" />
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M14 3v5h5" />
            </svg>
          </button>
        </div>
      </div>
      <div className="flex flex-col gap-3 px-4 py-2.5 lg:flex-row lg:items-center">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Cari Kegiatan</span>
          <div className="relative">
            <span className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-4 text-slate-500 dark:text-slate-400">
              <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M21 21l-4.35-4.35m1.6-4.65a6 6 0 11-12 0 6 6 0 0112 0z" />
              </svg>
            </span>
            <input
              type="text"
              value={searchTerm}
              onChange={event => onSearchChange(event.target.value)}
              placeholder={searchPlaceholder}
              className="app-input h-9 w-full rounded-lg py-2 pl-10 pr-4 text-sm shadow-none focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </label>
        <label className="flex w-full items-center gap-3 lg:w-auto">
          <span className="shrink-0 text-sm text-slate-700 dark:text-slate-300">Bulan :</span>
          <div className="relative w-full lg:w-[128px]">
            <select
              value={monthValue.toString()}
              onChange={onMonthChange}
              className="app-input h-9 w-full appearance-none rounded-lg px-3.5 pr-9 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              title="Filter Bulan"
              aria-label="Filter Bulan"
            >
              {monthOptions.map(option => (
                <option key={option.value} value={option.value.toString()}>
                  {option.label}
                </option>
              ))}
              {hasNoDateActivities && <option value="no-date">Tanpa Tanggal</option>}
            </select>
            <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-slate-700 dark:text-slate-300">
              <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M6 9l6 6 6-6" />
              </svg>
            </span>
          </div>
        </label>
        {isAdmin && (
          <label className="flex w-full items-center gap-3 lg:w-auto">
            <span className="shrink-0 text-sm text-slate-700 dark:text-slate-300">Unit :</span>
            <div className="relative w-full lg:w-[200px]">
              <select
                value={adminDocumentUnitId || ''}
                onChange={e => onAdminDocumentUnitIdChange?.(e.target.value ? Number(e.target.value) : null)}
                className="app-input h-9 w-full appearance-none rounded-lg px-3.5 pr-9 text-sm shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                title="Filter Unit"
                aria-label="Filter Unit"
              >
                <option value="">Semua Unit</option>
                {units?.map(u => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
              <span className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-3 text-slate-700 dark:text-slate-300">
                <svg className="h-[18px] w-[18px]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.8} d="M6 9l6 6 6-6" />
                </svg>
              </span>
            </div>
          </label>
        )}
      </div>
    </div>
    <div className="grid gap-3 md:grid-cols-3">
      <MetricCard
        label="Total Kegiatan"
        value={totalCount}
        tone="blue"
        icon={
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 7l8-4 8 4-8 4-8-4z" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 12l8 4 8-4M4 17l8 4 8-4" />
          </svg>
        }
      />
      <MetricCard
        label={includedLabel}
        value={includedCount}
        tone="green"
        icon={
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 21h14a2 2 0 002-2v-7l-3 3-3-3-3 3-3-3-3 3-3-3v7a2 2 0 002 2zM7 3h10l1 9H6l1-9z" />
          </svg>
        }
      />
      <MetricCard
        label={remainingLabel}
        value={remainingCount}
        tone="amber"
        icon={
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6l4 2" />
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        }
      />
    </div>
  </>
);

export default ActivityDocumentHeader;
