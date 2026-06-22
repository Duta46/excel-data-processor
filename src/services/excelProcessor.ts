import { ExcelData, ProcessingResult } from '@/types';
import { deriveAccountNameMap, isSixDigitSegment } from '@/utils/dataNormalization';
import { MAX_EXCEL_TEXT_ROWS_PER_SHEET } from '@/utils/excelFileGuard';
import * as XLSX from 'xlsx';

interface DownloadOptions {
  periodeLaluLabel?: string;
  periodeIniLabel?: string;
  sdPeriodeLabel?: string;
}

const MAX_EXCEL_UPLOAD_ROWS = 50000;
const MAX_EXCEL_UPLOAD_COLUMNS = 256;

/**
 * Helper function to check for empty cells.
 * Matches Python's behavior where None, NaN, or empty strings are considered empty.
 */
const isEmpty = (val: any): boolean => {
  if (val === null || val === undefined) return true;
  if (typeof val === 'string' && val.trim() === '') return true;
  return false;
};

const EXCEL_NOTE_PATTERNS = [
  /(?:^|\s)\*?\s*lock\s+pagu\s+adalah\s+jumlah\b/i,
  /(?:^|\s)\*?\s*spm\s+koreksi\s+dalam\s+proses\b/i,
];

const hasExcelNoiseNote = (val: any): boolean => {
  if (isEmpty(val)) return false;
  const text = String(val).replace(/\s+/g, ' ').trim();
  return EXCEL_NOTE_PATTERNS.some(pattern => pattern.test(text));
};

const stripExcelNoiseNotes = (val: any): any => {
  if (typeof val !== 'string') return val;

  return EXCEL_NOTE_PATTERNS.reduce((text, pattern) => {
    const match = text.match(pattern);
    return match?.index !== undefined ? text.slice(0, match.index).trim() : text;
  }, val).trim();
};

/**
 * Parses uploaded Excel content.
 * @param binaryStr The ArrayBuffer or binary string from the uploaded file.
 * @returns The Excel data as an array of arrays.
 */
function readWorkbook(input: string | ArrayBuffer, withDates = false) {
  if (!input) {
    throw new Error('File content is empty.');
  }

  if (typeof input === 'string') {
    return XLSX.read(input, {
      type: 'binary',
      cellFormula: false,
      cellHTML: false,
      cellDates: withDates,
    });
  }

  return XLSX.read(input, {
    type: 'array',
    cellFormula: false,
    cellHTML: false,
    cellDates: withDates,
    dense: true,
  });
}

function extractFirstWorksheetData(workbook: XLSX.WorkBook): ExcelData {
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    throw new Error('File Excel tidak memiliki worksheet yang dapat diproses.');
  }
  const worksheet = workbook.Sheets[sheetName];
  const data = XLSX.utils.sheet_to_json(worksheet, {
    header: 1,
    defval: undefined,
    blankrows: false,
  }) as ExcelData;

  if (data.length > MAX_EXCEL_UPLOAD_ROWS) {
    throw new Error(
      `File Excel terlalu besar untuk diproses (${data.length.toLocaleString('id-ID')} baris).`
    );
  }

  const maxColumns = data.reduce((largest, row) => Math.max(largest, row.length), 0);
  if (maxColumns > MAX_EXCEL_UPLOAD_COLUMNS) {
    throw new Error(
      `File Excel terlalu lebar untuk diproses (${maxColumns.toLocaleString('id-ID')} kolom).`
    );
  }

  return data;
}

export function parseExcelFile(binaryStr: string | ArrayBuffer): ExcelData {
  const workbook = readWorkbook(binaryStr);
  return extractFirstWorksheetData(workbook);
}

/**
 * Parse Excel file and get workbook metadata (created date)
 */
