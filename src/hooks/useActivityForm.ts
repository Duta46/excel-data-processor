import { useState, useCallback, useEffect } from 'react';
import type { Activity, ActivityAttachment, BudgetAllocation } from '@/types';
import type { AiAutofillStep } from '@/constants/app';
import * as apiService from '@/services/apiService';
import * as attachmentService from '@/services/activityAttachmentService';
import {
  getActivityPlannedEndDate,
  getActivityPlannedStartDate,
  getActivityRealizedEndDate,
  getActivityRealizedStartDate,
  serializeRealizedSchedule,
  serializePlannedSchedule,
} from '@/utils/activitySchedule';

interface UseActivityFormOptions {
    userId?: string | null;
    unitId?: number | null;
    onSuccess?: (activity: Activity, isEdit: boolean) => void;
    onError?: (error: string) => void;
}

export function useActivityForm({ userId, unitId, onSuccess, onError }: UseActivityFormOptions) {
    const normalizeTimeForForm = (value?: string | null): string => {
        if (!value) return '';
        const match = String(value).match(/^(\d{2}:\d{2})/);
        return match ? match[1] : '';
    };

    const normalizeDateForForm = (value?: string | null): string => {
        if (!value) return '';
        return apiService.formatDateForInput(value);
    };

    const createEmptyActivity = useCallback(
        (overrides: Partial<Omit<Activity, 'id'>> = {}): Omit<Activity, 'id'> => ({
            nama: '',
            category: 'agenda',
            status: 'Rencana',
            allocations: [],
            attachments: [],
            lokasi: '',
            penyelenggara: '',
            keterangan: '',
            tanggal_rencana: '',
            tanggal_mulai: '',
            tanggal_akhir: '',
            waktu_mulai: '',
            waktu_akhir: '',
            tanggal_realisasi: '',
            tujuan_kegiatan: '',
            kl_unit_terkait: '',
            penanggung_jawab: '',
            capaian: '',
            pending_issue: '',
            rencana_tindak_lanjut: '',
            tanggal_tindak_lanjut: '',
            rtl_items: [],
            layanan: '',
            komponen_kegiatan: '',
            rb: '',
            kesesuaian_pk: '',
            alokasi_anggaran: null,
            realisasi_anggaran: null,
            ...overrides,
        }),
        []
    );

    // Form state
    const [newActivity, setNewActivity] = useState<Omit<Activity, 'id'>>(createEmptyActivity());

    const [newAllocation, setNewAllocation] = useState<
        Omit<BudgetAllocation, 'id'> & { pagu?: number; sisa?: number }
    >({
        kode: '',
        uraian: '',
        jumlah: 0,
        pagu: 0,
        sisa: 0,
    });

    // Edit mode state
    const [isEditing, setIsEditing] = useState(false);
    const [editingActivityId, setEditingActivityId] = useState<string | null>(null);

    // Attachment state
    const [activityAttachments, setActivityAttachments] = useState<ActivityAttachment[]>([]);
    const [newAttachmentFiles, setNewAttachmentFiles] = useState<File[]>([]);
    const [attachmentsToRemove, setAttachmentsToRemove] = useState<Set<string>>(new Set());

    // UI state
    const [showActivityForm, setShowActivityForm] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [allocationError, setAllocationError] = useState('');

    // AI Autofill state
    const [isAiAutofilling, setIsAiAutofilling] = useState(false);
    const [aiAutofillError, setAiAutofillError] = useState<string | null>(null);
    const [aiAutofillSuccess, setAiAutofillSuccess] = useState<string | null>(null);
    const [aiAutofillSteps, setAiAutofillSteps] = useState<AiAutofillStep[]>([]);

    // Auto-adjust: if tanggal_mulai > tanggal_akhir, set tanggal_akhir = tanggal_mulai
    useEffect(() => {
        const start = newActivity.tanggal_mulai;
        const end = newActivity.tanggal_akhir;
        if (start && end && new Date(start) > new Date(end)) {
            setNewActivity(prev => ({ ...prev, tanggal_akhir: start }));
        }
    }, [newActivity.tanggal_mulai]);

    // Auto-adjust: if waktu_mulai > waktu_akhir, set waktu_akhir = waktu_mulai
    useEffect(() => {
        const start = newActivity.waktu_mulai;
        const end = newActivity.waktu_akhir;
        if (start && end && start > end) {
            setNewActivity(prev => ({ ...prev, waktu_akhir: start }));
        }
    }, [newActivity.waktu_mulai]);

    // Allocation management
    const handleAddAllocation = useCallback(() => {
        if (!newAllocation.kode || !newAllocation.uraian) {
            setAllocationError('Kode dan uraian wajib diisi.');
            return;
        }
        if (newAllocation.jumlah <= 0) {
            setAllocationError('Jumlah alokasi harus lebih dari 0.');
            return;
        }
        setAllocationError('');

        const allocationToAdd: Omit<BudgetAllocation, 'id'> = {
            kode: newAllocation.kode,
            uraian: newAllocation.uraian,
            jumlah: newAllocation.jumlah,
        };

        setNewActivity(prev => ({
            ...prev,
            allocations: [...prev.allocations, allocationToAdd as BudgetAllocation],
        }));

        setNewAllocation({
            kode: '',
            uraian: '',
            jumlah: 0,
            pagu: 0,
            sisa: 0,
        });
    }, [newAllocation]);

    const handleRemoveAllocation = useCallback((index: number) => {
        setNewActivity(prev => ({
            ...prev,
            allocations: prev.allocations.filter((_, i) => i !== index),
        }));
    }, []);

    // Attachment management
    const handleAttachmentSelection = useCallback((files: FileList | File[] | null) => {
        if (!files) return;
        const incomingFiles = Array.isArray(files) ? files : Array.from(files);
        if (!incomingFiles.length) return;

        setNewAttachmentFiles(prev => {
            const existingKeys = new Set(prev.map(file => `${file.name}_${file.lastModified}`));
            const additions = incomingFiles.filter(file => {
                const key = `${file.name}_${file.lastModified}`;
                if (existingKeys.has(key)) {
                    return false;
                }
                existingKeys.add(key);
                return true;
            });
            return [...prev, ...additions];
        });
    }, []);

    const handleRemoveNewAttachment = useCallback((index: number) => {
        setNewAttachmentFiles(prev => prev.filter((_, i) => i !== index));
    }, []);

    const toggleAttachmentRemoval = useCallback((attachmentId: string) => {
        setAttachmentsToRemove(prev => {
            const next = new Set(prev);
            if (next.has(attachmentId)) {
                next.delete(attachmentId);
            } else {
                next.add(attachmentId);
            }
            return next;
        });
    }, []);

    // Handle number input changes
    const handleNumberChange = useCallback((value: string, field: 'jumlah' | 'pagu' | 'sisa') => {
        const numericValue = value.replace(/\D/g, '');
        const numberValue = numericValue ? parseInt(numericValue, 10) : 0;

        setNewAllocation(prev => ({
            ...prev,
            [field]: numberValue,
        }));
    }, []);

    // Calculate total allocation
    const calculateTotalAllocation = useCallback((allocations: BudgetAllocation[]) => {
        return allocations.reduce((sum, item) => sum + item.jumlah, 0);
    }, []);

    // Reset form to initial state
    const resetForm = useCallback((overrides: Partial<Omit<Activity, 'id'>> = {}) => {
        setNewActivity(createEmptyActivity(overrides));
        setActivityAttachments([]);
        setNewAttachmentFiles([]);
        setAttachmentsToRemove(new Set());
        setAiAutofillError(null);
        setAiAutofillSuccess(null);
        setAiAutofillSteps([]);
        setIsAiAutofilling(false);
        setIsEditing(false);
        setEditingActivityId(null);
        setShowActivityForm(false);
        setAllocationError('');
    }, [createEmptyActivity]);

    // Open form for new activity
    const openNewActivityForm = useCallback((overrides: Partial<Omit<Activity, 'id'>> = {}) => {
        resetForm(overrides);
        setShowActivityForm(true);
    }, [resetForm]);

    // Open form for editing activity
    const openEditActivityForm = useCallback((activity: Activity) => {
        const plannedStartDate = normalizeDateForForm(getActivityPlannedStartDate(activity));
        const plannedEndDate = normalizeDateForForm(getActivityPlannedEndDate(activity));
        const realizedStartDate = normalizeDateForForm(getActivityRealizedStartDate(activity));
        const realizedEndDate = normalizeDateForForm(getActivityRealizedEndDate(activity));

        setNewActivity({
            nama: activity.nama,
            category: activity.category || 'agenda',
            status: activity.status || 'Rencana',
            allocations: [...activity.allocations],
            attachments: activity.attachments ?? [],
            lokasi: activity.lokasi || '',
            penyelenggara: activity.penyelenggara || '',
            keterangan: activity.keterangan || '',
            tanggal_rencana: plannedStartDate,
            tanggal_mulai: plannedStartDate,
            tanggal_akhir: plannedEndDate,
            waktu_mulai: normalizeTimeForForm(activity.waktu_mulai),
            waktu_akhir: normalizeTimeForForm(activity.waktu_akhir),
            tanggal_realisasi: serializeRealizedSchedule({
                tanggal_mulai: realizedStartDate,
                tanggal_akhir: realizedEndDate,
            }),
            tujuan_kegiatan: activity.tujuan_kegiatan || '',
            kl_unit_terkait: activity.kl_unit_terkait || '',
            penanggung_jawab: activity.penanggung_jawab || '',
            capaian: activity.capaian || '',
            pending_issue: activity.pending_issue || '',
            rencana_tindak_lanjut: activity.rencana_tindak_lanjut || '',
            tanggal_tindak_lanjut: activity.tanggal_tindak_lanjut || '',
            rtl_items: activity.rtl_items || [],
            layanan: activity.layanan || '',
            komponen_kegiatan: activity.komponen_kegiatan || '',
            rb: activity.rb || '',
            kesesuaian_pk: activity.kesesuaian_pk || '',
            alokasi_anggaran: activity.alokasi_anggaran ?? null,
            realisasi_anggaran: activity.realisasi_anggaran ?? null,
        });
        setActivityAttachments(activity.attachments ?? []);
        setNewAttachmentFiles([]);
        setAttachmentsToRemove(new Set());
        setAiAutofillError(null);
        setAiAutofillSuccess(null);
        setAiAutofillSteps([]);
        setIsAiAutofilling(false);
        setEditingActivityId(activity.id);
        setIsEditing(true);
        setShowActivityForm(true);
    }, [normalizeDateForForm, normalizeTimeForForm]);

    // Save activity (create or update)
    const saveActivity = useCallback(async (overrides: Partial<Omit<Activity, 'id'>> = {}) => {
        if (!newActivity.nama) {
            onError?.('Nama kegiatan wajib diisi.');
            return null;
        }

        // Validasi: minimal salah satu tanggal harus diisi
        const hasPlannedDate = Boolean((newActivity.tanggal_mulai || '').trim());
        const hasRealizedDate = Boolean(getActivityRealizedStartDate(newActivity));
        if (!hasPlannedDate && !hasRealizedDate) {
            onError?.('Tanggal pelaksanaan harus diisi.');
            return null;
        }

        const plannedStartDate = (newActivity.tanggal_mulai || '').trim();
        const plannedEndDate = (newActivity.tanggal_akhir || '').trim();
        if (plannedStartDate && plannedEndDate && plannedEndDate < plannedStartDate) {
            onError?.('Tanggal akhir rencana tidak boleh lebih awal dari tanggal mulai.');
            return null;
        }

        const realizedStartDate = getActivityRealizedStartDate(newActivity).trim();
        const realizedEndDate = getActivityRealizedEndDate(newActivity).trim();
        if (realizedStartDate && realizedEndDate && realizedEndDate < realizedStartDate) {
            onError?.('Tanggal realisasi akhir tidak boleh lebih awal dari tanggal realisasi mulai.');
            return null;
        }

        if (!userId) {
            onError?.('Sesi pengguna tidak valid. Silakan login ulang.');
            return null;
        }

        setIsSaving(true);
        try {
            let savedActivity: Activity;
            const remainingAttachments = activityAttachments.filter(
                attachment => !attachmentsToRemove.has(attachment.attachmentId)
            );

            const payload = {
                ...newActivity,
                ...overrides,
                tanggal_rencana: serializePlannedSchedule({
                    tanggal_mulai: overrides.tanggal_mulai ?? newActivity.tanggal_mulai,
                    tanggal_akhir: overrides.tanggal_akhir ?? newActivity.tanggal_akhir,
                }),
                tanggal_realisasi: serializeRealizedSchedule({
                    tanggal_mulai: getActivityRealizedStartDate({
                        ...newActivity,
                        ...overrides,
                    }),
                    tanggal_akhir: getActivityRealizedEndDate({
                        ...newActivity,
                        ...overrides,
                    }),
                }),
                attachments: remainingAttachments,
            };

            if (isEditing && editingActivityId) {
                savedActivity = await apiService.updateActivity(editingActivityId, payload, userId);

                // Delete removed attachments
                if (attachmentsToRemove.size > 0) {
                    const promises = Array.from(attachmentsToRemove).map(attachmentId =>
                        attachmentService.deleteActivityAttachment(editingActivityId, attachmentId)
                    );
                    await Promise.all(promises);
                }
            } else {
                savedActivity = await apiService.addActivity(payload, userId, unitId);
            }

            // Upload new attachments
            if (newAttachmentFiles.length > 0) {
                try {
                    await attachmentService.uploadActivityAttachments(savedActivity.id, newAttachmentFiles);
                    // Fetch the activity again to get the updated attachment list
                    const updatedActivity = await apiService.getActivityById(savedActivity.id, userId);
                    if (updatedActivity) {
                        savedActivity = updatedActivity;
                    }
                } catch (err) {
                    console.error('Error uploading attachments:', err);
                    onError?.('Kegiatan disimpan, tetapi gagal mengunggah lampiran.');
                }
            }

            onSuccess?.(savedActivity, isEditing);
            resetForm();
            return savedActivity;
        } catch (err) {
            console.error('Error saving activity:', err);
            if (err instanceof Error) {
                onError?.(err.message);
            } else {
                onError?.(isEditing ? 'Gagal memperbarui kegiatan.' : 'Gagal menyimpan kegiatan baru.');
            }
            return null;
        } finally {
            setIsSaving(false);
        }
    }, [
        newActivity,
        userId,
        isEditing,
        editingActivityId,
        activityAttachments,
        attachmentsToRemove,
        newAttachmentFiles,
        onSuccess,
        onError,
        resetForm,
    ]);

    return {
        // Form state
        newActivity,
        setNewActivity,
        newAllocation,
        setNewAllocation,
        isEditing,
        editingActivityId,
        showActivityForm,
        setShowActivityForm,
        isSaving,
        allocationError,
        setAllocationError,

        // Attachment state
        activityAttachments,
        setActivityAttachments,
        newAttachmentFiles,
        setNewAttachmentFiles,
        attachmentsToRemove,

        // AI Autofill state
        isAiAutofilling,
        setIsAiAutofilling,
        aiAutofillError,
        setAiAutofillError,
        aiAutofillSuccess,
        setAiAutofillSuccess,
        aiAutofillSteps,
        setAiAutofillSteps,

        // Actions
        handleAddAllocation,
        handleRemoveAllocation,
        handleAttachmentSelection,
        handleRemoveNewAttachment,
        toggleAttachmentRemoval,
        handleNumberChange,
        calculateTotalAllocation,
        resetForm,
        openNewActivityForm,
        openEditActivityForm,
        saveActivity,
    };
}
