import React, { useState, useMemo } from 'react';
import type { Activity } from '@/types';
import ActivityDocumentWorkspace from '@/components/dashboard/ActivityDocumentWorkspace';
import { buildActivityDocumentTable } from '@/utils/activityDocumentTables';

interface AdminUnitAccordionProps {
  unit: { id?: number; name: string };
  documentType: 'rkb' | 'lkbb';
  allActivities: Activity[];
  selectedActivities: Activity[];
  mandatoryActivityIds?: string[];
  komponenDisplayMap: Record<string, string>;
  searchTerm: string;
  filterMonth: number | 'all' | 'no-date';
  filterYear: number | 'all';
  onToggleActivity: (documentType: 'rkb' | 'lkbb', activityId: string) => void;
  userId?: string;
  scopeKey: string;
  matchesPeriod: (activity: Activity) => boolean;
}

const AdminUnitAccordion: React.FC<AdminUnitAccordionProps> = ({
  unit,
  documentType,
  allActivities,
  selectedActivities,
  mandatoryActivityIds = [],
  komponenDisplayMap,
  searchTerm,
  filterMonth,
  filterYear,
  onToggleActivity,
  userId,
  scopeKey,
  matchesPeriod,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);

  const unitActivities = useMemo(() => allActivities.filter(a => a.unitId === unit.id), [allActivities, unit.id]);
  const unitSelectedActivities = useMemo(() => selectedActivities.filter(a => a.unitId === unit.id), [selectedActivities, unit.id]);

  // Count unit activities that match the current period
  const periodActivities = useMemo(() => unitActivities.filter(matchesPeriod), [unitActivities, matchesPeriod]);

  const totalCount = periodActivities.length;
  const selectedIdSet = useMemo(() => new Set(unitSelectedActivities.map(a => a.id)), [unitSelectedActivities]);
  const includedCount = periodActivities.filter(a => selectedIdSet.has(a.id)).length;
  const remainingCount = totalCount - includedCount;

  const docLabel = documentType === 'rkb' ? 'RKB' : 'LKKB';

  const basePreviewTable = useMemo(() => {
    if (!isExpanded) return { headers: [], rows: [] };
    return buildActivityDocumentTable(documentType, unitSelectedActivities, komponenDisplayMap, mandatoryActivityIds);
  }, [documentType, isExpanded, komponenDisplayMap, mandatoryActivityIds, unitSelectedActivities]);

  return (
    <div
      className={`rounded-xl border transition-colors ${
        isExpanded
          ? 'border-blue-300 bg-white shadow-sm dark:border-blue-800 dark:bg-slate-900/60'
          : 'border-slate-200 bg-slate-50 hover:border-blue-300 hover:bg-blue-50/50 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-blue-900 dark:hover:bg-blue-900/20'
      }`}
    >
      <button
        onClick={() => setIsExpanded(prev => !prev)}
        className="flex w-full items-center justify-between px-4 py-3 text-left transition-colors"
      >
        <div className="flex flex-col gap-1">
          <div className={`text-sm font-semibold transition-colors ${
            isExpanded
              ? 'text-blue-700 dark:text-blue-400'
              : 'text-slate-800 dark:text-slate-200'
          }`}>
            {unit.name}
          </div>
          <div className="flex items-center gap-3 text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>{totalCount} Kegiatan</span>
            <span className="text-slate-300 dark:text-slate-600">•</span>
            <span className="text-emerald-600 dark:text-emerald-400">
              {includedCount} Masuk {docLabel}
            </span>
            {remainingCount > 0 && (
              <>
                <span className="text-slate-300 dark:text-slate-600">•</span>
                <span className="text-amber-600 dark:text-amber-400">
                  {remainingCount} Belum
                </span>
              </>
            )}
          </div>
        </div>
        <svg
          className={`h-5 w-5 text-slate-400 transition-transform duration-200 ${
            isExpanded ? 'rotate-180 text-blue-500' : ''
          }`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
        >
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {isExpanded && (
        <div className="border-t border-slate-100 p-4 dark:border-slate-800">
          <ActivityDocumentWorkspace
            documentType={documentType}
            allActivities={unitActivities}
            selectedActivities={unitSelectedActivities}
            basePreviewTable={basePreviewTable}
            searchTerm={searchTerm}
            filterMonth={filterMonth}
            filterYear={filterYear}
            onToggleActivity={onToggleActivity}
            lockedActivityIds={mandatoryActivityIds}
            userId={userId}
            scopeKey={`${scopeKey}-${unit.id}`}
            scopeUnitId={unit.id}
            isAdmin={true}
            isGlobalView={false}
          />
        </div>
      )}
    </div>
  );
};

export default AdminUnitAccordion;
