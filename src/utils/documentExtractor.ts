import {
  EXCEL_AI_SIZE_LABEL,
  MAX_EXCEL_AI_BYTES,
  MAX_EXCEL_TEXT_CHARS,
  MAX_EXCEL_TEXT_ROWS_PER_SHEET,
  MAX_EXCEL_TEXT_SHEETS,
  readValidatedExcelFile,
} from './excelFileGuard';

let mammothModulePromise: Promise<typeof import('mammoth')> | null = null;
let xlsxModulePromise: Promise<typeof import('xlsx')> | null = null;
let jsZipModulePromise: Promise<typeof import('jszip')> | null = null;
let tesseractModulePromise: Promise<typeof import('tesseract.js')> | null = null;
const DEFAULT_OCR_FALLBACK_MIN_CHARS = 100;
const DEFAULT_PDF_OCR_MAX_PAGES = 5;

const loadMammoth = async () => {
  const module = await (mammothModulePromise ??= import('mammoth'));
  return module.default;
};

const loadXlsx = async () => {
  return (xlsxModulePromise ??= import('xlsx'));
};

const loadJSZip = async () => {
  const module = await (jsZipModulePromise ??= import('jszip'));
  return module.default;
};

const loadTesseract = async () => {
  const module = await (tesseractModulePromise ??= import('tesseract.js'));
  return module.default;
};

// 1. Extract text from Word (.docx)
export const extractTextFromDocx = async (file: File): Promise<string> => {
  try {
    const mammoth = await loadMammoth();
    const arrayBuffer = await file.arrayBuffer();
    const result = await mammoth.extractRawText({ arrayBuffer });
    return result.value.trim();
  } catch (error) {
    console.error('DOCX extraction error:', error);
    throw new Error('Gagal mengekstrak teks dari dokumen Word.');
  }
};

// 2. Extract text from Excel (.xlsx, .xls)
export const extractTextFromExcel = async (file: File): Promise<string> => {
  try {
    const XLSX = await loadXlsx();
    const arrayBuffer = await readValidatedExcelFile(file, {
      maxBytes: MAX_EXCEL_AI_BYTES,
      maxBytesLabel: EXCEL_AI_SIZE_LABEL,
      contextLabel: 'File Excel untuk AI',
    });
    const workbook = XLSX.read(arrayBuffer, {
      type: 'array',
      cellFormula: false,
      cellHTML: false,
      dense: true,
      sheetRows: MAX_EXCEL_TEXT_ROWS_PER_SHEET + 1,
    });

    let fullText = '';
    let remainingChars = MAX_EXCEL_TEXT_CHARS;
    workbook.SheetNames.slice(0, MAX_EXCEL_TEXT_SHEETS).forEach(sheetName => {
      if (remainingChars <= 0) return;
      const worksheet = workbook.Sheets[sheetName];
      const rows = XLSX.utils.sheet_to_json<(string | number | boolean | Date | null)[]>(
        worksheet,
        {
          header: 1,
          raw: false,
          blankrows: false,
          defval: '',
        }
      );
      const text = rows
        .slice(0, MAX_EXCEL_TEXT_ROWS_PER_SHEET)
        .map(row =>
          row
            .map(cell => `${cell ?? ''}`.trim())
            .filter(Boolean)
            .join(' | ')
        )
        .filter(Boolean)
        .join('\n');
      if (!text) return;

      const chunk = text.slice(0, remainingChars);
      fullText += `--- Sheet: ${sheetName} ---\n${chunk}\n`;
      remainingChars -= chunk.length;
    });

    if (!fullText.trim()) {
      throw new Error('File Excel tidak berisi teks yang bisa diekstrak.');
    }

    if (workbook.SheetNames.length > MAX_EXCEL_TEXT_SHEETS || remainingChars <= 0) {
      fullText += '\n[Konten Excel dipotong untuk menjaga keamanan proses ekstraksi.]';
    }

    return fullText.trim();
  } catch (error) {
    console.error('Excel extraction error:', error);
    if (error instanceof Error) {
      throw error;
    }
    throw new Error('Gagal mengekstrak teks dari dokumen Excel.');
  }
};

