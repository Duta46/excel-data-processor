/**
 * Application constants
 */

export const MONTH_NAMES_ID = [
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
] as const;

export const PAGE_SIZE_OPTIONS = [5, 10, 50, 100, 'all'] as const;

export const INITIAL_AI_MESSAGE_ID = 'assistant-initial';

export const AI_QUICK_PROMPTS = [
    'Berapa total realisasi anggaran saat ini?',
    'Status kegiatan outstanding terbaru?',
    'Sebutkan 5 kegiatan dengan alokasi terbesar.',
    'Berapa jumlah lampiran yang sudah diunggah?',
] as const;

export const HEADER_TABS = [
    { id: 'overview', label: 'Anggaran' },
    { id: 'activities', label: 'Program' },
    { id: 'informasi', label: 'Informasi' },
] as const;

export type HeaderTabKey = (typeof HEADER_TABS)[number]['id'];

export type AiAutofillStepStatus = 'processing' | 'success' | 'error';

export type AiAutofillStep = {
    label: string;
    status: AiAutofillStepStatus;
    detail?: string;
};
