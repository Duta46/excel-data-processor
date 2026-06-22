import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  saveUnit,
  deleteUnit,
  reorderUnit,
  syncUnitsFromMysql,
  Unit,
  getLatestProcessedResultByReportDate,
  copyMappingsFromYear,
} from '@/services/apiService';
import { getAuthApiUrl } from '@/config/authApi';
import { useAuth } from '@/contexts/AuthContext';
import { useYear } from '@/contexts/YearContext';
import { createHierarchy, TreeNode } from '@/utils/hierarchy';
import { BudgetTree } from '@/components/common/BudgetTree';
import ConfirmDialog from '@/components/ConfirmDialog';
import AppToast, { ToastVariant } from '@/components/common/AppToast';

// Helper to calculate depth level of a unit
const getUnitLevel = (unit: Unit, allUnits: Unit[]): number => {
  let level = 0;
  let currentParentId = unit.parent_id;
  const visited = new Set<number>();

  while (currentParentId) {
    if (visited.has(currentParentId)) break;
    visited.add(currentParentId);
    level++;
    const parent = allUnits.find(u => u.id === currentParentId);
    currentParentId = parent?.parent_id || null;
  }
  return level;
};

const getSortOrderValue = (unit: Unit): number => {
  const value = Number(unit.sort_order);
  return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
};

const compareByManualOrder = (a: Unit, b: Unit): number => {
  const orderA = getSortOrderValue(a);
  const orderB = getSortOrderValue(b);
  if (orderA !== orderB) return orderA - orderB;
  return a.name.localeCompare(b.name, 'id', { sensitivity: 'base', numeric: true });
};

// Helper: compress allowed_patterns using the master hierarchy tree.
// If ALL direct children of a tree node are in the selected set, replace them with the parent code.
function compressPatterns(patterns: string, masterHierarchy: TreeNode[]): string {
  if (!patterns || masterHierarchy.length === 0) return patterns;

  const selected = new Set(
    patterns
      .split(',')
      .map(s => s.trim())
      .filter(Boolean)
  );
  if (selected.size === 0) return patterns;

  const compressed = new Set<string>();

  // Walk the tree: if all children of a node are selected (recursively compressed), emit parent.
  // Returns true if the node is fully covered (itself selected or all children covered).
  const walk = (node: TreeNode): boolean => {
    const childKeys = Object.keys(node.children);
    if (childKeys.length === 0) {
      // Leaf node
      return selected.has(node.fullPath);
    }

    // Check children first
    const childNodes = Object.values(node.children);
    const allChildrenCovered = childNodes.every(child => walk(child));

    if (allChildrenCovered) {
      return true; // This subtree is fully covered
    }

    // Not all children covered — emit individually covered children
    childNodes.forEach(child => {
      const childChildKeys = Object.keys(child.children);
      if (childChildKeys.length === 0) {
        // Leaf: add if selected
        if (selected.has(child.fullPath)) compressed.add(child.fullPath);
      } else {
        // Non-leaf: check if fully covered
        const childFullyCovered = Object.values(child.children).every(gc => isFullyCovered(gc));
        if (childFullyCovered) {
          compressed.add(child.fullPath);
        }
        // Else individual leaves are already added by the walk
      }
    });

    return false;
  };

  // Check if a subtree is fully covered
  const isFullyCovered = (node: TreeNode): boolean => {
    const childKeys = Object.keys(node.children);
    if (childKeys.length === 0) {
      return selected.has(node.fullPath);
    }
    return Object.values(node.children).every(child => isFullyCovered(child));
  };

  masterHierarchy.forEach(rootNode => {
    const fullyCovered = walk(rootNode);
    if (fullyCovered) {
      compressed.add(rootNode.fullPath);
    }
  });

  // If nothing was compressed (e.g., tree doesn't cover all codes), return as-is for codes not in tree
  // Add any selected codes that weren't encountered in the tree
  selected.forEach(code => {
    // Check if this code is already represented by a parent in compressed set
    let covered = false;
    for (const comp of compressed) {
      if (code === comp || code.startsWith(comp + '.')) {
        covered = true;
        break;
      }
    }
    if (!covered) {
      compressed.add(code);
    }
  });

  return Array.from(compressed).sort().join(', ');
}

// Recursive Unit Row Component
interface UnitRowProps {
  unit: Unit;
  level: number;
  siblingIndex: number;
  siblingCount: number;
  disableReorder?: boolean;
  expandedUnits: Set<number>;
  toggleExpand: (id: number) => void;
  onMove: (id: number, direction: 'up' | 'down') => void;
  onEdit: (unit: Unit) => void;
  onDelete: (id: number) => void;
  masterHierarchy: TreeNode[];
}

