import { Activity, ActivityFollowUpItem } from '@/types';
import { formatYearMonthIndonesian } from '@/utils/formatUtils';
import {
  getActivityPlannedEndDate,
  getActivityPlannedStartDate,
  getActivityRealizedEndDate,
  getActivityRealizedStartDate,
} from '@/utils/activitySchedule';

export type ActivityDocumentType = 'rkb' | 'lkbb';

export interface KomponenOptionLike {
  value?: string;
  label?: string;
  description?: string;
  keterangan?: string;
}

export interface ActivityDocumentGroupRow {
  type: 'group';
  label: string;
  colSpan: number;
}

export interface ActivityDocumentDataRow {
  type: 'activity';
  activityId: string;
  cells: string[];
}

export type ActivityDocumentRow = ActivityDocumentGroupRow | ActivityDocumentDataRow;

export interface ActivityDocumentTable {
  headers: string[];
  rows: ActivityDocumentRow[];
}

export const normalizeActivityRowNumbers = (
  table: ActivityDocumentTable
): ActivityDocumentTable => {
  let rowNumber = 1;

  return {
    headers: table.headers,
    rows: table.rows.map(row => {
      if (row.type !== 'activity') return row;

      return {
        ...row,
        cells: row.cells.map((cell, index) => (index === 0 ? `${rowNumber++}.` : cell)),
      };
    }),
  };
};

/**
 * Filters a preview table to only include rows for activities in the given set,
 * removes orphan group headers (groups with no following activity rows),
 * and renumbers rows sequentially.
 */
export const filterPreviewTableByActivityIds = (
  table: ActivityDocumentTable,
  activityIds: Set<string>
): ActivityDocumentTable => {
  // First pass: keep activity rows that match, and all group rows
  const candidateRows = table.rows.filter(row => {
    if (row.type === 'group') return true;
    return activityIds.has(row.activityId);
  });

  // Second pass: remove orphan group headers (groups with no following activity before next group)
  const cleanedRows = candidateRows.filter((row, index) => {
    if (row.type !== 'group') return true;
    for (let i = index + 1; i < candidateRows.length; i++) {
      if (candidateRows[i].type === 'group') return false;
      if (candidateRows[i].type === 'activity') return true;
    }
    return false;
  });

  return normalizeActivityRowNumbers({ headers: table.headers, rows: cleanedRows });
};

const formatPdfCurrency = (amount: number): string => {
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })
    .format(amount)
    .replace('Rp', '')
    .trim();
};

const formatDocumentBudgetCell = (amount: number): string => {
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  return `Rp ${formatPdfCurrency(safeAmount)}`;
};

export const buildKomponenDisplayMap = (
  options: KomponenOptionLike[] = []
): Record<string, string> => {
  const komponenDisplayMap: Record<string, string> = {};

  options.forEach((option) => {
    const value = (option.value || '').trim();
    const label = (option.label || option.value || '').trim();
    const description = (option.description || option.keterangan || '').trim();
    const displayText = description ? `${label}: ${description}` : label;

    if (value) {
      komponenDisplayMap[value.toUpperCase()] = displayText;
    }
    if (label) {
      komponenDisplayMap[label.toUpperCase()] = displayText;
    }
  });

  return komponenDisplayMap;
};

export const formatKomponenKegiatan = (
  rawValue?: string,
  komponenDisplayMap?: Record<string, string>
): string => {
  const value = (rawValue || '').trim();
  if (!value) return '-';
  if (value.includes(':')) return value;

  const normalized = value.toUpperCase();
  const mappedValue = komponenDisplayMap?.[normalized];
  if (mappedValue) return mappedValue;

  const descriptionByLabel: Record<string, string> = {
    PS: 'Persiapan',
    PL: 'Pelaksanaan',
    ME: 'Monitoring dan Evaluasi',
    LP: 'Pelaporan',
  };

  const description = descriptionByLabel[normalized];
  return description ? `${normalized}: ${description}` : value;
};

