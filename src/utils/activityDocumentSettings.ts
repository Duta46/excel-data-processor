import { getSetting, saveSetting } from '@/services/apiService';

export type ActivityDocumentRtlStatusByScope = Record<string, Record<string, boolean>>;
export type ActivityDocumentRtlNotesByScope = Record<string, Record<string, string>>;

export const ACTIVITY_DOCUMENT_RTL_STATUS_SETTING_KEY = 'activityDocumentRtlStatusByScope';
export const ACTIVITY_DOCUMENT_RTL_NOTES_SETTING_KEY = 'activityDocumentRtlNotesByScope';
export const ACTIVITY_DOCUMENT_SETTING_SCOPE = 'unit' as const;

interface ActivityDocumentSettingOptions {
  unitId?: number | null;
}

const parseSettingObject = <T extends Record<string, unknown>>(rawValue?: string | null): T => {
  if (!rawValue) return {} as T;

  const parsedValue = JSON.parse(rawValue);
  if (parsedValue && typeof parsedValue === 'object' && !Array.isArray(parsedValue)) {
    return parsedValue as T;
  }

  return {} as T;
};

export const loadActivityDocumentRtlStatusByScope = async (
  userId?: string,
  options: ActivityDocumentSettingOptions = {}
): Promise<ActivityDocumentRtlStatusByScope> => {
  if (!userId) return {};

  const rawValue = await getSetting(ACTIVITY_DOCUMENT_RTL_STATUS_SETTING_KEY, userId, {
    scope: ACTIVITY_DOCUMENT_SETTING_SCOPE,
    unitId: options.unitId,
  });
  return parseSettingObject<ActivityDocumentRtlStatusByScope>(rawValue);
};

export const saveActivityDocumentRtlStatusByScope = async (
  userId: string,
  statusByScope: ActivityDocumentRtlStatusByScope,
  options: ActivityDocumentSettingOptions = {}
): Promise<void> => {
  await saveSetting(
    ACTIVITY_DOCUMENT_RTL_STATUS_SETTING_KEY,
    JSON.stringify(statusByScope),
    userId,
    { scope: ACTIVITY_DOCUMENT_SETTING_SCOPE, unitId: options.unitId }
  );
};

export const loadActivityDocumentRtlNotesByScope = async (
  userId?: string,
  options: ActivityDocumentSettingOptions = {}
): Promise<ActivityDocumentRtlNotesByScope> => {
  if (!userId) return {};

  const rawValue = await getSetting(ACTIVITY_DOCUMENT_RTL_NOTES_SETTING_KEY, userId, {
    scope: ACTIVITY_DOCUMENT_SETTING_SCOPE,
    unitId: options.unitId,
  });
  return parseSettingObject<ActivityDocumentRtlNotesByScope>(rawValue);
};

export const saveActivityDocumentRtlNotesByScope = async (
  userId: string,
  notesByScope: ActivityDocumentRtlNotesByScope,
  options: ActivityDocumentSettingOptions = {}
): Promise<void> => {
  await saveSetting(
    ACTIVITY_DOCUMENT_RTL_NOTES_SETTING_KEY,
    JSON.stringify(notesByScope),
    userId,
    { scope: ACTIVITY_DOCUMENT_SETTING_SCOPE, unitId: options.unitId }
  );
};
