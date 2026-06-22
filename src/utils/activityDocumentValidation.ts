import type { Activity, ActivityFollowUpItem } from '@/types';
import {
  getActivityPlannedEndDate,
  getActivityPlannedStartDate,
  getActivityRealizedEndDate,
  getActivityRealizedStartDate,
} from '@/utils/activitySchedule';

export type RkbValidationDetail = {
  nama: string;
  tanggalMulai: string;
  tanggalAkhir: string;
  layanan: string;
  komponenKegiatan: string;
  klUnitTerkait: string;
  tujuan: string;
  rb: string;
  pk: string[];
  alokasiAnggaran: number | null;
};

export type LkbbValidationDetail = {
  terlaksana: 'ya' | 'tidak' | '';
  nama: string;
  tanggalMulai: string;
  tanggalAkhir: string;
  layanan: string;
  komponenKegiatan: string;
  klUnitTerkait: string;
  rb: string;
  pk: string[];
  realisasiAnggaran: number | null;
  capaian: string;
  pendingIssue: string;
  noPendingIssue?: boolean;
  rtlItems: ActivityFollowUpItem[];
  noRtl?: boolean;
};

const isEmptyText = (value?: string) => {
  const trimmed = (value || '').trim();
  return !trimmed || trimmed === '-';
};

export const parsePkCodes = (rawValue?: string) => {
  if (!rawValue) return [];

  const codes: string[] = [];
  const seen = new Set<string>();
  rawValue
    .split(/\r?\n|,|;/)
    .map(value => value.trim())
    .filter(Boolean)
    .forEach(item => {
      const matches = item.match(/\b\d+(?:\.\d+)+\b/g) || [];
      matches.forEach(code => {
        if (!seen.has(code)) {
          seen.add(code);
          codes.push(code);
        }
      });
    });

  return codes;
};

export const parseFollowUpItems = (activity: Activity): ActivityFollowUpItem[] => {
  const rawItems = activity.rtl_items;
  if (Array.isArray(rawItems) && rawItems.length > 0) {
    return rawItems
      .map(item => ({
        text: (item?.text || '').trim(),
        targetMonth: (item?.targetMonth || '').trim().slice(0, 7),
      }))
      .filter(item => item.text || item.targetMonth);
  }

  const fallbackText = (activity.rencana_tindak_lanjut || '').trim();
  const fallbackMonth = (activity.tanggal_tindak_lanjut || '').trim().slice(0, 7);
  if (fallbackText || fallbackMonth) {
    return [{ text: fallbackText, targetMonth: fallbackMonth }];
  }

  return [{ text: '', targetMonth: '' }];
};

const toYearMonthKey = (year: number, monthIndex: number) =>
  `${year}-${String(monthIndex + 1).padStart(2, '0')}`;

const isYearMonthAfterOrEqual = (value?: string, minInclusive?: string) => {
  const normalizedValue = (value || '').trim();
  const normalizedMin = (minInclusive || '').trim();
  if (!normalizedValue || !normalizedMin) return true;
  return normalizedValue >= normalizedMin;
};

const resolveEffectiveFilterYear = (
  filterYear: number | 'all' | undefined,
  fallbackYearSource?: string
) => {
  const parsedFallbackYear = fallbackYearSource ? new Date(fallbackYearSource).getFullYear() : NaN;
  if (typeof filterYear === 'number') return filterYear;
  if (Number.isFinite(parsedFallbackYear)) return parsedFallbackYear;
  return new Date().getFullYear();
};

export const getRkbDetailErrors = (detail?: RkbValidationDetail | null): string[] => {
  if (!detail) {
    return [
      'nama',
      'tanggalMulai',
      'tanggalAkhir',
      'layanan',
      'komponenKegiatan',
      'klUnitTerkait',
      'tujuan',
      'rb',
      'pk',
      'alokasiAnggaran',
    ];
  }

  const activityErrors: string[] = [];
  if (isEmptyText(detail.nama)) activityErrors.push('nama');
  if (isEmptyText(detail.tanggalMulai)) activityErrors.push('tanggalMulai');
  if (isEmptyText(detail.tanggalAkhir)) activityErrors.push('tanggalAkhir');
  if (isEmptyText(detail.layanan)) activityErrors.push('layanan');
  if (isEmptyText(detail.komponenKegiatan)) activityErrors.push('komponenKegiatan');
  if (isEmptyText(detail.klUnitTerkait)) activityErrors.push('klUnitTerkait');
  if (isEmptyText(detail.tujuan)) activityErrors.push('tujuan');
  if (isEmptyText(detail.rb)) activityErrors.push('rb');
  if (!detail.pk || detail.pk.length === 0) activityErrors.push('pk');
  if (
    detail.alokasiAnggaran == null ||
    Number.isNaN(detail.alokasiAnggaran) ||
    detail.alokasiAnggaran < 0
  ) {
    activityErrors.push('alokasiAnggaran');
  }

  return activityErrors;
};

