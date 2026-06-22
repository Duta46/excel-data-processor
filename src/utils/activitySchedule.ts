import type { Activity } from '@/types';

export interface PlannedSchedulePayload {
  tanggal_mulai?: string;
  tanggal_akhir?: string;
}

export interface RealizedSchedulePayload {
  tanggal_mulai?: string;
  tanggal_akhir?: string;
}

const normalizeString = (value?: string | null): string => (value || '').trim();

export const parseStoredPlannedSchedule = (
  value?: string | null
): PlannedSchedulePayload | null => {
  const rawValue = normalizeString(value);
  if (!rawValue) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(rawValue)) {
    return {
      tanggal_mulai: rawValue,
      tanggal_akhir: rawValue,
    };
  }

  try {
    const parsed = JSON.parse(rawValue);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }

    return {
      tanggal_mulai: normalizeString((parsed as PlannedSchedulePayload).tanggal_mulai),
      tanggal_akhir: normalizeString((parsed as PlannedSchedulePayload).tanggal_akhir),
    };
  } catch {
    return null;
  }
};

export const getActivityPlannedSchedule = (
  activity?: Pick<
    Activity,
    'tanggal_rencana' | 'tanggal_mulai' | 'tanggal_akhir' | 'waktu_mulai' | 'waktu_akhir'
  >
): PlannedSchedulePayload => {
  const storedSchedule = parseStoredPlannedSchedule(activity?.tanggal_rencana);
  const tanggalMulai =
    normalizeString(activity?.tanggal_mulai) || normalizeString(storedSchedule?.tanggal_mulai);
  const tanggalAkhir =
    normalizeString(activity?.tanggal_akhir) ||
    normalizeString(storedSchedule?.tanggal_akhir) ||
    tanggalMulai;

  return {
    tanggal_mulai: tanggalMulai,
    tanggal_akhir: tanggalAkhir,
  };
};

export const getActivityPlannedStartDate = (
  activity?: Pick<Activity, 'tanggal_rencana' | 'tanggal_mulai' | 'tanggal_akhir' | 'waktu_mulai' | 'waktu_akhir'>
): string => getActivityPlannedSchedule(activity).tanggal_mulai || '';

export const getActivityPlannedEndDate = (
  activity?: Pick<Activity, 'tanggal_rencana' | 'tanggal_mulai' | 'tanggal_akhir' | 'waktu_mulai' | 'waktu_akhir'>
): string => getActivityPlannedSchedule(activity).tanggal_akhir || '';

export const serializePlannedSchedule = (
  schedule: PlannedSchedulePayload
): string => {
  return JSON.stringify({
    tanggal_mulai: normalizeString(schedule.tanggal_mulai),
    tanggal_akhir: normalizeString(schedule.tanggal_akhir),
  });
};

export const parseStoredRealizedSchedule = (
  value?: string | null
): RealizedSchedulePayload | null => {
  const rawValue = normalizeString(value);
  if (!rawValue) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(rawValue)) {
    return {
      tanggal_mulai: rawValue,
      tanggal_akhir: rawValue,
    };
  }

  try {
    const parsed = JSON.parse(rawValue);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return null;
    }

    return {
      tanggal_mulai: normalizeString((parsed as RealizedSchedulePayload).tanggal_mulai),
      tanggal_akhir: normalizeString((parsed as RealizedSchedulePayload).tanggal_akhir),
    };
  } catch {
    return null;
  }
};

export const getActivityRealizedSchedule = (
  activity?: Pick<Activity, 'tanggal_realisasi'>
): RealizedSchedulePayload => {
  const storedSchedule = parseStoredRealizedSchedule(activity?.tanggal_realisasi);
  const tanggalMulai = normalizeString(storedSchedule?.tanggal_mulai);
  const tanggalAkhir = normalizeString(storedSchedule?.tanggal_akhir) || tanggalMulai;

  return {
    tanggal_mulai: tanggalMulai,
    tanggal_akhir: tanggalAkhir,
  };
};

export const getActivityRealizedStartDate = (
  activity?: Pick<Activity, 'tanggal_realisasi'>
): string => getActivityRealizedSchedule(activity).tanggal_mulai || '';

export const getActivityRealizedEndDate = (
  activity?: Pick<Activity, 'tanggal_realisasi'>
): string => getActivityRealizedSchedule(activity).tanggal_akhir || '';

export const serializeRealizedSchedule = (
  schedule: RealizedSchedulePayload
): string => {
  return JSON.stringify({
    tanggal_mulai: normalizeString(schedule.tanggal_mulai),
    tanggal_akhir: normalizeString(schedule.tanggal_akhir),
  });
};
