// API Service - Handles all backend API calls
import {
  ProcessingResult,
  Activity,
  ExcelData,
  BudgetAllocation,
  ActivityFollowUpItem,
} from '@/types';
import {
  normalizeCodeAndDescription,
  deriveAccountNameMap,
  cloneExcelData,
} from '@/utils/dataNormalization';
import { getAuthApiUrl } from '@/config/authApi';
import { formatDateTimeIndonesian, JAKARTA_TIMEZONE, toLocalDateString } from '@/utils/formatUtils';

const API_BASE_URL = '/api';

export type SettingScope = 'user' | 'unit';

interface SettingOptions {
  scope?: SettingScope;
  unitId?: number | null;
}

// Helper to get userId from auth context/cookies
// You'll need to pass userId to these functions or get it from auth context
function getAuthHeaders() {
  // Token should be in cookies, will be sent automatically
  return {
    'Content-Type': 'application/json',
  };
}

// Helper function to build ProcessingResult from API data
function buildProcessingResult(data: any): ProcessingResult {
  const clonedData: ExcelData = cloneExcelData(data.processed_data);
  const normalizedData = normalizeCodeAndDescription(clonedData);
  const totals = Array.isArray(data.totals) ? data.totals : [];

  // Convert account_name_map object to Map
  const accountNameEntries = data.account_name_map ? Object.entries(data.account_name_map) : [];
  const baseMap = new Map<string, string>(accountNameEntries as [string, string][]);
  const derivedMap = deriveAccountNameMap(normalizedData);

  derivedMap.forEach((value, key) => {
    if (!baseMap.has(key)) {
      baseMap.set(key, value);
    }
  });

  return {
    finalData: normalizedData,
    totals,

    accountNameMap: baseMap,
  };
}

function parseFollowUpItems(rawValue: unknown): ActivityFollowUpItem[] {
  if (!rawValue) return [];

  const parsedValue =
    typeof rawValue === 'string'
      ? (() => {
          try {
            return JSON.parse(rawValue);
          } catch {
            return null;
          }
        })()
      : rawValue;

  if (!Array.isArray(parsedValue)) return [];

  return parsedValue
    .map(item => ({
      text: typeof item?.text === 'string' ? item.text : '',
      targetMonth: typeof item?.targetMonth === 'string' ? item.targetMonth.slice(0, 7) : '',
    }))
    .filter(item => item.text || item.targetMonth);
}

// --- Processed Results Cache ---
interface ProcessedResultsCache {
  data: any[];
  timestamp: number;
  userId: string;
}

let processedResultsCache: ProcessedResultsCache | null = null;
let pendingFetch: Promise<any[]> | null = null; // Track pending request for deduplication
const CACHE_TTL_MS = 30000; // 30 seconds cache

// Invalidate cache (call after save/delete)
export function invalidateProcessedResultsCache() {
  processedResultsCache = null;
  pendingFetch = null;
}

// --- Available Years ---
export async function getAvailableYears(): Promise<number[]> {
  try {
    const response = await fetch(`${API_BASE_URL}/available-years`, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      console.error('Error fetching available years:', await response.text());
      return generateDefaultYears();
    }

    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('text/html')) {
      console.error(
        'Error fetching available years: Received HTML instead of JSON. ' +
        'This likely means Nginx is misconfigured and redirecting API calls to index.html.'
      );
      return generateDefaultYears();
    }

    const years = await response.json();
    if (!Array.isArray(years) || years.length === 0) {
      return generateDefaultYears();
    }

    return years;
  } catch (error) {
    console.error('Error getting available years:', error);
    return generateDefaultYears();
  }
}

function generateDefaultYears(): number[] {
  const currentYear = new Date().getFullYear();
  return [currentYear, currentYear + 1]; // Fallback minimal
}

// --- Processed Results ---

export async function getAllProcessedResults(userId: string) {
  if (!userId) {
    return [];
  }

  // Check cache first
  if (
    processedResultsCache &&
    processedResultsCache.userId === userId &&
    Date.now() - processedResultsCache.timestamp < CACHE_TTL_MS
  ) {
    return processedResultsCache.data;
  }

  // If there's already a pending fetch, wait for it instead of making a new request
  if (pendingFetch) {
    return pendingFetch;
  }

  // Create the fetch promise and store it
  pendingFetch = (async () => {
    try {
      const response = await fetch(`${API_BASE_URL}/processed-results?userId=${userId}`, {
        headers: getAuthHeaders(),
        credentials: 'include',
      });

      if (!response.ok) {
        console.error('Error fetching processed results:', await response.text());
        return [];
      }

      const data = await response.json();

      const results = data.map((item: any) => {
        const now = new Date(item.created_at);
        const dateOptions: Intl.DateTimeFormatOptions = {
          weekday: 'long',
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          timeZone: JAKARTA_TIMEZONE,
        };
        const timeOptions: Intl.DateTimeFormatOptions = {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
          timeZone: JAKARTA_TIMEZONE,
        };
        const dateStr = now.toLocaleDateString('id-ID', dateOptions);
        const timeStr = now.toLocaleTimeString('id-ID', timeOptions);
        const formattedDate = `${dateStr} pukul ${timeStr}`;

        const processingResult = buildProcessingResult(item);

        return {
          id: item.id,
          fileName: item.file_name || 'File tanpa nama',
          createdAt: item.created_at,
          formattedDate,
          reportType: item.report_type || null,
          reportDate: item.report_date || null,
          isAdminUpload: item.is_admin_upload,
          result: processingResult,
        };
      });

      // Store in cache
      processedResultsCache = {
        data: results,
        timestamp: Date.now(),
        userId,
      };

      return results;
    } catch (error) {
      console.error('Error fetching processed results:', error);
      return [];
    } finally {
      pendingFetch = null; // Clear pending state
    }
  })();

  return pendingFetch;
}

