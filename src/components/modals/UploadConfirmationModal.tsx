import React from 'react';
import type { UploadConfirmation } from '@/hooks/useFileUpload';

interface UploadConfirmationModalProps {
  confirmation: UploadConfirmation;
  onConfirm: () => void;
  onCancel: () => void;
}

const UploadConfirmationModal: React.FC<UploadConfirmationModalProps> = ({
  confirmation,
  onConfirm,
  onCancel,
}) => {
  if (!confirmation.isOpen) return null;

  const isDuplicate = confirmation.type === 'duplicate';
  const isMonthConflict = confirmation.type === 'monthConflict';

  return (
    <div className="fixed inset-0 z-[60] overflow-y-auto">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/60 backdrop-blur-sm transition-opacity"
        onClick={onCancel}
      />

      {/* Dialog Container */}
      <div className="flex min-h-full items-center justify-center p-4">
        <div
          className="app-modal relative w-full max-w-md transform overflow-hidden rounded-2xl shadow-2xl transition-all"
          onClick={e => e.stopPropagation()}
        >
          {/* Header with gradient */}
          <div
            className={`px-6 py-5 ${
              isMonthConflict
                ? 'bg-gradient-to-r from-amber-500 to-orange-500'
                : 'bg-gradient-to-r from-blue-500 to-indigo-600'
            }`}
          >
            <div className="flex items-center gap-3">
              {/* Icon */}
              <div className="flex-shrink-0 w-12 h-12 bg-white/20 backdrop-blur rounded-xl flex items-center justify-center">
                {isMonthConflict ? (
                  <svg
                    className="w-6 h-6 text-white"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                    />
                  </svg>
                ) : (
                  <svg
                    className="w-6 h-6 text-white"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                    />
                  </svg>
                )}
              </div>
              <div>
                <h3 className="text-lg font-bold text-white">{confirmation.title}</h3>
                <p className="text-sm text-white/80">
                  {isMonthConflict ? 'Perubahan tanggal terdeteksi' : 'Data akan diganti'}
                </p>
              </div>
            </div>
          </div>

          {/* Content */}
          <div className="p-6 space-y-4">
            {isDuplicate && (
              <>
                <div className="app-surface-subtle rounded-xl p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <div className="flex-shrink-0 w-8 h-8 bg-blue-100 dark:bg-blue-900/50 rounded-lg flex items-center justify-center">
                      <svg
                        className="w-4 h-4 text-blue-600 dark:text-blue-400"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
                        />
                      </svg>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Laporan yang akan diganti
                      </p>
                      <p className="mt-1 truncate text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {confirmation.reportType} - {confirmation.existingDate}
                      </p>
                    </div>
                  </div>

                  <div className="border-t border-slate-200 pt-3 space-y-2 dark:border-slate-700">
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500 dark:text-slate-400">File sebelumnya:</span>
                      <span
                        className="max-w-[180px] truncate font-medium text-slate-900 dark:text-slate-100"
                        title={confirmation.existingFileName}
                      >
                        {confirmation.existingFileName}
                      </span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500 dark:text-slate-400">Diunggah pada:</span>
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {confirmation.uploadedAt}
                      </span>
                    </div>
                  </div>
                </div>

                {/* New file info */}
                <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-xl p-4">
                  <div className="flex items-start gap-3">
                    <div className="flex-shrink-0 w-8 h-8 bg-green-100 dark:bg-green-900/50 rounded-lg flex items-center justify-center">
                      <svg
                        className="w-4 h-4 text-green-600 dark:text-green-400"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
                        />
                      </svg>
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-medium text-green-700 dark:text-green-300 uppercase tracking-wide">
                        File baru yang akan diunggah
                      </p>
                      <p
                        className="mt-1 text-sm font-semibold text-green-800 dark:text-green-200 truncate"
                        title={confirmation.newFileName}
                      >
                        {confirmation.newFileName}
                      </p>
                    </div>
                  </div>
                </div>

                <p className="text-center text-sm text-slate-600 dark:text-slate-300">
                  Apakah Anda yakin ingin{' '}
                  <span className="font-semibold text-indigo-600 dark:text-indigo-400">
                    mengganti
                  </span>{' '}
                  laporan ini dengan file baru?
                </p>
              </>
            )}

            {isMonthConflict && (
              <>
                <div className="space-y-3">
                  {/* Existing date info */}
                  <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-xl p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex-shrink-0 w-8 h-8 bg-red-100 dark:bg-red-900/50 rounded-lg flex items-center justify-center">
                        <svg
                          className="w-4 h-4 text-red-600 dark:text-red-400"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                          />
                        </svg>
                      </div>
                      <div className="flex-1">
                        <p className="text-xs font-medium text-red-700 dark:text-red-300 uppercase tracking-wide">
                          Laporan yang akan dihapus
                        </p>
                        <p className="mt-1 text-sm font-semibold text-red-800 dark:text-red-200">
                          Tanggal {confirmation.existingDate}
                        </p>
                        {confirmation.conflictReports &&
                          confirmation.conflictReports.length > 0 && (
                            <ul className="mt-2 space-y-1">
                              {confirmation.conflictReports.map((report, idx) => (
                                <li
                                  key={idx}
                                  className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5"
                                >
                                  <span className="w-1.5 h-1.5 bg-red-500 rounded-full"></span>
                                  <span className="font-medium">{report.reportType}:</span>
                                  <span className="truncate max-w-[150px]" title={report.fileName}>
                                    {report.fileName}
                                  </span>
                                </li>
                              ))}
                            </ul>
                          )}
                      </div>
                    </div>
                  </div>

                  {/* Arrow */}
                  <div className="flex justify-center">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 dark:bg-slate-700">
                      <svg
                        className="h-4 w-4 text-slate-500 dark:text-slate-300"
                        fill="none"
                        viewBox="0 0 24 24"
                        stroke="currentColor"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M19 14l-7 7m0 0l-7-7m7 7V3"
                        />
                      </svg>
                    </div>
                  </div>

                  {/* New date info */}
                  <div className="bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 rounded-xl p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex-shrink-0 w-8 h-8 bg-green-100 dark:bg-green-900/50 rounded-lg flex items-center justify-center">
                        <svg
                          className="w-4 h-4 text-green-600 dark:text-green-400"
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M12 6v6m0 0v6m0-6h6m-6 0H6"
                          />
                        </svg>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-medium text-green-700 dark:text-green-300 uppercase tracking-wide">
                          File baru
                        </p>
                        <p className="mt-1 text-sm font-semibold text-green-800 dark:text-green-200">
                          Tanggal {confirmation.newDate}
                        </p>
                        {confirmation.newFileName && (
                          <p
                            className="mt-1 text-xs text-green-600 dark:text-green-400 truncate"
                            title={confirmation.newFileName}
                          >
                            {confirmation.newFileName}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                <p className="text-center text-sm text-slate-600 dark:text-slate-300">
                  Laporan lama akan{' '}
                  <span className="font-semibold text-red-600 dark:text-red-400">dihapus</span> dan
                  diganti dengan tanggal baru.
                </p>
              </>
            )}
          </div>

          {/* Footer */}
          <div className="app-surface-subtle flex justify-end gap-3 px-6 py-4 border-t border-slate-200 dark:border-slate-700">
            <button
              onClick={onCancel}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Batal
            </button>
            <button
              onClick={onConfirm}
              className={`px-5 py-2.5 text-sm font-medium text-white rounded-xl transition-colors shadow-lg ${
                isMonthConflict
                  ? 'bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 shadow-orange-500/25'
                  : 'bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 shadow-indigo-500/25'
              }`}
            >
              {isMonthConflict ? 'Ya, Ganti Tanggal' : 'Ya, Ganti Laporan'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default UploadConfirmationModal;