export const extractPkCodes = (rawValue?: string): string => {
  if (!rawValue) return '-';

  const codes: string[] = [];
  const seen = new Set<string>();

  rawValue
    .split(/\r?\n|,|;/)
    .map((value) => value.trim())
    .filter(Boolean)
    .forEach((item) => {
      const matches = item.match(/\b\d+(?:\.\d+)+\b/g) || [];
      matches.forEach((code) => {
        if (!seen.has(code)) {
          seen.add(code);
          codes.push(code);
        }
      });
    });

  return codes.length > 0 ? codes.join(', ') : '-';
};

export const formatLkbbFollowUpCell = (
  rtlItems?: ActivityFollowUpItem[] | null
): string => {
  const normalizedItems = (rtlItems || [])
    .map(item => ({
      text: (item?.text || '').trim(),
      targetMonth: (item?.targetMonth || '').trim().slice(0, 7),
    }))
    .filter(item => item.text || item.targetMonth);

  if (normalizedItems.length > 0) {
    return normalizedItems
      .map((item, index) => {
        const parts = [`${index + 1}. ${item.text || '-'}`];
        const monthYear = formatYearMonthIndonesian(item.targetMonth);
        if (monthYear) {
          parts.push(`Target: ${monthYear}`);
        }
        return parts.join('\n');
      })
      .join('\n');
  }

  return '-';
};

export const formatDateRangeCompact = (start?: string, end?: string): string => {
  const startValue = (start || '').trim();
  const endValue = (end || startValue).trim();
  if (!startValue && !endValue) return '-';

  const normalizedStart = startValue || endValue;
  const normalizedEnd = endValue || startValue;
  if (!normalizedStart || !normalizedEnd) return '-';

  const startDate = new Date(normalizedStart);
  const endDate = new Date(normalizedEnd);
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return '-';

  const sameDay =
    startDate.getFullYear() === endDate.getFullYear() &&
    startDate.getMonth() === endDate.getMonth() &&
    startDate.getDate() === endDate.getDate();

  if (sameDay) {
    return startDate.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }

  const sameMonth =
    startDate.getFullYear() === endDate.getFullYear() &&
    startDate.getMonth() === endDate.getMonth();

  if (sameMonth) {
    // "5 s.d 7 April 2026"
    return `${startDate.getDate()} s.d ${endDate.getDate()} ${endDate.toLocaleDateString('id-ID', {
      month: 'long',
      year: 'numeric',
    })}`;
  }

  const sameYear = startDate.getFullYear() === endDate.getFullYear();
  if (sameYear) {
    // "28 Maret s.d 2 April 2026"
    return `${startDate.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
    })} s.d ${endDate.toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })}`;
  }

  return `${startDate.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })} s.d ${endDate.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })}`;
};

const sortActivitiesForRkb = (activities: Activity[]): Activity[] => {
  return [...activities].sort((a, b) => {
    const dateA = getActivityPlannedStartDate(a);
    const dateB = getActivityPlannedStartDate(b);

    if (!dateA && !dateB) return 0;
    if (!dateA) return 1;
    if (!dateB) return -1;

    return new Date(dateA).getTime() - new Date(dateB).getTime();
  });
};

const sortActivitiesForLkbb = (activities: Activity[]): Activity[] => {
  return [...activities].sort((a, b) => {
    const dateA = getActivityRealizedStartDate(a) || getActivityPlannedStartDate(a);
    const dateB = getActivityRealizedStartDate(b) || getActivityPlannedStartDate(b);

    if (!dateA && !dateB) return 0;
    if (!dateA) return 1;
    if (!dateB) return -1;

    return new Date(dateA).getTime() - new Date(dateB).getTime();
  });
};

const groupActivitiesByLayanan = (activities: Activity[]) => {
  const groupedActivities = new Map<string, Activity[]>();

  activities.forEach((activity) => {
    const layananLabel = (activity.layanan || '').trim() || 'Layanan belum diisi';
    if (!groupedActivities.has(layananLabel)) {
      groupedActivities.set(layananLabel, []);
    }
    groupedActivities.get(layananLabel)?.push(activity);
  });

  return groupedActivities;
};

