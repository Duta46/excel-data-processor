import React from 'react';
import Spinner from './Spinner';

const InitializingSpinner: React.FC = () => (
  <div className="app-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
    <div className="app-surface flex items-center gap-3 rounded-2xl border border-slate-200/80 px-6 py-5 shadow-xl dark:border-slate-800">
      <div className="text-blue-600 dark:text-blue-400">
        <Spinner />
      </div>
      <span className="text-lg text-slate-700 dark:text-slate-200">Menginisialisasi data...</span>
    </div>
  </div>
);

export default InitializingSpinner;
