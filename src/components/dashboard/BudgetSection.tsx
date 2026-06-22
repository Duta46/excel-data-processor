import React, { Suspense } from 'react';
import BudgetOverviewPanel from './BudgetOverviewPanel';
import AccountSummaryPanel from './AccountSummaryPanel';
import UnitSummaryPanel from './UnitSummaryPanel';
import BudgetHierarchyTable from '../sections/BudgetHierarchyTable';
import { formatCurrency } from '@/utils/formatUtils';
import type { ProcessingResult } from '@/types';

const MonthlyAnalyticsPanel = React.lazy(
  () => import('@/components/dashboard/MonthlyAnalyticsPanel')
);
const TrendAnalyticsPanel = React.lazy(() => import('@/components/dashboard/TrendAnalyticsPanel'));

interface UnitSummary {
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
}

interface UnitOption {
  id: number;
  name: string;
  allowedPatterns: string[];
  displayName?: string;
  depth?: number;
}

interface BudgetSectionProps {
  activeTotals: any;
  progressPercentage: number;
  additionalTotals: any;
  budgetView: string;
  level7Totals: any;
  setBudgetView: (view: string) => void;
  showAccountSummary: boolean;
  setShowAccountSummary: React.Dispatch<React.SetStateAction<boolean>>;
  displayedData: any[];
  searchTerm: string;
  maxDepth: number;
  isTableExpanded: boolean;
  setIsTableExpanded: React.Dispatch<React.SetStateAction<boolean>>;
  setSearchTerm: (term: string) => void;
  handleDepthChange: (depth: number) => void;
  handleDownload: () => void;
  toggleNode: (path: string) => void;
  isAdmin?: boolean;
  unitSummaries?: UnitSummary[];
  isLoadingUnitSummaries?: boolean;
  unitOptions?: UnitOption[];
  selectedAccountFilterUnit?: number | null;
  onAccountFilterUnitChange?: (unitId: number | null) => void;
  rawData?: any[];
  accountNameMap?: Map<string, string>;
  toolbar?: React.ReactNode;
  
  // Analytics sub-tabs props
  currentReport?: any;
  allReports?: any[];
  currentResult?: ProcessingResult | null;
  isAdminUpload?: boolean;
  selectedYear?: number;
  onAIAnalysis?: (analysis: string) => void;
  isLoadingAnalytics?: boolean;
}