export async function getLatestProcessedResult(userId: string): Promise<{
  id: string;
  result: ProcessingResult;
  lastUpdated: string;
  reportType: string | null;
  reportDate: string | null;
  createdAt: string;
  isAdminUpload: boolean;
} | null> {
  if (!userId) {
    return null;
  }

  try {
    const response = await fetch(`${API_BASE_URL}/processed-results/latest?userId=${userId}`, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      console.error('Error fetching latest result:', await response.text());
      return null;
    }

    const data = await response.json();
    const processingResult = buildProcessingResult(data);

    return {
      id: data.id,
      result: processingResult,
      lastUpdated: new Date(data.created_at).toLocaleString('id-ID'),
      reportType: data.report_type || null,
      reportDate: data.report_date || null,
      createdAt: data.created_at,
      isAdminUpload: Boolean(data.is_admin_upload),
    };
  } catch (error) {
    console.error('Error fetching latest result:', error);
    return null;
  }
}

export async function getLatestProcessedResultByReportDate(
  userId: string,
  year?: number
): Promise<{
  id: string;
  result: ProcessingResult;
  lastUpdated: string;
  reportType: string | null;
  reportDate: string | null;
  createdAt: string;
  isAdminUpload: boolean;
} | null> {
  if (!userId) {
    return null;
  }

  try {
    let url = `${API_BASE_URL}/processed-results/latest-by-date?userId=${userId}`;
    if (year) {
      url += `&year=${year}`;
    }
    const response = await fetch(url, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (response.status === 404) {
      // If year is requested, do not fall back to another year's latest data.
      if (year) {
        return null;
      }
      // Legacy fallback for callers without year context.
      return getLatestProcessedResult(userId);
    }

    if (!response.ok) {
      console.error('Error fetching latest by date:', await response.text());
      return null;
    }

    const data = await response.json();
    const processingResult = buildProcessingResult(data);

    return {
      id: data.id,
      result: processingResult,
      lastUpdated: new Date(data.created_at).toLocaleString('id-ID'),
      reportType: data.report_type || null,
      reportDate: data.report_date || null,
      createdAt: data.created_at,
      isAdminUpload: Boolean(data.is_admin_upload),
    };
  } catch (error) {
    console.error('Error fetching latest by date:', error);
    return null;
  }
}

export async function getProcessedResultById(
  id: string,
  userId: string,
  year?: number
): Promise<{
  id: string;
  result: ProcessingResult;
  lastUpdated: string;
  reportType: string | null;
  reportDate: string | null;
  createdAt: string;
  isAdminUpload: boolean;
} | null> {
  if (!userId) {
    return null;
  }

  try {
    let url = `${API_BASE_URL}/processed-results/${id}?userId=${userId}`;
    if (year) {
      url += `&year=${year}`;
    }

    const response = await fetch(url, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      console.error('Error fetching result:', await response.text());
      return null;
    }

    const data = await response.json();
    const processingResult = buildProcessingResult(data);

    return {
      id: data.id,
      result: processingResult,
      lastUpdated: new Date(data.created_at).toLocaleString('id-ID'),
      reportType: data.report_type || null,
      reportDate: data.report_date || null,
      createdAt: data.created_at,
      isAdminUpload: Boolean(data.is_admin_upload),
    };
  } catch (error) {
    console.error('Error fetching result:', error);
    return null;
  }
}

export interface UnitSummary {
  unitId: number;
  unitName: string;
  parentId: number | null;
  parentName: string | null;
  resultId: string | null;
  reportDate: string | null;
  paguRevisi: number;
  realisasi: number;
  sisaAnggaran: number;
  persentase: number;
  hasData: boolean;
  // Aggregated totals (sum of self + all children)
  aggPaguRevisi?: number;
  aggRealisasi?: number;
  aggSisaAnggaran?: number;
  aggPersentase?: number;
  // Children units
  children?: UnitSummary[];
}

export async function getUnitSummaries(
  userId: string,
  reportDate?: string,
  reportType?: string
): Promise<UnitSummary[]> {
  if (!userId) {
    return [];
  }

  try {
    let url = `${API_BASE_URL}/processed-results/unit-summaries?userId=${userId}`;
    if (reportDate) {
      url += `&reportDate=${encodeURIComponent(reportDate)}`;
    }
    if (reportType) {
      url += `&reportType=${encodeURIComponent(reportType)}`;
    }

    const response = await fetch(url, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      console.error('Error fetching unit summaries:', await response.text());
      return [];
    }

    return await response.json();
  } catch (error) {
    console.error('Error fetching unit summaries:', error);
    return [];
  }
}

export interface MonthConflictInfo {
  hasConflict: boolean;
  existingDate: string;
  reports: Array<{
    id: string;
    fileName: string;
    reportType: string;
    reportDate: string;
    uploadedAt: string;
  }>;
  message: string;
}

export interface DuplicateCheckResult {
  exists: boolean;
  fileName?: string;
  uploadedAt?: string;
  monthConflict?: MonthConflictInfo;
}

export async function checkDuplicateReport(
  userId: string,
  reportType: string,
  reportDate: string
): Promise<DuplicateCheckResult> {
  if (!userId) {
    return { exists: false };
  }

  try {
    const queryString = `userId=${encodeURIComponent(userId)}&reportType=${encodeURIComponent(reportType)}&reportDate=${encodeURIComponent(reportDate)}`;

    const response = await fetch(
      `${API_BASE_URL}/processed-results/check-duplicate?${queryString}`,
      {
        headers: getAuthHeaders(),
        credentials: 'include',
      }
    );

    if (!response.ok) {
      console.error('Error checking duplicate:', await response.text());
      return { exists: false };
    }

    return await response.json();
  } catch (error) {
    console.error('Error checking duplicate:', error);
    return { exists: false };
  }
}

export async function saveProcessedResult(
  result: ProcessingResult,
  fileName: string,
  options: { reportType: string; reportDate: string },
  userId: string
): Promise<string> {
  if (!userId) {
    throw new Error('Sesi pengguna tidak valid. Silakan login ulang.');
  }

  try {
    // Convert Map to plain object for storage
    const accountNameMapObj = result.accountNameMap
      ? Object.fromEntries(result.accountNameMap)
      : {};

    const response = await fetch(`${API_BASE_URL}/processed-results`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        userId,
        file_name: fileName,
        processed_data: result.finalData,
        totals: result.totals,
        account_name_map: accountNameMapObj,
        report_type: options.reportType,
        report_date: options.reportDate,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to save result');
    }

    const data = await response.json();
    invalidateProcessedResultsCache(); // Invalidate cache after save
    return data.id;
  } catch (error) {
    console.error('Error saving processed result:', error);
    throw error;
  }
}

export async function deleteProcessedResult(id: string, userId: string): Promise<void> {
  if (!userId) {
    throw new Error('Sesi pengguna tidak valid. Silakan login ulang.');
  }

  try {
    const response = await fetch(`${API_BASE_URL}/processed-results/${id}?userId=${userId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to delete result');
    }
    invalidateProcessedResultsCache(); // Invalidate cache after delete
  } catch (error) {
    console.error('Error deleting processed result:', error);
    throw error;
  }
}

// --- Activities and Allocations ---

export async function getActivities(
  userId: string,
  unitId?: number | null,
  year?: number
): Promise<Activity[]> {
  if (!userId) {
    return [];
  }

  try {
    let url = `${API_BASE_URL}/activities?userId=${userId}`;
    if (unitId) {
      url += `&unitId=${unitId}`;
    }
    if (year) {
      url += `&year=${year}`;
    }

    const response = await fetch(url, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      console.error('Error fetching activities:', await response.text());
      return [];
    }

    const data = await response.json();

    return data.map((activity: any) => ({
      id: activity.id,
      nama: activity.nama,
      status: activity.status || 'draft',
      lokasi: activity.lokasi || null,
      penyelenggara: activity.penyelenggara || null,
      keterangan: activity.keterangan || null,
      tanggal_rencana: activity.tanggal_rencana || null,
      tanggal_mulai: activity.tanggal_mulai || null,
      tanggal_akhir: activity.tanggal_akhir || null,
      waktu_mulai: activity.waktu_mulai || null,
      waktu_akhir: activity.waktu_akhir || null,
      tanggal_realisasi: activity.tanggal_realisasi || null,
      tujuan_kegiatan: activity.tujuan_kegiatan || null,
      kl_unit_terkait: activity.kl_unit_terkait || null,
      penanggung_jawab: activity.penanggung_jawab || null,
      capaian: activity.capaian || null,
      pending_issue: activity.pending_issue || null,
      rencana_tindak_lanjut: activity.rencana_tindak_lanjut || null,
      tanggal_tindak_lanjut: activity.tanggal_tindak_lanjut ? activity.tanggal_tindak_lanjut.slice(0, 7) : null,
      rtl_items: parseFollowUpItems(activity.rtl_items),
      layanan: activity.layanan || null,
      komponen_kegiatan: activity.komponen_kegiatan || null,
      rb: activity.rb || null,
      kesesuaian_pk: activity.kesesuaian_pk || null,
      alokasi_anggaran:
        activity.alokasi_anggaran == null ? null : Number(activity.alokasi_anggaran),
      realisasi_anggaran:
        activity.realisasi_anggaran == null ? null : Number(activity.realisasi_anggaran),
      attachments: activity.attachments || [],
      allocations: activity.allocations || [],
      // Admin-only fields
      userName: activity.userName || null,
      userEmail: activity.userEmail || null,
      unitName: activity.unitName || null,
      unitId: activity.unitId || null,
      terlaksana: activity.terlaksana || null,
      included_in_rkb: Boolean(activity.included_in_rkb),
      included_in_lkbb: Boolean(activity.included_in_lkbb),
    }));
  } catch (error) {
    console.error('Error fetching activities:', error);
    return [];
  }
}

export async function getRkbLkkbActivities(
  userId: string,
  unitId?: number | null,
  year?: number
): Promise<Activity[]> {
  if (!userId) {
    return [];
  }

  try {
    let url = `${API_BASE_URL}/rkb-lkkb?userId=${userId}`;
    if (unitId) {
      url += `&unitId=${unitId}`;
    }
    if (year) {
      url += `&year=${year}`;
    }

    const response = await fetch(url, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      console.error('Error fetching RKB/LKKB activities:', await response.text());
      return [];
    }

    const data = await response.json();

    return data.map((activity: any) => ({
      id: activity.id,
      nama: activity.nama,
      category: activity.category || 'rkb',
      status: activity.status || 'draft',
      lokasi: activity.lokasi || null,
      penyelenggara: activity.penyelenggara || null,
      keterangan: activity.keterangan || null,
      tanggal_rencana: activity.tanggal_rencana || null,
      tanggal_mulai: activity.tanggal_mulai || null,
      tanggal_akhir: activity.tanggal_akhir || null,
      waktu_mulai: activity.waktu_mulai || null,
      waktu_akhir: activity.waktu_akhir || null,
      tanggal_realisasi: activity.tanggal_realisasi || null,
      tujuan_kegiatan: activity.tujuan_kegiatan || null,
      kl_unit_terkait: activity.kl_unit_terkait || null,
      penanggung_jawab: activity.penanggung_jawab || null,
      capaian: activity.capaian || null,
      pending_issue: activity.pending_issue || null,
      rencana_tindak_lanjut: null,
      tanggal_tindak_lanjut: null,
      rtl_items: parseFollowUpItems(activity.rtl_items),
      layanan: activity.layanan || null,
      komponen_kegiatan: activity.komponen_kegiatan || null,
      rb: activity.rb || null,
      kesesuaian_pk: activity.kesesuaian_pk || null,
      alokasi_anggaran:
        activity.alokasi_anggaran == null ? null : Number(activity.alokasi_anggaran),
      realisasi_anggaran:
        activity.realisasi_anggaran == null ? null : Number(activity.realisasi_anggaran),
      attachments: activity.attachments || [],
      allocations: activity.allocations || [],
      userName: activity.userName || null,
      userEmail: activity.userEmail || null,
      unitName: activity.unitName || null,
      unitId: activity.unitId || null,
      terlaksana: activity.terlaksana || null,
      included_in_rkb: Boolean(activity.included_in_rkb),
      included_in_lkbb: Boolean(activity.included_in_lkbb),
    }));
  } catch (error) {
    console.error('Error fetching RKB/LKKB activities:', error);
    return [];
  }
}

export async function getActivityById(
  activityId: string,
  userId: string
): Promise<Activity | null> {
  if (!userId || !activityId) {
    return null;
  }

  try {
    const response = await fetch(`${API_BASE_URL}/activities/${activityId}?userId=${userId}`, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      console.error('Error fetching activity:', await response.text());
      return null;
    }

    const activity = await response.json();

    return {
      id: activity.id,
      nama: activity.nama,
      status: activity.status || 'draft',
      lokasi: activity.lokasi || null,
      penyelenggara: activity.penyelenggara || null,
      keterangan: activity.keterangan || null,
      tanggal_rencana: activity.tanggal_rencana || null,
      tanggal_mulai: activity.tanggal_mulai || null,
      tanggal_akhir: activity.tanggal_akhir || null,
      waktu_mulai: activity.waktu_mulai || null,
      waktu_akhir: activity.waktu_akhir || null,
      tanggal_realisasi: activity.tanggal_realisasi || null,
      tujuan_kegiatan: activity.tujuan_kegiatan || null,
      kl_unit_terkait: activity.kl_unit_terkait || null,
      penanggung_jawab: activity.penanggung_jawab || null,
      capaian: activity.capaian || null,
      pending_issue: activity.pending_issue || null,
      rencana_tindak_lanjut: activity.rencana_tindak_lanjut || null,
      tanggal_tindak_lanjut: activity.tanggal_tindak_lanjut ? activity.tanggal_tindak_lanjut.slice(0, 7) : null,
      rtl_items: parseFollowUpItems(activity.rtl_items),
      layanan: activity.layanan || null,
      komponen_kegiatan: activity.komponen_kegiatan || null,
      rb: activity.rb || null,
      kesesuaian_pk: activity.kesesuaian_pk || null,
      alokasi_anggaran:
        activity.alokasi_anggaran == null ? null : Number(activity.alokasi_anggaran),
      realisasi_anggaran:
        activity.realisasi_anggaran == null ? null : Number(activity.realisasi_anggaran),
      attachments: activity.attachments || [],
      allocations: activity.allocations || [],
      userName: activity.userName || null,
      userEmail: activity.userEmail || null,
      unitName: activity.unitName || null,
      unitId: activity.unitId || null,
      terlaksana: activity.terlaksana || null,
      included_in_rkb: Boolean(activity.included_in_rkb),
      included_in_lkbb: Boolean(activity.included_in_lkbb),
    };
  } catch (error) {
    console.error('Error fetching activity:', error);
    return null;
  }
}

export async function addActivity(
  newActivity: Omit<Activity, 'id'>,
  userId: string,
  unitId?: number | null
): Promise<Activity> {
  if (!userId) {
    throw new Error('Sesi pengguna tidak valid. Silakan login ulang.');
  }

  try {
    const response = await fetch(`${API_BASE_URL}/activities`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        userId,
        activity: newActivity,
        ...(unitId ? { unitId } : {}),
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to create activity');
    }

    const { id } = await response.json();

    return {
      ...newActivity,
      id,
      attachments: newActivity.attachments ?? [],
    };
  } catch (error) {
    console.error('Error creating activity:', error);
    throw error;
  }
}

export async function updateActivity(
  id: string,
  updatedActivity: Omit<Activity, 'id'>,
  userId: string,
  isOverride?: boolean
): Promise<Activity> {
  if (!userId) {
    throw new Error('Sesi pengguna tidak valid. Silakan login ulang.');
  }

  try {
    const response = await fetch(`${API_BASE_URL}/activities/${id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        userId,
        activity: updatedActivity,
        isOverride,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to update activity');
    }

    return {
      ...updatedActivity,
      id,
      attachments: updatedActivity.attachments ?? [],
    };
  } catch (error) {
    console.error('Error updating activity:', error);
    throw error;
  }
}

export async function updateRkbLkkbInclusion(
  activityId: string,
  documentType: 'rkb' | 'lkbb',
  included: boolean,
  userId: string
): Promise<void> {
  if (!userId) {
    throw new Error('Sesi pengguna tidak valid. Silakan login ulang.');
  }

  try {
    const response = await fetch(`${API_BASE_URL}/rkb-lkkb/${activityId}/inclusion`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        userId,
        documentType,
        included,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to update document inclusion');
    }
  } catch (error) {
    console.error('Error updating RKB/LKKB inclusion:', error);
    throw error;
  }
}

export async function removeActivity(id: string, userId: string): Promise<void> {
  if (!userId) {
    throw new Error('Sesi pengguna tidak valid. Silakan login ulang.');
  }

  try {
    const response = await fetch(`${API_BASE_URL}/activities/${id}?userId=${userId}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to delete activity');
    }
  } catch (error) {
    console.error('Error removing activity:', error);
    throw error;
  }
}

// --- User Settings ---

export async function getSetting(
  key: string,
  userId: string,
  options: SettingOptions = {}
): Promise<string | null> {
  if (!userId) return null;

  try {
    const params = new URLSearchParams({ userId });
    if (options.scope && options.scope !== 'user') {
      params.set('scope', options.scope);
    }
    if (options.unitId != null) {
      params.set('unitId', String(options.unitId));
    }

    const response = await fetch(`${API_BASE_URL}/settings/${key}?${params.toString()}`, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (response.status === 404) {
      return null;
    }

    if (!response.ok) {
      console.error('Error fetching setting:', await response.text());
      return null;
    }

    const data = await response.json();
    return data.value;
  } catch (error) {
    console.error(`Error fetching setting '${key}':`, error);
    return null;
  }
}

export async function getAllUnitSettings(
  key: string,
  userId: string
): Promise<Array<{ unit_id: number; value: string }> | null> {
  if (!userId) return null;

  try {
    const params = new URLSearchParams({ userId });
    const response = await fetch(`${API_BASE_URL}/settings-all-units/${key}?${params.toString()}`, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      console.error('Error fetching all unit settings:', await response.text());
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error('Error fetching all unit settings:', error);
    return null;
  }
}

export async function saveSetting(
  key: string,
  value: string,
  userId: string,
  options: SettingOptions = {}
): Promise<void> {
  if (!userId) throw new Error('User ID is required to save a setting.');

  try {
    const response = await fetch(`${API_BASE_URL}/settings`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        userId,
        key,
        value,
        scope: options.scope || 'user',
        unitId: options.unitId ?? undefined,
      }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to save setting');
    }
  } catch (error) {
    console.error(`Error saving setting '${key}':`, error);
    throw new Error('Gagal menyimpan pengaturan.');
  }
}

// --- AI Provider Management ---

export interface AiProvider {
  id: number;
  scope: string;
  name: string;
  provider_type: 'gemini' | 'openrouter' | 'groq' | 'ollama';
  model: string;
  base_url?: string;
  timeout_ms: number;
  priority: number;
  is_enabled: boolean;
  api_key_preview?: string;
  rpm?: number;
  rpd?: number;
  current_rpm?: number;
  current_rpd?: number;
  avg_response_time_ms?: number;
  created_at?: string;
  updated_at?: string;
}

export async function getAiProviders(scope: string, userId: string): Promise<AiProvider[]> {
  try {
    const response = await fetch(
      `${API_BASE_URL}/ai/providers?scope=${encodeURIComponent(scope)}&userId=${encodeURIComponent(userId)}`,
      {
        headers: getAuthHeaders(),
        credentials: 'include',
      }
    );
    if (!response.ok) return [];
    return await response.json();
  } catch (error) {
    console.error('Error fetching AI providers:', error);
    return [];
  }
}

export async function addAiProvider(
  userId: string,
  provider: {
    scope: string;
    name: string;
    provider_type: string;
    api_key: string;
    model: string;
    base_url?: string;
    timeout_ms?: number;
    rpm?: number;
    rpd?: number;
  }
): Promise<{ id: number } | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/ai/providers`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({ userId, ...provider }),
    });
    if (!response.ok) {
      const err = await response.json();
      throw new Error(err.error || 'Failed to add provider');
    }
    return await response.json();
  } catch (error) {
    console.error('Error adding AI provider:', error);
    throw error;
  }
}

export async function cloneAiProvider(
  userId: string,
  sourceProviderId: number,
  targetScope: string
): Promise<{ id: number } | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/ai/providers/clone`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({ userId, sourceProviderId, targetScope }),
    });
    if (!response.ok) {
      const err = await response.json();
      throw new Error(err.error || 'Failed to clone provider');
    }
    return await response.json();
  } catch (error) {
    console.error('Error cloning AI provider:', error);
    throw error;
  }
}

export async function updateAiProvider(
  id: number,
  userId: string,
  updates: Partial<{
    name: string;
    provider_type: string;
    api_key: string;
    model: string;
    base_url: string;
    timeout_ms: number;
    is_enabled: boolean;
    rpm: number;
    rpd: number;
  }>
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/ai/providers/${id}`, {
    method: 'PUT',
    headers: getAuthHeaders(),
    credentials: 'include',
    body: JSON.stringify({ userId, ...updates }),
  });
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.error || 'Failed to update provider');
  }
}