export function parseExcelFileWithMetadata(binaryStr: string | ArrayBuffer): {
  data: ExcelData;
  createdDate: Date | null;
} {
  const workbook = readWorkbook(binaryStr, true);
  const data = extractFirstWorksheetData(workbook);

  // Try to get created date from workbook properties
  let createdDate: Date | null = null;
  if (workbook.Props && (workbook.Props as any).CreatedDate) {
    createdDate = new Date((workbook.Props as any).CreatedDate);
  } else if (workbook.Custprops && (workbook.Custprops as any).CreatedDate) {
    createdDate = new Date((workbook.Custprops as any).CreatedDate);
  }

  if (data.length > MAX_EXCEL_TEXT_ROWS_PER_SHEET * 250) {
    throw new Error('File Excel terlalu kompleks untuk dideteksi metadatanya secara aman.');
  }

  return { data, createdDate };
}

/**
 * Mapping of Indonesian month names to month numbers (0-based)
 */
const INDONESIAN_MONTHS: { [key: string]: number } = {
  januari: 0,
  februari: 1,
  maret: 2,
  april: 3,
  mei: 4,
  juni: 5,
  juli: 6,
  agustus: 7,
  september: 8,
  oktober: 9,
  november: 10,
  desember: 11,
};

/**
 * Detect report type and period from Excel data
 */
export interface ReportMetadata {
  reportType: 'SP2D' | 'Akrual';
  periodMonth: number; // 0-11
  periodYear: number;
  periodText: string; // e.g., "November 2025"
  suggestedDate: string; // YYYY-MM-DD
  requiresDateSelection: boolean;
  autoDetected: boolean;
}

export function detectReportMetadata(
  data: ExcelData,
  fileCreatedDate: Date | null
): ReportMetadata {
  const today = new Date();
  const todayYear = today.getFullYear();
  const todayMonth = today.getMonth(); // 0-11
  const todayDate = today.getDate();

  // Use file created date or fallback to today
  const createdDate = fileCreatedDate || today;
  const createdYear = createdDate.getFullYear();
  const createdMonth = createdDate.getMonth();

  // 1. Detect Report Type from first row
  let reportType: 'SP2D' | 'Akrual' = 'Akrual'; // Default
  if (data.length > 0) {
    const firstRow = data[0];
    for (const cell of firstRow) {
      if (cell && typeof cell === 'string') {
        const cellUpper = cell.toUpperCase();
        if (cellUpper.includes('SP2D')) {
          reportType = 'SP2D';
          break;
        }
      }
    }
  }

  // 2. Detect Period from third row (index 2)
  let periodMonth = todayMonth;
  let periodYear = todayYear;
  let periodText = '';

  if (data.length > 2) {
    const thirdRow = data[2];
    for (const cell of thirdRow) {
      if (cell && typeof cell === 'string') {
        // Look for pattern like "Periode Januari 2025" or "Periode November 2025"
        const match = cell.match(/periode\s+(\w+)\s+(\d{4})/i);
        if (match) {
          const monthName = match[1].toLowerCase();
          const year = parseInt(match[2], 10);

          if (INDONESIAN_MONTHS[monthName] !== undefined) {
            periodMonth = INDONESIAN_MONTHS[monthName];
            periodYear = year;
            periodText = `${match[1]} ${year}`;
          }
          break;
        }
      }
    }
  }

  // If no period text found, create from detected values
  if (!periodText) {
    const monthNames = [
      'Januari',
      'Februari',
      'Maret',
      'April',
      'Mei',
      'Juni',
      'Juli',
      'Agustus',
      'September',
      'Oktober',
      'November',
      'Desember',
    ];
    periodText = `${monthNames[periodMonth]} ${periodYear}`;
  }

  // 3. Determine suggested date based on logic
  let suggestedDate: string;
  let requiresDateSelection = false;

  const isCreatedToday =
    createdDate.getDate() === todayDate && createdMonth === todayMonth && createdYear === todayYear;

  const isPeriodCurrentMonth = periodMonth === todayMonth && periodYear === todayYear;

  if (isCreatedToday && isPeriodCurrentMonth) {
    // Case 1: Created today AND period is current month → use today's date
    suggestedDate = formatDateToISO(today);
    requiresDateSelection = false;
  } else if (!isPeriodCurrentMonth) {
    // Period is NOT current month
    const isCreatedInPeriodMonth = createdMonth === periodMonth && createdYear === periodYear;

    if (isCreatedInPeriodMonth) {
      // Case 2a: Created date is in the same month as period → show date picker
      suggestedDate = formatDateToISO(createdDate);
      requiresDateSelection = true;
    } else {
      // Case 2b: Created date is AFTER the period month → use last day of period month
      const lastDayOfPeriod = new Date(periodYear, periodMonth + 1, 0);
      suggestedDate = formatDateToISO(lastDayOfPeriod);
      requiresDateSelection = false;
    }
  } else {
    // Period is current month but not created today
    suggestedDate = formatDateToISO(today);
    requiresDateSelection = true;
  }

  return {
    reportType,
    periodMonth,
    periodYear,
    periodText,
    suggestedDate,
    requiresDateSelection,
    autoDetected: true,
  };
}