export const buildRkbDocumentTable = (
  activities: Activity[],
  komponenDisplayMap?: Record<string, string>
): ActivityDocumentTable => {
  const rows: ActivityDocumentRow[] = [];
  let rowNumber = 1;

  groupActivitiesByLayanan(sortActivitiesForRkb(activities)).forEach((groupItems, layananLabel) => {
    rows.push({
      type: 'group',
      label: layananLabel,
      colSpan: 9,
    });

    groupItems.forEach((activity) => {
      const tanggalPelaksanaan = formatDateRangeCompact(
        getActivityPlannedStartDate(activity),
        getActivityPlannedEndDate(activity)
      );

      rows.push({
        type: 'activity',
        activityId: activity.id,
        cells: [
          `${rowNumber++}.`,
          activity.nama || '-',
          formatKomponenKegiatan(activity.komponen_kegiatan, komponenDisplayMap),
          activity.kl_unit_terkait || '-',
          activity.tujuan_kegiatan || '-',
          (activity.rb || '').trim() || '-',
          extractPkCodes(activity.kesesuaian_pk),
          tanggalPelaksanaan,
          formatDocumentBudgetCell(activity.alokasi_anggaran || 0),
        ],
      });
    });
  });

  return {
    headers: [
      'No.',
      'Judul Kegiatan',
      'Komponen Kegiatan',
      'K/L/Unit Terkait',
      'Tujuan',
      'RB',
      'PK',
      'Tanggal Pelaksanaan',
      'Rencana Anggaran (Rp)',
    ],
    rows,
  };
};

export const buildLkbbDocumentTable = (
  activities: Activity[],
  komponenDisplayMap?: Record<string, string>,
  mandatoryActivityIds?: string[]
): ActivityDocumentTable => {
  const rows: ActivityDocumentRow[] = [];
  let rowNumber = 1;

  groupActivitiesByLayanan(sortActivitiesForLkbb(activities)).forEach((groupItems, layananLabel) => {
    rows.push({
      type: 'group',
      label: layananLabel,
      colSpan: 11,
    });

    groupItems.forEach((activity) => {
      const isMandatory = mandatoryActivityIds ? mandatoryActivityIds.includes(activity.id) : true;
      const tanggalRencana = isMandatory ? formatDateRangeCompact(
        getActivityPlannedStartDate(activity),
        getActivityPlannedEndDate(activity)
      ) : '-';
      const tanggalRealisasi = formatDateRangeCompact(
        getActivityRealizedStartDate(activity),
        getActivityRealizedEndDate(activity)
      );

      rows.push({
        type: 'activity',
        activityId: activity.id,
        cells: [
          `${rowNumber++}.`,
          activity.nama || '-',
          formatKomponenKegiatan(activity.komponen_kegiatan, komponenDisplayMap),
          (activity.rb || '').trim() || '-',
          extractPkCodes(activity.kesesuaian_pk),
          activity.kl_unit_terkait || '-',
          `Rencana:\n${tanggalRencana}\n\nAktual:\n${tanggalRealisasi}`,
          activity.terlaksana === 'tidak'
            ? '-'
            : formatDocumentBudgetCell(activity.realisasi_anggaran || 0),
          activity.capaian || '-',
          activity.pending_issue || '-',
          formatLkbbFollowUpCell(activity.rtl_items),
        ],
      });
    });
  });

  return {
    headers: [
      'No.',
      'Judul Kegiatan',
      'Komponen Kegiatan',
      'RB',
      'PK',
      'K/L/Unit Terkait',
      'Tanggal Pelaksanaan',
      'Realisasi Anggaran',
      'Capaian',
      'Pending Issue',
      'Rencana Tindak Lanjut',
    ],
    rows,
  };
};

export const buildActivityDocumentTable = (
  documentType: ActivityDocumentType,
  activities: Activity[],
  komponenDisplayMap?: Record<string, string>,
  mandatoryActivityIds?: string[]
): ActivityDocumentTable => {
  return documentType === 'rkb'
    ? buildRkbDocumentTable(activities, komponenDisplayMap)
    : buildLkbbDocumentTable(activities, komponenDisplayMap, mandatoryActivityIds);
};