export async function deleteAiProvider(id: number, userId: string): Promise<void> {
  const response = await fetch(
    `${API_BASE_URL}/ai/providers/${id}?userId=${encodeURIComponent(userId)}`,
    {
      method: 'DELETE',
      headers: getAuthHeaders(),
      credentials: 'include',
    }
  );
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.error || 'Failed to delete provider');
  }
}

export async function reorderAiProviders(
  userId: string,
  scope: string,
  orderedIds: number[]
): Promise<void> {
  const response = await fetch(`${API_BASE_URL}/ai/providers/reorder`, {
    method: 'POST',
    headers: getAuthHeaders(),
    credentials: 'include',
    body: JSON.stringify({ userId, scope, orderedIds }),
  });
  if (!response.ok) {
    const err = await response.json();
    throw new Error(err.error || 'Failed to reorder providers');
  }
}

export async function testAiProvider(
  id: number,
  userId: string
): Promise<{ success: boolean; response?: string; error?: string; model?: string }> {
  const response = await fetch(`${API_BASE_URL}/ai/providers/${id}/test`, {
    method: 'POST',
    headers: getAuthHeaders(),
    credentials: 'include',
    body: JSON.stringify({ userId }),
  });
  return await response.json();
}

export async function testAiProviderConfig(
  userId: string,
  config: {
    provider_type: string;
    api_key: string;
    model: string;
    base_url?: string;
    timeout_ms?: number;
  }
): Promise<{ success: boolean; response?: string; error?: string }> {
  const response = await fetch(`${API_BASE_URL}/ai/providers/test-config`, {
    method: 'POST',
    headers: getAuthHeaders(),
    credentials: 'include',
    body: JSON.stringify({ userId, ...config }),
  });
  return await response.json();
}

