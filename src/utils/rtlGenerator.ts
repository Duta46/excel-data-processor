import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatYearMonthIndonesian } from '@/utils/formatUtils';
import { ActivityFollowUpItem } from '@/types';

export interface RtlSection {
  activityId: string;
  activityName: string;
  terlaksana: string | null;
  scheduleLabel: string;
  items: (ActivityFollowUpItem & { itemKey: string; isOverdue: boolean })[];
}

export const generateRtlDocumentPdf = async (
  periodKey: string,
  sections: RtlSection[],
  rtlStatusMap: Record<string, boolean>,
  rtlNotesMap: Record<string, string>
): Promise<Blob> => {
  const doc = new jsPDF('p', 'mm', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const marginLeft = 10;
  const marginRight = 10;
  const marginTop = 15;
  const availableWidth = pageWidth - marginLeft - marginRight;

  // Title
  doc.setFontSize(14);
  doc.setFont(undefined, 'bold');
  doc.text('RENCANA TINDAK LANJUT', pageWidth / 2, marginTop, { align: 'center' });

  doc.setFontSize(11);
  doc.setFont(undefined, 'normal');
  const periodText = `Periode: ${formatYearMonthIndonesian(periodKey) || periodKey}`;
  doc.text(periodText, pageWidth / 2, marginTop + 7, { align: 'center' });

  const tableBody: any[] = [];

  sections.forEach((section) => {
    // Add Group Row
    tableBody.push([
      {
        content: section.activityName + (section.scheduleLabel ? `\nJadwal: ${section.scheduleLabel}` : '') + (section.terlaksana ? `\nStatus: ${section.terlaksana === 'ya' ? 'Terlaksana' : 'Tidak terlaksana'}` : ''),
        colSpan: 5,
        styles: {
          fontStyle: 'bold',
          fillColor: [240, 240, 240],
          textColor: [0, 0, 0],
          halign: 'left',
          cellPadding: 3,
        },
      },
    ]);

    // Add Items
    section.items.forEach((item, index) => {
      const statusText = rtlStatusMap[item.itemKey] ? 'Sudah ditindaklanjuti' : 'Belum ditindaklanjuti';
      const catatanText = rtlNotesMap[item.itemKey] || '-';
      const targetText = formatYearMonthIndonesian(item.targetMonth) || item.targetMonth || '-';

      tableBody.push([
        { content: `${index + 1}.`, styles: { halign: 'center' } },
        item.text || '-',
        targetText + (item.isOverdue ? '\n(Overdue)' : ''),
        catatanText,
        statusText,
      ]);
    });
  });

  autoTable(doc, {
    startY: marginTop + 15,
    head: [
      ['No.', 'Tindak Lanjut', 'Target Bulan', 'Catatan', 'Status']
    ],
    body: tableBody,
    theme: 'grid',
    styles: {
      fontSize: 9,
      cellPadding: 3,
      valign: 'top',
      lineColor: [0, 0, 0],
      lineWidth: 0.1,
      textColor: [0, 0, 0],
    },
    headStyles: {
      fillColor: [0, 0, 0],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 100 },
      2: { cellWidth: 25 },
      3: { cellWidth: 25 },
      4: { cellWidth: 30 },
    },
    margin: { left: marginLeft, right: marginRight },
  });

  return doc.output('blob');
};
