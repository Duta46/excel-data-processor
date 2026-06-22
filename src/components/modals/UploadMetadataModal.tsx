import React from 'react';
import type { ReportMetadata } from '@/services/excelProcessor';
import DateInputDDMMYYYY from '@/components/DateInputDDMMYYYY';

interface UploadMetadataModalProps {
  isOpen: boolean;
  fileName?: string;
  reportType: 'Akrual' | 'SP2D';
  reportDate: string;
  error?: string;
  onReportTypeChange: (value: 'Akrual' | 'SP2D') => void;
  onReportDateChange: (value: string) => void;
  onCancel: () => void;
  onConfirm: () => void;
  // New props for auto-detection
  isDetecting?: boolean;
  detectedMetadata?: ReportMetadata | null;
}

const UploadMetadataModal: React.FC<UploadMetadataModalProps> = ({
  isOpen,
  fileName,
  reportType,
  reportDate,
  error,
  onReportTypeChange,
  onReportDateChange,
  onCancel,
  onConfirm,
  isDetecting = false,
  detectedMetadata,
}) => {
  if (!isOpen) return null;

  return (
    <div className="app-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="app-modal w-full max-w-lg space-y-6 rounded-2xl p-6 shadow-2xl">
        <div className="flex justify-between items-start">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-white">
              Konfirmasi Unggah Realisasi SAKTI
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              {isDetecting
                ? 'Mendeteksi jenis laporan dan periode...'
                : 'Jenis laporan dan tanggal terdeteksi otomatis dari file.'}
            </p>
          </div>
          <button
            onClick={onCancel}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <svg
              className="w-6 h-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M6 18L18 6M6 6l12 12"
              ></path>
            </svg>
          </button>
        </div>

        {isDetecting ? (
          <div className="flex items-center justify-center py-8">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-indigo-600"></div>
            <span className="ml-3 text-slate-600 dark:text-slate-400">Memindai file...</span>
          </div>
        ) : (
          <div className="space-y-4">
            <div>
              <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                File yang dipilih
              </p>
              <p className="mt-1 break-words text-sm text-slate-600 dark:text-slate-400">
                {fileName || '-'}
              </p>
            </div>

            {/* Auto-detection info */}
            {detectedMetadata && (
              <div className="rounded-xl border border-blue-200 bg-blue-50/90 p-3 dark:border-blue-900/40 dark:bg-blue-500/10">
                <div className="flex items-start gap-2">
                  <svg
                    className="w-5 h-5 text-blue-500 mt-0.5 flex-shrink-0"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth="2"
                      d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                    ></path>
                  </svg>
                  <div className="text-sm">
                    <p className="font-medium text-blue-800 dark:text-blue-200">
                      Deteksi Otomatis:
                    </p>
                    <ul className="mt-1 space-y-0.5 text-blue-700 dark:text-blue-300">
                      <li>
                        • Jenis: <strong>{detectedMetadata.reportType}</strong>
                      </li>
                      <li>
                        • Periode: <strong>{detectedMetadata.periodText}</strong>
                      </li>
                      {!detectedMetadata.requiresDateSelection && (
                        <li>
                          • Tanggal:{' '}
                          <strong>
                            {new Date(detectedMetadata.suggestedDate).toLocaleDateString('id-ID', {
                              day: 'numeric',
                              month: 'long',
                              year: 'numeric',
                            })}
                          </strong>
                        </li>
                      )}
                    </ul>
                    {detectedMetadata.requiresDateSelection && (
                      <p className="mt-2 text-blue-600 dark:text-blue-300 italic">
                        ⚠️ Silakan pilih tanggal realisasi yang sesuai.
                      </p>
                    )}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <label
                  htmlFor="upload-report-type"
                  className="text-sm font-medium text-slate-700 dark:text-slate-300"
                >
                  Jenis Laporan
                  {detectedMetadata && (
                    <span className="ml-1 text-xs text-green-600 dark:text-green-400">
                      (terdeteksi)
                    </span>
                  )}
                </label>
                <select
                  id="upload-report-type"
                  value={reportType}
                  onChange={e => onReportTypeChange(e.target.value as 'Akrual' | 'SP2D')}
                  className="app-input w-full rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
                >
                  <option value="Akrual">Akrual</option>
                  <option value="SP2D">SP2D</option>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="upload-report-date"
                  className="text-sm font-medium text-slate-700 dark:text-slate-300"
                >
                  Tanggal Realisasi
                  {detectedMetadata && !detectedMetadata.requiresDateSelection && (
                    <span className="ml-1 text-xs text-green-600 dark:text-green-400">
                      (otomatis)
                    </span>
                  )}
                  {detectedMetadata?.requiresDateSelection && (
                    <span className="ml-1 text-xs text-amber-600 dark:text-amber-400">
                      (wajib pilih)
                    </span>
                  )}
                </label>
                <DateInputDDMMYYYY
                  id="upload-report-date"
                  value={reportDate}
                  onChange={onReportDateChange}
                  required={detectedMetadata?.requiresDateSelection}
                  min={
                    detectedMetadata
                      ? `${detectedMetadata.periodYear}-${String(detectedMetadata.periodMonth + 1).padStart(2, '0')}-01`
                      : undefined
                  }
                  max={
                    detectedMetadata
                      ? new Date(detectedMetadata.periodYear, detectedMetadata.periodMonth + 1, 0)
                          .toISOString()
                          .slice(0, 10)
                      : undefined
                  }
                  className={`app-input w-full rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${
                    detectedMetadata?.requiresDateSelection && !reportDate
                      ? 'border-amber-500 dark:border-amber-400'
                      : ''
                  }`}
                />
                {detectedMetadata?.requiresDateSelection && !reportDate && (
                  <p className="text-xs text-amber-600 dark:text-amber-400 mt-1">
                    Pilih tanggal realisasi untuk melanjutkan
                  </p>
                )}
              </div>
            </div>

            {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Batal
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isDetecting || (detectedMetadata?.requiresDateSelection && !reportDate)}
            title={
              detectedMetadata?.requiresDateSelection && !reportDate
                ? 'Pilih tanggal realisasi terlebih dahulu'
                : undefined
            }
            className="px-4 py-2 text-sm font-medium text-white bg-indigo-600 hover:bg-indigo-700 rounded-md disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Unggah
          </button>
        </div>
      </div>
    </div>
  );
};

export default UploadMetadataModal;