export async function fetchAiModels(
  provider_type: string,
  api_key: string,
  provider_id?: number,
  base_url?: string
): Promise<{ id: string; name: string; description?: string }[]> {
  try {
    const response = await fetch(`${API_BASE_URL}/ai/providers/models`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({ provider_type, api_key: api_key || undefined, provider_id, base_url }),
    });
    if (!response.ok) return [];
    const data = await response.json();
    return data.models || [];
  } catch {
    return [];
  }
}

// --- Unit Management ---

export interface Unit {
  id?: number;
  name: string;
  description?: string;
  allowed_patterns?: string;
  parent_id?: number | null;
  parent_name?: string; // For display purposes
  children?: Unit[]; // For hierarchical display
  year?: number;
  sort_order?: number;
  mysql_unit_kerja_id?: number | null;
  sync_source?: string | null;
  last_synced_at?: string | null;
}

export async function getUnits(year?: number): Promise<Unit[]> {
  try {
    const url = year ? `${getAuthApiUrl('units')}?year=${year}` : getAuthApiUrl('units');
    const response = await fetch(url, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      console.error('Error fetching units:', await response.text());
      return [];
    }

    const data = await response.json();
    return data.units;
  } catch (error) {
    console.error('Error fetching units:', error);
    return [];
  }
}

