import React, { useCallback, useRef, useState } from 'react';
import Spinner from '@/components/Spinner';
import { UploadIcon } from '@/components/icons/UploadIcon';
import { EXCEL_UPLOAD_SIZE_LABEL } from '@/utils/excelFileGuard';

interface FileUploadSectionProps {
  isProcessing: boolean;
  error?: string;
  onFileSelected: (file: File) => void;
}

const FileUploadSection: React.FC<FileUploadSectionProps> = ({
  isProcessing,
  error,
  onFileSelected,
}) => {
  const [isDragActive, setIsDragActive] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleSelectedFile = useCallback(
    (file: File | null) => {
      if (!file) return;
      const lowerName = file.name.toLowerCase();
      if (!lowerName.endsWith('.xls') && !lowerName.endsWith('.xlsx')) return;
      onFileSelected(file);
    },
    [onFileSelected]
  );

  const openFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleDragOver = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setIsDragActive(true);
  }, []);

  const handleDragLeave = useCallback((event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    const nextTarget = event.relatedTarget as Node | null;
    if (!event.currentTarget.contains(nextTarget)) {
      setIsDragActive(false);
    }
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      setIsDragActive(false);
      const file = event.dataTransfer.files?.[0] ?? null;
      handleSelectedFile(file);
    },
    [handleSelectedFile]
  );

  const handleInputChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0] ?? null;
      handleSelectedFile(file);
      event.target.value = '';
    },
    [handleSelectedFile]
  );

  return (
    <div className="app-surface mx-auto mt-8 max-w-3xl rounded-2xl p-8 shadow-xl">
      {!isProcessing && (
        <>
          <div className="text-center mb-6">
            <h2 className="mb-2 text-2xl font-bold text-slate-800 dark:text-slate-100">
              Mulai Memproses Excel
            </h2>
            <p className="text-slate-600 dark:text-slate-300">
              Unggah file Excel untuk memulai pemrosesan data
            </p>
          </div>
          <div
            role="button"
            tabIndex={0}
            onClick={openFilePicker}
            onDragEnter={handleDragOver}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                openFilePicker();
              }
            }}
            className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
              isDragActive
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30'
                : 'border-slate-300 bg-slate-50/60 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-900/50'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xls,.xlsx"
              className="hidden"
              onChange={handleInputChange}
            />
            <div className="flex flex-col items-center justify-center space-y-2">
              <UploadIcon />
              <p className="text-sm text-slate-600 dark:text-slate-300">
                {isDragActive
                  ? 'Lepaskan file di sini...'
                  : 'Seret file Excel ke sini, atau klik untuk memilih'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hanya file .xls atau .xlsx yang didukung, maksimal {EXCEL_UPLOAD_SIZE_LABEL}
              </p>
            </div>
          </div>
        </>
      )}

      {isProcessing && (
        <div className="text-center mt-2">
          <div className="inline-flex items-center rounded-lg bg-blue-100 px-6 py-3 text-lg font-medium text-blue-800 shadow dark:bg-blue-950/40 dark:text-blue-200">
            <Spinner /> Memproses dan menyimpan file...
          </div>
        </div>
      )}


    </div>
  );
};

export default FileUploadSection;
