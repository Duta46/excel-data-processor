import React from 'react';

interface UnitStat {
  unitId: number;
  unitName: string;
  total: number;
  masuk: number;
  belum: number;
}

interface AdminGlobalUnitListProps {
  docType: 'rkb' | 'lkbb';
  stats: UnitStat[];
  onUnitSelect: (unitId: number) => void;
}

const AdminGlobalUnitList: React.FC<AdminGlobalUnitListProps> = ({ docType, stats, onUnitSelect }) => {
  const docLabel = docType === 'rkb' ? 'RKB' : 'LKKB';

  return (
    <div className="mt-4 space-y-4">
      <h2 className="text-xl font-semibold text-slate-900 dark:text-slate-100">
        Pilih Unit untuk melihat {docLabel}
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {stats.map((stat) => (
          <button
            key={stat.unitId}
            type="button"
            onClick={() => onUnitSelect(stat.unitId)}
            className="flex flex-col text-left rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition-all hover:border-blue-300 hover:shadow-md dark:border-slate-700 dark:bg-slate-900 dark:hover:border-blue-700"
          >
            <h3 className="mb-4 text-base font-semibold text-slate-800 dark:text-slate-100 line-clamp-1" title={stat.unitName}>
              {stat.unitName}
            </h3>
            <div className="grid grid-cols-3 gap-2 w-full">
              <div className="flex flex-col rounded-lg bg-slate-50 p-2 text-center dark:bg-slate-800/50">
                <span className="text-[10px] font-medium text-slate-500 uppercase tracking-wider dark:text-slate-400">Total</span>
                <span className="mt-1 text-lg font-bold text-slate-700 dark:text-slate-200">{stat.total}</span>
              </div>
              <div className="flex flex-col rounded-lg bg-emerald-50 p-2 text-center dark:bg-emerald-900/10">
                <span className="text-[10px] font-medium text-emerald-600 uppercase tracking-wider dark:text-emerald-400">Masuk</span>
                <span className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-300">{stat.masuk}</span>
              </div>
              <div className="flex flex-col rounded-lg bg-amber-50 p-2 text-center dark:bg-amber-900/10">
                <span className="text-[10px] font-medium text-amber-600 uppercase tracking-wider dark:text-amber-400">Belum</span>
                <span className="mt-1 text-lg font-bold text-amber-700 dark:text-amber-300">{stat.belum}</span>
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};

export default AdminGlobalUnitList;