export async function saveUnit(unit: Unit): Promise<void> {
  try {
    const response = await fetch(getAuthApiUrl('units'), {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(unit),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to save unit');
    }
  } catch (error) {
    console.error('Error saving unit:', error);
    throw error;
  }
}

export async function deleteUnit(id: number): Promise<void> {
  try {
    const response = await fetch(getAuthApiUrl(`units/${id}`), {
      method: 'DELETE',
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to delete unit');
    }
  } catch (error) {
    console.error('Error deleting unit:', error);
    throw error;
  }
}

export async function reorderUnit(id: number, direction: 'up' | 'down'): Promise<void> {
  try {
    const response = await fetch(getAuthApiUrl('units/reorder'), {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({ id, direction }),
    });

    if (!response.ok) {
      const error = await response.json();
      throw new Error(error.error || 'Failed to reorder unit');
    }
  } catch (error) {
    console.error('Error reordering unit:', error);
    throw error;
  }
}

export async function syncUnitsFromMysql(): Promise<{
  message: string;
  summary?: Record<string, unknown> | null;
  state?: Record<string, unknown> | null;
}> {
  const response = await fetch(getAuthApiUrl('units/sync-mysql'), {
    method: 'POST',
    headers: getAuthHeaders(),
    credentials: 'include',
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error || 'Gagal melakukan sinkron unit dari SMART PMK');
  }

  return data;
}

export function formatDateForInput(date: string | Date | null | undefined): string {
  if (!date) return '';
  return toLocalDateString(date);
}

export async function checkMappingStatus(
  userId: string,
  year: number
): Promise<{ hasMapping: boolean; isAdmin?: boolean; reason?: string }> {
  try {
    const response = await fetch(
      `${API_BASE_URL}/user/mapping-status?userId=${userId}&year=${year}`,
      {
        headers: getAuthHeaders(),
        credentials: 'include',
      }
    );

    if (!response.ok) {
      console.error('Error checking mapping status:', await response.text());
      return { hasMapping: false }; // Default fail safe
    }

    const contentType = response.headers.get('content-type');
    if (contentType && contentType.includes('text/html')) {
      console.error(
        'Error checking mapping status: Received HTML instead of JSON. ' +
        'Check Nginx configuration for /api/user/mapping-status routing.'
      );
      return { hasMapping: false };
    }

    return await response.json();
  } catch (error) {
    console.error('Error checking mapping status:', error);
    return { hasMapping: false };
  }
}

export async function copyMappingsFromYear(
  sourceYear: number,
  targetYear: number
): Promise<{
  message: string;
  copiedCount: number;
  droppedInvalidCodeCount?: number;
  staleCodes?: string[];
  newCodesInTargetYear?: string[];
  newCodeDetails?: Array<{
    code: string;
    paguRevisi: number;
    ownerCount: number;
    isOwned: boolean;
    owners: Array<{
      unitId: number;
      unitName: string;
    }>;
  }>;
}> {
  const response = await fetch(`${getAuthApiUrl('units')}/copy-mappings`, {
    method: 'POST',
    headers: getAuthHeaders(),
    credentials: 'include',
    body: JSON.stringify({ sourceYear, targetYear }),
  });

  if (!response.ok) {
    const error = await response.json();
    throw new Error(error.error || 'Failed to copy mappings');
  }

  return await response.json();
}

// --- Unit PK Management ---

export interface UnitPK {
  id: string;
  unit_id: number;
  narrative: string;
  sasaran_strategis?: string;
  indikator_kinerja?: string;
  target?: string;
  indikator_order?: number;
  indikator_code?: string;
  year?: number;
  created_at: string;
  updated_at: string;
}

export interface UnitPKSasaran {
  id: string;
  unit_id: number;
  sasaran_strategis: string;
  year?: number;
  created_at: string;
  updated_at: string;
}

export async function getUnitPKSasaran(unitId: number, year?: number): Promise<UnitPKSasaran[]> {
  try {
    let url = `${API_BASE_URL}/pk-sasaran/unit/${unitId}`;
    if (year) {
      url += `?year=${year}`;
    }

    const response = await fetch(url, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      console.error('Error fetching PK sasaran:', await response.text());
      return [];
    }

    return await response.json();
  } catch (error) {
    console.error('Error fetching PK sasaran:', error);
    return [];
  }
}

export async function addUnitPKSasaran(
  unitId: number,
  sasaran_strategis: string,
  year?: number
): Promise<UnitPKSasaran | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/pk-sasaran/unit/${unitId}`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({ sasaran_strategis, year }),
    });

    if (!response.ok) {
      console.error('Error adding PK sasaran:', await response.text());
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error('Error adding PK sasaran:', error);
    return null;
  }
}

export async function updateUnitPKSasaran(
  id: string,
  sasaran_strategis: string
): Promise<UnitPKSasaran | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/pk-sasaran/${id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({ sasaran_strategis }),
    });

    if (!response.ok) {
      console.error('Error updating PK sasaran:', await response.text());
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error('Error updating PK sasaran:', error);
    return null;
  }
}

export async function deleteUnitPKSasaran(id: string): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE_URL}/pk-sasaran/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      console.error('Error deleting PK sasaran:', await response.text());
      return false;
    }

    return true;
  } catch (error) {
    console.error('Error deleting PK sasaran:', error);
    return false;
  }
}

export async function getUnitPKs(unitId: number, year?: number): Promise<UnitPK[]> {
  try {
    let url = `${API_BASE_URL}/pks/unit/${unitId}`;
    if (year) {
      url += `?year=${year}`;
    }
    const response = await fetch(url, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      console.error('Error fetching unit PKs:', await response.text());
      return [];
    }

    return await response.json();
  } catch (error) {
    console.error('Error fetching unit PKs:', error);
    return [];
  }
}

export async function getPKSummary(year?: number): Promise<Record<string, number>> {
  try {
    let url = `${API_BASE_URL}/pks/summary`;
    if (year) {
      url += `?year=${year}`;
    }
    const response = await fetch(url, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      console.error('Error fetching PK summary:', await response.text());
      return {};
    }

    return await response.json();
  } catch (error) {
    console.error('Error fetching PK summary:', error);
    return {};
  }
}

export async function addUnitPK(
  unitId: number,
  payload: { sasaran_strategis: string; indikator_kinerja: string; target: string; year?: number }
): Promise<UnitPK | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/pks/unit/${unitId}`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      console.error('Error adding unit PK:', await response.text());
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error('Error adding unit PK:', error);
    return null;
  }
}