// 3. Extract text from PowerPoint (.pptx)
export const extractTextFromPptx = async (file: File): Promise<string> => {
  try {
    const JSZip = await loadJSZip();
    const zip = new JSZip();
    const arrayBuffer = await file.arrayBuffer();
    const content = await zip.loadAsync(arrayBuffer);

    const slideFiles = Object.keys(content.files).filter(
      fileName => fileName.startsWith('ppt/slides/slide') && fileName.endsWith('.xml')
    );

    // Sort slides numerically to maintain order
    slideFiles.sort((a, b) => {
      const numA = parseInt(a.match(/slide(\d+)\.xml/)?.[1] || '0');
      const numB = parseInt(b.match(/slide(\d+)\.xml/)?.[1] || '0');
      return numA - numB;
    });

    let fullText = '';

    for (const fileName of slideFiles) {
      const slideXml = await content.file(fileName)?.async('string');
      if (slideXml) {
        // Extract text from <a:t> tags
        const slideText =
          slideXml
            .match(/<a:t>([^<]*)<\/a:t>/g)
            ?.map(tag => tag.replace(/<\/?a:t>/g, ''))
            .join(' ') || '';

        if (slideText.trim()) {
          fullText += `--- ${fileName} ---\n${slideText}\n`;
        }
      }
    }

    return fullText.trim();
  } catch (error) {
    console.error('PPTX extraction error:', error);
    throw new Error('Gagal mengekstrak teks dari dokumen PowerPoint.');
  }
};

// 4. Extract text from Images using OCR
export const extractTextFromImage = async (file: File): Promise<string> => {
  try {
    const Tesseract = await loadTesseract();
    const imageUrl = URL.createObjectURL(file);
    const result = await Tesseract.recognize(imageUrl, 'eng+ind', {
      // logger: (m) => console.log(m), // Quiet mode
    });
    URL.revokeObjectURL(imageUrl); // Cleanup
    return result.data.text.trim();
  } catch (error) {
    console.error('Image OCR error:', error);
    throw new Error('Gagal mengekstrak teks dari gambar.');
  }
};

const extractTextFromPdfWithOcr = async (
  file: File,
  maxPages: number
): Promise<{ text: string; pageCount: number; pagesProcessed: number; pagesWithText: number }> => {
  try {
    const Tesseract = await loadTesseract();
    const pdfjsLib = await import('pdfjs-dist/build/pdf.mjs');
    const workerSrcModule = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrcModule.default;

    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const pageLimit = Math.min(pdf.numPages, Math.max(1, maxPages));

    let fullText = '';
    let pagesWithText = 0;
    for (let pageNum = 1; pageNum <= pageLimit; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const viewport = page.getViewport({ scale: 2.0 });
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');

      if (!context) {
        throw new Error('Canvas context tidak tersedia untuk OCR PDF.');
      }

      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvasContext: context, viewport }).promise;

      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(value => {
          if (value) {
            resolve(value);
            return;
          }
          reject(new Error('Gagal mengubah halaman PDF ke gambar untuk OCR.'));
        }, 'image/png');
      });

      const imageUrl = URL.createObjectURL(blob);
      try {
        const result = await Tesseract.recognize(imageUrl, 'eng+ind');
        const pageText = `${result.data.text || ''}`;
        if (pageText.trim()) {
          pagesWithText += 1;
        }
        fullText += `${pageText}\n`;
      } finally {
        URL.revokeObjectURL(imageUrl);
      }
    }

    return {
      text: fullText.trim(),
      pageCount: pdf.numPages,
      pagesProcessed: pageLimit,
      pagesWithText,
    };
  } catch (error) {
    console.error('PDF OCR extraction error:', error);
    throw new Error('OCR PDF gagal diproses.');
  }
};

type ExtractTextOptions = {
  ocrFallbackMinChars?: number;
  maxPdfOcrPages?: number;
  onMeta?: (meta: {
    fileName: string;
    fileType: string;
    usedOcrFallback: boolean;
    rawChars: number;
    extractedChars: number;
    pageCount: number;
    pagesExtracted: number;
    ocrElapsedMs: number;
    totalElapsedMs: number;
  }) => void;
};