/**
 * Format date to ISO string (YYYY-MM-DD)
 */
function formatDateToISO(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Main function to process raw excel data.
 * @param data Raw data from excel file as array of arrays.
 * @returns An object containing the final filtered data, totals, and a preview of the processed data.
 */
export function processExcelData(data: ExcelData): ProcessingResult {
  // Step 1: Check Level Akhir
  if (data.length < 2) {
    throw new Error('Data terlalu pendek untuk memeriksa Level Akhir');
  }

  const levelAkhirCell = String(data[1][0] || '');
  const levelAkhir = levelAkhirCell.split('; ').pop()?.replace(';', '').trim();

  if (levelAkhir !== 'Item') {
    throw new Error(
      `Level akhir bukan 'Item'. Proses pengolahan data dihentikan. Nilai levelAkhir adalah: ${levelAkhir}`
    );
  }

  // Step 2: Remove Header (JUMLAH SELURUHNYA)
  let startIndex = -1;
  for (let i = 0; i < data.length; i++) {
    const rowStr = data[i].map(String).join(' ');
    if (rowStr.includes('JUMLAH SELURUHNYA')) {
      startIndex = i;
      break;
    }
  }

  let dfNoHeader = startIndex !== -1 ? data.slice(startIndex) : [...data];

  // Step 3: Remove columns that are entirely empty
  // First, identify non-empty columns
  const colCount = Math.max(0, ...dfNoHeader.map(r => r.length));
  const keptIndices: number[] = [];

  for (let j = 0; j < colCount; j++) {
    const isColumnEmpty = dfNoHeader.every(row => isEmpty(row[j]));
    if (!isColumnEmpty) {
      keptIndices.push(j);
    }
  }

  let dfCleaned = dfNoHeader.map(row => keptIndices.map(i => row[i]));

  // Step 4: Filter SAKTI footnotes/noise rows before compaction can merge them into data rows.
  let dfCleanedLock = dfCleaned
    .filter(row => !row.some(hasExcelNoiseNote))
    .map(row => row.map(stripExcelNoiseNotes));

  // Step 5: Compaction (Shift Left)
  // Geser nilai ke kiri untuk mengisi NaN (menghapus NaN di tengah baris)
  let dfCleanedCompacted = dfCleanedLock.map(row => {
    return row.filter(cell => !isEmpty(cell));
  });

  // Step 6: Shifting
  // Kondisi: Kolom index 8 (Persentasi) kosong DAN Kolom index 7 (Periode s/d) ada isinya
  // Note: Since we compacted, indices might have shifted.
  // We assume the data aligns such that if we have enough columns, we check indices 7 and 8.
  // However, compaction removes empty cells, so indices 7 and 8 refer to the 8th and 9th *present* values.

  let dfCleanedShift = dfCleanedCompacted.map(row => {
    // Ensure row has enough length to check
    // If row length is exactly 8 (indices 0-7), then index 8 is undefined (empty).
    // If row length is >= 8, we check.

    // In Python script: df_cleaned_compacted.iloc[:, 8].isna() & df_cleaned_compacted.iloc[:, 7].notna()
    // It checks the column at index 8 and 7 AFTER compaction.

    const val7 = row[7];
    const val8 = row[8];

    const isVal8Empty = isEmpty(val8);
    const isVal7NotEmpty = !isEmpty(val7);

    if (isVal8Empty && isVal7NotEmpty) {
      // Shift right: Insert undefined at index 0 (or 1? Python script says iloc[:, 1:] = iloc[:, :-1])
      // Python: shifted_part.iloc[:, 1:] = df_cleaned_compacted[condition].iloc[:, :-1].values
      // This means index 1 gets index 0, index 2 gets index 1, etc.
      // Index 0 becomes NaN (default in new DataFrame).
      return [undefined, ...row];
    }
    return row;
  });

  // Step 7: Rename Columns (Implicit)
  // 0: Kode, 1: Uraian, 2: Pagu Revisi, 3: Lock Pagu, 4: Periode Lalu, 5: Periode Saat ini, 6: Periode s/d, 7: Persentasi, 8: Sisa Anggaran

  // Step 8: Merge Uraian
  let dfProcess = dfCleanedShift.map(row => [...row]); // Deep copy rows
  const rowsToDrop = new Set<number>();
  const parentMap = new Map<number, number>();

  for (let i = 1; i < dfProcess.length; i++) {
    const row = dfProcess[i];

    // Check Persentasi (7) and Sisa Anggaran (8)
    // Note: After shifting, we expect data to be in these columns.
    const isPersentasiNan = isEmpty(row[7]);
    const isSisaNan = isEmpty(row[8]);

    if (isPersentasiNan && isSisaNan) {
      const currentCode = row[0];
      const currentUraian = String(row[1] || '').trim();
      if (currentUraian.toLowerCase() === 'nan') continue; // Skip if literal 'nan'

      let targetIdx = i - 1;
      while (rowsToDrop.has(targetIdx)) {
        const parent = parentMap.get(targetIdx);
        if (parent === undefined) break;
        targetIdx = parent;
      }

      const prevRow = dfProcess[targetIdx];
      const prevCode = prevRow[0];
      const targetUraian = String(prevRow[1] || '').trim();
      if (targetUraian.toLowerCase() === 'nan') continue;

      let mergedUraian = '';
      if (currentCode === prevCode) {
        mergedUraian = (targetUraian + ' ' + currentUraian).trim();
      } else {
        const textFromKode = !isEmpty(currentCode) ? String(currentCode) : '';
        if (textFromKode.toLowerCase() === 'nan') {
          mergedUraian = (targetUraian + ' ' + currentUraian).trim();
        } else {
          mergedUraian = (targetUraian + ' ' + textFromKode).trim();
        }
      }

      prevRow[1] = mergedUraian;
      rowsToDrop.add(i);
      parentMap.set(i, targetIdx);
    }
  }

  let dfFinal = dfProcess.filter((_, idx) => !rowsToDrop.has(idx));

  // Step 9: Split Kode from Uraian
  dfFinal = dfFinal.map(row => {
    if (isEmpty(row[0]) && !isEmpty(row[1])) {
      const uraianFull = String(row[1]);
      const separator = '. ';
      if (uraianFull.includes(separator)) {
        const parts = uraianFull.split(separator);
        // Python: split(separator, 1)
        const part0 = parts[0];
        const part1 = parts.slice(1).join(separator);
        row[0] = part0.trim();
        row[1] = part1.trim();
      }
    }
    return row;
  });

  // Step 10: Hierarchy (Full Kode)
  const hierarchy = generateHierarchyCustom(dfFinal);

  // Replace Kode with Full Kode
  dfFinal.forEach((row, idx) => {
    row[0] = hierarchy[idx];
  });

  // Extract Jumlah Seluruhnya before filtering
  let jumlahSeluruhnya = null;
  const jsRow = dfCleanedShift.find(row =>
    row.some(cell =>
      String(cell || '')
        .toUpperCase()
        .includes('JUMLAH SELURUHNYA')
    )
  );
  if (jsRow) {
    const parseValue = (val: any) => {
      if (typeof val === 'number') return val;
      if (typeof val === 'string') {
        // Return 0 if string is empty
        if (!val.trim()) return 0;
        // Some raw data might have thousands separater as '.' and decimal as ','
        const parsed = parseFloat(val.replace(/\./g, '').replace(/,/g, '.'));
        return isNaN(parsed) ? 0 : parsed;
      }
      return 0;
    };
    jumlahSeluruhnya = {
      paguRevisi: parseValue(jsRow[2]),
      realisasi: parseValue(jsRow[6]), // Periode s/d
      sisaAnggaran: parseValue(jsRow[8]),
    };
  }

  // Final Processing: Filter and Calculate Totals
  const { finalData, totals } = filterDanHitungTotal(dfFinal);

  // Use dfFinal (full dataset) to derive account map, so we capture Level 7 items.
  // deriveAccountNameMap has been updated to exclude Level 8 items.
  const accountNameMap = deriveAccountNameMap(dfFinal);

  return {
    finalData,
    totals,
    accountNameMap,
    jumlahSeluruhnya,
  };
}

function generateHierarchyCustom(data: ExcelData): string[] {
  let path: string[] = [];
  const hierarchyList: string[] = [];

  for (const row of data) {
    let kodeStr = String(row[0] || '').trim();

    // Remove .0 artifact
    if (kodeStr.endsWith('.0')) {
      kodeStr = kodeStr.slice(0, -2);
    }

    if (!kodeStr || kodeStr.toLowerCase() === 'nan') {
      hierarchyList.push(path.join('.'));
      continue;
    }

    // Logic
    if (kodeStr.length === 2 && /^[A-Z]+$/.test(kodeStr)) {
      // 1. Reset level ke 1
      path = [kodeStr];
    } else if (kodeStr.includes('.')) {
      // 2. Reset level ke 2, 4, 6 (Multipart)
      const parts = kodeStr.split('.');
      const lastPart = parts[parts.length - 1];
      const isExplicitLevel3And4 =
        parts.length === 2 &&
        /^[A-Z]{3}$/.test(parts[0]) &&
        (/^\d{3}$/.test(lastPart) || /^[A-Z]\d{2}$/.test(lastPart));

      if (/^\d{4}$/.test(lastPart)) {
        // Level 2
        path = path.slice(0, 1);
        path.push(lastPart);
      } else if (isExplicitLevel3And4) {
        // Explicit pair: LEVEL3.LEVEL4 (e.g., EBD.Z23 / ABH.001).
        // Ensure both segments are placed as Level 3 and Level 4.
        path = path.slice(0, 2);
        path.push(parts[0]);
        path.push(lastPart);
      } else if (/^\d{3}$/.test(lastPart) || /^[A-Z]\d{2}$/.test(lastPart)) {
        // Fallback Level 4 detection when path context is not yet complete.
        path = path.slice(0, 3);
        path.push(lastPart);
      } else if (lastPart.length === 2 && /^\d[A-Z]$/.test(lastPart)) {
        // Level 6 (Multipart Case)
        path = path.slice(0, 5);
        path.push(lastPart);
      } else {
        path.push(lastPart);
      }
    } else if (kodeStr.length === 3 && /^[A-Z]+$/.test(kodeStr)) {
      // 3. Reset level ke 3
      path = path.slice(0, 2);
      path.push(kodeStr);
    } else if (kodeStr.length === 3 && /^[A-Z]\d{2}$/.test(kodeStr)) {
      // 4. Reset level ke 4 (Single Case, e.g. Z10)
      path = path.slice(0, 3);
      path.push(kodeStr);
    } else if (kodeStr.length === 3 && /^\d+$/.test(kodeStr)) {
      // 5. Reset level ke 5
      path = path.slice(0, 4);
      path.push(kodeStr);
    } else if (kodeStr.length === 2 && /^\d[A-Z]$/.test(kodeStr)) {
      // 6. Reset level ke 6 (Single Case)
      path = path.slice(0, 5);
      path.push(kodeStr);
    } else if (kodeStr.length === 6 && /^\d+$/.test(kodeStr) && !kodeStr.startsWith('0')) {
      // 7. Reset level ke 7
      path = path.slice(0, 6);
      path.push(kodeStr);
    } else if (kodeStr.length === 6 && /^\d+$/.test(kodeStr) && kodeStr.startsWith('0')) {
      // 8. Reset level ke 8
      path = path.slice(0, 7);
      path.push(kodeStr);
    } else {
      // Fallback
      path.push(kodeStr);
    }

    hierarchyList.push(path.join('.'));
  }

  return hierarchyList;
}

function filterDanHitungTotal(data: ExcelData): { finalData: ExcelData; totals: number[] } {
  const filteredData = data.filter(row => {
    const kodeStr = String(row[0] || '').trim();
    if (!kodeStr) return false;

    const segments = kodeStr.split('.').filter(Boolean);

    // Pastikan hanya kode lengkap (8 level) yang ikut ke hasil akhir.
    if (segments.length < 8) {
      return false;
    }

    const lastSegment = segments[segments.length - 1] || '';
    // Use isSixDigitSegment from utils, which checks /^\d{6}$/
    // This matches Level 8 items (6 digits, starting with 0)
    return isSixDigitSegment(lastSegment);
  });

  const totals: number[] = [];
  // Columns to sum:
  // 2: Pagu Revisi
  // 3: Lock Pagu
  // 4: Periode Lalu
  // 5: Periode Saat ini
  // 6: Periode s/d
  // 8: Sisa Anggaran
  const columnsToSum = [2, 3, 4, 5, 6, 8];

  columnsToSum.forEach(colIndex => {
    const total = filteredData.reduce((sum, row) => {
      const rawValue = row[colIndex];
      let value = 0;

      if (typeof rawValue === 'number' && isFinite(rawValue)) {
        value = rawValue;
      } else if (typeof rawValue === 'string' && rawValue.trim() !== '') {
        const formattedStr = rawValue.replace(/\./g, '').replace(/,/g, '.');
        const parsed = parseFloat(formattedStr);
        if (!isNaN(parsed)) {
          value = parsed;
        }
      }
      return sum + value;
    }, 0);
    totals.push(total);
  });

  return { finalData: filteredData, totals };
}

/**
 * Generates and triggers the download of an Excel file.
 * @param data The data to write to the file.
 * @param fileName The desired name for the downloaded file.
 */
export function downloadExcelFile(
  data: ExcelData,
  fileName: string,
  options: DownloadOptions = {}
): void {
  const {
    periodeLaluLabel = 'Periode Lalu',
    periodeIniLabel = 'Periode Ini',
    sdPeriodeLabel = 's.d. Periode',
  } = options;

  // Define headers
  const headers = [
    'Kode',
    'Uraian',
    'Pagu Revisi',
    'Lock Pagu',
    periodeLaluLabel,
    periodeIniLabel,
    sdPeriodeLabel,
    'Persentasi',
    'Sisa Anggaran',
  ];

  // Add headers to the data if not already present
  const dataWithHeaders = [headers, ...data];

  const worksheet = XLSX.utils.aoa_to_sheet(dataWithHeaders);

  // Style the header row
  const headerStyle = {
    font: { bold: true, color: { rgb: 'FFFFFF' } },
    fill: { fgColor: { rgb: '1E40AF' } },
    alignment: { horizontal: 'center' },
  };

  // Apply style to header cells
  const range = XLSX.utils.decode_range(worksheet['!ref'] || 'A1');
  for (let C = range.s.c; C <= range.e.c; ++C) {
    const cellAddress = XLSX.utils.encode_cell({ r: 0, c: C });
    if (!worksheet[cellAddress]) continue;
    worksheet[cellAddress].s = headerStyle;
  }

  // Auto-size columns
  worksheet['!cols'] = [
    { wch: 20 }, // Kode
    { wch: 50 }, // Uraian
    { wch: 15 }, // Pagu Revisi
    { wch: 15 }, // Lock Pagu
    { wch: 15 }, // Realisasi periode lalu
    { wch: 15 }, // Realisasi periode berjalan
    { wch: 15 }, // Realisasi kumulatif
    { wch: 10 }, // Persentasi
    { wch: 15 }, // Sisa Anggaran
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Hasil Olahan');
  XLSX.writeFile(workbook, fileName);
}
