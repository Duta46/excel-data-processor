import { useCallback, useState } from 'react';
import type { ReportMetadata } from '@/services/excelProcessor';
import * as apiService from '@/services/apiService';
import type { ProcessingResult } from '@/types';
import {
  EXCEL_UPLOAD_SIZE_LABEL,
  MAX_EXCEL_UPLOAD_BYTES,
  readValidatedExcelFile,
} from '@/utils/excelFileGuard';

interface UseFileUploadOptions {
  userId?: string | null;
  applyProcessedResult: (data: any) => void;
  loadHistory: () => Promise<void>;
  refreshData: () => void | Promise<void>;
  setIsProcessing: (value: boolean) => void;
  setError: (value: string) => void;
  setResult: (value: ProcessingResult | null) => void;
  setFile?: (file: File | null) => void;
}

// Confirmation dialog types
export interface UploadConfirmation {
  isOpen: boolean;
  type: 'duplicate' | 'monthConflict';
  title: string;
  existingFileName?: string;
  newFileName?: string;
  existingDate?: string;
  newDate?: string;
  uploadedAt?: string;
  reportType?: string;
  conflictReports?: Array<{ reportType: string; fileName: string }>;
}

export function useFileUpload({
  userId,
  applyProcessedResult,
  loadHistory,
  refreshData,
  setIsProcessing,
  setError,
  setResult,
  setFile,
}: UseFileUploadOptions) {
  const [pendingUploadFile, setPendingUploadFile] = useState<File | null>(null);
  const [uploadReportType, setUploadReportType] = useState<'Akrual' | 'SP2D'>('Akrual');
  const [uploadReportDate, setUploadReportDate] = useState('');
  const [uploadMetadataError, setUploadMetadataError] = useState('');
  const [showUploadMetadataModal, setShowUploadMetadataModal] = useState(false);

  // New state for auto-detected metadata
  const [detectedMetadata, setDetectedMetadata] = useState<ReportMetadata | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);

  // State for styled confirmation dialog
  const [uploadConfirmation, setUploadConfirmation] = useState<UploadConfirmation>({
    isOpen: false,
    type: 'duplicate',
    title: '',
  });
  const [pendingConfirmAction, setPendingConfirmAction] = useState<(() => Promise<void>) | null>(
    null
  );

  const processFile = useCallback(
    async (
      fileToProcess: File,
      metadata: { reportType: 'Akrual' | 'SP2D'; reportDate: string }
    ) => {
      if (!fileToProcess) return;

      setIsProcessing(true);
      setError('');
      setResult(null); // Clear previous result immediately

      if (!userId) {
        setError('Sesi pengguna tidak ditemukan. Silakan login kembali.');
        setIsProcessing(false);
        return;
      }

      try {
        const arrayBuffer = await readValidatedExcelFile(fileToProcess, {
          maxBytes: MAX_EXCEL_UPLOAD_BYTES,
          maxBytesLabel: EXCEL_UPLOAD_SIZE_LABEL,
          contextLabel: 'File Excel unggahan',
        });
        const { parseExcelFile, processExcelData } = await import('@/services/excelProcessor');
        const data = parseExcelFile(arrayBuffer);
        const processingResult = processExcelData(data);

        const { totals, jumlahSeluruhnya } = processingResult;
        if (jumlahSeluruhnya && totals && totals.length >= 7) {
          const paguRevisi = totals[0] || 0;
          const realisasi = totals[4] || 0;
          const sisa = paguRevisi - realisasi;

          const isPaguMismatch = Math.abs(paguRevisi - jumlahSeluruhnya.paguRevisi) > 1;
          const isRealisasiMismatch = Math.abs(realisasi - jumlahSeluruhnya.realisasi) > 1;
          const isSisaMismatch = Math.abs(sisa - jumlahSeluruhnya.sisaAnggaran) > 1;

          if (isPaguMismatch || isRealisasiMismatch || isSisaMismatch) {
            const formatNum = (num: number) => new Intl.NumberFormat('id-ID').format(num);
            window.alert(
              "Perhatian: Angka total yang terproses tidak selaras dengan baris 'JUMLAH SELURUHNYA' di Excel.\n\n" +
                (isPaguMismatch
                  ? `Pagu Revisi: Hasil ${formatNum(paguRevisi)} vs Excel ${formatNum(jumlahSeluruhnya.paguRevisi)}\n`
                  : '') +
                (isRealisasiMismatch
                  ? `Realisasi s/d: Hasil ${formatNum(realisasi)} vs Excel ${formatNum(jumlahSeluruhnya.realisasi)}\n`
                  : '') +
                (isSisaMismatch
                  ? `Sisa Anggaran: Hasil ${formatNum(sisa)} vs Excel ${formatNum(jumlahSeluruhnya.sisaAnggaran)}`
                  : '')
            );
          }
        }

        // Save and get the new result's ID
        const newResultId = await apiService.saveProcessedResult(
          processingResult,
          fileToProcess.name,
          {
            reportType: metadata.reportType,
            reportDate: metadata.reportDate,
          },
          userId
        );

        // Wait for database transaction to be committed
        await new Promise(resolve => setTimeout(resolve, 200));

        // Fetch the newly uploaded data using its ID (not latest by date)
        const newlyUploadedData = await apiService.getProcessedResultById(newResultId, userId);
        if (newlyUploadedData) {
          applyProcessedResult(newlyUploadedData);
        }

        // Check for orphaned budget codes
        const dataForChecking = newlyUploadedData
          ? newlyUploadedData.result.finalData
          : processingResult.finalData;
        if (dataForChecking && dataForChecking.length > 0) {
          try {
            const currentYearObj = new Date(metadata.reportDate);
            const extractedYear = !isNaN(currentYearObj.getFullYear())
              ? currentYearObj.getFullYear()
              : new Date().getFullYear();

            const units = await apiService.getUnits(extractedYear);

            const allowedPatternsSet = new Set<string>();
            units.forEach(u => {
              if (u.allowed_patterns) {
                const patterns = u.allowed_patterns
                  .split(',')
                  .map(p => p.trim())
                  .filter(Boolean);
                patterns.forEach(p => allowedPatternsSet.add(p));
              }
            });

            // Extract all level 8 codes (assuming 8 segments) from the processed data
            // We'll consider a code orphaned if it, or its parents, are not covered by any allowed pattern
            const extractedCodes = new Set<string>();
            processingResult.finalData.forEach(row => {
              const kodeStr = String(row[0] || '').trim();
              if (kodeStr) extractedCodes.add(kodeStr);
            });

            const orphanedCodes: string[] = [];

            extractedCodes.forEach(kodeStr => {
              // If the exact code is mapped, it's NOT orphaned
              if (allowedPatternsSet.has(kodeStr)) return;

              // Check if any prefix of the code is mapped (which would grant access)
              let isCovered = false;
              const parts = kodeStr.split('.');
              for (let i = 1; i <= parts.length; i++) {
                const partialCode = parts.slice(0, i).join('.');
                if (allowedPatternsSet.has(partialCode)) {
                  isCovered = true;
                  break;
                }
              }

              if (!isCovered) {
                // It's entirely unmapped
                orphanedCodes.push(kodeStr);
              }
            });

            // However, since orphanedCodes could be large, let's filter just the top level parents that are missing
            // Optimization: We only need to show the shortest orphaned prefixes to avoid overwhelming the user
            // E.g., if A.B and A.B.C are both unmapped, we just say A.B is unmapped.
            const topLevelOrphaned = new Set<string>();
            orphanedCodes.forEach(code => {
              const parts = code.split('.');
              for (let i = 1; i <= parts.length; i++) {
                const prefix = parts.slice(0, i).join('.');
                if (orphanedCodes.includes(prefix)) {
                  topLevelOrphaned.add(prefix);
                  break; // Found the shortest orphaned ancestor
                }
              }
            });

            const missingPatternsArray = Array.from(topLevelOrphaned);

            if (missingPatternsArray.length > 0) {
              const exampleCodes = missingPatternsArray.slice(0, 5).join(', ');
              const remaining =
                missingPatternsArray.length > 5
                  ? ` dan ${missingPatternsArray.length - 5} lainnya`
                  : '';
              window.alert(
                `Perhatian: Ditemukan kode anggaran yang belum ditetapkan ke unit kerja mana pun di tahun ${extractedYear}.\n\n` +
                  `Kode yang terdeteksi tidak memiliki mapping unit kerja: \n${exampleCodes}${remaining}.\n\n` +
                  `Mohon atur mapping unit kerja di menu Kelola Unit agar data dapat tampil dengan benar.`
              );
            }
          } catch (err) {
            console.error('Error checking orphaned codes:', err);
          }
        }

        await loadHistory();
        await refreshData();
        setFile?.(fileToProcess);
      } catch (err) {
        console.error('Error processing file:', err);
        setError(
          err instanceof Error ? err.message : 'Gagal memproses file. Pastikan format file sesuai.'
        );
        setResult(null);
      } finally {
        setIsProcessing(false);
      }
    },
    [
      applyProcessedResult,
      loadHistory,
      refreshData,
      setError,
      setFile,
      setIsProcessing,
      setResult,
      userId,
    ]
  );

  const handleFileSelection = useCallback(
    (selectedFile: File | null) => {
      if (!selectedFile) return;
      setError('');
      setPendingUploadFile(selectedFile);
      setUploadMetadataError('');
      setIsDetecting(true);
      setShowUploadMetadataModal(true);

      void (async () => {
        try {
          const arrayBuffer = await readValidatedExcelFile(selectedFile, {
            maxBytes: MAX_EXCEL_UPLOAD_BYTES,
            maxBytesLabel: EXCEL_UPLOAD_SIZE_LABEL,
            contextLabel: 'File Excel unggahan',
          });
          const { parseExcelFileWithMetadata, detectReportMetadata } = await import(
            '@/services/excelProcessor'
          );
          const { data, createdDate } = parseExcelFileWithMetadata(arrayBuffer);

          // Use file's lastModified as fallback for created date
          const fileDate = createdDate || new Date(selectedFile.lastModified);
          const metadata = detectReportMetadata(data, fileDate);

          setDetectedMetadata(metadata);
          setUploadReportType(metadata.reportType);
          // If manual date selection is required, leave date empty to force user to pick
          setUploadReportDate(metadata.requiresDateSelection ? '' : metadata.suggestedDate);
        } catch (err) {
          console.error('Error detecting metadata:', err);
          setShowUploadMetadataModal(false);
          setPendingUploadFile(null);
          setError(
            err instanceof Error ? err.message : 'Gagal membaca file Excel. Silakan coba lagi.'
          );
          setUploadReportType('Akrual');
          setUploadReportDate(new Date().toISOString().slice(0, 10));
          setDetectedMetadata(null);
        } finally {
          setIsDetecting(false);
        }
      })();
    },
    [setError]
  );

  const handleCancelUpload = useCallback(() => {
    setShowUploadMetadataModal(false);
    setPendingUploadFile(null);
    setUploadMetadataError('');
    setDetectedMetadata(null);
  }, []);

  const handleConfirmUpload = useCallback(async () => {
    if (!pendingUploadFile) {
      setUploadMetadataError('Pilih file realisasi terlebih dahulu.');
      return;
    }
    if (!uploadReportDate) {
      setUploadMetadataError('Tanggal realisasi wajib diisi.');
      return;
    }
    const parsedDate = new Date(uploadReportDate);
    if (Number.isNaN(parsedDate.getTime())) {
      setUploadMetadataError('Tanggal realisasi tidak valid.');
      return;
    }
    setUploadMetadataError('');

    // Helper to proceed with upload
    const proceedWithUpload = async () => {
      setShowUploadMetadataModal(false);
      setUploadConfirmation({ isOpen: false, type: 'duplicate', title: '' });
      try {
        await processFile(pendingUploadFile!, {
          reportType: uploadReportType,
          reportDate: uploadReportDate,
        });
      } finally {
        setPendingUploadFile(null);
        setDetectedMetadata(null);
      }
    };

    // Check for duplicate report and month conflict
    if (userId) {
      const duplicateCheck = await apiService.checkDuplicateReport(
        userId,
        uploadReportType,
        uploadReportDate
      );

      // Check for month conflict first (different date in same month)
      if (duplicateCheck.monthConflict?.hasConflict) {
        const existingDateFormatted = new Date(
          duplicateCheck.monthConflict.existingDate
        ).toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        });
        const newDateFormatted = new Date(uploadReportDate).toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        });

        // Show styled confirmation dialog for month conflict
        setUploadConfirmation({
          isOpen: true,
          type: 'monthConflict',
          title: 'Perubahan Tanggal Laporan',
          existingDate: existingDateFormatted,
          newDate: newDateFormatted,
          newFileName: pendingUploadFile?.name,
          conflictReports: duplicateCheck.monthConflict.reports,
        });
        setPendingConfirmAction(() => proceedWithUpload);
        return;
      }

      // Check for exact duplicate (same date + type)
      if (duplicateCheck.exists) {
        const formattedDate = new Date(duplicateCheck.uploadedAt || '').toLocaleString('id-ID');
        const reportDateFormatted = new Date(uploadReportDate).toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
        });

        // Show styled confirmation dialog for duplicate
        setUploadConfirmation({
          isOpen: true,
          type: 'duplicate',
          title: 'Laporan Sudah Ada',
          existingFileName: duplicateCheck.fileName,
          newFileName: pendingUploadFile?.name,
          existingDate: reportDateFormatted,
          uploadedAt: formattedDate,
          reportType: uploadReportType,
        });
        setPendingConfirmAction(() => proceedWithUpload);
        return;
      }
    }

    // No conflicts, proceed directly
    await proceedWithUpload();
  }, [pendingUploadFile, processFile, uploadReportDate, uploadReportType, userId]);

  // Handle confirmation dialog actions
  const handleUploadConfirmationConfirm = useCallback(async () => {
    if (pendingConfirmAction) {
      await pendingConfirmAction();
    }
    setPendingConfirmAction(null);
  }, [pendingConfirmAction]);

  const handleUploadConfirmationCancel = useCallback(() => {
    setUploadConfirmation({ isOpen: false, type: 'duplicate', title: '' });
    setPendingConfirmAction(null);
  }, []);

  return {
    pendingUploadFile,
    uploadReportType,
    setUploadReportType,
    uploadReportDate,
    setUploadReportDate,
    uploadMetadataError,
    showUploadMetadataModal,
    handleFileSelection,
    handleCancelUpload,
    handleConfirmUpload,
    // New exports for auto-detection
    detectedMetadata,
    isDetecting,
    // New exports for styled confirmation dialog
    uploadConfirmation,
    handleUploadConfirmationConfirm,
    handleUploadConfirmationCancel,
  };
}
