import { useState, useCallback, useMemo, useEffect } from 'react';
import type { AiChatMessage as AiRequestMessage, ActiveAiProvider } from '@/services/aiService';
import { getActiveProviders } from '@/services/aiService';
import { generateMessageId, sanitizeModelOutput } from '@/utils/formatUtils';
import { INITIAL_AI_MESSAGE_ID } from '@/constants/app';
import type { AiMessage } from '@/components/AiAssistantPanel';
import type { Activity, ProcessingResult } from '@/types';
import { formatCurrency } from '@/utils/formatUtils';
import { getAttachmentDownloadUrl } from '@/services/activityAttachmentService';
import {
    getActivityPlannedEndDate,
    getActivityPlannedStartDate,
    getActivityRealizedEndDate,
    getActivityRealizedStartDate,
} from '@/utils/activitySchedule';

interface UseAiChatOptions {
    activities: Activity[];
    activeTotals: number[];
    result: ProcessingResult | null;
    activeData: any[];
    periodeLaluLabel: string;
    periodeIniLabel: string;
    sdPeriodeLabel: string;
    unitName?: string;
    userId?: string;
}

export function useAiChat({
    activities,
    activeTotals,
    result,
    activeData,
    periodeLaluLabel,
    periodeIniLabel,
    sdPeriodeLabel,
    unitName,
    userId,
}: UseAiChatOptions) {
    const [aiMessages, setAiMessages] = useState<AiMessage[]>([]);
    const [aiInput, setAiInput] = useState('');
    const [isAiProcessing, setIsAiProcessing] = useState(false);
    const [aiError, setAiError] = useState<string | null>(null);
    const [activeProviders, setActiveProviders] = useState<ActiveAiProvider[]>([]);
    const [selectedProviderId, setSelectedProviderId] = useState<number | null>(null);

    useEffect(() => {
        if (userId) {
            getActiveProviders(userId).then(setActiveProviders);
        }
    }, [userId]);

    const normalizeBudgetText = (value: string): string =>
        value
            .toLowerCase()
            .replace(/\bakun\s*2\b/g, 'akun')
            .replace(/\bakun2\b/g, 'akun')
            .replace(/\byg\b/g, 'yang')
            .replace(/[^a-z0-9\s]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();

    const budgetStopwords = new Set([
        'anggaran', 'anggarannya', 'budget', 'pagu', 'realisasi', 'sisa',
        'lihat', 'cek', 'tolong', 'mohon', 'saya', 'mau', 'ingin', 'bisa',
        'dong', 'nih', 'itu', 'ini', 'apa', 'ada', 'untuk', 'dan', 'yang',
        'dari', 'tahun', 'data', 'daftar', 'berapa', 'tampilkan', 'tampilkanlah',
        'akun', 'aja', 'saja', 'semua', 'mana'
    ]);

    const wantsMarkdownTable = (prompt: string): boolean => {
        const normalized = normalizeBudgetText(prompt);
        return (
            normalized.includes('tabel') ||
            normalized.includes('table') ||
            normalized.includes('markdown') ||
            normalized.includes('format tabel')
        );
    };

    const wantsAllRows = (prompt: string): boolean => {
        const normalized = normalizeBudgetText(prompt);
        return (
            normalized.includes('semua') ||
            normalized.includes('seluruh') ||
            normalized.includes('lengkap') ||
            normalized.includes('full')
        );
    };

    const extractActiveYear = useCallback((): number => {
        const reportDate = (result?.reportDate || '').trim();
        if (reportDate) {
            const parsed = new Date(reportDate);
            if (!Number.isNaN(parsed.getTime())) {
                return parsed.getFullYear();
            }
            const yearMatch = reportDate.match(/\b(20\d{2})\b/);
            if (yearMatch) {
                return Number(yearMatch[1]);
            }
        }
        return new Date().getFullYear();
    }, [result?.reportDate]);

    const normalizeDateInput = (value?: string): Date | null => {
        if (!value) return null;
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return null;
        return new Date(date.getFullYear(), date.getMonth(), date.getDate());
    };

    const extractAgendaDate = (prompt: string): Date => {
        const lower = prompt.toLowerCase();
        const today = new Date();
        const base = new Date(today.getFullYear(), today.getMonth(), today.getDate());

        if (lower.includes('lusa')) {
            base.setDate(base.getDate() + 2);
            return base;
        }
        if (lower.includes('kemarin')) {
            base.setDate(base.getDate() - 1);
            return base;
        }
        if (lower.includes('besok')) {
            base.setDate(base.getDate() + 1);
            return base;
        }
        if (lower.includes('hari ini')) {
            return base;
        }

        const numericDateMatch = prompt.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\b/);
        if (numericDateMatch) {
            const day = Number(numericDateMatch[1]);
            const month = Number(numericDateMatch[2]);
            const year = Number(numericDateMatch[3]);
            const parsed = new Date(year, month - 1, day);
            if (
                !Number.isNaN(parsed.getTime()) &&
                parsed.getDate() === day &&
                parsed.getMonth() === month - 1 &&
                parsed.getFullYear() === year
            ) {
                return new Date(year, month - 1, day);
            }
        }

        const monthMap: Record<string, number> = {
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
        const textDateMatch = lower.match(
            /\b(?:senin|selasa|rabu|kamis|jumat|sabtu|minggu)?\s*,?\s*(\d{1,2})\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\s+(\d{4})\b/
        );
        if (textDateMatch) {
            const day = Number(textDateMatch[1]);
            const month = monthMap[textDateMatch[2]];
            const year = Number(textDateMatch[3]);
            const parsed = new Date(year, month, day);
            if (
                !Number.isNaN(parsed.getTime()) &&
                parsed.getDate() === day &&
                parsed.getMonth() === month &&
                parsed.getFullYear() === year
            ) {
                return new Date(year, month, day);
            }
        }

        return base;
    };

    const hasAgendaTimeHint = (text: string): boolean => {
        return (
            text.includes('kemarin') ||
            text.includes('hari ini') ||
            text.includes('besok') ||
            text.includes('lusa') ||
            /\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}\b/.test(text) ||
            /\b(?:senin|selasa|rabu|kamis|jumat|sabtu|minggu)?\s*,?\s*\d{1,2}\s+(januari|februari|maret|april|mei|juni|juli|agustus|september|oktober|november|desember)\s+\d{4}\b/.test(text)
        );
    };

    const isAgendaQuery = (prompt: string): boolean => {
        const text = prompt.toLowerCase();
        const hasAgendaWord = text.includes('agenda') || text.includes('jadwal');
        const hasKegiatanWord = text.includes('kegiatan');
        const hasTimeHint = hasAgendaTimeHint(text);
        return hasAgendaWord || (hasKegiatanWord && hasTimeHint);
    };

    const normalizeTime = (value?: string | null): string => {
        if (!value) return '';
        const match = String(value).match(/^(\d{2}:\d{2})/);
        return match ? match[1] : '';
    };

    const shouldUseRealizationForAgenda = (activity: Activity): boolean => {
        const hasRealizationDate = Boolean(
            getActivityRealizedStartDate(activity) ||
            getActivityRealizedEndDate(activity)
        );
        return hasRealizationDate;
    };

    const formatAgendaTime = (activity: Activity): string => {
        const useRealization = shouldUseRealizationForAgenda(activity);
        const start = useRealization
            ? normalizeTime(activity.waktu_mulai)
            : normalizeTime(activity.waktu_mulai);
        const end = useRealization
            ? normalizeTime(activity.waktu_akhir)
            : normalizeTime(activity.waktu_akhir);
        if (start && end) return `${start} - ${end}`;
        return start || end || '-';
    };

    const isActivityOnDate = (activity: Activity, targetDate: Date): boolean => {
        const plannedStart = normalizeDateInput(getActivityPlannedStartDate(activity));
        const plannedEnd = normalizeDateInput(getActivityPlannedEndDate(activity));
        const realizedStart = normalizeDateInput(getActivityRealizedStartDate(activity));
        const realizedEnd = normalizeDateInput(getActivityRealizedEndDate(activity));

        const inRange = (start: Date | null, end: Date | null) => {
            if (!start && !end) return false;
            const safeStart = start || end;
            const safeEnd = end || start;
            if (!safeStart || !safeEnd) return false;
            return targetDate >= safeStart && targetDate <= safeEnd;
        };

        if (shouldUseRealizationForAgenda(activity)) {
            return inRange(realizedStart, realizedEnd);
        }
        if (plannedStart || plannedEnd) {
            return inRange(plannedStart, plannedEnd);
        }
        return inRange(realizedStart, realizedEnd);
    };

    const buildAgendaMessage = useCallback((prompt: string): string | null => {
        if (!isAgendaQuery(prompt)) return null;
        if (!hasAgendaTimeHint(prompt.toLowerCase())) {
            return [
                'Silakan sebutkan waktu agenda yang diinginkan.',
                'Contoh: `agenda hari ini`, `agenda kemarin`, `agenda besok`, atau `agenda 28/01/2026`.',
            ].join('\n');
        }

        const targetDate = extractAgendaDate(prompt);
        const selectedActivities = activities
            .filter(activity => isActivityOnDate(activity, targetDate))
            .sort((a, b) => {
                const timeA = formatAgendaTime(a);
                const timeB = formatAgendaTime(b);
                if (timeA === '-' && timeB !== '-') return 1;
                if (timeB === '-' && timeA !== '-') return -1;
                return timeA.localeCompare(timeB);
            });

        const targetDateLabel = targetDate.toLocaleDateString('id-ID', {
            weekday: 'long',
            day: 'numeric',
            month: 'long',
            year: 'numeric',
        });
        const titleDate = targetDateLabel.charAt(0).toUpperCase() + targetDateLabel.slice(1);
        const safeUnitName = (unitName || '').trim() || 'Unit Kerja';
        const lines: string[] = [`*[Agenda ${safeUnitName} - ${titleDate}]*`, ''];

        if (selectedActivities.length === 0) {
            lines.push('Tidak ada agenda kegiatan untuk tanggal tersebut.');
            return lines.join('\n');
        }

        selectedActivities.forEach((activity, index) => {
            const attachmentLinks = (activity.attachments || [])
                .map((attachment, attachmentIndex) => {
                    const url = attachment.filePath
                        || (attachment.attachmentId
                            ? getAttachmentDownloadUrl(activity.id, attachment.attachmentId)
                            : '');
                    if (!url) return '';
                    const label = (attachment.fileName || '').trim() || `Lampiran ${attachmentIndex + 1}`;
                    return `[${label}](${url})`;
                })
                .filter(Boolean);

            lines.push(`${index + 1}) ${activity.nama || '-'}`);
            lines.push(`- ⏰ ${formatAgendaTime(activity)}`);
            lines.push(`- 🎯 ${(activity.penyelenggara || '').trim() || '-'}`);
            lines.push(`- 📍 ${(activity.lokasi || '').trim() || '-'}`);
            lines.push(`- 📝 ${(activity.penanggung_jawab || '').trim() || '-'}`);
            if (attachmentLinks.length === 0) {
                lines.push('- ✉️ -');
            } else if (attachmentLinks.length === 1) {
                lines.push(`- ✉️ ${attachmentLinks[0]}`);
            } else {
                attachmentLinks.forEach((link, linkIndex) => {
                    lines.push(`- ✉️ Lampiran ${linkIndex + 1}: ${link}`);
                });
            }
            lines.push('');
        });

        return lines.join('\n').trimEnd();
    }, [activities, unitName]);

    const buildBudgetKeywordMessage = useCallback((prompt: string): string | null => {
        const promptNorm = normalizeBudgetText(prompt);
        const isBudgetIntent =
            promptNorm.includes('anggaran') ||
            promptNorm.includes('anggarannya') ||
            promptNorm.includes('pagu') ||
            promptNorm.includes('realisasi') ||
            promptNorm.includes('sisa') ||
            promptNorm.includes('budget');

        if (!isBudgetIntent || !activeData.length) return null;

        const shouldUsePreviousContext =
            promptNorm.includes('itu') ||
            promptNorm.includes('tersebut') ||
            promptNorm.includes('tadi');

        const previousUserContext = shouldUsePreviousContext
            ? aiMessages
                .filter(message => message.sender === 'user')
                .slice(-3)
                .map(message => message.content)
            : [];

        const combinedContext = normalizeBudgetText([...previousUserContext, prompt].join(' '));
        const keywords = Array.from(
            new Set(
                combinedContext
                    .split(' ')
                    .filter(token => token.length >= 4 && !budgetStopwords.has(token))
            )
        );

        if (keywords.length === 0) return null;

        const scoredRows = activeData
            .map(row => {
                const code = String(row?.[0] || '').trim();
                const uraian = String(row?.[1] || '').trim();
                const pagu = Number(row?.[2]) || 0;
                const realisasi = Number(row?.[6]) || 0;
                const normalizedUraian = normalizeBudgetText(uraian);
                const matchedKeywords = keywords.filter(keyword => normalizedUraian.includes(keyword));
                return {
                    code,
                    uraian,
                    pagu,
                    realisasi,
                    score: matchedKeywords.length,
                    matchedKeywords,
                };
            })
            .filter(row => row.uraian && row.score > 0);

        if (scoredRows.length === 0) {
            return null;
        }

        const bestScore = Math.max(...scoredRows.map(row => row.score));
        const bestRows = scoredRows.filter(row => row.score === bestScore);

        const grouped = new Map<string, { code: string; uraian: string; pagu: number; realisasi: number }>();
        bestRows.forEach(row => {
            const key = `${row.code}||${row.uraian}`;
            const current = grouped.get(key);
            if (current) {
                current.pagu += row.pagu;
                current.realisasi += row.realisasi;
                return;
            }
            grouped.set(key, {
                code: row.code,
                uraian: row.uraian,
                pagu: row.pagu,
                realisasi: row.realisasi,
            });
        });

        const items = Array.from(grouped.values())
            .map(item => ({
                ...item,
                sisa: item.pagu - item.realisasi,
            }))
            .sort((a, b) => b.pagu - a.pagu);

        const totalPagu = items.reduce((sum, item) => sum + item.pagu, 0);
        const totalRealisasi = items.reduce((sum, item) => sum + item.realisasi, 0);
        const totalSisa = totalPagu - totalRealisasi;
        const activeYear = extractActiveYear();
        const keywordLabel = bestRows[0]?.matchedKeywords.join(' ') || keywords.slice(0, 3).join(' ');
        const renderAsTable = wantsMarkdownTable(prompt) || wantsAllRows(prompt);

        const lines = [
            `Saya temukan anggaran untuk kata kunci "${keywordLabel}" pada tahun ${activeYear}.`,
            '',
            `- Total pagu: ${formatCurrency(totalPagu)}`,
            `- Total realisasi: ${formatCurrency(totalRealisasi)}`,
            `- Sisa anggaran: ${formatCurrency(totalSisa)}`,
        ];

        if (items.length > 0 && renderAsTable) {
            lines.push('');
            lines.push('| No | Kode | Uraian | Pagu | Realisasi | Sisa |');
            lines.push('| --- | --- | --- | ---: | ---: | ---: |');
            items.forEach((item, index) => {
                lines.push(`| ${index + 1} | ${item.code || '-'} | ${item.uraian} | ${formatCurrency(item.pagu)} | ${formatCurrency(item.realisasi)} | ${formatCurrency(item.sisa)} |`);
            });
        } else if (items.length > 0) {
            lines.push('');
            lines.push('Rincian teratas:');
            items.slice(0, 10).forEach((item, index) => {
                lines.push(
                    `${index + 1}. ${item.code || '-'} - ${item.uraian}`,
                );
                lines.push(`   Pagu ${formatCurrency(item.pagu)} | Realisasi ${formatCurrency(item.realisasi)} | Sisa ${formatCurrency(item.sisa)}`);
            });
            if (items.length > 10) {
                lines.push('');
                lines.push(`Masih ada ${items.length - 10} baris lainnya. Jika perlu, minta "tampilkan semua dalam tabel".`);
            }
        }

        return lines.join('\n');
    }, [activeData, aiMessages, extractActiveYear]);

    const buildRealizedAccountsMessage = useCallback((prompt: string): string | null => {
        const promptNorm = normalizeBudgetText(prompt);
        const isAccountsRealizationQuery =
            promptNorm.includes('realisasi') &&
            promptNorm.includes('akun') &&
            (
                promptNorm.includes('memiliki') ||
                promptNorm.includes('punya') ||
                promptNorm.includes('dengan') ||
                promptNorm.includes('yang ada') ||
                promptNorm.includes('sajikan') ||
                promptNorm.includes('tampilkan') ||
                promptNorm.includes('apa aja') ||
                promptNorm.includes('apa saja') ||
                promptNorm.includes('mana aja') ||
                promptNorm.includes('mana saja')
            );

        if (!isAccountsRealizationQuery || !activeData.length) return null;

        const grouped = new Map<string, { code: string; uraian: string; pagu: number; realisasi: number }>();
        activeData.forEach(row => {
            const code = String(row?.[0] || '').trim();
            const uraian = String(row?.[1] || '').trim();
            const pagu = Number(row?.[2]) || 0;
            const realisasi = Number(row?.[6]) || 0;
            if (!uraian || realisasi <= 0) return;

            const key = `${code}||${uraian}`;
            const current = grouped.get(key);
            if (current) {
                current.pagu += pagu;
                current.realisasi += realisasi;
                return;
            }
            grouped.set(key, { code, uraian, pagu, realisasi });
        });

        const items = Array.from(grouped.values())
            .map(item => ({ ...item, sisa: item.pagu - item.realisasi }))
            .sort((a, b) => b.realisasi - a.realisasi);

        if (items.length === 0) {
            return `Belum ada akun dengan realisasi pada tahun ${extractActiveYear()}.`;
        }

        const activeYear = extractActiveYear();
        const totalRealisasi = items.reduce((sum, item) => sum + item.realisasi, 0);
        const renderAsTable = wantsMarkdownTable(prompt) || wantsAllRows(prompt);
        const remainingCount = Math.max(items.length - 8, 0);
        const lines = [
            `Akun yang sudah memiliki realisasi pada tahun ${activeYear}:`,
            '',
            `- Jumlah akun: **${items.length}**`,
            `- Total realisasi: **${formatCurrency(totalRealisasi)}**`,
        ];

        if (renderAsTable) {
            lines.push('');
            lines.push('| No | Kode | Uraian | Pagu | Realisasi | Sisa |');
            lines.push('| --- | --- | --- | ---: | ---: | ---: |');
            items.forEach((item, index) => {
                lines.push(`| ${index + 1} | ${item.code || '-'} | ${item.uraian} | ${formatCurrency(item.pagu)} | ${formatCurrency(item.realisasi)} | ${formatCurrency(item.sisa)} |`);
            });
        } else {
            lines.push('');
            lines.push('Akun dengan realisasi terbesar:');
            items.slice(0, 8).forEach((item, index) => {
                lines.push('');
                lines.push(`${index + 1}. **${item.uraian}**`);
                lines.push(`   Kode: \`${item.code || '-'}\``);
                lines.push(`   Realisasi: **${formatCurrency(item.realisasi)}**`);
            });

            if (remainingCount > 0) {
                lines.push('');
                lines.push(`Masih ada **${remainingCount}** akun lainnya. Jika perlu, minta \`tampilkan semua dalam tabel\`.`);
            }
        }

        return lines.join('\n');
    }, [activeData, extractActiveYear]);

    // Build AI ambient context snapshot for token economy
    const buildAiDataSnapshot = useCallback((): string => {
        const totalActivitiesCount = activities.length;
        const totalPagu = activeTotals[0] || 0;
        const totalRealisasi = activeTotals[4] || 0;
        const sisaAnggaran = totalPagu - totalRealisasi;
        const activeTahun = extractActiveYear();

        return [
            `--- KONTEKS AKTIF ---`,
            `Unit Saat Ini: ${unitName || 'Semua Unit'}`,
            `Tahun Data Aktif: ${activeTahun}`,
            `Jumlah Baris Kegiatan di Layar: ${totalActivitiesCount}`,
            `Total Pagu (Keseluruhan Layar): ${formatCurrency(totalPagu)}`,
            `Total Realisasi: ${formatCurrency(totalRealisasi)}`,
            `Sisa Anggaran: ${formatCurrency(sisaAnggaran)}`,
            `--- INFO SISTEM ---`,
            `- Anda dilengkapi kemampuan (Tools) untuk mengambil isi data secara mandiri dari database.`,
            `- Jika pengguna meminta data spesifik (rincian kegiatan, nama program, sasaran, nilai PK/anggaran dll), SILAKAN PANGGIL fungsi database (query_database_kegiatan / query_database_pk) dengan menyertakan kata kunci.`,
            `- DILARANG mengatakan "saya tidak memiliki akses database" karena Anda SUDAH difasilitasi Tool Query Database.`,
            `- Untuk pertanyaan anggaran berdasarkan kata kunci pada data aktif, prioritaskan angka pagu/realisasi/sisa yang sudah tersedia di layar saat ini.`,
            `- Jika pengguna tidak menyebut tahun, gunakan Tahun Data Aktif yang sedang tampil di dashboard. Jangan minta konfirmasi tahun lagi kecuali pengguna memang meminta tahun lain.`,
            `- Jangan mengarang fitur aplikasi. Jangan menyebut export, download, tombol, menu, halaman, filter, atau aksi UI lain kecuali hal tersebut benar-benar disebutkan dalam konteks sistem atau oleh pengguna.`,
            `- Jika data yang diminta belum ditampilkan penuh, jangan menyarankan fitur yang tidak pasti ada. Cukup tawarkan untuk menampilkan lanjutan data, merangkum, atau menampilkan dalam tabel.`,
            `- Jangan membuat alasan teknis atau keterbatasan palsu. Jika belum yakin sebuah fitur ada, jangan sebut fitur itu sama sekali.`,
            `- Berikan jawaban yang ringkas.`
        ].join('\n');
    }, [activities.length, activeTotals, extractActiveYear, unitName]);

    // Build AI system prompt
    const buildAiSystemPrompt = useCallback((): string => {
        const snapshot = buildAiDataSnapshot();
        return [
            'Anda adalah asisten AI yang membantu analisis data anggaran di aplikasi internal. Jawab dalam bahasa Indonesia yang ringkas, spesifik, dan selalu berbasis data yang tersedia.',
            'Gunakan ringkasan berikut sebagai konteks. Hitung sisa anggaran dengan rumus pagu - realisasi bila diperlukan. Jika data untuk suatu kode/uraian tersedia di daftar, gunakan angka tersebut langsung.',
            'Saat pengguna ingin membuat kegiatan baru, jelaskan secara ringkas data yang diperlukan: WAJIB (nama kegiatan, status, tanggal pelaksanaan [format YYYY-MM-DD], setidaknya satu alokasi dengan kode dan jumlah angka positif). OPSIONAL (tujuan, K/L/Unit terkait, penanggung jawab, capaian, pending issue, rencana tindak lanjut, uraian alokasi).',
            'Minta pengguna mengirim seluruh data tersebut sekaligus; jangan menanyakan satu per satu. Jika data wajib belum lengkap atau jumlah alokasi tidak valid, jelaskan dengan sopan bagian mana yang masih perlu dilengkapi.',
            'Untuk pembaruan, arahkan pengguna menyebutkan ID kegiatan yang ada dan hanya field yang ingin diubah.',
            'Jika pengguna merujuk dokumen (PDF, gambar, dan sejenisnya), jelaskan bahwa Anda tidak dapat membaca berkas tersebut dan minta mereka menyalin data relevan ke percakapan.',
            'Jangan pernah mengklaim ada fitur aplikasi yang belum dipastikan tersedia. Jangan menyuruh pengguna memakai fitur export/download/filter/menu tertentu kecuali fitur itu memang diberikan dalam konteks.',
            snapshot,
            'Jika informasi yang diminta ada pada ringkasan di atas, gunakan angka tersebut dalam jawaban Anda.',
            'Hanya sampaikan keterbatasan apabila angka yang diminta benar-benar tidak hadir dalam ringkasan. Jangan pernah mengatakan Anda tidak memiliki akses data apabila ringkasan sudah menyediakannya.',
        ].join('\n');
    }, [buildAiDataSnapshot]);

    const aiSystemPrompt = useMemo(() => buildAiSystemPrompt(), [buildAiSystemPrompt]);

    // Send AI prompt
    const sendAiPrompt = useCallback(
        async (prompt: string) => {
            const trimmed = prompt.trim();
            if (!trimmed) {
                return;
            }

            const userMessage: AiMessage = {
                id: generateMessageId(),
                sender: 'user',
                content: trimmed,
                timestamp: new Date().toISOString(),
            };

            const conversationWithUser = [...aiMessages, userMessage];

            setAiMessages(conversationWithUser);
            setIsAiProcessing(true);
            setAiError(null);

            const agendaMessage = buildAgendaMessage(trimmed);
            if (agendaMessage) {
                const assistantMessage: AiMessage = {
                    id: generateMessageId(),
                    sender: 'assistant',
                    content: agendaMessage,
                    timestamp: new Date().toISOString(),
                    source: 'direct',
                };
                setAiMessages(prev => [...prev, assistantMessage]);
                setIsAiProcessing(false);
                return;
            }

            const realizedAccountsMessage = buildRealizedAccountsMessage(trimmed);
            if (realizedAccountsMessage) {
                const assistantMessage: AiMessage = {
                    id: generateMessageId(),
                    sender: 'assistant',
                    content: realizedAccountsMessage,
                    timestamp: new Date().toISOString(),
                    source: 'direct',
                };
                setAiMessages(prev => [...prev, assistantMessage]);
                setIsAiProcessing(false);
                return;
            }

            const budgetKeywordMessage = buildBudgetKeywordMessage(trimmed);
            if (budgetKeywordMessage) {
                const assistantMessage: AiMessage = {
                    id: generateMessageId(),
                    sender: 'assistant',
                    content: budgetKeywordMessage,
                    timestamp: new Date().toISOString(),
                    source: 'direct',
                };
                setAiMessages(prev => [...prev, assistantMessage]);
                setIsAiProcessing(false);
                return;
            }

            const maxHistoryLength = 10;
            const messagesToSend = conversationWithUser.filter(
                msg => msg.id !== INITIAL_AI_MESSAGE_ID
            );
            const recentMessagesToSend = messagesToSend.slice(-maxHistoryLength);

            const apiMessages: AiRequestMessage[] = [
                { role: 'system', content: aiSystemPrompt },
                ...recentMessagesToSend.map(msg => ({
                    role: msg.sender === 'user' ? ('user' as const) : ('assistant' as const),
                    content: msg.content,
                })),
            ];

            try {
                const startTime = performance.now();
                const { fetchAiResponse, getLastSuccessfulModel } = await import('@/services/aiService');
                const rawResponse = await fetchAiResponse(apiMessages, userId, selectedProviderId);
                const endTime = performance.now();
                const durationMs = Math.round(endTime - startTime);

                const sanitized = sanitizeModelOutput(rawResponse);
                const usedModel = getLastSuccessfulModel();

                const assistantMessage: AiMessage = {
                    id: generateMessageId(),
                    sender: 'assistant',
                    content: sanitized,
                    timestamp: new Date().toISOString(),
                    source: 'ai',
                    model: usedModel || undefined,
                    responseTime: durationMs,
                };

                setAiMessages(prev => [...prev, assistantMessage]);
            } catch (err) {
                console.error('AI request error:', err);
                const errorMessage =
                    err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses permintaan AI.';
                const isProviderError = errorMessage.includes('Belum ada provider AI yang dikonfigurasi');
                setAiError(
                    isProviderError
                        ? 'Belum ada provider AI yang dikonfigurasi. Buka [Pengaturan AI](/account/ai) untuk menambahkan provider.'
                        : errorMessage
                );
                const fallbackMessage: AiMessage = {
                    id: generateMessageId(),
                    sender: 'assistant',
                    content: isProviderError
                        ? 'Belum ada provider AI yang dikonfigurasi. Silakan buka [Pengaturan AI](/account/ai) untuk menambahkan provider.'
                        : errorMessage.includes('API key')
                            ? 'Konfigurasi API key AI belum lengkap. Silakan buka [Pengaturan AI](/account/ai) untuk mengatur konfigurasi.'
                            : errorMessage,
                    timestamp: new Date().toISOString(),
                    source: 'ai',
                };
                setAiMessages(prev => [...prev, fallbackMessage]);
            } finally {
                setIsAiProcessing(false);
            }
        },
        [aiMessages, aiSystemPrompt, buildAgendaMessage, buildBudgetKeywordMessage, buildRealizedAccountsMessage, selectedProviderId]
    );

    // Handle AI submit
    const handleAiSubmit = useCallback(
        async (event?: React.FormEvent<HTMLFormElement>) => {
            event?.preventDefault();
            if (isAiProcessing) {
                return;
            }
            const text = aiInput.trim();
            if (!text) {
                return;
            }
            setAiInput('');
            await sendAiPrompt(text);
        },
        [aiInput, isAiProcessing, sendAiPrompt]
    );

    // Handle quick prompt
    const handleQuickPrompt = useCallback(
        (prompt: string) => {
            if (isAiProcessing) {
                setAiInput(prompt);
                return;
            }
            setAiInput('');
            void sendAiPrompt(prompt);
        },
        [isAiProcessing, sendAiPrompt]
    );

    // Clear chat
    const clearChat = useCallback(() => {
        setAiMessages([]);
        setAiInput('');
        setAiError(null);
    }, []);

    return {
        // State
        aiMessages,
        setAiMessages,
        aiInput,
        setAiInput,
        isAiProcessing,
        aiError,
        setAiError,
        activeProviders,
        selectedProviderId,
        setSelectedProviderId,

        // Actions
        sendAiPrompt,
        handleAiSubmit,
        handleQuickPrompt,
        clearChat,

        // Computed
        aiSystemPrompt,
    };
}