// 5. Main wrapper to determine file type and call appropriate extractor
export const extractTextFromFile = async (
  file: File,
  options?: ExtractTextOptions
): Promise<string> => {
  const startMs = performance.now();
  const fileType = file.type;
  const fileName = file.name.toLowerCase();
  const ocrFallbackMinChars = options?.ocrFallbackMinChars ?? DEFAULT_OCR_FALLBACK_MIN_CHARS;
  const maxPdfOcrPages = options?.maxPdfOcrPages ?? DEFAULT_PDF_OCR_MAX_PAGES;

  if (fileType === 'application/pdf') {
    const { extractTextFromPdfWithMeta } = await import('./pdfExtractor');
    const rawResult = await extractTextFromPdfWithMeta(file);
    const rawText = rawResult.text;
    const rawChars = rawText.replace(/\s+/g, '').length;

    if (rawChars >= ocrFallbackMinChars) {
      options?.onMeta?.({
        fileName,
        fileType: fileType || 'application/pdf',
        usedOcrFallback: false,
        rawChars,
        extractedChars: rawChars,
        pageCount: rawResult.pageCount,
        pagesExtracted: rawResult.pageCount,
        ocrElapsedMs: 0,
        totalElapsedMs: Number((performance.now() - startMs).toFixed(2)),
      });
      return rawText;
    }

    console.log('[DocumentExtractor] PDF text is minimal, switching to OCR fallback', {
      fileName,
      rawChars,
      ocrFallbackMinChars,
      maxPdfOcrPages,
    });

    const ocrStartMs = performance.now();
    const ocrResult = await extractTextFromPdfWithOcr(file, maxPdfOcrPages);
    const ocrElapsedMs = Number((performance.now() - ocrStartMs).toFixed(2));
    const ocrText = ocrResult.text;
    const ocrChars = ocrText.replace(/\s+/g, '').length;
    options?.onMeta?.({
      fileName,
      fileType: fileType || 'application/pdf',
      usedOcrFallback: true,
      rawChars,
      extractedChars: ocrChars,
      pageCount: ocrResult.pageCount,
      pagesExtracted: ocrResult.pagesProcessed,
      ocrElapsedMs,
      totalElapsedMs: Number((performance.now() - startMs).toFixed(2)),
    });
    if (ocrChars === 0) {
      throw new Error(
        'Dokumen PDF terdeteksi hasil scan, namun OCR tidak berhasil membaca teks. Gunakan dokumen dengan kualitas scan lebih baik.'
      );
    }

    return ocrText;
  } else if (
    fileType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    fileName.endsWith('.docx')
  ) {
    const text = await extractTextFromDocx(file);
    options?.onMeta?.({
      fileName,
      fileType:
        fileType || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      usedOcrFallback: false,
      rawChars: text.replace(/\s+/g, '').length,
      extractedChars: text.replace(/\s+/g, '').length,
      pageCount: 1,
      pagesExtracted: 1,
      ocrElapsedMs: 0,
      totalElapsedMs: Number((performance.now() - startMs).toFixed(2)),
    });
    return text;
  } else if (
    fileType === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
    fileType === 'application/vnd.ms-excel' ||
    fileName.endsWith('.xlsx') ||
    fileName.endsWith('.xls')
  ) {
    const text = await extractTextFromExcel(file);
    options?.onMeta?.({
      fileName,
      fileType: fileType || 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      usedOcrFallback: false,
      rawChars: text.replace(/\s+/g, '').length,
      extractedChars: text.replace(/\s+/g, '').length,
      pageCount: 1,
      pagesExtracted: 1,
      ocrElapsedMs: 0,
      totalElapsedMs: Number((performance.now() - startMs).toFixed(2)),
    });
    return text;
  } else if (
    fileType === 'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
    fileName.endsWith('.pptx')
  ) {
    const text = await extractTextFromPptx(file);
    options?.onMeta?.({
      fileName,
      fileType:
        fileType || 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      usedOcrFallback: false,
      rawChars: text.replace(/\s+/g, '').length,
      extractedChars: text.replace(/\s+/g, '').length,
      pageCount: 1,
      pagesExtracted: 1,
      ocrElapsedMs: 0,
      totalElapsedMs: Number((performance.now() - startMs).toFixed(2)),
    });
    return text;
  } else if (fileType.startsWith('image/') || /\.(jpg|jpeg|png|bmp|webp)$/i.test(fileName)) {
    const ocrStartMs = performance.now();
    const text = await extractTextFromImage(file);
    options?.onMeta?.({
      fileName,
      fileType: fileType || 'image/*',
      usedOcrFallback: true,
      rawChars: 0,
      extractedChars: text.replace(/\s+/g, '').length,
      pageCount: 1,
      pagesExtracted: 1,
      ocrElapsedMs: Number((performance.now() - ocrStartMs).toFixed(2)),
      totalElapsedMs: Number((performance.now() - startMs).toFixed(2)),
    });
    return text;
  } else {
    throw new Error(`Format file tidak didukung untuk ekstraksi teks otomatis: ${fileName}`);
  }
};