const UnitRow: React.FC<UnitRowProps> = ({
  unit,
  level,
  siblingIndex,
  siblingCount,
  disableReorder = false,
  expandedUnits,
  toggleExpand,
  onMove,
  onEdit,
  onDelete,
  masterHierarchy,
}) => {
  const hasChildren = unit.children && unit.children.length > 0;
  const isExpanded = expandedUnits.has(unit.id!);

  // Calculate background color based on level
  const getBgColor = (lvl: number) => {
    const colors = [
      'bg-blue-50/50 dark:bg-blue-900/20',
      'bg-green-50/50 dark:bg-green-900/20',
      'bg-purple-50/50 dark:bg-purple-900/20',
      'bg-orange-50/50 dark:bg-orange-900/20',
      'bg-pink-50/50 dark:bg-pink-900/20',
    ];
    return colors[lvl % colors.length];
  };

  const getDotColor = (lvl: number) => {
    const colors = ['bg-blue-500', 'bg-green-500', 'bg-purple-500', 'bg-orange-500', 'bg-pink-500'];
    return colors[lvl % colors.length];
  };

  const getBadgeColor = (lvl: number) => {
    const colors = [
      'bg-blue-100 dark:bg-blue-800 text-blue-700 dark:text-blue-200',
      'bg-green-100 dark:bg-green-800 text-green-700 dark:text-green-200',
      'bg-purple-100 dark:bg-purple-800 text-purple-700 dark:text-purple-200',
      'bg-orange-100 dark:bg-orange-800 text-orange-700 dark:text-orange-200',
      'bg-pink-100 dark:bg-pink-800 text-pink-700 dark:text-pink-200',
    ];
    return colors[lvl % colors.length];
  };

  const isMysqlSynced = unit.sync_source === 'mysql';

  return (
    <>
      <tr
        className={`transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-800/60 ${getBgColor(level)}`}
      >
        <td className="px-6 py-1.5" style={{ paddingLeft: `${24 + level * 24}px` }}>
          <div className="flex items-center gap-2">
            {hasChildren ? (
              <button
                onClick={() => toggleExpand(unit.id!)}
                className="flex h-5 w-5 items-center justify-center text-slate-500 transition-colors hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className={`transform transition-transform ${isExpanded ? 'rotate-90' : ''}`}
                >
                  <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
              </button>
            ) : (
              <span className="w-5"></span>
            )}
            {level > 0 && (
              <span className="text-sm text-slate-300 dark:text-slate-600">{'└─'}</span>
            )}
            <span className={`w-2.5 h-2.5 rounded-full ${getDotColor(level)}`}></span>
            <span className="font-medium text-slate-900 dark:text-white">{unit.name}</span>
            {hasChildren && (
              <span className={`text-xs px-2 py-0.5 rounded-full ${getBadgeColor(level)}`}>
                {unit.children!.length} sub-unit
              </span>
            )}
          </div>
        </td>
        <td className="px-6 py-1.5">
          <span className={`px-2 py-1 text-xs font-medium rounded-full ${getBadgeColor(level)}`}>
            Level {level + 1}
          </span>
        </td>
        <td className="px-6 py-1.5 text-sm text-slate-500 dark:text-slate-400">
          {unit.description || '-'}
        </td>
        <td
          className="max-w-[200px] truncate px-6 py-1.5 text-sm text-slate-500 dark:text-slate-400"
          title={
            unit.allowed_patterns
              ? compressPatterns(unit.allowed_patterns, masterHierarchy)
              : undefined
          }
        >
          {unit.allowed_patterns ? (
            compressPatterns(unit.allowed_patterns, masterHierarchy)
          ) : (
            <span className="italic text-slate-400 dark:text-slate-500">Tidak ada batasan</span>
          )}
        </td>
        <td className="px-6 py-1.5">
          <div className="flex items-center justify-end gap-2">
            <button
              onClick={() => onMove(unit.id!, 'up')}
              disabled={disableReorder || siblingIndex === 0 || isMysqlSynced}
              className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-200"
              title="Naikkan urutan"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="18 15 12 9 6 15"></polyline>
              </svg>
            </button>
            <button
              onClick={() => onMove(unit.id!, 'down')}
              disabled={disableReorder || siblingIndex === siblingCount - 1 || isMysqlSynced}
              className="rounded p-1 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-200"
              title="Turunkan urutan"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="6 9 12 15 18 9"></polyline>
              </svg>
            </button>
            <button
              onClick={() => onEdit(unit)}
              className="text-blue-600 hover:text-blue-800 dark:text-blue-400 dark:hover:text-blue-300 p-1 rounded hover:bg-blue-50 dark:hover:bg-blue-900/30"
              title="Edit"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path>
                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path>
              </svg>
            </button>
            <button
              onClick={() => onDelete(unit.id!)}
              disabled={isMysqlSynced}
              className="text-red-600 hover:text-red-800 dark:text-red-400 dark:hover:text-red-300 p-1 rounded hover:bg-red-50 dark:hover:bg-red-900/30 disabled:cursor-not-allowed disabled:opacity-30"
              title={isMysqlSynced ? 'Unit dari SMART PMK tidak dapat dihapus manual' : 'Hapus'}
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <polyline points="3 6 5 6 21 6"></polyline>
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                <line x1="10" y1="11" x2="10" y2="17"></line>
                <line x1="14" y1="11" x2="14" y2="17"></line>
              </svg>
            </button>
          </div>
        </td>
      </tr>
      {/* Render children recursively */}
      {isExpanded &&
        unit.children &&
        unit.children.map((child, index) => (
          <UnitRow
            key={child.id}
            unit={child}
            level={level + 1}
            siblingIndex={index}
            siblingCount={unit.children!.length}
            disableReorder={disableReorder}
            expandedUnits={expandedUnits}
            toggleExpand={toggleExpand}
            onMove={onMove}
            onEdit={onEdit}
            onDelete={onDelete}
            masterHierarchy={masterHierarchy}
          />
        ))}
    </>
  );
};

