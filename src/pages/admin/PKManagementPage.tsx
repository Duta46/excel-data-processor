import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  getUnits,
  Unit,
  getUnitPKs,
  getUnitPKSasaran,
  addUnitPKSasaran,
  updateUnitPKSasaran,
  deleteUnitPKSasaran,
  addUnitPK,
  updateUnitPK,
  deleteUnitPK,
  UnitPK,
  UnitPKSasaran,
  getPKSummary,
} from '@/services/apiService';
import { useAuth } from '@/contexts/AuthContext';
import { useYear } from '@/contexts/YearContext';
import ConfirmDialog from '@/components/ConfirmDialog';
import AppToast, { ToastVariant } from '@/components/common/AppToast';
import { fetchAiResponse, getLastSuccessfulModel, getActiveProviders, type ActiveAiProvider } from '@/services/aiService';

type PkAutofillStepStatus = 'pending' | 'processing' | 'success' | 'error';
type PkAutofillModalStatus = 'setup' | 'processing' | 'success' | 'error' | 'info';
type PkAutofillStep = {
  label: string;
  status: PkAutofillStepStatus;
  detail?: string;
  duration?: number;
};

export const PKManagementPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [units, setUnits] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedUnit, setSelectedUnit] = useState<Unit | null>(null);
  const [pks, setPks] = useState<UnitPK[]>([]);
  const [pkSasaranOptions, setPkSasaranOptions] = useState<UnitPKSasaran[]>([]);
  const [loadingPks, setLoadingPks] = useState(false);
  const [activeProviders, setActiveProviders] = useState<ActiveAiProvider[]>([]);
  const [selectedProviderId, setSelectedProviderId] = useState<number | null>(null);

  useEffect(() => {
    if (user?.id) {
      getActiveProviders(user.id).then(setActiveProviders);
    }
  }, [user?.id]);

  // PK Form State
  const [isEditingPk, setIsEditingPk] = useState<UnitPK | null>(null); // If set, we are editing
  const [pkSasaranStrategisInput, setPkSasaranStrategisInput] = useState('');
  const [selectedPkSasaran, setSelectedPkSasaran] = useState('');
  const [pkIndikatorKinerja, setPkIndikatorKinerja] = useState('');
  const [pkTarget, setPkTarget] = useState('');
  const [pkYear, setPkYear] = useState<number>(new Date().getFullYear());

  // Dialog State
  const [deletePkId, setDeletePkId] = useState<string | null>(null);
  const [deleteSasaranId, setDeleteSasaranId] = useState<string | null>(null);
  const [editingSasaranId, setEditingSasaranId] = useState<string | null>(null);
  const [editingSasaranValue, setEditingSasaranValue] = useState('');
  const [toast, setToast] = useState<{
    title: string;
    lines: string[];
    variant: ToastVariant;
  } | null>(null);
  const [isPkAutofilling, setIsPkAutofilling] = useState(false);
  const [selectedAutofillFiles, setSelectedAutofillFiles] = useState<File[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const [activeStepElapsedTime, setActiveStepElapsedTime] = useState(0);
  const [pkAutofillSteps, setPkAutofillSteps] = useState<PkAutofillStep[]>([]);
  const [pkAutofillModal, setPkAutofillModal] = useState<{
    isOpen: boolean;
    status: PkAutofillModalStatus;
    title: string;
    message: string;
    model: string;
  }>({
    isOpen: false,
    status: 'info',
    title: '',
    message: '',
    model: '',
  });

  // Filter Year (Global)
  const { selectedYear, setSelectedYear, availableYears } = useYear();

  const [pkCounts, setPkCounts] = useState<Record<string, number>>({});

  const [searchQuery, setSearchQuery] = useState('');
  const [expandedUnits, setExpandedUnits] = useState<Record<number, boolean>>({});

  const toggleUnitExpand = (unitId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedUnits(prev => ({
      ...prev,
      [unitId]: !prev[unitId],
    }));
  };

  const handleExpandAll = () => {
    const allIds: Record<number, boolean> = {};
    units.forEach(unit => {
      if (unit.id) {
        allIds[unit.id] = true;
      }
    });
    setExpandedUnits(allIds);
  };

  const handleCollapseAll = () => {
    const allIds: Record<number, boolean> = {};
    units.forEach(unit => {
      if (unit.id) {
        // Keep root unit (Kementerian) expanded, collapse everything below it
        allIds[unit.id] = unit.parent_id === null || unit.parent_id === undefined;
      }
    });
    setExpandedUnits(allIds);
  };

  const isAnyUnitExpanded = React.useMemo(() => {
    return units.some(unit => {
      const hasChildren = units.some(u => u.parent_id === unit.id);
      if (!hasChildren) return false;
      
      // Skip root units (Kementerian) since they are kept expanded by default/collapse-all
      if (unit.parent_id === null || unit.parent_id === undefined) return false;
      
      const isExpanded = searchQuery.trim() !== ''
        ? (expandedUnits[unit.id!] !== false)
        : (expandedUnits[unit.id!] !== undefined ? expandedUnits[unit.id!] : false);
      return isExpanded;
    });
  }, [units, expandedUnits, searchQuery]);
  const [expandedSasaran, setExpandedSasaran] = useState<Record<string, boolean>>({});

  const toggleSasaranExpand = (sasaran: string) => {
    setExpandedSasaran(prev => ({
      ...prev,
      [sasaran]: !prev[sasaran],
    }));
  };

  // Automatically expand selected unit's ancestors when selected unit changes
  useEffect(() => {
    if (selectedUnit && selectedUnit.id) {
      const ancestors: number[] = [];
      let currentId: number | undefined = selectedUnit.id;
      
      while (currentId) {
        const currentUnit = units.find(u => u.id === currentId);
        if (currentUnit && currentUnit.parent_id) {
          ancestors.push(currentUnit.parent_id);
          currentId = currentUnit.parent_id;
        } else {
          break;
        }
      }
      
      if (ancestors.length > 0) {
        setExpandedUnits(prev => {
          const next = { ...prev };
          let changed = false;
          ancestors.forEach(id => {
            if (!next[id]) {
              next[id] = true;
              changed = true;
            }
          });
          return changed ? next : prev;
        });
      }
    }
  }, [selectedUnit, units]);

  // Live timer for active (processing) step in AI PK autofill
  useEffect(() => {
    const activeStepIdx = pkAutofillSteps.findIndex(s => s.status === 'processing');
    if (activeStepIdx !== -1) {
      setActiveStepElapsedTime(0);
      const start = performance.now();
      const interval = setInterval(() => {
        setActiveStepElapsedTime((performance.now() - start) / 1000);
      }, 100);
      return () => clearInterval(interval);
    } else {
      setActiveStepElapsedTime(0);
    }
  }, [pkAutofillSteps]);

  const [showPanel, setShowPanel] = useState<'sasaran' | 'pk' | null>(null);
  const pkAutofillInputRef = React.useRef<HTMLInputElement | null>(null);

  const effectiveSasaranOptions = React.useMemo(() => {
    const options = [...pkSasaranOptions];
    const selected = selectedPkSasaran.trim();
    if (selected && !options.some(opt => opt.sasaran_strategis === selected)) {
      options.unshift({
        id: `legacy-${selected}`,
        unit_id: selectedUnit?.id || 0,
        sasaran_strategis: selected,
        year: selectedYear,
        created_at: '',
        updated_at: '',
      });
    }
    return options;
  }, [pkSasaranOptions, selectedPkSasaran, selectedUnit?.id, selectedYear]);

  useEffect(() => {
    fetchUnits();
  }, [selectedYear]);

  const getPkStepStyles = (status: PkAutofillStepStatus) => {
    if (status === 'success') {
      return {
        card: 'border-emerald-200 bg-emerald-50/70',
        badge: 'bg-emerald-500 text-white',
        bar: 'bg-emerald-500',
        title: 'text-emerald-900',
      };
    }
    if (status === 'processing') {
      return {
        card: 'border-blue-200 bg-blue-50/70',
        badge: 'bg-blue-500 text-white',
        bar: 'bg-blue-500',
        title: 'text-blue-900',
      };
    }
    if (status === 'error') {
      return {
        card: 'border-red-200 bg-red-50/70',
        badge: 'bg-red-500 text-white',
        bar: 'bg-red-500',
        title: 'text-red-900',
      };
    }
    return {
      card: 'border-slate-200 bg-slate-50',
      badge: 'bg-slate-300 text-slate-700',
      bar: 'bg-slate-300',
      title: 'text-slate-700',
    };
  };

  const closePkAutofillModal = () => {
    if (isPkAutofilling) return;
    setPkAutofillModal(prev => ({ ...prev, isOpen: false }));
    setSelectedAutofillFiles([]);
  };

  const fetchUnits = async () => {
    try {
      setLoading(true);
      const [unitsData, pkCountsData] = await Promise.all([
        getUnits(selectedYear),
        getPKSummary(selectedYear),
      ]);
      setUnits(unitsData);
      setPkCounts(pkCountsData);
    } catch {
      setError('Gagal memuat data unit.');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectUnit = async (unit: Unit) => {
    setSelectedUnit(unit);
    setPkSasaranStrategisInput('');
    setSelectedPkSasaran('');
    setPkIndikatorKinerja('');
    setPkTarget('');
    setIsEditingPk(null);
    setExpandedSasaran({});
    await Promise.all([fetchPks(unit.id!), fetchPkSasaran(unit.id!)]);
    // Refresh counts after selecting (to ensure sync if updated elsewhere)
    fetchPkCounts();
  };

  const fetchPkCounts = async () => {
    const counts = await getPKSummary(selectedYear);
    setPkCounts(counts);
  };

  const fetchPks = async (unitId: number) => {
    try {
      setLoadingPks(true);
      const data = await getUnitPKs(unitId, selectedYear);
      setPks(data);
    } catch (err) {
      console.error(err);
    } finally {
      setLoadingPks(false);
    }
  };

  const fetchPkSasaran = async (unitId: number) => {
    try {
      const data = await getUnitPKSasaran(unitId, selectedYear);
      setPkSasaranOptions(data);
    } catch (err) {
      console.error(err);
      setPkSasaranOptions([]);
    }
  };

  const parseAiJsonResponse = (responseText: string) => {
    const cleaned = responseText
      .replace(/```json/gi, '```')
      .replace(/```/g, '')
      .trim();

    try {
      return JSON.parse(cleaned);
    } catch {
      // fallback to scanning the first valid JSON object
    }

    let start = -1;
    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = 0; i < cleaned.length; i += 1) {
      const ch = cleaned[i];

      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }

      if (ch === '"') {
        inString = true;
        continue;
      }

      if (ch === '{') {
        if (depth === 0) start = i;
        depth += 1;
        continue;
      }

      if (ch === '}') {
        depth -= 1;
        if (depth === 0 && start >= 0) {
          const candidate = cleaned.slice(start, i + 1);
          try {
            return JSON.parse(candidate);
          } catch {
            start = -1;
          }
        }
      }
    }

    throw new Error('Respons AI tidak valid.');
  };

  const normalizePkImportItems = (
    raw: any
  ): {
    items: Array<{ sasaran_strategis: string; indikator_kinerja: string; target: string }>;
    skippedIncompleteCount: number;
    skippedDuplicateCount: number;
  } => {
    const pick = (obj: any, keys: string[]) => {
      for (const key of keys) {
        const value = obj?.[key];
        if (typeof value === 'string' && value.trim()) {
          return value.trim();
        }
      }
      return '';
    };

    const candidates = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.items)
        ? raw.items
        : Array.isArray(raw?.data)
          ? raw.data
          : Array.isArray(raw?.pks)
            ? raw.pks
            : Array.isArray(raw?.pk_list)
              ? raw.pk_list
              : Array.isArray(raw?.daftar_pk)
                ? raw.daftar_pk
                : raw && typeof raw === 'object'
                  ? [raw]
                  : [];

    const results: Array<{ sasaran_strategis: string; indikator_kinerja: string; target: string }> =
      [];
    const seen = new Set<string>();
    let skippedIncompleteCount = 0;
    let skippedDuplicateCount = 0;

    candidates.forEach((item: any) => {
      if (!item || typeof item !== 'object') return;

      const sasaran = pick(item, [
        'sasaran_strategis',
        'sasaranStrategis',
        'sasaran',
        'sasaran_pk',
      ]);
      const indikator = pick(item, ['indikator_kinerja', 'indikatorKinerja', 'indikator', 'iku']);
      const target = pick(item, [
        'target_nilai_indikator',
        'target',
        'nilai_target',
        'target_nilai',
      ]);

      if (!sasaran || !indikator || !target) {
        skippedIncompleteCount += 1;
        return;
      }

      const key = `${sasaran.toLowerCase()}|||${indikator.toLowerCase()}`;
      if (seen.has(key)) {
        skippedDuplicateCount += 1;
        return;
      }
      seen.add(key);

      results.push({
        sasaran_strategis: sasaran,
        indikator_kinerja: indikator,
        target,
      });
    });

    return {
      items: results,
      skippedIncompleteCount,
      skippedDuplicateCount,
    };
  };

  const handleAutofillPkFromDocuments = async (files: File[]) => {
    if (!selectedUnit?.id) return;

    setIsPkAutofilling(true);
    setPkAutofillSteps([{ label: 'Mengekstrak teks dokumen...', status: 'processing' }]);
    setPkAutofillModal({
      isOpen: true,
      status: 'processing',
      title: 'Memproses Impor PK dengan AI',
      message:
        'Sistem sedang mengekstrak teks dokumen dan menganalisis pasangan sasaran strategis serta indikator.',
      model: '',
    });

    const totalStart = performance.now();
    let stepStartTime = performance.now();

    try {
      const { extractTextFromFile } = await import('@/utils/documentExtractor');
      let combinedText = '';
      for (const file of files) {
        const extractedText = await extractTextFromFile(file, {
          ocrFallbackMinChars: 100,
          maxPdfOcrPages: 6,
        });
        combinedText += `\n--- Dokumen: ${file.name} ---\n${extractedText}\n`;
      }

      const extractedChars = combinedText.replace(/\s+/g, '').length;
      if (extractedChars < 100) {
        throw new Error(
          'Teks dokumen terlalu sedikit untuk dianalisis. Gunakan dokumen yang lebih jelas.'
        );
      }
      const extDuration = (performance.now() - stepStartTime) / 1000;
      setPkAutofillSteps(prev => {
        const nextSteps = prev.map((step, idx) =>
          idx === 0
            ? {
                ...step,
                status: 'success' as const,
                detail: `Ekstraksi selesai dari ${files.length} dokumen (${extractedChars} karakter terbaca).`,
                duration: extDuration,
              }
            : step
        );
        return [
          ...nextSteps,
          { label: 'Menganalisis dokumen dengan AI...', status: 'processing' as const },
        ];
      });
      stepStartTime = performance.now();

      const contextText = combinedText.substring(0, 18000);
      const prompt = `
Saya memiliki teks dokumen PK berikut:

${contextText}

            Ekstrak SEMUA pasangan berikut dari dokumen PK:
            1) Sasaran Strategis
            2) Indikator Kinerja
            3) Target Nilai Indikator

            Satu indikator harus menjadi satu item terpisah.

            Kembalikan JSON valid SAJA dengan format:
            {
              "items": [
                {
                  "sasaran_strategis": "Meningkatnya kualitas koordinasi",
                  "indikator_kinerja": "Persentase rekomendasi ditindaklanjuti",
                  "target_nilai_indikator": "85%"
                }
              ]
            }

            Aturan:
            - Kembalikan JSON valid SAJA (tanpa markdown).
            - Ulangi nilai "sasaran_strategis" untuk setiap indikator dalam sasaran yang sama.
            - Hanya masukkan item yang memiliki ketiga nilai di atas.
            - SANGAT PENTING: Ekstrak teks untuk "sasaran_strategis", "indikator_kinerja", dan "target_nilai_indikator" SAMA PERSIS (verbatim) sesuai yang tertulis di dokumen. Jangan mengubah kata, jangan menyingkat, jangan memparafrase, jangan memperbaiki kesalahan ejaan (typo), dan jangan menerjemahkannya.
            `.trim();

      const aiResponse = await fetchAiResponse([{ role: 'user', content: prompt }], user?.id, selectedProviderId);
      const aiModelUsed = getLastSuccessfulModel() || 'backend-model';
      setPkAutofillModal(prev => ({ ...prev, model: aiModelUsed }));
      const parsed = parseAiJsonResponse(aiResponse);
      const normalizedResult = normalizePkImportItems(parsed);
      const items = normalizedResult.items;
      const aiDuration = (performance.now() - stepStartTime) / 1000;
      if (items.length === 0) {
        setPkAutofillSteps(prev =>
          prev.map((step, idx) =>
            idx === 1
              ? {
                  ...step,
                  status: 'error',
                  detail: 'AI tidak menemukan pasangan sasaran strategis dan indikator yang valid.',
                  duration: aiDuration,
                }
              : step
          )
        );
        setPkAutofillModal(prev => ({
          ...prev,
          status: 'info',
          title: 'Data PK Tidak Ditemukan',
          message:
            'AI tidak menemukan pasangan sasaran strategis, indikator, dan target nilai yang valid dari dokumen.',
        }));
        setToast({
          title: 'Data PK Tidak Ditemukan',
          lines: [
            'AI tidak menemukan pasangan sasaran strategis, indikator, dan target nilai yang valid.',
          ],
          variant: 'info',
        });
        return;
      }
      setPkAutofillSteps(prev => {
        const nextSteps = prev.map((step, idx) =>
          idx === 1
            ? {
                ...step,
                status: 'success' as const,
                detail: `AI menemukan ${items.length} pasangan kandidat.`,
                duration: aiDuration,
              }
            : step
        );
        return [
          ...nextSteps,
          { label: 'Menyimpan data PK ke database...', status: 'processing' as const },
        ];
      });
      stepStartTime = performance.now();

      const normalizeText = (value: string) => value.trim().toLowerCase();
      const sasaranSet = new Set(
        pkSasaranOptions.map(option => normalizeText(option.sasaran_strategis))
      );
      const indicatorSet = new Set(
        pks.map(
          pk =>
            `${normalizeText(pk.sasaran_strategis || '')}|||${normalizeText(pk.indikator_kinerja || '')}`
        )
      );

      let addedSasaranCount = 0;
      let addedPkCount = 0;
      let duplicateCount = normalizedResult.skippedDuplicateCount;
      let incompleteCount = normalizedResult.skippedIncompleteCount;
      let failedCount = 0;

      for (const item of items) {
        const sasaranKey = normalizeText(item.sasaran_strategis);
        const indicatorKey = `${sasaranKey}|||${normalizeText(item.indikator_kinerja)}`;

        if (indicatorSet.has(indicatorKey)) {
          duplicateCount += 1;
          continue;
        }

        if (!sasaranSet.has(sasaranKey)) {
          const savedSasaran = await addUnitPKSasaran(
            selectedUnit.id,
            item.sasaran_strategis,
            selectedYear
          );
          if (savedSasaran) {
            sasaranSet.add(sasaranKey);
            addedSasaranCount += 1;
          }
        }

        const savedPk = await addUnitPK(selectedUnit.id, {
          sasaran_strategis: item.sasaran_strategis,
          indikator_kinerja: item.indikator_kinerja,
          target: item.target,
          year: selectedYear,
        });

        if (savedPk) {
          indicatorSet.add(indicatorKey);
          addedPkCount += 1;
        } else {
          failedCount += 1;
        }
      }

      await Promise.all([
        fetchPkSasaran(selectedUnit.id),
        fetchPks(selectedUnit.id),
        fetchPkCounts(),
      ]);

      const dbDuration = (performance.now() - stepStartTime) / 1000;
      const totalDuration = (performance.now() - totalStart) / 1000;

      if (addedPkCount === 0) {
        setPkAutofillSteps(prev =>
          prev.map((step, idx) =>
            idx === 2
              ? {
                  ...step,
                  status: 'error',
                  detail:
                    failedCount > 0
                      ? `${failedCount} indikator gagal disimpan.`
                      : `${duplicateCount} indikator duplikat dan ${incompleteCount} item tidak lengkap.`,
                  duration: dbDuration,
                }
              : step
          )
        );
        setPkAutofillModal(prev => ({
          ...prev,
          status: 'info',
          title: 'Impor PK Tidak Menambah Data',
          message:
            failedCount > 0
              ? 'Tidak ada indikator baru yang berhasil disimpan.'
              : 'Semua indikator terdeteksi sebagai duplikat.',
        }));
        setToast({
          title: 'Impor PK Tidak Menambah Data',
          lines: [
            `${duplicateCount} indikator duplikat dilewati.`,
            incompleteCount > 0
              ? `${incompleteCount} item dilewati karena sasaran/indikator/target tidak lengkap.`
              : 'Semua item AI memiliki pasangan sasaran, indikator, dan target.',
            failedCount > 0
              ? `${failedCount} indikator gagal disimpan.`
              : 'Tidak ada indikator baru yang bisa disimpan.',
            `Total waktu: ${totalDuration.toFixed(1)}s`,
          ],
          variant: duplicateCount > 0 ? 'info' : 'error',
        });
        return;
      }

      setPkAutofillSteps(prev =>
        prev.map((step, idx) =>
          idx === 2
            ? {
                ...step,
                status: 'success',
                detail: `${addedPkCount} indikator berhasil disimpan (${addedSasaranCount} sasaran baru).`,
                duration: dbDuration,
              }
            : step
        )
      );
      setPkAutofillModal(prev => ({
        ...prev,
        status: 'success',
        title: 'Impor PK Berhasil',
        message: `${addedPkCount} indikator PK berhasil ditambahkan dari dokumen.`,
      }));
      setToast({
        title: 'Impor PK Berhasil',
        lines: [
          `${addedPkCount} indikator PK ditambahkan.`,
          `${addedSasaranCount} sasaran strategis baru dibuat.`,
          duplicateCount > 0
            ? `${duplicateCount} indikator duplikat dilewati.`
            : 'Tidak ada duplikasi indikator.',
          incompleteCount > 0
            ? `${incompleteCount} item dilewati karena sasaran/indikator/target tidak lengkap.`
            : 'Semua item AI lengkap (sasaran, indikator, target).',
          failedCount > 0
            ? `${failedCount} indikator gagal disimpan.`
            : 'Semua indikator baru berhasil disimpan.',
          `Total waktu: ${totalDuration.toFixed(1)}s`,
          `Model: ${getLastSuccessfulModel() || 'backend-model'}`,
        ],
        variant: 'success',
      });
    } catch (err) {
      console.error('Failed to autofill PK from document:', err);
      const message =
        err instanceof Error ? err.message : 'Terjadi kesalahan saat memproses dokumen.';
      const errDuration = (performance.now() - stepStartTime) / 1000;
      const totalDuration = (performance.now() - totalStart) / 1000;
      setPkAutofillSteps(prev => {
        let targetIndex = -1;
        for (let i = prev.length - 1; i >= 0; i -= 1) {
          if (prev[i].status === 'processing') {
            targetIndex = i;
            break;
          }
        }
        if (targetIndex < 0) return prev;
        return prev.map((step, idx) =>
          idx === targetIndex ? { ...step, status: 'error', detail: message, duration: errDuration } : step
        );
      });
      setPkAutofillModal(prev => ({
        ...prev,
        status: 'error',
        title: 'Gagal Impor PK dari Dokumen',
        message,
      }));
      setToast({
        title: 'Gagal Impor PK dari Dokumen',
        lines: [message, `Total waktu: ${totalDuration.toFixed(1)}s`],
        variant: 'error',
      });
    } finally {
      setIsPkAutofilling(false);
    }
  };

  const handlePkAutofillFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (files.length === 0) return;
    setSelectedAutofillFiles(prev => [...prev, ...files]);
  };

  const handleRemoveAutofillFile = (index: number) => {
    setSelectedAutofillFiles(prev => prev.filter((_, i) => i !== index));
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = () => {
    setIsDragging(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files || []);
    if (files.length > 0) {
      setSelectedAutofillFiles(prev => [...prev, ...files]);
    }
  };

  const handleAddSasaranStrategis = async () => {
    if (!selectedUnit?.id || !pkSasaranStrategisInput.trim()) return;
    try {
      const saved = await addUnitPKSasaran(
        selectedUnit.id,
        pkSasaranStrategisInput.trim(),
        selectedYear
      );
      if (!saved) {
        setToast({
          title: 'Gagal Menyimpan Sasaran Strategis',
          lines: ['Silakan coba lagi.'],
          variant: 'error',
        });
        return;
      }
      await fetchPkSasaran(selectedUnit.id);
      setSelectedPkSasaran(saved.sasaran_strategis);
      setPkSasaranStrategisInput('');
      setToast({
        title: 'Sasaran Strategis Ditambahkan',
        lines: ['Data sasaran strategis berhasil disimpan.'],
        variant: 'success',
      });
    } catch (err) {
      console.error('Failed to add sasaran strategis:', err);
      setToast({
        title: 'Gagal Menyimpan Sasaran Strategis',
        lines: ['Silakan coba lagi.'],
        variant: 'error',
      });
    }
  };

  const handleStartEditSasaran = (option: UnitPKSasaran) => {
    setEditingSasaranId(option.id);
    setEditingSasaranValue(option.sasaran_strategis);
  };

  const handleCancelEditSasaran = () => {
    setEditingSasaranId(null);
    setEditingSasaranValue('');
  };

  const handleSaveEditSasaran = async () => {
    if (!editingSasaranId || !selectedUnit?.id || !editingSasaranValue.trim()) return;
    try {
      const updated = await updateUnitPKSasaran(editingSasaranId, editingSasaranValue.trim());
      if (!updated) {
        setToast({
          title: 'Gagal Memperbarui Sasaran Strategis',
          lines: ['Silakan coba lagi.'],
          variant: 'error',
        });
        return;
      }
      const previousSelected = selectedPkSasaran;
      await Promise.all([fetchPkSasaran(selectedUnit.id), fetchPks(selectedUnit.id)]);
      if (previousSelected && previousSelected !== updated.sasaran_strategis) {
        setSelectedPkSasaran(updated.sasaran_strategis);
      }
      handleCancelEditSasaran();
      setToast({
        title: 'Sasaran Strategis Diperbarui',
        lines: ['Perubahan sasaran strategis berhasil disimpan.'],
        variant: 'success',
      });
    } catch (err) {
      console.error('Failed to update sasaran strategis:', err);
      setToast({
        title: 'Gagal Memperbarui Sasaran Strategis',
        lines: ['Silakan coba lagi.'],
        variant: 'error',
      });
    }
  };

  const handleDeleteSasaran = async () => {
    if (!deleteSasaranId || !selectedUnit?.id) return;
    try {
      const ok = await deleteUnitPKSasaran(deleteSasaranId);
      if (!ok) {
        setToast({
          title: 'Gagal Menghapus Sasaran Strategis',
          lines: ['Silakan coba lagi.'],
          variant: 'error',
        });
        return;
      }
      const deletedOption = pkSasaranOptions.find(opt => opt.id === deleteSasaranId);
      await Promise.all([
        fetchPkSasaran(selectedUnit.id),
        fetchPks(selectedUnit.id),
        fetchPkCounts(),
      ]);
      if (deletedOption && selectedPkSasaran === deletedOption.sasaran_strategis) {
        setSelectedPkSasaran('');
      }
      setDeleteSasaranId(null);
      setToast({
        title: 'Sasaran Strategis Dihapus',
        lines: ['Data sasaran strategis berhasil dihapus.'],
        variant: 'success',
      });
    } catch (err) {
      console.error('Failed to delete sasaran strategis:', err);
      setToast({
        title: 'Gagal Menghapus Sasaran Strategis',
        lines: ['Silakan coba lagi.'],
        variant: 'error',
      });
    }
  };

  const handleSavePk = async () => {
    if (
      !selectedUnit?.id ||
      !selectedPkSasaran.trim() ||
      !pkIndikatorKinerja.trim() ||
      !pkTarget.trim()
    )
      return;

    try {
      const payload = {
        sasaran_strategis: selectedPkSasaran.trim(),
        indikator_kinerja: pkIndikatorKinerja.trim(),
        target: pkTarget.trim(),
        year: isEditingPk ? pkYear : selectedYear,
      };

      if (isEditingPk) {
        await updateUnitPK(isEditingPk.id, payload);
      } else {
        // When adding new, use the currently selected filter year
        await addUnitPK(selectedUnit.id, payload);
      }
      // Refresh the list for the current filtered year
      await fetchPks(selectedUnit.id);
      await fetchPkCounts(); // Refresh counts
      // Reset form
      setSelectedPkSasaran('');
      setPkIndikatorKinerja('');
      setPkTarget('');
      setIsEditingPk(null);
      setToast({
        title: isEditingPk ? 'Data PK Diperbarui' : 'Data PK Ditambahkan',
        lines: ['Perubahan data PK berhasil disimpan.'],
        variant: 'success',
      });
    } catch (err) {
      console.error('Failed to save PK:', err);
      setToast({
        title: 'Gagal Menyimpan Data PK',
        lines: ['Silakan coba lagi.'],
        variant: 'error',
      });
    }
  };

  const handleEditClick = (pk: UnitPK) => {
    const legacyParts = (pk.narrative || '')
      .split('|')
      .map(part => part.trim())
      .filter(Boolean);

    setIsEditingPk(pk);
    setSelectedPkSasaran(pk.sasaran_strategis || legacyParts[0] || '');
    setPkIndikatorKinerja(pk.indikator_kinerja || legacyParts[1] || '');
    setPkTarget(pk.target || legacyParts[2] || '');
    setPkYear(pk.year || selectedYear);
    setShowPanel('pk');
  };

  const handleCancelEdit = () => {
    setIsEditingPk(null);
    setSelectedPkSasaran('');
    setPkIndikatorKinerja('');
    setPkTarget('');
    setPkYear(selectedYear);
  };

  const handleDeletePk = async () => {
    if (deletePkId && selectedUnit?.id) {
      try {
        await deleteUnitPK(deletePkId);
        await fetchPks(selectedUnit.id);
        await fetchPkCounts(); // Refresh counts
        setDeletePkId(null);
        setToast({
          title: 'Data PK Dihapus',
          lines: ['Data PK berhasil dihapus.'],
          variant: 'success',
        });
      } catch (err) {
        console.error('Failed to delete PK:', err);
        setToast({
          title: 'Gagal Menghapus PK',
          lines: ['Silakan coba lagi.'],
          variant: 'error',
        });
      }
    }
  };

  // Helper to organize units hierarchically
  const getHierarchicalUnits = () => {
    const unitMap = new Map<number, Unit & { children: Unit[] }>();
    const roots: (Unit & { children: Unit[] })[] = [];

    // First pass: create map entries
    units.forEach(unit => {
      if (unit.id) {
        unitMap.set(unit.id, { ...unit, children: [] });
      }
    });

    // Second pass: link children to parents
    units.forEach(unit => {
      const node = unit.id ? unitMap.get(unit.id) : null;
      if (node) {
        if (unit.parent_id && unitMap.has(unit.parent_id)) {
          unitMap.get(unit.parent_id)!.children.push(node);
        } else {
          roots.push(node);
        }
      }
    });

    return roots;
  };

  // Filter Logic
  const filterUnits = (roots: (Unit & { children: Unit[] })[]): (Unit & { children: Unit[] })[] => {
    if (!searchQuery.trim()) return roots;

    const lowerQuery = searchQuery.toLowerCase();

    const filterNode = (
      node: Unit & { children: Unit[] }
    ): (Unit & { children: Unit[] }) | null => {
      const children = (node.children || [])
        .map(child => filterNode(child as Unit & { children: Unit[] }))
        .filter((child): child is Unit & { children: Unit[] } => child !== null);

      const isMatch = node.name.toLowerCase().includes(lowerQuery);

      if (isMatch || children.length > 0) {
        return { ...node, children };
      }
      return null;
    };

    return roots
      .map(root => filterNode(root))
      .filter((root): root is Unit & { children: Unit[] } => root !== null);
  };

  const renderUnitItem = (unit: Unit, level: number = 0) => {
    const count = unit.id ? pkCounts[unit.id] || 0 : 0;
    const hasChildren = unit.children && unit.children.length > 0;

    const isExpanded = searchQuery.trim() !== ''
      ? (expandedUnits[unit.id!] !== false)
      : (expandedUnits[unit.id!] !== undefined ? expandedUnits[unit.id!] : level === 0);

    return (
      <React.Fragment key={unit.id}>
        <div className="flex items-center w-full group relative py-0.5">
          {hasChildren ? (
            <button
              type="button"
              onClick={(e) => toggleUnitExpand(unit.id!, e)}
              className="flex items-center justify-center w-6 h-6 rounded-md hover:bg-slate-200/80 dark:hover:bg-slate-800 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 transition-colors mr-1 z-10"
              title={isExpanded ? 'Collapse' : 'Expand'}
            >
              <svg
                className={`w-3.5 h-3.5 transition-transform duration-200 ${isExpanded ? 'transform rotate-90' : ''}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M9 5l7 7-7 7" />
              </svg>
            </button>
          ) : (
            <div className="w-6 mr-1" />
          )}
          <button
            type="button"
            onClick={() => handleSelectUnit(unit)}
            className={`flex-1 text-left px-3 py-2 rounded-lg text-sm transition-colors flex items-center justify-between min-w-0 ${
              selectedUnit?.id === unit.id
                ? 'bg-blue-50/90 text-blue-700 ring-1 ring-blue-200/80 shadow-sm dark:bg-blue-500/10 dark:text-blue-200 dark:ring-blue-500/20'
                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className={`truncate ${level === 0 ? 'font-semibold' : ''}`} title={unit.name}>
                {unit.name}
              </span>
              {count > 0 && (
                <span className="rounded bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800 dark:bg-blue-500/15 dark:text-blue-200 flex-shrink-0">
                  {count}
                </span>
              )}
            </div>

            <svg
              className={`w-4 h-4 flex-shrink-0 ml-2 ${selectedUnit?.id === unit.id ? 'opacity-100 text-blue-600 dark:text-blue-400' : 'opacity-0'}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
            </svg>
          </button>
        </div>
        {hasChildren && isExpanded && (
          <div className="ml-[11px] border-l border-slate-200/70 pl-2 dark:border-slate-800 space-y-0.5 mt-0.5 mb-0.5">
            {unit.children!.map(child => renderUnitItem(child, level + 1))}
          </div>
        )}
      </React.Fragment>
    );
  };

  const renderUnitList = () => {
    const hierarchicalUnits = getHierarchicalUnits();
    const filteredUnits = filterUnits(hierarchicalUnits);

    return (
      <div className="space-y-1">
        {filteredUnits.length > 0 ? (
          filteredUnits.map(unit => renderUnitItem(unit))
        ) : (
          <div className="p-4 text-center text-sm text-slate-500 dark:text-slate-400">
            Tidak ada unit yang cocok.
          </div>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="app-page flex items-center justify-center px-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white/85 px-8 py-10 text-center shadow-xl shadow-slate-900/5 dark:border-slate-800 dark:bg-slate-900/80">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-b-2 border-blue-600 dark:border-blue-400"></div>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">Memuat data unit...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app-page mx-auto max-w-[1400px] p-4 sm:p-6">
      <AppToast
        open={Boolean(toast)}
        title={toast?.title || ''}
        lines={toast?.lines || []}
        variant={toast?.variant || 'info'}
        onClose={() => setToast(null)}
      />

      {/* Header */}
      <div className="app-surface mb-6 flex flex-col items-start justify-between gap-4 rounded-2xl px-5 py-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">
            Admin
          </p>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100">Kelola PK Unit</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Manajemen Perjanjian Kinerja (PK) per Unit Kerja Tahun {selectedYear}.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <select
              value={selectedYear}
              onChange={e => setSelectedYear(Number(e.target.value))}
              className="app-surface-subtle appearance-none rounded-full px-4 py-2 pr-8 text-sm font-semibold text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-blue-500 dark:text-white"
            >
              {availableYears.map(year => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </select>
            <svg
              className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 pointer-events-none text-gray-500 dark:text-slate-400"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
            </svg>
          </div>

          <button
            onClick={() => navigate('/dashboard')}
            className="rounded-lg border border-slate-200/80 bg-white/80 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-blue-200 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:text-blue-300"
          >
            Kembali ke Dashboard
          </button>
        </div>
      </div>

      <div className="flex min-h-[620px] h-[calc(100vh-190px)] flex-col gap-6 lg:flex-row">
        {/* Sidebar: Unit List */}
        <div className="app-surface flex flex-col overflow-hidden rounded-2xl lg:w-[34%]">
          <div className="app-surface-subtle border-b p-4">
            <div className="flex items-center justify-between mb-3">
              <h3 className="font-semibold text-slate-700 dark:text-slate-200">
                Daftar Unit Kerja
              </h3>
              {isAnyUnitExpanded ? (
                <button
                  type="button"
                  onClick={handleCollapseAll}
                  className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 font-medium transition-colors cursor-pointer"
                >
                  Collapse All
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleExpandAll}
                  className="text-xs text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 font-medium transition-colors cursor-pointer"
                >
                  Expand All
                </button>
              )}
            </div>
            <div className="relative">
              <input
                type="text"
                placeholder="Cari unit kerja..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="app-input w-full rounded-lg py-2 pl-9 pr-4 text-sm transition-all"
              />
              <svg
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 dark:text-slate-500"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
                />
              </svg>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto p-2">{renderUnitList()}</div>
        </div>

        {/* Main: PK Content */}
        <div className="app-surface flex flex-col overflow-hidden rounded-2xl lg:w-[66%]">
          {!selectedUnit ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center text-slate-400 dark:text-slate-500">
              <svg
                className="mb-4 h-16 w-16 opacity-50"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={1}
                  d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
                />
              </svg>
              <p className="text-lg font-medium">Pilih Unit Kerja</p>
              <p className="text-sm">
                Pilih unit di sebelah kiri untuk mengelola Perjanjian Kinerja.
              </p>
            </div>
          ) : (
            <div className="flex h-full min-h-0 flex-1 flex-col">
              <div className="app-surface-subtle flex items-start justify-between border-b px-6 py-5">
                <div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                    {selectedUnit.name}
                  </h3>
                  <p className="text-sm text-slate-500 dark:text-slate-400">Tahun {selectedYear}</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-blue-100 px-2.5 py-1 text-xs font-semibold text-blue-700 dark:bg-blue-900/30 dark:text-blue-300">
                    {pkSasaranOptions.length} Sasaran
                  </span>
                  <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                    {pks.length} PK
                  </span>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50/60 p-6 dark:bg-slate-950/20">
                <div className="space-y-5">
                  <div className="app-surface rounded-2xl p-4">
                    <div className="mb-3 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                          Daftar PK
                        </h4>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          {pks.length} data
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => {
                            setSelectedAutofillFiles([]);
                            setPkAutofillSteps([]);
                            setPkAutofillModal({
                              isOpen: true,
                              status: 'setup',
                              title: 'Impor PK dengan AI',
                              message: 'Silakan pilih model AI dan unggah dokumen perjanjian kinerja.',
                              model: '',
                            });
                          }}
                          disabled={isPkAutofilling}
                          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                            isPkAutofilling
                              ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                              : 'bg-sky-100 text-sky-700 hover:bg-sky-200 dark:bg-sky-900/30 dark:text-sky-300 dark:hover:bg-sky-900/50'
                          } disabled:cursor-not-allowed disabled:opacity-70`}
                        >
                          <svg
                            className="w-3.5 h-3.5"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M12 4v16m8-8H4"
                            />
                          </svg>
                          {isPkAutofilling ? 'Memproses AI...' : 'Isi Otomatis AI'}
                        </button>
                        <input
                          ref={pkAutofillInputRef}
                          type="file"
                          className="hidden"
                          onChange={handlePkAutofillFileChange}
                          disabled={isPkAutofilling}
                          multiple
                          accept=".pdf,.docx,.xls,.xlsx,.pptx,.jpg,.jpeg,.png,.webp,.bmp"
                        />
                        <button
                          onClick={() => setShowPanel(showPanel === 'sasaran' ? null : 'sasaran')}
                          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                            showPanel === 'sasaran'
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                          }`}
                        >
                          <svg
                            className="w-3.5 h-3.5"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M12 4v16m8-8H4"
                            />
                          </svg>
                          Sasaran Strategis
                        </button>
                        <button
                          onClick={() => setShowPanel(showPanel === 'pk' ? null : 'pk')}
                          className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                            showPanel === 'pk'
                              ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                          }`}
                        >
                          <svg
                            className="w-3.5 h-3.5"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth={2}
                              d="M12 4v16m8-8H4"
                            />
                          </svg>
                          Tambah PK
                        </button>
                      </div>
                    </div>

                    {/* Collapsible: Sasaran Strategis */}
                    {showPanel === 'sasaran' && (
                      <div className="mb-4 rounded-lg border border-indigo-200 bg-indigo-50/50 p-4 dark:border-indigo-800 dark:bg-indigo-900/20">
                        <h4 className="mb-3 text-sm font-semibold text-indigo-700 dark:text-indigo-300">
                          Tambah Sasaran Strategis
                        </h4>
                        <div className="space-y-3">
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={pkSasaranStrategisInput}
                              onChange={e => setPkSasaranStrategisInput(e.target.value)}
                              placeholder="Masukkan Sasaran Strategis baru"
                              className="app-input w-full rounded-lg px-3 py-2 text-sm focus:border-indigo-500 focus:ring-indigo-500/20"
                            />
                            <button
                              onClick={handleAddSasaranStrategis}
                              disabled={!pkSasaranStrategisInput.trim()}
                              className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                            >
                              Simpan
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Collapsible: Tambah PK */}
                    {showPanel === 'pk' && (
                      <div className="mb-4 rounded-lg border border-blue-200 bg-blue-50/50 p-4 dark:border-blue-800 dark:bg-blue-900/20">
                        <h4 className="mb-3 text-sm font-semibold text-blue-700 dark:text-blue-300">
                          {isEditingPk ? 'Edit Indikator Kinerja & Target' : 'Tambah PK Baru'}
                        </h4>
                        <div className="space-y-3">
                          <select
                            value={selectedPkSasaran}
                            onChange={e => setSelectedPkSasaran(e.target.value)}
                            className="app-input w-full rounded-lg px-3 py-2 text-sm focus:border-blue-500 focus:ring-blue-500/20 disabled:opacity-60"
                            disabled={effectiveSasaranOptions.length === 0}
                          >
                            <option value="">Pilih Sasaran Strategis (wajib)</option>
                            {effectiveSasaranOptions.map(option => (
                              <option key={option.id} value={option.sasaran_strategis}>
                                {option.sasaran_strategis}
                              </option>
                            ))}
                          </select>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={pkIndikatorKinerja}
                              onChange={e => setPkIndikatorKinerja(e.target.value)}
                              placeholder="Indikator Kinerja"
                              className="app-input flex-1 rounded-lg px-3 py-2 text-sm focus:border-blue-500 focus:ring-blue-500/20"
                              disabled={effectiveSasaranOptions.length === 0}
                            />
                            <input
                              type="text"
                              value={pkTarget}
                              onChange={e => setPkTarget(e.target.value)}
                              placeholder="Target"
                              className="app-input w-32 rounded-lg px-3 py-2 text-sm focus:border-blue-500 focus:ring-blue-500/20"
                              disabled={effectiveSasaranOptions.length === 0}
                            />
                          </div>
                          {effectiveSasaranOptions.length === 0 && (
                            <p className="text-xs text-amber-600 dark:text-amber-400">
                              Simpan minimal satu Sasaran Strategis terlebih dahulu.
                            </p>
                          )}
                          <div className="flex justify-end gap-2">
                            {isEditingPk && (
                              <button
                                onClick={handleCancelEdit}
                                className="px-3 py-1.5 text-xs text-slate-600 transition-colors hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                              >
                                Batal
                              </button>
                            )}
                            <button
                              onClick={handleSavePk}
                              disabled={
                                !selectedPkSasaran.trim() ||
                                !pkIndikatorKinerja.trim() ||
                                !pkTarget.trim() ||
                                effectiveSasaranOptions.length === 0
                              }
                              className="flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
                            >
                              <svg
                                className="w-3.5 h-3.5"
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                              >
                                <path
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                  strokeWidth={2}
                                  d={isEditingPk ? 'M5 13l4 4L19 7' : 'M12 4v16m8-8H4'}
                                />
                              </svg>
                              {isEditingPk ? 'Simpan' : 'Tambah PK'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                    {loadingPks ? (
                      <div className="flex justify-center py-10">
                        <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-blue-600"></div>
                      </div>
                    ) : pks.length === 0 ? (
                      <div className="rounded-xl border-2 border-dashed border-slate-200/80 py-10 text-center dark:border-slate-700">
                        <p className="text-slate-500 dark:text-slate-400">
                          Belum ada data PK untuk unit ini.
                        </p>
                        <p className="mt-1 text-sm text-slate-400 dark:text-slate-500">
                          Gunakan form di atas untuk menambahkan.
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {(() => {
                          // Group PKs by sasaran_strategis
                          const grouped = new Map<string, UnitPK[]>();
                          pks.forEach(pk => {
                            const key = pk.sasaran_strategis || '(Tanpa Sasaran)';
                            if (!grouped.has(key)) grouped.set(key, []);
                            grouped.get(key)!.push(pk);
                          });

                          return Array.from(grouped.entries()).map(([sasaran, items], groupIdx) => {
                            const isExpanded = Boolean(expandedSasaran[sasaran]);
                            const matchingOption = pkSasaranOptions.find(opt => opt.sasaran_strategis === sasaran);

                            return (
                              <div key={sasaran} className="app-surface overflow-hidden rounded-2xl">
                                {/* Sasaran Strategis Header */}
                                {editingSasaranId && matchingOption && editingSasaranId === matchingOption.id ? (
                                  <div
                                    className="w-full border-b border-slate-200/80 bg-blue-50/70 px-4 py-3 dark:border-slate-700 dark:bg-blue-900/20 flex items-center gap-2"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <div className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700 dark:bg-blue-800 dark:text-blue-300">
                                      {groupIdx + 1}
                                    </div>
                                    <input
                                      type="text"
                                      value={editingSasaranValue}
                                      onChange={e => setEditingSasaranValue(e.target.value)}
                                      className="app-input flex-1 rounded px-3 py-1.5 text-sm bg-white dark:bg-slate-800"
                                      onClick={(e) => e.stopPropagation()}
                                    />
                                    <button
                                      type="button"
                                      onClick={handleSaveEditSasaran}
                                      className="rounded bg-blue-600 px-3 py-1.5 text-xs text-white hover:bg-blue-700 font-semibold transition-colors cursor-pointer"
                                    >
                                      Simpan
                                    </button>
                                    <button
                                      type="button"
                                      onClick={handleCancelEditSasaran}
                                      className="rounded bg-slate-200 px-3 py-1.5 text-xs text-slate-700 dark:bg-slate-700 dark:text-slate-100 hover:bg-slate-300 dark:hover:bg-slate-600 transition-colors cursor-pointer"
                                    >
                                      Batal
                                    </button>
                                  </div>
                                ) : (
                                  <div
                                    onClick={() => toggleSasaranExpand(sasaran)}
                                    className="w-full text-left border-b border-slate-200/80 bg-blue-50/70 px-4 py-3 dark:border-slate-700 dark:bg-blue-900/20 hover:bg-blue-100/60 dark:hover:bg-blue-900/40 transition-colors flex items-start gap-2 focus:outline-none cursor-pointer select-none"
                                  >
                                    <div className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-700 dark:bg-blue-800 dark:text-blue-300 mt-0.5">
                                      {groupIdx + 1}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                      <p className="text-xs font-medium text-blue-600 dark:text-blue-400 uppercase tracking-wide">
                                        Sasaran Strategis
                                      </p>
                                      <p className="mt-0.5 text-sm font-semibold text-slate-800 dark:text-gray-100 break-words whitespace-normal">
                                        {sasaran}
                                      </p>
                                    </div>
                                    <div className="flex items-center gap-2 flex-shrink-0 mt-0.5">
                                      {matchingOption && (
                                        <>
                                          {/* Edit Button */}
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              handleStartEditSasaran(matchingOption);
                                            }}
                                            className="rounded p-1 text-slate-400 hover:bg-blue-50 hover:text-blue-600 dark:text-slate-500 dark:hover:bg-blue-500/10 dark:hover:text-blue-300 transition-colors cursor-pointer"
                                            title="Edit Sasaran"
                                          >
                                            <svg
                                              className="w-3.5 h-3.5"
                                              fill="none"
                                              viewBox="0 0 24 24"
                                              stroke="currentColor"
                                            >
                                              <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                                              />
                                            </svg>
                                          </button>
                                          {/* Delete Button */}
                                          <button
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setDeleteSasaranId(matchingOption.id);
                                            }}
                                            className="rounded p-1 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:text-slate-500 dark:hover:bg-red-500/10 dark:hover:text-red-300 transition-colors cursor-pointer"
                                            title="Hapus Sasaran"
                                          >
                                            <svg
                                              className="w-3.5 h-3.5"
                                              fill="none"
                                              viewBox="0 0 24 24"
                                              stroke="currentColor"
                                            >
                                              <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                              />
                                            </svg>
                                          </button>
                                        </>
                                      )}
                                      <span className="rounded-full border border-slate-200 bg-white/90 px-2 py-0.5 text-xs text-slate-500 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-400">
                                        {items.length} IKU
                                      </span>
                                      <svg
                                        className={`w-4 h-4 text-slate-500 dark:text-slate-400 transition-transform duration-200 ${isExpanded ? 'transform rotate-90' : ''}`}
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke="currentColor"
                                      >
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                                      </svg>
                                    </div>
                                  </div>
                                )}
                                {/* Indikator Kinerja Items */}
                                {isExpanded && (
                                  <div className="divide-y divide-gray-100 dark:divide-slate-700">
                                    {items.map((pk, idx) => (
                                      <div
                                        key={pk.id}
                                        className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/70"
                                      >
                                        <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded bg-slate-100 text-[10px] font-bold text-slate-500 dark:bg-slate-700 dark:text-slate-400">
                                          {idx + 1}
                                        </span>
                                        <div className="flex-1 min-w-0 space-y-0.5">
                                          <p className="text-sm text-slate-800 dark:text-gray-200">
                                            <span className="font-mono text-xs text-blue-600 dark:text-blue-400 mr-1.5">
                                              {pk.indikator_code || '-'}
                                            </span>
                                            {pk.indikator_kinerja || '-'}
                                          </p>
                                          <p className="text-xs text-slate-500 dark:text-gray-400">
                                            Target:{' '}
                                            <span className="font-medium text-slate-700 dark:text-gray-300">
                                              {pk.target || '-'}
                                            </span>
                                          </p>
                                        </div>
                                        <div className="flex items-center gap-1 flex-shrink-0">
                                          <button
                                            onClick={() => handleEditClick(pk)}
                                            className="rounded-lg p-1.5 text-blue-600 transition-colors hover:bg-blue-50 dark:text-blue-400 dark:hover:bg-blue-900/30"
                                            title="Edit PK"
                                          >
                                            <svg
                                              className="w-3.5 h-3.5"
                                              fill="none"
                                              viewBox="0 0 24 24"
                                              stroke="currentColor"
                                            >
                                              <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                                              />
                                            </svg>
                                          </button>
                                          <button
                                            onClick={() => setDeletePkId(pk.id)}
                                            className="rounded-lg p-1.5 text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/30"
                                            title="Hapus PK"
                                          >
                                            <svg
                                              className="w-3.5 h-3.5"
                                              fill="none"
                                              viewBox="0 0 24 24"
                                              stroke="currentColor"
                                            >
                                              <path
                                                strokeLinecap="round"
                                                strokeLinejoin="round"
                                                strokeWidth={2}
                                                d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                                              />
                                            </svg>
                                          </button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                              </div>
                            );
                          });
                        })()}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {pkAutofillModal.isOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <div
            className="app-overlay fixed inset-0 transition-opacity"
            onClick={closePkAutofillModal}
          ></div>
          <div className="app-modal relative w-full max-w-lg overflow-hidden rounded-2xl shadow-2xl animate-in fade-in zoom-in-95 duration-200">
            <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-cyan-500 via-blue-500 to-indigo-500"></div>
            <div className="p-6">
              <div className="mb-3 flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-full ${
                      pkAutofillModal.status === 'setup'
                        ? 'bg-violet-500 text-white'
                        : pkAutofillModal.status === 'success'
                          ? 'bg-emerald-500 text-white'
                          : pkAutofillModal.status === 'error'
                            ? 'bg-red-500 text-white'
                            : pkAutofillModal.status === 'processing'
                              ? 'bg-blue-500 text-white'
                              : 'bg-slate-400 text-white'
                    }`}
                  >
                    {pkAutofillModal.status === 'setup' && (
                      <svg
                        className="h-5 w-5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M9.813 15.904L9 21l-.813-5.096L3 15l5.096-.813L9 9l.813 5.096L15 15l-5.187.904zM18 10.5l-.375-2.625L15 7.5l2.625-.375L18 4.5l.375 2.625L21 7.5l-2.625.375L18 10.5z"
                        />
                      </svg>
                    )}
                    {pkAutofillModal.status === 'success' && (
                      <svg
                        className="h-5 w-5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                      </svg>
                    )}
                    {pkAutofillModal.status === 'processing' && (
                      <svg
                        className="h-5 w-5 animate-spin"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                      >
                        <circle
                          className="opacity-25"
                          cx="12"
                          cy="12"
                          r="10"
                          strokeWidth="3"
                        ></circle>
                        <path
                          className="opacity-90"
                          strokeWidth="3"
                          strokeLinecap="round"
                          d="M4 12a8 8 0 018-8"
                        ></path>
                      </svg>
                    )}
                    {pkAutofillModal.status === 'error' && (
                      <svg
                        className="h-5 w-5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M12 9v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                        />
                      </svg>
                    )}
                    {pkAutofillModal.status === 'info' && (
                      <svg
                        className="h-5 w-5"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          d="M13 16h-1v-4h-1m1-4h.01M12 22a10 10 0 100-20 10 10 0 000 20z"
                        />
                      </svg>
                    )}
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-slate-900">
                      {pkAutofillModal.title}
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {pkAutofillModal.status === 'setup'
                        ? 'Konfigurasi model AI & unggah dokumen'
                        : 'Progress pemrosesan AI real-time'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closePkAutofillModal}
                  className="text-slate-400 transition-colors hover:text-slate-600 disabled:cursor-not-allowed disabled:opacity-60 dark:text-slate-500 dark:hover:text-slate-200"
                  disabled={isPkAutofilling}
                >
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </button>
              </div>

              <div className="mt-3 space-y-4 text-sm text-slate-700 dark:text-slate-200">
                {pkAutofillModal.status === 'setup' ? (
                  <div className="space-y-4">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {pkAutofillModal.message}
                    </p>
                    
                    {activeProviders && activeProviders.length > 0 && (
                      <div className="space-y-1.5">
                        <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                          Pilih Model AI
                        </label>
                        <select
                          value={selectedProviderId || ''}
                          onChange={e => setSelectedProviderId(e.target.value ? Number(e.target.value) : null)}
                          className="w-full text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-3 py-2 outline-none text-slate-700 dark:text-slate-200 shadow-sm focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
                        >
                          <option value="">Default (Prioritas)</option>
                          {activeProviders.map(p => (
                            <option key={p.id} value={p.id}>
                              {p.provider_type === 'openrouter' ? 'OpenRouter' : (p.provider_type ? p.provider_type.charAt(0).toUpperCase() + p.provider_type.slice(1) : '')} / {p.model}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                        Unggah Dokumen Perjanjian Kinerja
                      </label>
                      <div
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                        onDrop={handleDrop}
                        onClick={() => pkAutofillInputRef.current?.click()}
                        className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center cursor-pointer transition-all ${
                          isDragging
                            ? 'border-violet-500 bg-violet-50/50 dark:border-violet-400 dark:bg-violet-950/20 scale-[0.99]'
                            : 'border-slate-200 bg-slate-50/50 hover:bg-slate-50 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/30 dark:hover:bg-slate-900/50'
                        }`}
                      >
                        <svg
                          className={`h-10 w-10 mb-2 transition-transform duration-200 ${
                            isDragging ? 'text-violet-500 dark:text-violet-400 scale-110' : 'text-slate-400 dark:text-slate-500'
                          }`}
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={1.5}
                            d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
                          />
                        </svg>
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                          Seret & letakkan file di sini, atau <span className="text-blue-600 dark:text-blue-400 hover:underline">pilih file</span>
                        </p>
                        <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">
                          PDF, Word, Excel, Gambar, dll. (Bisa memilih beberapa file sekaligus)
                        </p>
                      </div>
                    </div>

                    {selectedAutofillFiles.length > 0 && (
                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                            File Terpilih ({selectedAutofillFiles.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => setSelectedAutofillFiles([])}
                            className="text-[10px] text-red-500 hover:underline font-medium"
                          >
                            Hapus Semua
                          </button>
                        </div>
                        <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1">
                          {selectedAutofillFiles.map((file, index) => {
                            const sizeInMb = file.size / (1024 * 1024);
                            const sizeStr = sizeInMb < 0.1
                              ? `${(file.size / 1024).toFixed(0)} KB`
                              : `${sizeInMb.toFixed(1)} MB`;
                            return (
                              <div
                                key={`${file.name}-${index}`}
                                className="flex items-center justify-between bg-slate-100/70 dark:bg-slate-800/40 rounded-lg px-2.5 py-1.5 border border-slate-200/40 dark:border-slate-700/40 text-xs text-slate-700 dark:text-slate-300"
                              >
                                <div className="flex items-center gap-2 min-w-0 pr-2">
                                  <svg className="h-4 w-4 text-slate-400 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                  </svg>
                                  <span className="truncate font-medium" title={file.name}>{file.name}</span>
                                  <span className="text-[10px] text-slate-400 dark:text-slate-500 flex-shrink-0">({sizeStr})</span>
                                </div>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleRemoveAutofillFile(index);
                                  }}
                                  className="text-slate-400 hover:text-red-500 dark:text-slate-500 dark:hover:text-red-400 transition-colors p-0.5 rounded"
                                  title="Hapus file"
                                >
                                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                  </svg>
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <>
                    <style dangerouslySetInnerHTML={{__html: `
                      @keyframes progress-stripes {
                        from { background-position: 1rem 0; }
                        to { background-position: 0 0; }
                      }
                      .animate-stripes {
                        background-image: linear-gradient(45deg, rgba(255, 255, 255, 0.15) 25%, transparent 25%, transparent 50%, rgba(255, 255, 255, 0.15) 50%, rgba(255, 255, 255, 0.15) 75%, transparent 75%, transparent);
                        background-size: 1rem 1rem;
                        animation: progress-stripes 1s linear infinite !important;
                      }
                      @keyframes border-pulse {
                        0%, 100% { border-color: rgba(59, 130, 246, 0.2); box-shadow: 0 0 0 0 rgba(59, 130, 246, 0.05); }
                        50% { border-color: rgba(59, 130, 246, 0.6); box-shadow: 0 0 8px 0 rgba(59, 130, 246, 0.15); }
                      }
                      .animate-border-pulse {
                        animation: border-pulse 2s infinite ease-in-out !important;
                      }
                    `}} />
                    <p>{pkAutofillModal.message}</p>
                    {pkAutofillSteps.length > 0 && (
                      <div className="app-surface-subtle space-y-3 rounded-xl p-3">
                        {pkAutofillSteps.map((step, idx) => {
                          const styles = getPkStepStyles(step.status);
                          const isProcessing = step.status === 'processing';
                          const badgeText =
                            step.status === 'success'
                              ? 'OK'
                              : step.status === 'error'
                                ? 'ERR'
                                : isProcessing
                                  ? 'RUN'
                                  : '...';
                          const progress =
                            step.status === 'success'
                              ? 100
                              : isProcessing
                                ? 65
                                : step.status === 'error'
                                  ? 100
                                  : 0;
                          const duration = isProcessing
                            ? activeStepElapsedTime
                            : step.duration;
                          const borderPulseClass = isProcessing
                            ? 'animate-border-pulse border-blue-400/80 dark:border-blue-700/80'
                            : '';
                          return (
                            <div
                              key={`${step.label}-${idx}`}
                              className={`rounded-lg border px-3 py-2 transition-all ${styles.card} ${borderPulseClass}`}
                            >
                              <div className="flex items-start justify-between gap-3">
                                <div>
                                  <p className={`font-semibold ${styles.title}`}>{step.label}</p>
                                  {step.detail && (
                                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                                      {step.detail}
                                    </p>
                                  )}
                                  {idx === 1 && pkAutofillModal.model && (
                                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                                      Model AI: {pkAutofillModal.model}
                                    </p>
                                  )}
                                </div>
                                <div className="flex items-center gap-2">
                                  {duration !== undefined && (
                                    <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded flex items-center gap-1">
                                      {isProcessing && (
                                        <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-ping" />
                                      )}
                                      {duration < 1
                                        ? `${(duration * 1000).toFixed(0)}ms`
                                        : `${duration.toFixed(1)}s`}
                                    </span>
                                  )}
                                  <span
                                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-[11px] font-semibold ${styles.badge} ${
                                      isProcessing ? 'animate-pulse bg-blue-500 text-white' : ''
                                    }`}
                                  >
                                    {badgeText}
                                  </span>
                                </div>
                              </div>
                              <div className="mt-2 h-1.5 w-full rounded-full bg-white/80 dark:bg-slate-950/70 overflow-hidden">
                                <div
                                  className={`h-1.5 rounded-full transition-all duration-300 ${
                                    isProcessing ? 'bg-blue-500 animate-stripes' : styles.bar
                                  }`}
                                  style={{ width: `${progress}%` }}
                                ></div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
            <div className="app-surface-subtle flex justify-end gap-2 border-t px-6 py-4">
              {pkAutofillModal.status === 'setup' ? (
                <>
                  <button
                    type="button"
                    onClick={closePkAutofillModal}
                    className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAutofillPkFromDocuments(selectedAutofillFiles)}
                    disabled={selectedAutofillFiles.length === 0}
                    className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                  >
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M13 10V3L4 14h7v7l9-11h-7z" />
                    </svg>
                    Mulai Eksekusi AI
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={closePkAutofillModal}
                  disabled={isPkAutofilling}
                  className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  Tutup
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!deletePkId}
        title="Hapus PK"
        message="Apakah Anda yakin ingin menghapus data PK ini?"
        onConfirm={handleDeletePk}
        onCancel={() => setDeletePkId(null)}
        type="danger"
      />
      <ConfirmDialog
        isOpen={!!deleteSasaranId}
        title="Hapus Sasaran Strategis"
        message="Apakah Anda yakin ingin menghapus sasaran ini? PK yang terkait sasaran ini juga akan ikut terhapus."
        onConfirm={handleDeleteSasaran}
        onCancel={() => setDeleteSasaranId(null)}
        type="danger"
      />
    </div>
  );
};