export async function updateUnitPK(
  id: string,
  payload: { sasaran_strategis: string; indikator_kinerja: string; target: string; year?: number }
): Promise<UnitPK | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/pks/${id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      console.error('Error updating unit PK:', await response.text());
      return null;
    }

    return await response.json();
  } catch (error) {
    console.error('Error updating unit PK:', error);
    return null;
  }
}

export async function deleteUnitPK(id: string): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE_URL}/pks/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      credentials: 'include',
    });

    if (!response.ok) {
      console.error('Error deleting unit PK:', await response.text());
      return false;
    }

    return true;
  } catch (error) {
    console.error('Error deleting unit PK:', error);
    return false;
  }
}

// ===========================================
// MASTER OPTIONS SERVICES
// ===========================================

export interface MasterOption {
  id: string;
  type: 'komponen' | 'rb';
  label: string;
  value: string;
  description?: string;
  keterangan?: string;
  tag?: string;
  is_active: boolean;
  created_at: string;
}

export async function getMasterOptions(type: 'komponen' | 'rb'): Promise<MasterOption[]> {
  try {
    const response = await fetch(`${API_BASE_URL}/master-options/${type}`, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });
    if (!response.ok) return [];
    return await response.json();
  } catch (error) {
    console.error(`Error fetching master options (${type}):`, error);
    return [];
  }
}