export const UnitManagementPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [units, setUnits] = useState<Unit[]>([]);
  const [hierarchy, setHierarchy] = useState<Unit[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<Unit | null>(null);
  const [formData, setFormData] = useState<Partial<Unit>>({
    name: '',
    description: '',
    allowed_patterns: '',
    parent_id: null,
  });

  // Master Data State for Tree
  const [masterHierarchy, setMasterHierarchy] = useState<TreeNode[]>([]);
  const [loadingMasterData, setLoadingMasterData] = useState(false);

  // Delete Dialog State
  const [deleteId, setDeleteId] = useState<number | null>(null);

  // Expanded units for hierarchy view
  const [expandedUnits, setExpandedUnits] = useState<Set<number>>(new Set());

  const { selectedYear, setSelectedYear, availableYears } = useYear();

  // Copy Mapping State
  const [showCopyDialog, setShowCopyDialog] = useState(false);
  const [copySourceYear, setCopySourceYear] = useState<number>(selectedYear - 1);
  const [isCopying, setIsCopying] = useState(false);
  const [copyToast, setCopyToast] = useState<{
    title: string;
    lines: string[];
    variant: ToastVariant;
  } | null>(null);
  const [isSyncingUnits, setIsSyncingUnits] = useState(false);
  const [syncSummary, setSyncSummary] = useState<{
    message: string;
    lastSyncedAt?: string | null;
  } | null>(null);
  const [copyResultDetail, setCopyResultDetail] = useState<{
    sourceYear: number;
    targetYear: number;
    copiedCount: number;
    droppedInvalidCodeCount: number;
    staleCodes: string[];
    newCodeDetails: Array<{
      code: string;
      paguRevisi: number;
      ownerCount: number;
      isOwned: boolean;
      owners: Array<{
        unitId: number;
        unitName: string;
      }>;
    }>;
  } | null>(null);

  useEffect(() => {
    fetchUnits();
    fetchMasterData();
  }, [selectedYear]);

  const [searchQuery, setSearchQuery] = useState('');
  const hasInitialized = React.useRef(false);

  // Initial expand on load
  useEffect(() => {
    if (loading) return;

    if (!hasInitialized.current && units.length > 0) {
      const allIds = units.map(u => u.id!).filter(Boolean);
      setExpandedUnits(new Set(allIds));
      hasInitialized.current = true;
    }
  }, [loading, units]);

  // Handle search filtering
  const filteredHierarchy = useMemo(() => {
    if (!searchQuery.trim()) return hierarchy;

    const lowerQuery = searchQuery.toLowerCase();

    // Helper to check if a node or its children match
    const filterNode = (node: Unit): Unit | null => {
      const children = (node.children || [])
        .map(child => filterNode(child))
        .filter((child): child is Unit => child !== null);

      const isMatch = node.name.toLowerCase().includes(lowerQuery) || children.length > 0;

      if (isMatch) {
        return { ...node, children };
      }
      return null;
    };

    const result = hierarchy
      .map(root => filterNode(root))
      .filter((root): root is Unit => root !== null);

    // Auto-expand all filtered nodes
    if (result.length > 0) {
      const idsToExpand = new Set<number>();
      const traverseAndCollect = (nodes: Unit[]) => {
        nodes.forEach(node => {
          if (node.id) idsToExpand.add(node.id);
          if (node.children) traverseAndCollect(node.children);
        });
      };
      traverseAndCollect(result);
      setExpandedUnits(prev => {
        const newSet = new Set(prev);
        idsToExpand.forEach(id => newSet.add(id));
        return newSet;
      });
    }

    return result;
  }, [searchQuery, hierarchy]);

  const fetchUnits = async () => {
    try {
      const response = await fetch(`${getAuthApiUrl('units')}?year=${selectedYear}`, {
        credentials: 'include',
      });
      if (response.ok) {
        const data = await response.json();
        setUnits(data.units || []);
        setHierarchy(data.hierarchy || []);
        // Reset initialization flag when year changes so it re-expands
        hasInitialized.current = false;
      } else {
        setError('Gagal memuat data unit.');
      }
    } catch {
      setError('Gagal memuat data unit.');
    } finally {
      setLoading(false);
    }
  };

  const fetchMasterData = async () => {
    if (!user) return;
    setLoadingMasterData(true);
    try {
      const result = await getLatestProcessedResultByReportDate(user.id, selectedYear);
      if (result && result.result && result.result.finalData) {
        const hierarchyData = createHierarchy(result.result.finalData);
        setMasterHierarchy(hierarchyData);
      } else {
        setMasterHierarchy([]);
      }
    } catch (err) {
      console.error('Failed to fetch master data for tree:', err);
      setMasterHierarchy([]);
    } finally {
      setLoadingMasterData(false);
    }
  };

  const handleOpenModal = (unit?: Unit) => {
    if (unit) {
      setEditingUnit(unit);
      setFormData({
        name: unit.name,
        description: unit.description,
        allowed_patterns: unit.allowed_patterns,
        parent_id: unit.parent_id || null,
      });
    } else {
      setEditingUnit(null);
      setFormData({
        name: '',
        description: '',
        allowed_patterns: '',
        parent_id: null,
      });
    }
    setIsModalOpen(true);
  };

  const handleCloseModal = () => {
    setIsModalOpen(false);
    setEditingUnit(null);
    setError(null);
  };

  const handleSave = async () => {
    if (!formData.name) {
      setError('Nama unit wajib diisi.');
      return;
    }

    try {
      const payload: Unit = {
        ...formData,
        name: formData.name!,
        id: editingUnit?.id,
        parent_id: formData.parent_id || null,
        year: selectedYear,
      };

      await saveUnit(payload);
      await fetchUnits();
      handleCloseModal();
    } catch (err: any) {
      setError(err.message || 'Gagal menyimpan unit.');
    }
  };

  const handleSyncUnits = async () => {
    setIsSyncingUnits(true);
    setError(null);

    try {
      const result = await syncUnitsFromMysql();
      await fetchUnits();

      const syncState = result.state as { lastSuccessAt?: string | null } | null | undefined;
      setSyncSummary({
        message: result.message,
        lastSyncedAt: syncState?.lastSuccessAt || null,
      });
      setCopyToast({
        title: 'Sinkron Unit Berhasil',
        lines: [result.message],
        variant: 'success',
      });
    } catch (err: any) {
      setError(err.message || 'Gagal melakukan sinkron unit.');
      setCopyToast({
        title: 'Sinkron Unit Gagal',
        lines: [err.message || 'Gagal melakukan sinkron unit.'],
        variant: 'error',
      });
    } finally {
      setIsSyncingUnits(false);
    }
  };

  const handleDelete = async () => {
    if (deleteId) {
      try {
        await deleteUnit(deleteId);
        await fetchUnits();
        setDeleteId(null);
      } catch (err: any) {
        setError(err.message || 'Gagal menghapus unit.');
      }
    }
  };

  const handleMoveUnit = async (unitId: number, direction: 'up' | 'down') => {
    try {
      await reorderUnit(unitId, direction);
      await fetchUnits();
    } catch (err: any) {
      setError(err.message || 'Gagal mengubah urutan unit.');
    }
  };

  const handleCopyMappings = async () => {
    setIsCopying(true);
    try {
      const result = await copyMappingsFromYear(copySourceYear, selectedYear);
      setShowCopyDialog(false);
      await fetchUnits();
      const droppedCount = Number(result.droppedInvalidCodeCount || 0);
      const staleCodes = Array.isArray(result.staleCodes) ? result.staleCodes : [];
      const newCodeDetails = Array.isArray(result.newCodeDetails) ? result.newCodeDetails : [];
      const unownedCount = newCodeDetails.filter(item => !item.isOwned).length;
      const summaryLines = [
        result.message,
        `Unit tersalin: ${result.copiedCount}`,
        `Kode tidak valid yang dibuang: ${droppedCount}`,
        `Kode usang (<= level 6): ${staleCodes.length}`,
        `Kode baru di ${selectedYear} (<= level 6, tidak ada di ${copySourceYear}): ${newCodeDetails.length}`,
        `Kode baru yang belum dimiliki unit mana pun: ${unownedCount}`,
      ];
      setCopyToast({
        title: 'Salin Mapping Berhasil',
        lines: summaryLines,
        variant: 'success',
      });
      setCopyResultDetail({
        sourceYear: copySourceYear,
        targetYear: selectedYear,
        copiedCount: result.copiedCount,
        droppedInvalidCodeCount: droppedCount,
        staleCodes,
        newCodeDetails,
      });
    } catch (err: any) {
      setError(err.message || 'Gagal menyalin mapping.');
      setCopyToast({
        title: 'Salin Mapping Gagal',
        lines: [err.message || 'Gagal menyalin mapping.'],
        variant: 'error',
      });
    } finally {
      setIsCopying(false);
    }
  };

  // Tree Selection Handlers
  const selectedCodes = useMemo(() => {
    if (!formData.allowed_patterns) return new Set<string>();
    return new Set(
      formData.allowed_patterns
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)
    );
  }, [formData.allowed_patterns]);

  // Calculate codes already used by OTHER units (exclude current editing unit)
  const usedByOtherUnits = useMemo(() => {
    const usedCodes = new Set<string>();
    units.forEach(unit => {
      // Skip the unit being edited
      if (editingUnit && unit.id === editingUnit.id) return;

      if (unit.allowed_patterns) {
        unit.allowed_patterns
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
          .forEach(code => usedCodes.add(code));
      }
    });
    return usedCodes;
  }, [units, editingUnit]);

  const handleSelectionChange = (newSelected: Set<string>) => {
    const patterns = Array.from(newSelected).join(',');
    setFormData(prev => ({ ...prev, allowed_patterns: patterns }));
  };

  const toggleExpand = (unitId: number) => {
    setExpandedUnits(prev => {
      const next = new Set(prev);
      if (next.has(unitId)) {
        next.delete(unitId);
      } else {
        next.add(unitId);
      }
      return next;
    });
  };

  // Get available parents (exclude current unit and its descendants)
  const getDescendantIds = (unitId: number, allUnits: Unit[]): Set<number> => {
    const descendants = new Set<number>();
    const findDescendants = (parentId: number) => {
      allUnits.forEach(u => {
        if (u.parent_id === parentId && u.id) {
          descendants.add(u.id);
          findDescendants(u.id);
        }
      });
    };
    findDescendants(unitId);
    return descendants;
  };

  // Sort units hierarchically: parent followed by children (manual order)
  const sortHierarchically = (unitsToSort: Unit[]): Unit[] => {
    const result: Unit[] = [];
    const unitMap = new Map<number, Unit>();

    // Build map
    unitsToSort.forEach(u => {
      if (u.id) unitMap.set(u.id, u);
    });

    // Find root units (no parent or parent not in list)
    const roots = unitsToSort.filter(u => !u.parent_id || !unitMap.has(u.parent_id));

    // Recursive function to add unit and its children
    const addWithChildren = (unit: Unit) => {
      result.push(unit);
      // Find children of this unit
      const children = unitsToSort.filter(u => u.parent_id === unit.id).sort(compareByManualOrder);
      children.forEach(child => addWithChildren(child));
    };

    // Sort roots and process each
    roots.sort(compareByManualOrder);
    roots.forEach(root => addWithChildren(root));

    return result;
  };

  const availableParents = useMemo(() => {
    let filtered = units;
    if (editingUnit?.id) {
      const descendantIds = getDescendantIds(editingUnit.id, units);
      filtered = units.filter(u => u.id !== editingUnit.id && !descendantIds.has(u.id!));
    }
    // Sort hierarchically
    return sortHierarchically(filtered);
  }, [units, editingUnit]);

  if (loading) {
    return (
      <div className="app-page flex items-center justify-center px-4">
        <div className="rounded-2xl border border-slate-200/80 bg-white/85 px-8 py-10 text-center shadow-xl shadow-slate-900/5 dark:border-slate-800 dark:bg-slate-900/80">
          <div className="mx-auto h-10 w-10 animate-spin rounded-full border-b-2 border-blue-600 dark:border-blue-400"></div>
          <p className="mt-3 text-sm text-slate-600 dark:text-slate-400">Memuat data...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="app-page mx-auto max-w-7xl p-6">
      <AppToast
        open={Boolean(copyToast)}
        title={copyToast?.title || ''}
        lines={copyToast?.lines || []}
        variant={copyToast?.variant || 'info'}
        onClose={() => setCopyToast(null)}
      />

      {/* Header */}
      <div className="app-surface mb-6 flex flex-col justify-between gap-4 rounded-2xl px-5 py-4 sm:flex-row sm:items-center">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-slate-500 dark:text-slate-400">
            Admin
          </p>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">Manajemen Unit</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Struktur unit bersumber dari SMART PMK dan disinkronkan ke SAPA AI sekali sehari.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <div className="app-surface-subtle flex items-center gap-2 rounded-full px-3 py-1.5 shadow-sm">
              <svg
                className="h-4 w-4 text-indigo-500 dark:text-indigo-400"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
                />
              </svg>
              <select
                value={selectedYear}
                onChange={e => setSelectedYear(Number(e.target.value))}
                className="cursor-pointer appearance-none bg-transparent pr-6 text-sm font-semibold text-slate-800 focus:outline-none dark:text-white"
                aria-label="Pilih tahun anggaran"
              >
                {availableYears.map(year => (
                  <option key={year} value={year} className="bg-white dark:bg-slate-800">
                    {year}
                  </option>
                ))}
              </select>
              <svg
                className="h-3 w-3 text-gray-500 dark:text-slate-400 absolute right-3 pointer-events-none"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
              </svg>
            </div>
          </div>

          <button
            onClick={() => navigate('/dashboard')}
            className="rounded-lg border border-slate-200/80 bg-white/80 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:border-blue-200 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:text-blue-300"
          >
            Kembali ke Dashboard
          </button>
          <button
            onClick={handleSyncUnits}
            disabled={isSyncingUnits}
            className="px-4 py-2 text-sm font-medium text-emerald-700 bg-emerald-100 rounded-lg hover:bg-emerald-200 dark:bg-emerald-900/30 dark:text-emerald-300 dark:hover:bg-emerald-900/50 transition-colors flex items-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed"
            title="Sinkron unit dari SMART PMK"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 2v6h-6"></path>
              <path d="M3 12a9 9 0 0 1 15-6.7L21 8"></path>
              <path d="M3 22v-6h6"></path>
              <path d="M21 12a9 9 0 0 1-15 6.7L3 16"></path>
            </svg>
            {isSyncingUnits ? 'Menyinkronkan...' : 'Sync Unit Resmi'}
          </button>
          <button
            onClick={() => {
              setCopySourceYear(selectedYear - 1);
              setShowCopyDialog(true);
            }}
            className="px-4 py-2 text-sm font-medium text-amber-700 bg-amber-100 rounded-lg hover:bg-amber-200 dark:bg-amber-900/30 dark:text-amber-300 dark:hover:bg-amber-900/50 transition-colors flex items-center gap-2"
            title="Salin mapping dari tahun sebelumnya"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
            </svg>
            Salin Mapping
          </button>
        </div>
      </div>

      <div className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 px-5 py-4 text-sm text-emerald-900 dark:border-emerald-500/20 dark:bg-emerald-900/20 dark:text-emerald-100">
        <p className="font-semibold">Sumber unit kerja: SMART PMK</p>
        <p className="mt-1">
          Nama dan hierarki unit tidak lagi dikelola manual di SAPA AI. Admin hanya mengelola
          deskripsi lokal dan mapping kode anggaran.
        </p>
        {syncSummary?.lastSyncedAt ? (
          <p className="mt-2 text-xs text-emerald-800/80 dark:text-emerald-200/80">
            Sync terakhir berhasil: {new Date(syncSummary.lastSyncedAt).toLocaleString('id-ID')}
          </p>
        ) : null}
      </div>

      {/* Search and Legend Row */}
      <div className="flex flex-col sm:flex-row gap-4 mb-6 justify-between items-end">
        {/* Search Box */}
        <div className="relative w-full sm:w-80">
          <input
            type="text"
            placeholder="Cari unit..."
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

        {/* Legend */}
        <div className="flex flex-wrap gap-4 text-sm">
          <span className="font-medium text-slate-500 dark:text-slate-400">Level:</span>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-blue-500"></span>
            <span className="text-slate-600 dark:text-slate-400">Level 1</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-green-500"></span>
            <span className="text-slate-600 dark:text-slate-400">Level 2</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-purple-500"></span>
            <span className="text-slate-600 dark:text-slate-400">Level 3</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="w-3 h-3 rounded-full bg-orange-500"></span>
            <span className="text-slate-600 dark:text-slate-400">Level 4+</span>
          </div>
        </div>
      </div>



      <div className="app-surface overflow-hidden rounded-xl">
        <table className="app-table w-full text-left">
          <thead className="border-b border-slate-200 dark:border-slate-700">
            <tr>
              <th className="px-6 py-3 font-medium text-gray-500 dark:text-gray-300">Nama Unit</th>
              <th className="px-6 py-3 font-medium text-gray-500 dark:text-gray-300">
                Level / Parent
              </th>
              <th className="px-6 py-3 font-medium text-gray-500 dark:text-gray-300">Deskripsi</th>
              <th className="px-6 py-3 font-medium text-gray-500 dark:text-gray-300">Akses Kode</th>
              <th className="px-6 py-3 font-medium text-gray-500 dark:text-gray-300 text-right">
                Aksi
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 dark:divide-slate-600">
            {filteredHierarchy.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-6 py-8 text-center text-gray-500 dark:text-gray-400">
                  {searchQuery ? 'Tidak ada unit yang cocok.' : 'Belum ada unit hasil sinkronisasi.'}
                </td>
              </tr>
            ) : (
              filteredHierarchy.map((unit, index) => (
                <UnitRow
                  key={unit.id}
                  unit={unit}
                  level={0}
                  siblingIndex={index}
                  siblingCount={filteredHierarchy.length}
                  disableReorder={Boolean(searchQuery.trim())}
                  expandedUnits={expandedUnits}
                  toggleExpand={toggleExpand}
                  onMove={handleMoveUnit}
                  onEdit={handleOpenModal}
                  onDelete={setDeleteId}
                  masterHierarchy={masterHierarchy}
                />
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Edit/Create Modal */}
      {isModalOpen && (
        <div className="app-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="app-modal flex max-h-[90vh] w-full max-w-4xl flex-col rounded-xl">
            <div className="p-6 border-b border-gray-200 dark:border-slate-700 flex justify-between items-center">
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                {editingUnit ? 'Edit Unit' : 'Unit Baru'}
              </h2>
              <button
                onClick={handleCloseModal}
                className="text-slate-400 transition-colors hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
              >
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </div>

            {editingUnit?.sync_source === 'mysql' ? (
              <div className="mx-6 mt-6 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-900/20 dark:text-emerald-100">
                Unit ini tersinkron dari SMART PMK. Nama dan parent tidak dapat diubah
                manual. Yang tetap bisa diubah di SAPA AI adalah deskripsi lokal dan mapping kode
                anggaran.
              </div>
            ) : null}

            <div className="p-6 overflow-y-auto flex-1 flex gap-6">
              {/* Left Column: Basic Info */}
              <div className="w-1/3 space-y-4">
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                    Nama Unit
                  </label>
                  <input
                    type="text"
                    value={formData.name}
                    onChange={e => setFormData({ ...formData, name: e.target.value })}
                    disabled={editingUnit?.sync_source === 'mysql'}
                    className="app-input w-full rounded-lg px-3 py-2"
                    placeholder="Contoh: Biro Perencanaan"
                  />
                </div>

                {/* Parent Selection */}
                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                    Parent Unit <span className="font-normal text-slate-400">(opsional)</span>
                  </label>
                  <select
                    value={formData.parent_id || ''}
                    onChange={e =>
                      setFormData({
                        ...formData,
                        parent_id: e.target.value ? Number(e.target.value) : null,
                      })
                    }
                    disabled={editingUnit?.sync_source === 'mysql'}
                    className="app-input w-full rounded-lg px-3 py-2"
                  >
                    <option value="">-- Tanpa Parent (Level 1) --</option>
                    {availableParents.map(parent => {
                      const level = getUnitLevel(parent, units);
                      const indent = '─'.repeat(level);
                      return (
                        <option key={parent.id} value={parent.id}>
                          {indent}
                          {indent ? ' ' : ''}
                          {parent.name}
                        </option>
                      );
                    })}
                  </select>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Pilih parent untuk menempatkan unit ini di bawah unit lain.
                  </p>
                </div>

                <div>
                  <label className="mb-1 block text-sm font-medium text-slate-700 dark:text-slate-300">
                    Deskripsi
                  </label>
                  <textarea
                    value={formData.description}
                    onChange={e => setFormData({ ...formData, description: e.target.value })}
                    className="app-input w-full rounded-lg px-3 py-2"
                    rows={3}
                    placeholder="Deskripsi singkat unit..."
                  />
                </div>

                <div className="rounded-lg border border-blue-200 bg-blue-50 p-4 text-sm text-blue-800 dark:border-blue-500/30 dark:bg-blue-900/30 dark:text-blue-200">
                  <p className="font-medium mb-1">Info Akses:</p>
                  <p>Pilih kode anggaran di sebelah kanan untuk memberikan akses ke unit ini.</p>
                  <p className="mt-2">
                    Total Kode Terpilih: <strong>{selectedCodes.size}</strong>
                  </p>
                </div>
              </div>

              {/* Right Column: Tree View */}
              <div className="app-surface-subtle flex w-2/3 flex-col rounded-lg">
                <div className="border-b border-slate-200 p-3 font-medium text-slate-700 dark:border-slate-600 dark:text-slate-300">
                  Pilih Akses Kode Anggaran
                </div>
                <div className="p-4 overflow-y-auto flex-1 min-h-[400px]">
                  {loadingMasterData ? (
                    <div className="text-center py-10 text-gray-500 dark:text-gray-400">
                      Memuat struktur anggaran...
                    </div>
                  ) : masterHierarchy.length > 0 ? (
                    <BudgetTree
                      nodes={masterHierarchy}
                      selectedCodes={selectedCodes}
                      onSelectionChange={handleSelectionChange}
                      disabledCodes={usedByOtherUnits}
                    />
                  ) : (
                    <div className="text-center py-10 text-gray-500 dark:text-gray-400">
                      <p>Tidak ada data anggaran master ditemukan.</p>
                      <p className="text-sm mt-2">
                        Pastikan Anda telah mengupload file Excel sebagai Admin.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="p-6 border-t border-gray-200 dark:border-slate-700 flex justify-end gap-3">
              <button
                onClick={handleCloseModal}
                className="rounded-lg px-4 py-2 font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                Batal
              </button>
              <button
                onClick={handleSave}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700 flex items-center gap-2"
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"></path>
                  <polyline points="17 21 17 13 7 13 7 21"></polyline>
                  <polyline points="7 3 7 8 15 8"></polyline>
                </svg>
                Simpan Unit
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={!!deleteId}
        title="Hapus Unit"
        message="Apakah Anda yakin ingin menghapus unit ini? Unit yang memiliki sub-unit harus dihapus sub-unitnya terlebih dahulu."
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
        type="danger"
      />

      <ConfirmDialog
        isOpen={!!error}
        title="Terjadi Kesalahan"
        message={error || ''}
        onConfirm={() => setError(null)}
        onCancel={() => setError(null)}
        type="danger"
        confirmText="Tutup"
        showCancel={false}
      />

      {/* Copy Mapping Dialog */}
      {showCopyDialog && (
        <div className="app-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="app-modal w-full max-w-md rounded-xl">
            <div className="p-6 border-b border-gray-200 dark:border-slate-700">
              <h2 className="flex items-center gap-2 text-xl font-bold text-slate-900 dark:text-white">
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="text-amber-500"
                >
                  <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                  <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                </svg>
                Salin Mapping dari Tahun Lain
              </h2>
            </div>
            <div className="p-6 space-y-4">
              <p className="text-slate-600 dark:text-slate-400">
                Salin semua konfigurasi mapping kode anggaran dari tahun lain ke tahun{' '}
                <strong>{selectedYear}</strong>.
              </p>
              <div>
                <label className="mb-2 block text-sm font-medium text-slate-700 dark:text-slate-300">
                  Tahun Sumber
                </label>
                <select
                  value={copySourceYear}
                  onChange={e => setCopySourceYear(Number(e.target.value))}
                  className="app-input w-full rounded-lg px-3 py-2 focus:border-amber-500 focus:ring-amber-500/20"
                >
                  {availableYears
                    .filter(y => y !== selectedYear)
                    .map(year => (
                      <option key={year} value={year}>
                        {year}
                      </option>
                    ))}
                </select>
              </div>
              <div className="bg-amber-50 dark:bg-amber-900/30 p-4 rounded-lg text-sm text-amber-800 dark:text-amber-200">
                <p className="font-medium mb-1">⚠️ Perhatian:</p>
                <p>
                  Mapping yang sudah ada untuk tahun {selectedYear} akan ditimpa dengan data dari
                  tahun {copySourceYear}.
                </p>
              </div>
            </div>
            <div className="p-6 border-t border-gray-200 dark:border-slate-700 flex justify-end gap-3">
              <button
                onClick={() => setShowCopyDialog(false)}
                className="rounded-lg px-4 py-2 font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700"
                disabled={isCopying}
              >
                Batal
              </button>
              <button
                onClick={handleCopyMappings}
                disabled={isCopying}
                className="px-4 py-2 bg-amber-600 text-white rounded-lg font-medium hover:bg-amber-700 flex items-center gap-2 disabled:opacity-50"
              >
                {isCopying ? (
                  <>
                    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
                      <circle
                        className="opacity-25"
                        cx="12"
                        cy="12"
                        r="10"
                        stroke="currentColor"
                        strokeWidth="4"
                        fill="none"
                      ></circle>
                      <path
                        className="opacity-75"
                        fill="currentColor"
                        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                      ></path>
                    </svg>
                    Menyalin...
                  </>
                ) : (
                  <>
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
                      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
                    </svg>
                    Salin Mapping
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Copy Result Detail Modal */}
      {copyResultDetail && (
        <div className="app-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="app-modal flex max-h-[90vh] w-full max-w-4xl flex-col rounded-xl">
            <div className="p-6 border-b border-gray-200 dark:border-slate-700 flex justify-between items-center">
              <h2 className="text-xl font-bold text-slate-900 dark:text-white">
                Hasil Salin Mapping {copyResultDetail.sourceYear} ke {copyResultDetail.targetYear}
              </h2>
              <button
                onClick={() => setCopyResultDetail(null)}
                className="text-slate-400 transition-colors hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-300"
                aria-label="Tutup hasil salin mapping"
              >
                <svg
                  width="24"
                  height="24"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <line x1="18" y1="6" x2="6" y2="18"></line>
                  <line x1="6" y1="6" x2="18" y2="18"></line>
                </svg>
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-6">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="app-surface-subtle rounded-lg p-4">
                  <p className="text-sm text-slate-500 dark:text-slate-400">Unit tersalin</p>
                  <p className="text-2xl font-bold text-slate-900 dark:text-white">
                    {copyResultDetail.copiedCount}
                  </p>
                </div>
                <div className="app-surface-subtle rounded-lg p-4">
                  <p className="text-sm text-slate-500 dark:text-slate-400">Kode usang dibuang</p>
                  <p className="text-2xl font-bold text-slate-900 dark:text-white">
                    {copyResultDetail.droppedInvalidCodeCount}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="rounded-lg border border-red-200 dark:border-red-900/40">
                  <div className="px-4 py-3 border-b border-red-200 dark:border-red-900/40 bg-red-50 dark:bg-red-900/20">
                    <p className="font-semibold text-red-700 dark:text-red-300">
                      Kode Usang (s.d. level 6) ({copyResultDetail.staleCodes.length})
                    </p>
                  </div>
                  <div className="p-4 max-h-72 overflow-y-auto">
                    {copyResultDetail.staleCodes.length === 0 ? (
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Tidak ada kode usang.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {copyResultDetail.staleCodes.map(code => (
                          <span
                            key={code}
                            className="px-2 py-1 rounded bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300 text-xs font-mono"
                          >
                            {code}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-amber-200 dark:border-amber-900/40">
                  <div className="px-4 py-3 border-b border-amber-200 dark:border-amber-900/40 bg-amber-50 dark:bg-amber-900/20">
                    <p className="font-semibold text-amber-700 dark:text-amber-300">
                      Kode Baru di {copyResultDetail.targetYear} (s.d. level 6, Tidak Ada di{' '}
                      {copyResultDetail.sourceYear}) ({copyResultDetail.newCodeDetails.length})
                    </p>
                  </div>
                  <div className="p-4 max-h-72 overflow-y-auto">
                    {copyResultDetail.newCodeDetails.length === 0 ? (
                      <p className="text-sm text-slate-500 dark:text-slate-400">
                        Tidak ada kode baru.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {copyResultDetail.newCodeDetails.map(item => (
                          <div
                            key={item.code}
                            className="rounded border border-amber-200/70 dark:border-amber-900/30 p-2"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-mono text-xs text-amber-900 dark:text-amber-300">
                                {item.code}
                              </span>
                              <span
                                className={`text-[11px] px-2 py-0.5 rounded-full ${
                                  item.isOwned
                                    ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300'
                                    : 'bg-gray-100 text-gray-700 dark:bg-slate-700 dark:text-gray-300'
                                }`}
                              >
                                {item.isOwned
                                  ? `Dimiliki ${item.ownerCount} unit`
                                  : 'Belum dimiliki unit'}
                              </span>
                            </div>
                            <div className="mt-1 text-xs text-amber-800 dark:text-amber-200">
                              Pagu:{' '}
                              {new Intl.NumberFormat('id-ID').format(Number(item.paguRevisi || 0))}
                            </div>
                            {item.owners.length > 0 && (
                              <div className="mt-1 text-[11px] text-slate-600 dark:text-gray-300">
                                Unit: {item.owners.map(owner => owner.unitName).join(', ')}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="p-6 border-t border-gray-200 dark:border-slate-700 flex justify-end">
              <button
                onClick={() => setCopyResultDetail(null)}
                className="px-4 py-2 bg-blue-600 text-white rounded-lg font-medium hover:bg-blue-700"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
