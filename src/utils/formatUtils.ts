/**
 * Utility functions for formatting currency, numbers, dates, and messages
 */

/**
 * Format number as Indonesian Rupiah currency
 */
export const formatCurrency = (amount: number): string => {
    return new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
    }).format(amount);
};

/**
 * Format number with thousand separators (Indonesian format)
 */
export const formatNumber = (num: string): string => {
    // Remove all non-digit characters
    const numStr = num.replace(/\D/g, '');
    // Format with thousand separators (dots)
    return numStr.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

/**
 * Parse formatted number back to numeric value
 */
export const parseFormattedNumber = (formatted: string): number => {
    return parseInt(formatted.replace(/\./g, ''), 10) || 0;
};

/**
 * Generate unique message ID for AI chat
 */
export const generateMessageId = (): string => {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
        return (crypto as Crypto & { randomUUID: () => string }).randomUUID();
    }
    return `msg-${Date.now()}-${Math.random().toString(16).slice(2)}`;
};

/**
 * Sanitize AI model output by removing special markers
 */
export const sanitizeModelOutput = (raw: string): string => {
    if (!raw) return '';
    const cleaned = raw.replace(/<[｜|].*?>/g, '').trim();
    return cleaned || raw.trim();
};

/**
 * Escape HTML characters to prevent XSS
 */
export const escapeHtml = (value: string): string =>
    value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

/**
 * Format message content with basic markdown support
 * Converts **bold** to <strong> and line breaks
 */
export const formatMessageContent = (text: string): string => {
    const escaped = escapeHtml(text);
    const withBold = escaped.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    const withLineBreaks = withBold.replace(/\n/g, '<br />');
    return withLineBreaks;
};

/**
 * Format activity date for display
 */
export const formatActivityDate = (value?: string): string => {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
};

export const formatYearMonthIndonesian = (value?: string | null): string => {
    if (!value) return '';
    const match = String(value).trim().match(/^(\d{4})-(\d{2})$/);
    if (!match) return '';

    const year = Number(match[1]);
    const monthIndex = Number(match[2]) - 1;
    if (!Number.isInteger(year) || !Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) {
        return '';
    }

    const date = new Date(Date.UTC(year, monthIndex, 1));
    return date.toLocaleDateString('id-ID', {
        month: 'long',
        year: 'numeric',
        timeZone: 'UTC',
    });
};

/**
 * Format ISO date string (YYYY-MM-DD) into dd/mm/yyyy for form inputs.
 */
export const formatIsoDateToDDMMYYYY = (value?: string | Date | null): string => {
    if (!value) return '';

    if (typeof value === 'string') {
        const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
        if (match) {
            return `${match[3]}/${match[2]}/${match[1]}`;
        }
    }

    const iso = toLocalDateString(value);
    if (!iso) return '';
    const [year, month, day] = iso.split('-');
    return `${day}/${month}/${year}`;
};

/**
 * Parse dd/mm/yyyy to ISO (YYYY-MM-DD). Returns null if invalid.
 */
export const parseDDMMYYYYToISO = (value: string): string | null => {
    const match = value.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    if (!match) return null;

    const day = Number(match[1]);
    const month = Number(match[2]);
    const year = Number(match[3]);

    if (!Number.isInteger(day) || !Number.isInteger(month) || !Number.isInteger(year)) {
        return null;
    }
    if (month < 1 || month > 12 || day < 1 || day > 31) {
        return null;
    }

    const date = new Date(Date.UTC(year, month - 1, day));
    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) {
        return null;
    }

    return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
};

// ============================================
// DATE UTILITIES FOR JAKARTA TIMEZONE (UTC+7)
// ============================================

/**
 * Jakarta timezone identifier
 */
export const JAKARTA_TIMEZONE = 'Asia/Jakarta';

/**
 * Convert any date to Jakarta timezone Date object
 * This creates a new Date that when displayed shows Jakarta time
 */
export const toJakartaDate = (date: Date | string): Date => {
    const d = typeof date === 'string' ? new Date(date) : date;
    // Get the Jakarta time string
    const jakartaString = d.toLocaleString('en-CA', {
        timeZone: JAKARTA_TIMEZONE,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    });
    return new Date(jakartaString.replace(',', ''));
};