export async function getAllMasterOptionsAdmin(): Promise<MasterOption[]> {
  try {
    const response = await fetch(`${API_BASE_URL}/admin/master-options`, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });
    if (!response.ok) return [];
    return await response.json();
  } catch (error) {
    console.error('Error fetching admin master options:', error);
    return [];
  }
}

export async function createMasterOption(data: {
  type: string;
  label: string;
  value: string;
  description?: string;
  keterangan?: string;
  tag?: string;
}): Promise<MasterOption | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/admin/master-options`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(data),
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.error('Error creating master option:', error);
    return null;
  }
}

export async function deleteMasterOption(id: string): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE_URL}/admin/master-options/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      credentials: 'include',
    });
    return response.ok;
  } catch (error) {
    console.error('Error deleting master option:', error);
    return false;
  }
}

export async function updateMasterOption(
  id: string,
  data: {
    type: string;
    label: string;
    value: string;
    description?: string;
    keterangan?: string;
    tag?: string;
  }
): Promise<MasterOption | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/admin/master-options/${id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(data),
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.error('Error updating master option:', error);
    return null;
  }
}

// ============================================================
// ARTICLES
// ============================================================

export interface Article {
  id: string;
  title: string;
  content: string;
  cover_image: string | null;
  category: string;
  tags: string | null;
  is_published: boolean;
  author_name: string | null;
  author_id: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export type ArticleFormData = Omit<Article, 'id' | 'created_at' | 'updated_at' | 'published_at'>;

// Public: get published articles
export async function getPublishedArticles(category?: string): Promise<Article[]> {
  try {
    let url = `${API_BASE_URL}/articles`;
    if (category && category !== 'all') {
      url += `?category=${encodeURIComponent(category)}`;
    }
    const response = await fetch(url, { headers: getAuthHeaders(), credentials: 'include' });
    if (!response.ok) return [];
    return await response.json();
  } catch (error) {
    console.error('Error fetching articles:', error);
    return [];
  }
}

// Public: get single published article
export async function getPublishedArticle(id: string): Promise<Article | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/articles/${id}`, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.error('Error fetching article:', error);
    return null;
  }
}