export const getLkbbDetailErrors = ({
  detail,
  filterMonth,
  filterYear,
  isMandatory,
  fallbackYearSource,
}: {
  detail?: LkbbValidationDetail | null;
  filterMonth: number;
  filterYear?: number | 'all';
  isMandatory: boolean;
  fallbackYearSource?: string;
}): string[] => {
  const effectiveFilterYear = resolveEffectiveFilterYear(filterYear, fallbackYearSource);
  const currentLkbbPeriodKey = toYearMonthKey(effectiveFilterYear, filterMonth);

  if (!detail) {
    return [
      'nama',
      'layanan',
      'komponenKegiatan',
      'klUnitTerkait',
      'rb',
      'pk',
      'realisasiAnggaran',
      'pendingIssue',
      ...(isMandatory ? ['terlaksana'] : []),
    ];
  }

  const activityErrors: string[] = [];
  if (isEmptyText(detail.nama)) activityErrors.push('nama');
  const needsDates = detail.terlaksana !== 'tidak';
  if (needsDates && isEmptyText(detail.tanggalMulai)) activityErrors.push('tanggalMulai');
  if (needsDates && isEmptyText(detail.tanggalAkhir)) activityErrors.push('tanggalAkhir');
  if (isEmptyText(detail.layanan)) activityErrors.push('layanan');
  if (isEmptyText(detail.komponenKegiatan)) activityErrors.push('komponenKegiatan');
  if (isEmptyText(detail.klUnitTerkait)) activityErrors.push('klUnitTerkait');
  if (isEmptyText(detail.rb)) activityErrors.push('rb');
  if (!detail.pk || detail.pk.length === 0) activityErrors.push('pk');
  if (isMandatory && !detail.terlaksana) activityErrors.push('terlaksana');
  if (detail.terlaksana !== 'tidak' && (isEmptyText(detail.capaian) || detail.capaian.trim().length < 200)) {
    activityErrors.push('capaian');
  }
  const needsRealisasi = detail.terlaksana !== 'tidak';
  if (
    needsRealisasi &&
    (detail.realisasiAnggaran == null ||
      Number.isNaN(detail.realisasiAnggaran) ||
      detail.realisasiAnggaran < 0)
  ) {
    activityErrors.push('realisasiAnggaran');
  }
  if (!detail.noPendingIssue && (isEmptyText(detail.pendingIssue) || detail.pendingIssue.trim().length < 200)) {
    activityErrors.push('pendingIssue');
  }

  const normalizedFollowUpItems = Array.isArray(detail.rtlItems) ? detail.rtlItems : [];
  const hasAnyFollowUpValue = normalizedFollowUpItems.some(
    item => !isEmptyText(item.text) || !isEmptyText(item.targetMonth)
  );
  const hasInvalidFollowUpItems = normalizedFollowUpItems.some(
    item =>
      (!isEmptyText(item.text) && isEmptyText(item.targetMonth)) ||
      (isEmptyText(item.text) && !isEmptyText(item.targetMonth)) ||
      (!isEmptyText(item.targetMonth) &&
        !isYearMonthAfterOrEqual(item.targetMonth, currentLkbbPeriodKey))
  );
  if (!detail.noRtl && (!hasAnyFollowUpValue || hasInvalidFollowUpItems)) {
    activityErrors.push('rtlItems');
  }

  return activityErrors;
};

export const buildRkbValidationDetailFromActivity = (activity: Activity): RkbValidationDetail => ({
  nama: (activity.nama || '').trim(),
  tanggalMulai: getActivityPlannedStartDate(activity) || '',
  tanggalAkhir: getActivityPlannedEndDate(activity) || '',
  layanan: (activity.layanan || '').trim(),
  komponenKegiatan: (activity.komponen_kegiatan || '').trim(),
  klUnitTerkait: (activity.kl_unit_terkait || '').trim(),
  tujuan: (activity.tujuan_kegiatan || '').trim(),
  rb: (activity.rb || '').trim(),
  pk: parsePkCodes(activity.kesesuaian_pk),
  alokasiAnggaran:
    activity.alokasi_anggaran != null ? Number(activity.alokasi_anggaran) : null,
});

export const buildLkbbValidationDetailFromActivity = (
  activity: Activity
): LkbbValidationDetail => {
  const isNoPendingIssue = (activity.pending_issue || '').trim() === 'Tidak ada pending issue';
  const isNoRtl = (activity.rencana_tindak_lanjut || '').trim() === 'Tidak ada rencana tindak lanjut';

  return {
    terlaksana: (activity.terlaksana as 'ya' | 'tidak' | '') || '',
    nama: (activity.nama || '').trim(),
    tanggalMulai: getActivityRealizedStartDate(activity) || '',
    tanggalAkhir: getActivityRealizedEndDate(activity) || '',
    layanan: (activity.layanan || '').trim(),
    komponenKegiatan: (activity.komponen_kegiatan || '').trim(),
    klUnitTerkait: (activity.kl_unit_terkait || '').trim(),
    rb: (activity.rb || '').trim(),
    pk: parsePkCodes(activity.kesesuaian_pk),
    realisasiAnggaran:
      activity.realisasi_anggaran != null ? Number(activity.realisasi_anggaran) : null,
    capaian: (activity.capaian || '').trim(),
    pendingIssue: isNoPendingIssue ? '' : (activity.pending_issue || '').trim(),
    noPendingIssue: isNoPendingIssue,
    rtlItems: isNoRtl ? [{ text: '', targetMonth: '' }] : parseFollowUpItems(activity),
    noRtl: isNoRtl,
  };
};