/**
 * Get current date/time in Jakarta timezone
 */
export const nowJakarta = (): Date => {
    return toJakartaDate(new Date());
};

/**
 * Format date to YYYY-MM-DD string in Jakarta timezone
 * Use this when sending dates to the API
 */
export const toLocalDateString = (date: Date | string): string => {
    const d = typeof date === 'string' ? new Date(date) : date;
    if (Number.isNaN(d.getTime())) return '';

    // Get year, month, day in local timezone (which should be Jakarta)
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
};

/**
 * Format date for display in Indonesian format
 * Example: "27 November 2025"
 */
export const formatDateIndonesian = (date: Date | string, options?: {
    includeDay?: boolean;
    shortMonth?: boolean;
}): string => {
    const d = typeof date === 'string' ? new Date(date) : date;
    if (Number.isNaN(d.getTime())) return '';

    const formatOptions: Intl.DateTimeFormatOptions = {
        day: 'numeric',
        month: options?.shortMonth ? 'short' : 'long',
        year: 'numeric',
        timeZone: JAKARTA_TIMEZONE,
    };

    if (options?.includeDay) {
        formatOptions.weekday = 'long';
    }

    return d.toLocaleDateString('id-ID', formatOptions);
};

/**
 * Format date and time for display in Indonesian format
 * Example: "Senin, 27 November 2025 pukul 14:30"
 */
export const formatDateTimeIndonesian = (date: Date | string): string => {
    const d = typeof date === 'string' ? new Date(date) : date;
    if (Number.isNaN(d.getTime())) return '';

    const dateStr = d.toLocaleDateString('id-ID', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        timeZone: JAKARTA_TIMEZONE,
    });

    const timeStr = d.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: JAKARTA_TIMEZONE,
    });

    return `${dateStr} pukul ${timeStr}`;
};

/**
 * Get month name in Indonesian
 */
export const getMonthNameIndonesian = (date: Date | string): string => {
    const d = typeof date === 'string' ? new Date(date) : date;
    if (Number.isNaN(d.getTime())) return '';

    return d.toLocaleDateString('id-ID', {
        month: 'long',
        timeZone: JAKARTA_TIMEZONE
    });
};

/**
 * Get year from date in Jakarta timezone
 */
export const getYearJakarta = (date: Date | string): number => {
    const d = typeof date === 'string' ? new Date(date) : date;
    if (Number.isNaN(d.getTime())) return new Date().getFullYear();

    // Parse Jakarta time and get year
    const jakartaYear = d.toLocaleDateString('en-CA', {
        year: 'numeric',
        timeZone: JAKARTA_TIMEZONE
    });
    return parseInt(jakartaYear, 10);
};

/**
 * Get month (0-11) from date in Jakarta timezone
 */
export const getMonthJakarta = (date: Date | string): number => {
    const d = typeof date === 'string' ? new Date(date) : date;
    if (Number.isNaN(d.getTime())) return new Date().getMonth();

    const jakartaMonth = d.toLocaleDateString('en-CA', {
        month: '2-digit',
        timeZone: JAKARTA_TIMEZONE
    });
    return parseInt(jakartaMonth, 10) - 1; // Convert 1-12 to 0-11
};

/**
 * Parse ISO date string and ensure it's interpreted correctly for Jakarta
 * Use this when receiving dates from the database
 */
export const parseDbDate = (dateString: string | null | undefined): Date | null => {
    if (!dateString) return null;

    const d = new Date(dateString);
    if (Number.isNaN(d.getTime())) return null;

    return d;
};

/**
 * Compare two dates (date part only, ignoring time)
 * Returns: -1 if a < b, 0 if a == b, 1 if a > b
 */
export const compareDates = (a: Date | string, b: Date | string): number => {
    const dateA = toLocalDateString(a);
    const dateB = toLocalDateString(b);

    if (dateA < dateB) return -1;
    if (dateA > dateB) return 1;
    return 0;
};
