import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { Activity, ProcessingResult } from '@/types';
import type { PdfSignatoryInput } from '@/hooks/usePdfExport';
import { buildLkbbDocumentTable } from '@/utils/activityDocumentTables';
import type { ActivityDocumentTable } from '@/utils/activityDocumentTables';

/**
 * Generates an RKB (Rencana Kegiatan Bulanan) PDF based on pre-filtered activities
 * The activities passed to this function are already filtered according to user selections
 * This function only formats the data for PDF output
 */

export const generateRkbPdf = async (
  activities: Activity[],
  selectedYear: number | 'all',
  selectedMonth: number | 'all' | 'no-date',
  selectedStatus: Set<string>,
  resultData?: ProcessingResult,
  unitName?: string,
  unitMapping?: string,
  signatoryInput?: PdfSignatoryInput,
  komponenDisplayMap?: Record<string, string>,
  previewTableOverride?: ActivityDocumentTable
): Promise<Blob> => {
  const doc = new jsPDF('l', 'mm', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginLeft = 5;
  const marginRight = 5;
  const marginTop = 6;
  const marginBottom = 6;
  const availableWidth = pageWidth - marginLeft - marginRight;

  // ===== HEADER TITLE =====
  doc.setFontSize(14);
  doc.setFont(undefined, 'bold');
  doc.text('LAPORAN KEMAJUAN KEGIATAN BULANAN', pageWidth / 2, marginTop + 5, { align: 'center' });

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
  let bulanText = 'Semua Bulan';
  if (selectedMonth === 'no-date') bulanText = 'Tanpa Tanggal';
  else if (typeof selectedMonth === 'number') bulanText = monthNames[selectedMonth];
  const bulanLabel = `Bulan: ${bulanText} ${selectedYear === 'all' ? '' : selectedYear}`;

  // Extract Program and Activities from resultData if available
  let programText = ''; // Default to empty if not found
  let kegiatanText = ''; // Default to empty if not found
  let layananText = '';

  if (resultData?.finalData && activities.length > 0) {
    // Collect all allocation codes from activities to determine the dominant context
    const allCodes: string[] = [];
    activities.forEach((act) => {
      if (act.allocations) {
        act.allocations.forEach((alloc) => {
          if (alloc.kode) allCodes.push(alloc.kode);
        });
      }
    });

    const programCounts: Record<string, number> = {};
    const kegiatanCounts: Record<string, number> = {};

    allCodes.forEach((code) => {
      // Assuming format like "WA.6336.EBA..." or similar
      // Level 1: "WA" (2 letters)
      // Level 2: "WA.6336" (Program + 4 digits)

      const parts = code.split('.');

      // Check for Program Code (Level 1)
      // Usually the first part if it matches 2 letters
      if (parts.length >= 1) {
        const pCode = parts[0];
        if (pCode.length === 2 && isNaN(Number(pCode))) {
          programCounts[pCode] = (programCounts[pCode] || 0) + 1;

          // Check for Kegiatan Code (Level 2)
          // Usually second part is 4 digits
          if (parts.length >= 2) {
            const kCode = parts[1];
            if (kCode.length === 4 && !isNaN(Number(kCode))) {
              // Key in map is likely "WA.6336"
              const fullKegiatanKey = `${pCode}.${kCode}`;
              kegiatanCounts[fullKegiatanKey] = (kegiatanCounts[fullKegiatanKey] || 0) + 1;
            }
          }
        } else {
          // Fallback: maybe format is different, try to just find any 4-digit as activity?
          // But map lookup requires exact key. 
          // If the code is just "6336..." without WA, accountNameMap might use "6336".
          // We'll stick to the hierarchy logic first.
        }
      }
    });

    // Find Dominant Program Code
    let bestProgramCode = '';
    let maxP = 0;
    Object.entries(programCounts).forEach(([code, count]) => {
      if (count > maxP) {
        maxP = count;
        bestProgramCode = code;
      }
    });

    // Find Dominant Kegiatan Code
    let bestKegiatanKey = '';
    let maxK = 0;
    Object.entries(kegiatanCounts).forEach(([key, count]) => {
      if (count > maxK) {
        maxK = count;
        bestKegiatanKey = key;
      }
    });

    // Helper to get name from map
    const getNameFromMap = (key: string, shortKey?: string): string => {
      if (!resultData.accountNameMap) return '';
      const map = resultData.accountNameMap;

      const getValue = (k: string) => {
        if (map instanceof Map) {
          return map.get(k);
        } else {
          return (map as any)[k];
        }
      };

      let val = getValue(key);
      if (!val && shortKey) {
        val = getValue(shortKey);
      }
      return val || '';
    };

    // Set Program Text
    if (bestProgramCode) {
      const name = getNameFromMap(bestProgramCode);
      if (name) programText = `${name} (${bestProgramCode})`;
      else programText = bestProgramCode; // Fallback to code
    }

    // Set Kegiatan Text
    if (bestKegiatanKey) {
      const kCode = bestKegiatanKey.split('.')[1] || bestKegiatanKey;
      const name = getNameFromMap(bestKegiatanKey, kCode);

      if (name) {
        kegiatanText = `${name} (${kCode})`;
      } else {
        kegiatanText = `Kegiatan ${kCode}`;
      }
    } else {
      // Fallback: If no dominant structure found, try to find the first 4-digit code
      const code = allCodes.find(c => /\b\d{4}\b/.test(c));
      if (code) {
        const match = code.match(/\b(\d{4})\b/);
        if (match) {
          const simpleCode = match[1];
          const name = getNameFromMap(simpleCode);
          if (name) {
            kegiatanText = `${name} (${simpleCode})`;
          } else {
            kegiatanText = `Kegiatan ${simpleCode}`;
          }
        }
      }
    }

    // --- Unit Mapping Logic (Overrides above if present) ---
    // If unitMapping provided (from User's Unit allowed_patterns), use it.
    if (unitMapping && unitMapping.trim()) {
      const mappingCodes = unitMapping
        .split(/[\n,]+/) // Split by newline or comma
        .map(s => s.trim())
        .filter(s => s.length > 0);

      const textItems = new Set<string>();
      const programItems = new Set<string>();
      const kegiatanItems = new Set<string>();

      mappingCodes.forEach(code => {
        const parts = code.split('.');
        let l4Code = '';
        let l3Code = '';
        let fullKey = '';

        // --- Level 1 (Program) ---
        if (parts.length >= 1) {
          const l1Code = parts[0];
          // Simple validation: 2 letters usually
          if (l1Code.length === 2 && isNaN(Number(l1Code))) {
            const l1Name = getNameFromMap(l1Code);
            if (l1Name) {
              programItems.add(`${l1Name} (${l1Code})`);
            } else {
              programItems.add(l1Code);
            }
          }
        }

        // --- Level 2 (Kegiatan) ---
        if (parts.length >= 2) {
          const l2Code = parts[1];
          const l1Code = parts[0];
          // Simple validation: 4 digits usually
          if (l2Code.length === 4 && !isNaN(Number(l2Code))) {
            const fullL2Key = `${l1Code}.${l2Code}`;

            let l2Name = getNameFromMap(fullL2Key);
            if (!l2Name) {
              l2Name = getNameFromMap(l2Code);
            }

            if (l2Name) {
              kegiatanItems.add(`${l2Name} (${l2Code})`);
            } else {
              kegiatanItems.add(`Kegiatan ${l2Code}`);
            }
          }
        }

        // Strategy: Only care about Level 4 (RO/Layanan)
        // Hierarchy: Program.Kegiatan.KRO.RO (e.g., WA.6336.EBA.963) -> RO is index 3

        if (parts.length >= 4) {
          l3Code = parts[2];
          l4Code = parts[3];
          // Construct full key up to Level 4 to enable more specific lookup
          fullKey = `${parts[0]}.${parts[1]}.${parts[2]}.${parts[3]}`;
        } else if (code.length === 3 && !isNaN(Number(code))) {
          // If the code is just the 3-digit RO code
          l4Code = code;
        }

        // If we identified a potential Level 4 code
        if (l4Code) {
          let name = '';

          // 1. Try lookup by full key (most specific) if available
          if (fullKey) {
            name = getNameFromMap(fullKey);
          }

          // 2. Try lookup by just the RO code (e.g. 963)
          if (!name) {
            name = getNameFromMap(l4Code);
          }

          const roDisplayCode = l3Code ? `${l3Code}.${l4Code}` : l4Code;

          if (name) {
            textItems.add(`${name} (${roDisplayCode})`);
          } else {
            // Even if name not found, if it's a valid-looking RO code, list it?
            // Or skip to avoid noise? User complained about "too many", so maybe safer to skip unknown?
            // But if it's explicitly in the mapping, maybe meaningful.
            // Let's list it cleanly as just the code.
            textItems.add(roDisplayCode);
          }
        }
      });

      // Update Program Text
      if (programItems.size > 0) {
        if (programItems.size > 1) {
          programText = Array.from(programItems).map((item, idx) => `${idx + 1}. ${item}`).join('\n');
        } else {
          programText = Array.from(programItems)[0];
        }
      }

      // Update Kegiatan Text
      if (kegiatanItems.size > 0) {
        if (kegiatanItems.size > 1) {
          kegiatanText = Array.from(kegiatanItems).map((item, idx) => `${idx + 1}. ${item}`).join('\n');
        } else {
          kegiatanText = Array.from(kegiatanItems)[0];
        }
      }

      // Combine all Layanan items
      if (textItems.size > 0) {
        layananText = Array.from(textItems).map((item, idx) => textItems.size > 1 ? `${idx + 1}. ${item}` : item).join('\n');
      }
    }

    // Only fall back to auto-detection if no mapping text was generated
    if (!layananText) {
      const level4Codes = new Set<string>();

      allCodes.forEach(code => {
        const parts = code.split('.');
        // Expecting at least 4 parts for Level 4 (Program.Kegiatan.KRO.RO)
        if (parts.length >= 4) {
          const l1 = parts[0];
          const l2 = parts[1];
          const l3 = parts[2];
          const l4 = parts[3];

          // Construct full Level 4 key for map lookup validity checks if needed, 
          // but `resultData.accountNameMap` keys might be full paths.
          // We will store the full path to ensure uniqueness and correct lookup.
          const fullL4Key = `${l1}.${l2}.${l3}.${l4}`;
          level4Codes.add(fullL4Key);
        }
      });

      const layananItems: string[] = [];
      level4Codes.forEach(fullKey => {
        const parts = fullKey.split('.');
        const l3 = parts[2]; // KRO Code (e.g. EBA)
        const l4 = parts[3]; // RO Code (e.g. 963)
        const roDisplayCode = l3 ? `${l3}.${l4}` : l4;
        // Short key for lookup (some maps might use just RO code if unique, but doubtful)
        // We try full key first.

        let name = getNameFromMap(fullKey);

        // If full key lookup fails, try just the RO code? Or KRO.RO? 
        // Hierarchy is complex, let's stick to full key or fallback to RO code.
        if (!name) {
          name = getNameFromMap(l4);
        }

        if (name) {
          layananItems.push(`${name} (${roDisplayCode})`);
        } else {
          layananItems.push(`Layanan ${roDisplayCode}`);
        }
      });

      if (layananItems.length === 0) {
        layananText = '-';
      } else if (layananItems.length === 1) {
        layananText = layananItems[0];
      } else {
        // Sort items for consistency
        layananItems.sort();
        layananText = layananItems.map((item, idx) => `${idx + 1}. ${item}`).join('\n');
      }
    }
  }

  // Fallback if no codes found at all
  let layananTextWithFallback = '';
  if (typeof layananText !== 'undefined' && layananText) {
    layananTextWithFallback = layananText;
  } else {
    layananTextWithFallback = '-';
  }

  // Fallback Logic if data is missing but we identified the code
  // Specifically for Biro Digitalisasi & Pengelolaan Informasi (Code 6336)
  if (!kegiatanText || kegiatanText.includes('Kegiatan 6336')) {
    if (activities.length > 0) {
      const targetCode = activities[0].allocations[0]?.kode?.match(/^(\d{4})/) ? activities[0].allocations[0].kode.match(/^(\d{4})/)![1] : '';
      if (targetCode === '6336') {
        // Only overwrite if it wasn't already set dynamically?? 
        // Actually dynamic logic above is better. But keeping this for safety if map fails completely.
        if (!kegiatanText) {
          kegiatanText = 'Dukungan Manajemen Internal Kementerian Koordinator Bidang Pembangunan Manusia dan Kebudayaan (6336)';
        }
        if (layananTextWithFallback === '-' || !layananTextWithFallback) {
          layananTextWithFallback = 'Layanan Data dan Informasi (EBA.963)';
        }
      }
    }
  }

  // ===== TABEL HEADER INFO =====
  const y = marginTop + 10;
  autoTable(doc, {
    startY: y,
    body: [
      [
        {
          content: 'Laporan Kemajuan Kegiatan Bulanan',
          colSpan: 3,
          styles: {
            halign: 'left',
            fontStyle: 'bold',
            fontSize: 12,
            fillColor: [0, 0, 0],
            textColor: [255, 255, 255],
            cellPadding: 4,
          },
        },
        {
          content: bulanLabel,
          styles: {
            halign: 'right',
            fontStyle: 'bold',
            fontSize: 12,
            fillColor: [0, 0, 0],
            textColor: [255, 255, 255],
            cellPadding: 4,
          },
        },
      ],
      [
        { content: 'Program :', styles: { fontStyle: 'bold', cellPadding: 2 } },
        {
          content: programText,
        },
        { content: 'Unit Kerja :', styles: { fontStyle: 'bold', halign: 'left' } },
        { content: unitName || 'Biro Digitalisasi dan Pengelolaan Informasi' },
      ],
      [
        { content: 'Kegiatan :', styles: { fontStyle: 'bold', cellPadding: 2 } },
        {
          content: kegiatanText,
          colSpan: 3,
        },
      ],
      [
        { content: 'RAK/ Koordinasi/ Layanan :', styles: { fontStyle: 'bold', cellPadding: 2 } },
        { content: layananTextWithFallback, colSpan: 3 },
      ],
    ],
    theme: 'grid',
    styles: {
      fontSize: 9,
      halign: 'left',
      valign: 'middle',
      lineColor: [0, 0, 0],
      lineWidth: 0.12,
      cellPadding: 2,
      overflow: 'linebreak',
      textColor: [0, 0, 0], // Force black text
    },
    columnStyles: {
      0: { cellWidth: 25 },
      1: { cellWidth: availableWidth - 25 - 26 - 114 },
      2: { cellWidth: 26 },
      3: { cellWidth: 114 },
    },
    margin: { left: marginLeft, right: marginRight },
  });

  const tableStartY = (doc as any).lastAutoTable.finalY;

  const activityTable = previewTableOverride || buildLkbbDocumentTable(activities, komponenDisplayMap);
  const tableData: any[] = activityTable.rows.map((row) =>
    row.type === 'group'
      ? [
        {
          content: row.label,
          colSpan: row.colSpan,
          styles: {
            fontStyle: 'bold',
            fillColor: [235, 235, 235],
            textColor: [0, 0, 0],
            halign: 'left',
          },
        },
      ]
      : row.cells
  );

  // Calculate column widths similar to rkbPdfGenerator
  const colWidthsTopTable = [25, availableWidth - 25 - 80 - 60, 80, 60];
  const totalWidthTopTable = colWidthsTopTable.reduce((sum, w) => sum + w, 0);

  // Column widths for the main table - adding 11th column for Rencana Tindak Lanjut
  const colWidthsBottomTable = [
    8,  // No.
    24, // Judul Kegiatan
    22, // Komponen Kegiatan
    9, // RB
    17, // PK
    20, // K/L/Unit Terkait
    18, // Tanggal Pelaksanaan
    21, // Realisasi Anggaran
    46, // Capaian
    46, // Pending Issue
    46, // Rencana Tindak Lanjut
  ];

  const totalWidthBottomTable = colWidthsBottomTable.reduce((sum, w) => sum + w, 0);
  const difference = totalWidthTopTable - totalWidthBottomTable;
  if (difference !== 0) {
    colWidthsBottomTable[1] += difference; // adjust Judul Kegiatan to maintain total width
  }

  const activityTableHead = [activityTable.headers];

  const activityTableStyles = {
    fontSize: 9,
    cellPadding: 2,
    valign: 'top' as const,
    lineColor: [0, 0, 0] as [number, number, number],
    lineWidth: 0.1,
    overflow: 'linebreak' as const,
    textColor: [0, 0, 0] as [number, number, number],
  };

  const activityHeadStyles = {
    fillColor: [0, 0, 0] as [number, number, number],
    textColor: [255, 255, 255] as [number, number, number],
    fontSize: 10,
    fontStyle: 'bold' as const,
    halign: 'center' as const,
    valign: 'middle' as const,
  };

  const activityColumnStyles = {
    0: { cellWidth: colWidthsBottomTable[0], halign: 'center' as const },
    1: { cellWidth: colWidthsBottomTable[1] },
    2: { cellWidth: colWidthsBottomTable[2] },
    3: { cellWidth: colWidthsBottomTable[3] },
    4: { cellWidth: colWidthsBottomTable[4] },
    5: { cellWidth: colWidthsBottomTable[5] },
    6: { cellWidth: colWidthsBottomTable[6] },
    7: { cellWidth: colWidthsBottomTable[7] },
    8: { cellWidth: colWidthsBottomTable[8] },
    9: { cellWidth: colWidthsBottomTable[9] },
    10: { cellWidth: colWidthsBottomTable[10] },
  };

  const renderActivityTable = (targetDoc: jsPDF, body: any[], startY: number) => {
    autoTable(targetDoc, {
      head: activityTableHead,
      body,
      startY,
      styles: activityTableStyles,
      headStyles: activityHeadStyles,
      columnStyles: activityColumnStyles,
      margin: { left: marginLeft, right: marginRight },
      theme: 'grid',
      rowPageBreak: 'auto',
      didDrawCell: function (data) {
        // Bold "Rencana:" and "Aktual:" in the date column (index 6)
        if (data.section === 'body' && data.column.index === 6) {
          const cell = data.cell;
          const textLines = Array.isArray(cell.text) ? cell.text : [String(cell.text)];

          if (textLines.length > 0) {
            const x = cell.x + 2; // padding left
            let y = cell.y + 3; // minimal padding top

            textLines.forEach((line) => {
              y += 3;

              if (line.includes('Rencana:') || line.includes('Aktual:')) {
                targetDoc.setFont(undefined, 'bold');
                targetDoc.setTextColor(0, 0, 0); // Black
                targetDoc.text(line, x, y);
              } else {
                targetDoc.setFont(undefined, 'normal');
                targetDoc.setTextColor(0, 0, 0); // Black
                targetDoc.text(line, x, y);
              }
            });
          }
        }
      },
      willDrawCell: function (data) {
        if (data.section === 'body' && data.column.index === 6) {
          // Hide default text drawing by setting text color to transparent/white
          // We will draw it manually in didDrawCell
          targetDoc.setTextColor(255, 255, 255);
        }
      },
    });
  };

  const isGroupHeaderRow = (row: any[]): boolean =>
    Array.isArray(row) &&
    row.length === 1 &&
    typeof row[0] === 'object' &&
    row[0] !== null &&
    'colSpan' in row[0];

  const splitRowsForSignature = (rows: any[], minActivityRows: number) => {
    let activityCount = 0;
    let splitIndex = rows.length;

    for (let i = rows.length - 1; i >= 0; i -= 1) {
      if (!isGroupHeaderRow(rows[i])) {
        activityCount += 1;
        if (activityCount >= minActivityRows) {
          splitIndex = i;
          break;
        }
      }
    }

    if (activityCount < minActivityRows || splitIndex <= 0) {
      return { mainRows: rows, tailRows: [] };
    }

    if (splitIndex > 0 && isGroupHeaderRow(rows[splitIndex - 1])) {
      splitIndex -= 1;
    }

    const mainRows = rows.slice(0, splitIndex);
    const tailRows = rows.slice(splitIndex);

    if (mainRows.length === 0 || tailRows.length === 0) {
      return { mainRows: rows, tailRows: [] };
    }

    return { mainRows, tailRows };
  };

  const countActivityRows = (rows: any[]) =>
    rows.reduce((count, row) => (isGroupHeaderRow(row) ? count : count + 1), 0);

  const activityRowLineCountCache = new WeakMap<any[], number>();
  const getWrappedCellLines = (activityRow: any[]) => {
    if (!Array.isArray(activityRow) || activityRow.length !== activityTableHead[0].length) {
      return null;
    }

    const probeDoc = new jsPDF('l', 'mm', 'a4');
    renderActivityTable(probeDoc, [activityRow], tableStartY);
    const probeTable = (probeDoc as any).lastAutoTable;
    const probeBodyRow = probeTable?.body?.[0];

    return activityRow.map((cell, index) => {
      const fallbackText = typeof cell === 'string' ? cell : cell == null ? '' : String(cell);
      const rawCell =
        probeBodyRow?.cells?.[index] ??
        probeBodyRow?.cells?.[String(index)];
      const textLines = rawCell?.text;
      if (Array.isArray(textLines) && textLines.length > 0) {
        return textLines.map((line: any) => String(line));
      }
      return fallbackText ? fallbackText.split('\n') : [''];
    });
  };

  const getActivityRowLineCount = (activityRow: any[]) => {
    const cached = activityRowLineCountCache.get(activityRow);
    if (typeof cached === 'number') return cached;

    const wrappedCellLines = getWrappedCellLines(activityRow);
    if (!wrappedCellLines) return 0;

    const lineCount = wrappedCellLines.reduce((max, lines) => Math.max(max, lines.length), 0);
    activityRowLineCountCache.set(activityRow, lineCount);
    return lineCount;
  };

  const splitActivityRowByHalf = (activityRow: any[]) => {
    const wrappedCellLines = getWrappedCellLines(activityRow);
    if (!wrappedCellLines) return null;

    const maxLineCount = wrappedCellLines.reduce((max, lines) => Math.max(max, lines.length), 0);
    // Require at least 2 lines in the lower part; otherwise skip partial split.
    if (maxLineCount < 3) return null;

    const desiredBottomLines = Math.max(2, Math.ceil(maxLineCount * 0.2));
    let splitAt = Math.max(1, maxLineCount - desiredBottomLines);
    const narrativeColumnIndexes = new Set([1, 2, 3, 4]);
    // Avoid leaving exactly one wrapped line in narrative columns after split.
    while (
      splitAt > 1 &&
      wrappedCellLines.some(
        (lines, index) =>
          narrativeColumnIndexes.has(index) &&
          lines.length >= 3 &&
          lines.length - splitAt === 1
      )
    ) {
      splitAt -= 1;
    }
    let hasLowerContent = false;
    const upperRow: any[] = [];
    const lowerRow: any[] = [];

    wrappedCellLines.forEach((lines, index) => {
      const upperText = lines.slice(0, splitAt).join('\n');
      const lowerText = lines.slice(splitAt).join('\n');

      upperRow.push(index === 0 ? activityRow[index] : upperText);
      if (index === 0) {
        lowerRow.push('');
      } else {
        lowerRow.push(lowerText);
        if (lowerText.trim().length > 0) {
          hasLowerContent = true;
        }
      }
    });

    if (!hasLowerContent) return null;
    return { upperRow, lowerRow };
  };

  const continuationStartY = marginTop + 10;
  const signatureTableHeight = 50;
  const minActivityRowsBeforeSignature = 1;
  const minActivityLinesBeforeSignature = 2;
  const excessiveTopGapThreshold = 16;
  const getTableRowY = (tableRow: any) => {
    const cells = tableRow?.cells;
    if (!cells) return null;

    if (Array.isArray(cells)) {
      const firstCell = cells.find((cell) => cell && typeof cell.y === 'number');
      return typeof firstCell?.y === 'number' ? firstCell.y : null;
    }

    const firstCellKey = Object.keys(cells)[0];
    const firstCell = firstCellKey !== undefined ? cells[firstCellKey] : null;
    return typeof firstCell?.y === 'number' ? firstCell.y : null;
  };
  const analyzeRenderedTableForSignature = (renderedTable: any) => {
    const bodyRows = Array.isArray(renderedTable?.body) ? renderedTable.body : [];
    const linesByPage = new Map<number, number>();
    const firstActivityRowByPage = new Map<number, any[]>();
    let inferredPageIndex = 1;
    let prevY: number | null = null;

    bodyRows.forEach((rowObj: any) => {
      const y = getTableRowY(rowObj);
      if (typeof y === 'number') {
        if (prevY !== null && y + 0.01 < prevY) {
          inferredPageIndex += 1;
        }
        prevY = y;
      }

      const rawRow = Array.isArray(rowObj?.raw) ? rowObj.raw : null;
      if (!rawRow || isGroupHeaderRow(rawRow)) return;

      const currentLines = linesByPage.get(inferredPageIndex) ?? 0;
      linesByPage.set(inferredPageIndex, currentLines + getActivityRowLineCount(rawRow));

      if (!firstActivityRowByPage.has(inferredPageIndex)) {
        firstActivityRowByPage.set(inferredPageIndex, rawRow);
      }
    });

    const lastPageActivityLines = linesByPage.get(inferredPageIndex) ?? 0;
    const firstLastPageActivityRow = firstActivityRowByPage.get(inferredPageIndex);
    const firstCell = firstLastPageActivityRow?.[0];
    const isContinuationRow = firstLastPageActivityRow
      ? (typeof firstCell === 'string' ? firstCell : firstCell == null ? '' : String(firstCell)).trim().length === 0
      : false;
    const firstRowLineCount = firstLastPageActivityRow ? getActivityRowLineCount(firstLastPageActivityRow) : 0;

    const hasEnoughActivityContent =
      lastPageActivityLines >= minActivityLinesBeforeSignature &&
      (!isContinuationRow || firstRowLineCount >= minActivityLinesBeforeSignature);

    return {
      remainingSpace: pageHeight - renderedTable.finalY - marginBottom,
      hasEnoughActivityContent,
    };
  };
  const analyzeTableForSignature = (rows: any[], startY: number) => {
    const probeDoc = new jsPDF('l', 'mm', 'a4');
    renderActivityTable(probeDoc, rows, startY);
    const probeTable = (probeDoc as any).lastAutoTable;
    return analyzeRenderedTableForSignature(probeTable);
  };

  const fullTableAnalysis = analyzeTableForSignature(tableData, tableStartY);
  const totalActivityRows = countActivityRows(tableData);
  const shouldSplitForSignature =
    fullTableAnalysis.remainingSpace < signatureTableHeight ||
    !fullTableAnalysis.hasEnoughActivityContent;

  let mainRows = tableData;
  let tailRows: any[] = [];

  if (shouldSplitForSignature && totalActivityRows > minActivityRowsBeforeSignature) {
    for (let movedActivityRows = minActivityRowsBeforeSignature; movedActivityRows < totalActivityRows; movedActivityRows += 1) {
      const candidate = splitRowsForSignature(tableData, movedActivityRows);
      if (candidate.tailRows.length === 0) continue;

      const tailAnalysis = analyzeTableForSignature(candidate.tailRows, continuationStartY);
      if (tailAnalysis.remainingSpace >= signatureTableHeight && tailAnalysis.hasEnoughActivityContent) {
        let chosenMainRows = candidate.mainRows;
        let chosenTailRows = candidate.tailRows;
        const mainAnalysis = analyzeTableForSignature(candidate.mainRows, tableStartY);

        if (mainAnalysis.remainingSpace > excessiveTopGapThreshold) {
          const firstTailActivityIndex = candidate.tailRows.findIndex((row) => !isGroupHeaderRow(row));
          if (firstTailActivityIndex >= 0) {
            const firstTailActivityRow = candidate.tailRows[firstTailActivityIndex];
            const partialSplit = splitActivityRowByHalf(firstTailActivityRow);

            if (partialSplit) {
              const leadingTailRows = candidate.tailRows.slice(0, firstTailActivityIndex);
              const trailingTailRows = candidate.tailRows.slice(firstTailActivityIndex + 1);
              const partialMainRows = [...candidate.mainRows, ...leadingTailRows, partialSplit.upperRow];
              const partialTailRows = [partialSplit.lowerRow, ...trailingTailRows];
              const partialTailAnalysis = analyzeTableForSignature(partialTailRows, continuationStartY);

              if (
                partialTailAnalysis.remainingSpace >= signatureTableHeight &&
                partialTailAnalysis.hasEnoughActivityContent
              ) {
                chosenMainRows = partialMainRows;
                chosenTailRows = partialTailRows;
              }
            }
          }
        }

        mainRows = chosenMainRows;
        tailRows = chosenTailRows;
        break;
      }
    }
  }

  if (tailRows.length > 0) {
    renderActivityTable(doc, mainRows, tableStartY);
    doc.addPage();
    renderActivityTable(doc, tailRows, continuationStartY);
  } else {
    renderActivityTable(doc, tableData, tableStartY);
  }

  // === Tambahkan tabel tanda tangan menyatu rapi ===
  const lastTable = (doc as any).lastAutoTable;
  const renderedTableAnalysis = analyzeRenderedTableForSignature(lastTable);
  const finalY = lastTable.finalY;

  const remainingSpace = renderedTableAnalysis.remainingSpace;

  // If not enough space, add a new page
  let startY: number;
  if (remainingSpace < signatureTableHeight || !renderedTableAnalysis.hasEnoughActivityContent) {
    doc.addPage();
    startY = continuationStartY; // Start near top of new page
  } else {
    // Overlap 0.2 mm agar border bawah & atas saling menutup
    startY = finalY - 0.2;
  }

  const buildSignatoryBody = (
    position: string | undefined,
    name: string | undefined,
    legacy: string | undefined,
    signatureType: PdfSignatoryInput['signatureType'],
    electronicToken: string,
    electronicIndent: string
  ) => {
    const trimmedPosition = (position || '').trim();
    const trimmedName = (name || '').trim();

    if (trimmedPosition || trimmedName) {
      if (signatureType === 'elektronik') {
        return `${trimmedPosition}\n\n\n\n\n${electronicIndent}${electronicToken}\n\n\n\n\n${trimmedName}`.trim();
      }

      return `${trimmedPosition}\n\n\n\n\n\n\n${trimmedName}`.trim();
    }

    const legacyValue = (legacy || '').trim();
    if (legacyValue) {
      return legacyValue;
    }

    return '';
  };

  const preparedByBody = buildSignatoryBody(
    signatoryInput?.preparedByPosition,
    signatoryInput?.preparedByName,
    signatoryInput?.preparedBy,
    signatoryInput?.signatureType,
    '${ttd_pengirim1}',
    '           '
  );
  const acknowledgedByBody = buildSignatoryBody(
    signatoryInput?.acknowledgedByPosition,
    signatoryInput?.acknowledgedByName,
    signatoryInput?.acknowledgedBy,
    signatoryInput?.signatureType,
    '${ttd_pengirim2}',
    '         '
  );

  // Calculate width for the first column of signature table (sum of first 6 columns of main table)
  // Columns: No, Komponen, Judul, RB, PK, K/L/Unit Terkait (indices 0-5)
  const signatureCol1Width = colWidthsBottomTable.slice(0, 6).reduce((sum, w) => sum + w, 0);

  // Calculate width for the second column "Mengetahui" (sum of next 3 columns)
  // Columns: Tanggal Pelaksanaan, Realisasi Anggaran, Capaian (indices 6-8)
  const signatureCol2Width = colWidthsBottomTable.slice(6, 9).reduce((sum, w) => sum + w, 0);

  // The rest for the third column "Arahan"
  const signatureCol3Width = availableWidth - signatureCol1Width - signatureCol2Width;

  // Tambahkan tabel tanda tangan
  autoTable(doc, {
    startY: startY,
    body: [
      [
        {
          content: `Dipersiapkan Oleh:\n${preparedByBody}`,
          styles: {
            halign: 'left',
            valign: 'top',
            cellPadding: 4,
            fontSize: 9,
            lineColor: [0, 0, 0],
            lineWidth: 0.1,
          },
        },
        {
          content: `Mengetahui:\n${acknowledgedByBody}`,
          styles: {
            halign: 'left',
            valign: 'top',
            cellPadding: 4,
            fontSize: 9,
            lineColor: [0, 0, 0],
            lineWidth: 0.1,
          },
        },
        {
          content: 'Arahan:',
          styles: {
            halign: 'left',
            valign: 'top',
            cellPadding: 4,
            fontSize: 9,
            lineColor: [0, 0, 0],
            lineWidth: 0.1,
          },
        },
      ],
    ],
    styles: {
      fontSize: 9,
      cellPadding: 2,
      valign: 'top',
      lineColor: [0, 0, 0],
      lineWidth: 0.1,
      overflow: 'linebreak',
      textColor: [0, 0, 0], // Force black text
    },
    columnStyles: {
      0: { cellWidth: signatureCol1Width },
      1: { cellWidth: signatureCol2Width },
      2: { cellWidth: signatureCol3Width },
    },
    margin: { left: marginLeft, right: marginRight },
    theme: 'grid',
    tableLineColor: [0, 0, 0],
    tableLineWidth: 0.1,
  });

  // ===== ADD PAGE NUMBERS EXPLICITLY AT THE END =====
  // This ensures we know the correct total number of pages
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(9);
    doc.setTextColor(0, 0, 0); // Force black
    doc.text(`Halaman ${i} dari ${totalPages}`, pageWidth - 40, pageHeight - marginBottom);
  }

  // Return as blob
  return doc.output('blob');
};
