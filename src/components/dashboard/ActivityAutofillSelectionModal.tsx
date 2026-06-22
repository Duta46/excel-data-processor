import React from 'react';

interface ActivityAutofillSelectionModalProps {
  isOpen: boolean;
  fileNames: string[];
  selectedCount: number;
  selectedFileNames: Set<string>;
  onClose: () => void;
  onToggleFile: (fileName: string) => void;
  onConfirm: () => void;
}

const ActivityAutofillSelectionModal: React.FC<ActivityAutofillSelectionModalProps> = ({
  isOpen,
  fileNames,
  selectedCount,
  selectedFileNames,
  onClose,
  onToggleFile,
  onConfirm,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[999] flex items-center justify-center p-4">
      <div className="app-overlay fixed inset-0 transition-opacity" onClick={onClose}></div>
      <div className="app-modal relative w-full max-w-md rounded-2xl p-6 shadow-2xl duration-200 animate-in fade-in zoom-in-95">
        <h3 className="mb-4 text-lg font-semibold text-slate-900 dark:text-slate-100">
          Pilih File untuk Dibaca
        </h3>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">
          Ditemukan {fileNames.length} file. Silakan pilih file mana saja yang ingin diproses oleh
          AI.
        </p>

        <div className="app-surface-subtle mb-6 max-h-60 overflow-y-auto rounded-xl border border-slate-200/80 dark:border-slate-800">
          {fileNames.map((fileName, index) => (
            <div
              key={`${fileName}-${index}`}
              className="flex cursor-pointer items-center border-b border-slate-200/70 p-3 transition-colors last:border-0 hover:bg-slate-100/80 dark:border-slate-800 dark:hover:bg-slate-800/80"
              onClick={() => onToggleFile(fileName)}
            >
              <input
                type="checkbox"
                checked={selectedFileNames.has(fileName)}
                onChange={() => {}}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-slate-600"
              />
              <span className="ml-3 truncate text-sm text-slate-700 dark:text-slate-300">
                {fileName}
              </span>
            </div>
          ))}
        </div>

        <div className="flex justify-end space-x-3">
          <button
            onClick={onClose}
            className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Batal
          </button>
          <button
            onClick={onConfirm}
            disabled={selectedCount === 0}
            className={`rounded-md px-4 py-2 text-sm font-medium text-white transition-colors ${
              selectedCount === 0
                ? 'cursor-not-allowed bg-blue-300 dark:bg-blue-500/50'
                : 'bg-blue-600 hover:bg-blue-700'
            }`}
          >
            Proses dengan AI ({selectedCount})
          </button>
        </div>
      </div>
    </div>
  );
};

export default ActivityAutofillSelectionModal;
