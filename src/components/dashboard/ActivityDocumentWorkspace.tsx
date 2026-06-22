import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ActivityDocumentTab from '@/components/dashboard/ActivityDocumentTab';
import type { Activity } from '@/types';
import type { ActivityDocumentTable, ActivityDocumentType } from '@/utils/activityDocumentTables';
import { normalizeActivityRowNumbers } from '@/utils/activityDocumentTables';
import {
  ActivityDocumentRtlNotesByScope,
  ActivityDocumentRtlStatusByScope,
  loadActivityDocumentRtlNotesByScope,
  loadActivityDocumentRtlStatusByScope,
  saveActivityDocumentRtlNotesByScope,
  saveActivityDocumentRtlStatusByScope,
} from '@/utils/activityDocumentSettings';

interface ActivityDocumentWorkspaceProps {
  documentType: ActivityDocumentType;
  allActivities?: Activity[];
  selectedActivities: Activity[];
  basePreviewTable: ActivityDocumentTable;
  overridePreviewTable?: ActivityDocumentTable | null;
  overridePreviewKey?: string | number;
  searchTerm?: string;
  filterMonth: number | 'all' | 'no-date';
  filterYear: number | 'all';
  onToggleActivity: (documentType: ActivityDocumentType, activityId: string) => void;
  lockedActivityIds?: string[];
  onPreviewTableChange?: (previewTable: ActivityDocumentTable) => void;
  userId?: string;
  scopeKey: string;
  scopeUnitId?: number | null;
  isAdmin?: boolean;
  isGlobalView?: boolean;
  onUnitSelect?: (unitId: number) => void;
}

const ActivityDocumentWorkspace: React.FC<ActivityDocumentWorkspaceProps> = ({
  documentType,
  allActivities,
  selectedActivities,
  basePreviewTable,
  overridePreviewTable = null,
  overridePreviewKey,
  searchTerm,
  filterMonth,
  filterYear,
  onToggleActivity,
  lockedActivityIds = [],
  onPreviewTableChange,
  userId,
  scopeKey,
  scopeUnitId,
  isAdmin,
  isGlobalView,
  onUnitSelect,
}) => {
  const [rtlStatusByScope, setRtlStatusByScope] = useState<ActivityDocumentRtlStatusByScope>({});
  const [rtlNotesByScope, setRtlNotesByScope] = useState<ActivityDocumentRtlNotesByScope>({});

  useEffect(() => {
    const loadRtlStatus = async () => {
      try {
        setRtlStatusByScope(
          await loadActivityDocumentRtlStatusByScope(userId, { unitId: scopeUnitId })
        );
      } catch (error) {
        console.error('Gagal memuat status RTL:', error);
        setRtlStatusByScope({});
      }
    };

    loadRtlStatus();
  }, [scopeUnitId, userId]);

  useEffect(() => {
    const loadRtlNotes = async () => {
      try {
        setRtlNotesByScope(
          await loadActivityDocumentRtlNotesByScope(userId, { unitId: scopeUnitId })
        );
      } catch (error) {
        console.error('Gagal memuat catatan RTL:', error);
        setRtlNotesByScope({});
      }
    };

    loadRtlNotes();
  }, [scopeUnitId, userId]);

  const previewTable = useMemo(
    () => normalizeActivityRowNumbers(overridePreviewTable || basePreviewTable),
    [basePreviewTable, overridePreviewKey, overridePreviewTable]
  );
  const currentRtlStatusMap = useMemo(
    () => rtlStatusByScope[scopeKey] || {},
    [rtlStatusByScope, scopeKey]
  );
  const currentRtlNotesMap = useMemo(
    () => rtlNotesByScope[scopeKey] || {},
    [rtlNotesByScope, scopeKey]
  );

  useEffect(() => {
    onPreviewTableChange?.(previewTable);
  }, [onPreviewTableChange, previewTable]);

  const handleToggleRtlStatus = useCallback(
    async (rtlItemKey: string) => {
      if (!userId || !rtlItemKey) return;

      const previousStatusByScope = rtlStatusByScope;
      const nextScopeStatus = {
        ...currentRtlStatusMap,
        [rtlItemKey]: !currentRtlStatusMap[rtlItemKey],
      };
      const nextStatusByScope: ActivityDocumentRtlStatusByScope = {
        ...rtlStatusByScope,
        [scopeKey]: nextScopeStatus,
      };

      setRtlStatusByScope(nextStatusByScope);

      try {
        await saveActivityDocumentRtlStatusByScope(userId, nextStatusByScope, {
          unitId: scopeUnitId,
        });
      } catch (error) {
        console.error('Gagal menyimpan status RTL:', error);
        setRtlStatusByScope(previousStatusByScope);
      }
    },
    [currentRtlStatusMap, rtlStatusByScope, scopeKey, scopeUnitId, userId]
  );

  const handleRtlNoteChange = useCallback(
    async (rtlItemKey: string, note: string) => {
      if (!userId || !rtlItemKey) return;

      const previousNotesByScope = rtlNotesByScope;
      const trimmedNote = note.trim();
      const nextScopeNotes = { ...currentRtlNotesMap };

      if (trimmedNote) {
        nextScopeNotes[rtlItemKey] = note;
      } else {
        delete nextScopeNotes[rtlItemKey];
      }

      const nextNotesByScope: ActivityDocumentRtlNotesByScope = {
        ...rtlNotesByScope,
        [scopeKey]: nextScopeNotes,
      };

      setRtlNotesByScope(nextNotesByScope);

      try {
        await saveActivityDocumentRtlNotesByScope(userId, nextNotesByScope, {
          unitId: scopeUnitId,
        });
      } catch (error) {
        console.error('Gagal menyimpan catatan RTL:', error);
        setRtlNotesByScope(previousNotesByScope);
      }
    },
    [currentRtlNotesMap, rtlNotesByScope, scopeKey, scopeUnitId, userId]
  );

  return (
    <ActivityDocumentTab
      documentType={documentType}
      allActivities={allActivities}
      selectedActivities={selectedActivities}
      previewTable={previewTable}
      searchTerm={searchTerm}
      filterMonth={filterMonth}
      filterYear={filterYear}
      onToggleActivity={onToggleActivity}
      lockedActivityIds={lockedActivityIds}
      rtlStatusMap={currentRtlStatusMap}
      onToggleRtlStatus={handleToggleRtlStatus}
      rtlNotesMap={currentRtlNotesMap}
      onRtlNoteChange={handleRtlNoteChange}
      isAdmin={isAdmin}
      isGlobalView={isGlobalView}
      onUnitSelect={onUnitSelect}
    />
  );
};

export default ActivityDocumentWorkspace;