const BudgetSection: React.FC<BudgetSectionProps> = ({
  activeTotals,
  progressPercentage,
  additionalTotals,
  budgetView,
  level7Totals,
  setBudgetView,
  showAccountSummary,
  setShowAccountSummary,
  displayedData,
  searchTerm,
  maxDepth,
  isTableExpanded,
  setIsTableExpanded,
  setSearchTerm,
  handleDepthChange,
  handleDownload,
  toggleNode,
  isAdmin = false,
  unitSummaries = [],
  isLoadingUnitSummaries = false,
  unitOptions = [],
  selectedAccountFilterUnit = null,
  onAccountFilterUnitChange,
  rawData = [],
  accountNameMap,
  toolbar,
  
  // Analytics sub-tabs props
  currentReport,
  allReports,
  currentResult,
  isAdminUpload,
  selectedYear,
  onAIAnalysis,
}) => {
  const [activeTab, setActiveTab] = React.useState<'summary' | 'units' | 'hierarchy' | 'monthly' | 'trends'>(() => {
    const saved = localStorage.getItem('sapa_activeBudgetTab');
    return (saved as 'summary' | 'units' | 'hierarchy' | 'monthly' | 'trends') || 'summary';
  });

  React.useEffect(() => {
    localStorage.setItem('sapa_activeBudgetTab', activeTab);
  }, [activeTab]);

  return (
    <div className="space-y-3">
      {/* Sub-tabs Navigation */}
      <div className="border-b border-slate-200/80 dark:border-slate-800">
        <nav className="-mb-px flex space-x-8 overflow-x-auto" aria-label="Tabs">
          <button
            onClick={() => setActiveTab('summary')}
            className={`${activeTab === 'summary'
              ? 'border-blue-500 text-blue-600'
              : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              } inline-flex items-center gap-2 whitespace-nowrap py-2 px-1 border-b-2 font-medium text-sm transition-colors duration-200`}
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 4h6v6H4V4zm10 0h6v6h-6V4zM4 14h6v6H4v-6zm10 0h6v6h-6v-6z" />
            </svg>
            Ringkasan Anggaran
          </button>

          {isAdmin && (
            <button
              onClick={() => setActiveTab('units')}
              className={`${activeTab === 'units'
                ? 'border-blue-500 text-blue-600'
                : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
                } inline-flex items-center gap-2 whitespace-nowrap py-2 px-1 border-b-2 font-medium text-sm transition-colors duration-200`}
            >
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M3 21h18M5 21V7l8-4v18M19 21V11l-6-4M9 9h1m-1 4h1m-1 4h1" />
              </svg>
              Ringkasan Unit
            </button>
          )}

          <button
            onClick={() => setActiveTab('hierarchy')}
            className={`${activeTab === 'hierarchy'
              ? 'border-blue-500 text-blue-600'
              : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              } inline-flex items-center gap-2 whitespace-nowrap py-2 px-1 border-b-2 font-medium text-sm transition-colors duration-200`}
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
            </svg>
            Detail Hierarki
          </button>

          <button
            onClick={() => setActiveTab('monthly')}
            className={`${activeTab === 'monthly'
              ? 'border-blue-500 text-blue-600'
              : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              } inline-flex items-center gap-2 whitespace-nowrap py-2 px-1 border-b-2 font-medium text-sm transition-colors duration-200`}
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
            Grafik Bulanan
          </button>

          <button
            onClick={() => setActiveTab('trends')}
            className={`${activeTab === 'trends'
              ? 'border-blue-500 text-blue-600'
              : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'
              } inline-flex items-center gap-2 whitespace-nowrap py-2 px-1 border-b-2 font-medium text-sm transition-colors duration-200`}
          >
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M13 7h8m0 0v8m0-8l-8 8-4-4-6 6" />
            </svg>
            Tren Bulanan
          </button>
        </nav>
      </div>

      {/* Toolbar / Filters */}
      {toolbar}

      {/* Tab Content */}
      <div className="min-h-[500px]">
        {activeTab === 'summary' && (
          <div className="space-y-6">
            <BudgetOverviewPanel
              activeTotals={activeTotals}
              progressPercentage={progressPercentage}
              additionalTotals={additionalTotals}
              budgetView={budgetView}
              formatCurrency={formatCurrency}
            />
            <AccountSummaryPanel
              totals={level7Totals}
              budgetView={budgetView}
              show={showAccountSummary}
              onToggle={() => setShowAccountSummary(prev => !prev)}
              formatCurrency={formatCurrency}
              isAdmin={isAdmin}
              units={unitOptions}
              selectedUnitId={selectedAccountFilterUnit}
              onUnitChange={onAccountFilterUnitChange}
              rawData={rawData}
              accountNameMap={accountNameMap}
            />
          </div>
        )}

        {/* Unit Summary Panel - Only for Admin */}
        {activeTab === 'units' && isAdmin && (
          <UnitSummaryPanel
            unitSummaries={unitSummaries}
            formatCurrency={formatCurrency}
            isLoading={isLoadingUnitSummaries}
            selectedUnitId={selectedAccountFilterUnit}
            onUnitClick={onAccountFilterUnitChange}
          />
        )}

        {activeTab === 'hierarchy' && (
          <BudgetHierarchyTable
            displayedData={displayedData}
            searchTerm={searchTerm}
            maxDepth={maxDepth}
            isExpanded={isTableExpanded}
            onToggleExpand={() => setIsTableExpanded(prev => !prev)}
            onSearchTermChange={setSearchTerm}
            onDepthChange={handleDepthChange}
            onDownload={handleDownload}
            toggleNode={toggleNode}
          />
        )}

        {activeTab === 'monthly' && (
          <Suspense
            fallback={
              <div className="flex items-center justify-center py-24 text-sm text-slate-500 dark:text-slate-400">
                Memuat panel analitik...
              </div>
            }
          >
            <MonthlyAnalyticsPanel
              currentReport={currentReport}
              allReports={allReports}
              currentResult={currentResult}
              selectedYear={selectedYear || 2026}
              onAIAnalysis={onAIAnalysis || (() => {})}
            />
          </Suspense>
        )}

        {activeTab === 'trends' && (
          <Suspense
            fallback={
              <div className="flex items-center justify-center py-24 text-sm text-slate-500 dark:text-slate-400">
                Memuat panel analitik...
              </div>
            }
          >
            <TrendAnalyticsPanel
              allReports={allReports || []}
              currentResult={currentResult}
              isAdminUpload={isAdminUpload}
              onAIAnalysis={onAIAnalysis || (() => {})}
              selectedYear={selectedYear || 2026}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
};

export default BudgetSection;