// Admin: get all articles (including drafts)
export async function getAdminArticles(): Promise<Article[]> {
  try {
    const response = await fetch(`${API_BASE_URL}/admin/articles`, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });
    if (!response.ok) return [];
    return await response.json();
  } catch (error) {
    console.error('Error fetching admin articles:', error);
    return [];
  }
}

// Admin: get single article
export async function getAdminArticle(id: string): Promise<Article | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/admin/articles/${id}`, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.error('Error fetching admin article:', error);
    return null;
  }
}

// Admin: upload article image
export async function uploadAdminArticleImage(file: File): Promise<string | null> {
  try {
    const formData = new FormData();
    formData.append('upload', file);

    const response = await fetch(`${API_BASE_URL}/admin/articles/upload-image`, {
      method: 'POST',
      credentials: 'include',
      body: formData,
    });

    if (!response.ok) return null;

    const data = await response.json();
    return typeof data?.url === 'string' ? data.url : null;
  } catch (error) {
    console.error('Error uploading article image:', error);
    return null;
  }
}

// Admin: create article
export async function createAdminArticle(data: ArticleFormData): Promise<Article | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/admin/articles`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(data),
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.error('Error creating article:', error);
    return null;
  }
}

// Admin: update article
export async function updateAdminArticle(
  id: string,
  data: ArticleFormData
): Promise<Article | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/admin/articles/${id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify(data),
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.error('Error updating article:', error);
    return null;
  }
}

// Admin: delete article
export async function deleteAdminArticle(id: string): Promise<boolean> {
  try {
    const response = await fetch(`${API_BASE_URL}/admin/articles/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      credentials: 'include',
    });
    return response.ok;
  } catch (error) {
    console.error('Error deleting article:', error);
    return false;
  }
}

// ============================================================
// DOCUMENT SNAPSHOTS
// ============================================================

export interface DocumentSnapshot {
  id: number;
  unit_id: number;
  document_type: string;
  period_type: string;
  year: number;
  period_value: number;
  version: number;
  signed_by: string | null;
  signed_at: string;
  snapshot_data: any; // ActivityDocumentTable
  created_at: string;
}

export async function getDocumentSnapshot(
  unitId: number,
  documentType: string,
  periodType: string,
  year: number,
  periodValue: number
): Promise<DocumentSnapshot | null> {
  try {
    const params = new URLSearchParams({
      unitId: String(unitId),
      documentType,
      periodType,
      year: String(year),
      periodValue: String(periodValue)
    });
    const response = await fetch(`${API_BASE_URL}/document-snapshots?${params.toString()}`, {
      headers: getAuthHeaders(),
      credentials: 'include',
    });
    if (response.status === 404) return null;
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.error('Error fetching document snapshot:', error);
    return null;
  }
}

export async function saveDocumentSnapshot(
  unitId: number,
  documentType: string,
  periodType: string,
  year: number,
  periodValue: number,
  snapshotData: any,
  signedBy?: string
): Promise<DocumentSnapshot | null> {
  try {
    const response = await fetch(`${API_BASE_URL}/document-snapshots`, {
      method: 'POST',
      headers: getAuthHeaders(),
      credentials: 'include',
      body: JSON.stringify({
        unitId,
        documentType,
        periodType,
        year,
        periodValue,
        snapshotData,
        signedBy
      }),
    });
    if (!response.ok) return null;
    return await response.json();
  } catch (error) {
    console.error('Error saving document snapshot:', error);
    return null;
  }
}

export async function deleteDocumentSnapshot(
  unitId: number,
  documentType: string,
  periodType: string,
  year: number,
  periodValue: number
): Promise<boolean> {
  try {
    const params = new URLSearchParams({
      unitId: String(unitId),
      documentType,
      periodType,
      year: String(year),
      periodValue: String(periodValue)
    });
    const response = await fetch(`${API_BASE_URL}/document-snapshots?${params.toString()}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
      credentials: 'include',
    });
    return response.ok;
  } catch (error) {
    console.error('Error deleting document snapshot:', error);
    return false;
  }
}
