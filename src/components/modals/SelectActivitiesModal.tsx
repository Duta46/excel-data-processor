import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import type { PdfSignatoryInput } from '@/hooks/usePdfExport';

interface SelectActivitiesModalProps {
  isOpen: boolean;
  activities: unknown[];
  exportType?: 'rkb' | 'lkbb';
  initialSignatoryInput?: PdfSignatoryInput;
  isSubmitting?: boolean;
  onClose: () => void;
  onConfirm: (documentType: 'rkb' | 'lkbb', signatoryInput?: PdfSignatoryInput) => void;
}

const SelectActivitiesModal: React.FC<SelectActivitiesModalProps> = ({
  isOpen,
  activities,
  exportType,
  initialSignatoryInput,
  isSubmitting = false,
  onClose,
  onConfirm,
}) => {
  const [preparedByPosition, setPreparedByPosition] = useState(() =>
    (initialSignatoryInput?.preparedByPosition || '').trim()
  );
  const [preparedByName, setPreparedByName] = useState(() =>
    (initialSignatoryInput?.preparedByName || '').trim()
  );
  const [acknowledgedByPosition, setAcknowledgedByPosition] = useState(() =>
    (initialSignatoryInput?.acknowledgedByPosition || '').trim()
  );
  const [acknowledgedByName, setAcknowledgedByName] = useState(() =>
    (initialSignatoryInput?.acknowledgedByName || '').trim()
  );
  const [signatureType, setSignatureType] = useState<'elektronik' | 'konvensional'>(
    () => initialSignatoryInput?.signatureType || 'elektronik'
  );

  if (!isOpen) return null;

  const documentLabel = exportType === 'lkbb' ? 'LKKB' : exportType === 'rkb' ? 'RKB' : 'PDF';
  const selectedCount = activities.length;

  const handleClose = () => {
    if (isSubmitting) return;
    onClose();
  };

  const handleConfirm = (documentType: 'rkb' | 'lkbb') => {
    if (selectedCount === 0 || isSubmitting) return;

    onConfirm(documentType, {
      preparedByPosition,
      preparedByName,
      acknowledgedByPosition,
      acknowledgedByName,
      signatureType,
    });
  };

  const modalContent = (
    <div
      className="app-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-4"
      onClick={handleClose}
    >
      <div
        className="app-modal flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl shadow-2xl"
        onClick={e => e.stopPropagation()}
      >
        <div className="border-b border-slate-200 px-6 py-5 dark:border-slate-700">
          <div className="flex justify-between items-center">
            <div>
              <h3 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                Generate PDF {documentLabel}
              </h3>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Isi penandatangan dan tipe tanda tangan sebelum generate PDF.
              </p>
            </div>
            <button
              onClick={handleClose}
              disabled={isSubmitting}
              className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-50 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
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
                  strokeWidth={2}
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>
        </div>

        <div className="app-surface-subtle flex-1 overflow-y-auto px-6 py-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="app-surface space-y-2 rounded-xl p-4">
              <label
                htmlFor="prepared-by-position-input"
                className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
              >
                Dipersiapkan Oleh
              </label>
              <input
                id="prepared-by-position-input"
                type="text"
                value={preparedByPosition}
                onChange={e => setPreparedByPosition(e.target.value)}
                placeholder="Jabatan (contoh: Kepala Biro ...)"
                className="app-input w-full rounded-md px-3 py-2 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500"
              />
              <input
                id="prepared-by-name-input"
                type="text"
                value={preparedByName}
                onChange={e => setPreparedByName(e.target.value)}
                placeholder="Nama (contoh: Agung Gumilar Triyanto)"
                className="app-input w-full rounded-md px-3 py-2 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500"
              />
            </div>
            <div className="app-surface space-y-2 rounded-xl p-4">
              <label
                htmlFor="acknowledged-by-position-input"
                className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
              >
                Mengetahui
              </label>
              <input
                id="acknowledged-by-position-input"
                type="text"
                value={acknowledgedByPosition}
                onChange={e => setAcknowledgedByPosition(e.target.value)}
                placeholder="Jabatan (contoh: Sekretaris ...)"
                className="app-input w-full rounded-md px-3 py-2 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500"
              />
              <input
                id="acknowledged-by-name-input"
                type="text"
                value={acknowledgedByName}
                onChange={e => setAcknowledgedByName(e.target.value)}
                placeholder="Nama (contoh: Imam Machdi)"
                className="app-input w-full rounded-md px-3 py-2 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500"
              />
            </div>
          </div>
          <div className="app-surface mt-4 rounded-xl p-4">
            <label
              htmlFor="signature-type-input"
              className="block text-sm font-semibold text-slate-700 dark:text-slate-200"
            >
              Tipe Tanda Tangan
            </label>
            <select
              id="signature-type-input"
              value={signatureType}
              onChange={e => setSignatureType(e.target.value as 'elektronik' | 'konvensional')}
              className="app-input mt-2 w-full rounded-md px-3 py-2 text-sm focus:border-blue-500 focus:ring-2 focus:ring-blue-500"
            >
              <option value="konvensional">Konvensional</option>
              <option value="elektronik">Elektronik</option>
            </select>
          </div>
        </div>

        <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-4 dark:border-slate-700">
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={handleClose}
              disabled={isSubmitting}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              Batal
            </button>
            {(!exportType || exportType === 'rkb') && (
              <button
                onClick={() => handleConfirm('rkb')}
                disabled={selectedCount === 0 || isSubmitting}
                className={`flex items-center rounded-md px-4 py-2 text-sm font-medium text-white transition-colors ${
                  selectedCount === 0 || isSubmitting
                    ? 'cursor-not-allowed bg-slate-400 dark:bg-slate-600'
                    : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                <svg
                  className="mr-2 h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M9 19l3 3m0 0l3-3m-3 3V10"
                  />
                </svg>
                {isSubmitting ? 'Membuat PDF...' : 'Generate RKB PDF'}
              </button>
            )}
            {(!exportType || exportType === 'lkbb') && (
              <button
                onClick={() => handleConfirm('lkbb')}
                disabled={selectedCount === 0 || isSubmitting}
                className={`flex items-center rounded-md px-4 py-2 text-sm font-medium text-white transition-colors ${
                  selectedCount === 0 || isSubmitting
                    ? 'cursor-not-allowed bg-slate-400 dark:bg-slate-600'
                    : 'bg-green-600 hover:bg-green-700'
                }`}
              >
                <svg
                  className="mr-2 h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M9 19l3 3m0 0l3-3m-3 3V10"
                  />
                </svg>
                {isSubmitting ? 'Membuat PDF...' : 'Generate LKKB PDF'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );

  return createPortal(modalContent, document.body);
};

export default SelectActivitiesModal;
