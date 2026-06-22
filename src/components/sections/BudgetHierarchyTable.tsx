import React, { useState } from 'react';
import { ExcelData } from '@/types';

interface BudgetHierarchyTableProps {
  displayedData: ExcelData;
  searchTerm: string;
  maxDepth: number;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onSearchTermChange: (value: string) => void;
  onDepthChange: (depth: number) => void;
  onDownload: () => void;
  toggleNode: (path: string, isDataGroup: boolean) => void;
}

const BudgetHierarchyTable: React.FC<BudgetHierarchyTableProps> = ({
  displayedData,
  searchTerm,
  maxDepth,
  isExpanded,
  onToggleExpand,
  onSearchTermChange,
  onDepthChange,
  onDownload,
  toggleNode,
}) => {
  const isSearching = Boolean(searchTerm.trim());
  const [expandedContexts, setExpandedContexts] = useState<Record<string, boolean>>({});

  const toggleContext = (id: string) => {
    setExpandedContexts(prev => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const renderHierarchyGuide = (level: number) => {
    if (level <= 0) return null;
    const step = 20;

    return (
      <span
        className="pointer-events-none absolute top-0 bottom-0 w-px bg-slate-200 dark:bg-slate-700"
        style={{ left: `${10 + (level - 1) * step}px` }}
      />
    );
  };

  return (
    <div className="app-surface mb-6 overflow-hidden rounded-2xl border border-slate-200/80 shadow-sm dark:border-slate-800">
      {/* Search and Filter Section */}
      <div>
        <div className="app-surface-subtle border-b border-slate-200/80 p-3 dark:border-slate-800">
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 w-full">
            <div className="flex-1 w-full flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <input
                  type="text"
                  placeholder="Cari kode/uraian..."
                  value={searchTerm}
                  onChange={e => onSearchTermChange(e.target.value)}
                  className="app-input block w-full rounded-md py-1 pl-10 pr-16 text-sm focus:border-blue-500 focus:ring-blue-500"
                  title="Contoh: a and b atau x or y"
                />
                <div className="absolute inset-y-0 right-0 flex items-center pr-3 space-x-2">
                  <div className="relative group">
                    <svg
                      className="h-4 w-4 cursor-help text-slate-400 hover:text-slate-600 dark:text-slate-500 dark:hover:text-slate-200"
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
                      />
                    </svg>
                    <div
                      className="absolute z-20 invisible w-72 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-700 shadow-lg group-hover:visible dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      style={{ top: 'calc(100% + 8px)', right: '0' }}
                    >
                      <p className="mb-2 border-b border-slate-200 pb-1 font-semibold text-slate-900 dark:border-slate-700 dark:text-slate-100">
                        Panduan Pencarian
                      </p>
                      <p>
                        <code className="text-blue-600">ATK AND 521211</code>: Mencari baris yang
                        mengandung KEDUA kata.
                      </p>
                      <p>
                        <code className="text-blue-600">ATK OR 521211</code>: Mencari baris yang
                        mengandung SALAH SATU kata.
                      </p>
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        - Tidak case-sensitive. Kombinasikan dengan `AND` atau `OR`.
                      </p>
                    </div>
                  </div>
                  <svg
                    className="pointer-events-none h-5 w-5 text-slate-400 dark:text-slate-500"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                    xmlns="http://www.w3.org/2000/svg"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M19 9l-7 7-7-7"
                    />
                  </svg>
                </div>
              </div>
              <div className="flex items-center">
                <label
                  htmlFor="depthSelect"
                  className="mr-2 whitespace-nowrap text-sm font-medium text-slate-700 dark:text-slate-200"
                >
                  Level:
                </label>
                <select
                  id="depthSelect"
                  value={maxDepth}
                  onChange={e => onDepthChange(parseInt(e.target.value, 10))}
                  className="app-input block rounded-md py-1 pl-2 pr-8 text-sm"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8].map(l => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex space-x-1.5 w-full sm:w-auto mt-1 sm:mt-0">
              <button
                onClick={onDownload}
                className="inline-flex items-center justify-center px-3 py-1 text-xs text-white bg-blue-600 hover:bg-blue-700 rounded-md transition-colors w-1/2 sm:w-auto"
              >
                Unduh Hasil
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Table Content */}
      <div className="overflow-x-auto p-3">
        <table className="app-table min-w-full border-separate border-spacing-0">
          <thead className="sticky top-0 z-10">
            <tr className="text-left text-sm font-semibold text-slate-700 dark:text-slate-200">
              <th className="w-[210px] rounded-l-xl bg-slate-100 px-4 py-3 dark:bg-slate-800">
                Kode
              </th>
              <th className="w-[360px] bg-slate-100 px-4 py-3 dark:bg-slate-800">Uraian</th>
              <th className="w-[170px] bg-slate-100 px-4 py-3 text-right dark:bg-slate-800">
                Pagu Revisi
              </th>
              <th className="w-[170px] bg-slate-100 px-4 py-3 text-right dark:bg-slate-800">
                Realisasi
              </th>
              <th className="w-[150px] bg-slate-100 px-4 py-3 text-right dark:bg-slate-800">
                Sisa
              </th>
              <th className="w-[140px] rounded-r-xl bg-slate-100 px-4 py-3 text-right dark:bg-slate-800">
                Persentase
              </th>
            </tr>
          </thead>
          <tbody className="bg-white dark:bg-slate-900">
            {displayedData.map((row, rowIndex) => {
              const showExpandCollapse = row.__hasChildren || row.__isDataGroup;
              const isGroup = row.__isGroup;
              const paguRevisi = row[2];
              const sdPeriode = row[6];
              const level = Number(row.__level ?? 0);
              const depth = Math.max(level, 0);
              const indent = depth * 20;
              const rawCode = String(row[0] ?? '');
              const codeSegments = rawCode.split('.');
              const showFullCode = isSearching;
              const displayCode =
                showFullCode && rawCode
                  ? rawCode
                  : level > 0 && codeSegments.length > 0
                    ? codeSegments.pop() || rawCode
                    : rawCode;

              return (
                <React.Fragment key={`${row.__path}-${rowIndex}`}>
                  {(() => {
                    const prevRow = rowIndex > 0 ? displayedData[rowIndex - 1] : null;
                    const showContext =
                      row.__searchContext &&
                      (!prevRow || row.__searchContext !== prevRow.__searchContext);
                    const isContextExpanded = expandedContexts[row.__path || rowIndex];

                    return showContext ? (
                      <tr
                        className="cursor-pointer bg-blue-50/50 transition-colors hover:bg-blue-100/50 dark:bg-blue-500/10 dark:hover:bg-blue-500/15"
                        onClick={() => toggleContext(row.__path || String(rowIndex))}
                      >
                        <td
                          colSpan={6}
                          className="border-b border-slate-100 px-6 py-1.5 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400"
                        >
                          <div className="flex items-center gap-2">
                            <svg
                              className={`h-3 w-3 transform text-slate-400 transition-transform dark:text-slate-500 ${isContextExpanded ? 'rotate-90' : ''}`}
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M9 5l7 7-7 7"
                              />
                            </svg>
                            <span title="Klik untuk melihat detail hirarki">
                              {isContextExpanded ? row.__fullSearchContext : row.__searchContext}
                            </span>
                          </div>
                        </td>
                      </tr>
                    ) : null;
                  })()}
                  <tr
                    className={`transition-colors ${
                      isGroup
                        ? 'bg-slate-100 font-medium dark:bg-slate-800/70'
                        : row.__hasChildren || row.__isDataGroup
                          ? 'bg-slate-50 dark:bg-slate-800/40'
                          : 'bg-white dark:bg-slate-900'
                    } hover:bg-blue-50 dark:hover:bg-slate-800/90`}
                  >
                    <td className="border-b border-slate-200 px-4 py-0 whitespace-nowrap text-sm font-medium text-slate-900 dark:border-slate-800 dark:text-slate-100">
                      <div
                        className="relative flex min-h-[48px] items-center"
                        style={{ paddingLeft: `${indent}px` }}
                      >
                        {renderHierarchyGuide(depth)}
                        <div className="relative z-[1] flex items-center">
                          {showExpandCollapse && (
                            <button
                              type="button"
                              onClick={() => toggleNode(row.__path, row.__isDataGroup)}
                              className={`mr-2 flex h-6 w-6 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-700 ${
                                row.__isExpanded
                                  ? 'text-slate-600 dark:text-slate-200'
                                  : 'text-slate-500 dark:text-slate-400'
                              }`}
                              aria-label={
                                row.__isExpanded ? 'Collapse kode akun' : 'Expand kode akun'
                              }
                            >
                              <svg
                                className={`h-4 w-4 transition-transform ${
                                  row.__isExpanded ? 'rotate-90' : ''
                                }`}
                                fill="none"
                                viewBox="0 0 24 24"
                                stroke="currentColor"
                                strokeWidth={2}
                              >
                                <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
                              </svg>
                            </button>
                          )}
                          {!showExpandCollapse && <div className="mr-2 h-6 w-6" />}
                          <span>{displayCode}</span>
                        </div>
                      </div>
                    </td>
                    <td className="border-b border-slate-200 px-4 py-3 text-sm text-slate-700 dark:border-slate-800 dark:text-slate-200">
                      <div className="font-medium">{row[1]}</div>
                    </td>
                    <td className="border-b border-slate-200 px-4 py-3 text-right text-slate-900 dark:border-slate-800 dark:text-slate-100">
                      {typeof paguRevisi === 'number'
                        ? paguRevisi.toLocaleString('id-ID')
                        : paguRevisi}
                    </td>
                    <td className="border-b border-slate-200 px-4 py-3 text-right text-slate-900 dark:border-slate-800 dark:text-slate-100">
                      {typeof sdPeriode === 'number'
                        ? sdPeriode.toLocaleString('id-ID')
                        : sdPeriode}
                    </td>
                    <td className="border-b border-slate-200 px-4 py-3 text-right text-slate-900 dark:border-slate-800 dark:text-slate-100">
                      {typeof paguRevisi === 'number' && typeof sdPeriode === 'number'
                        ? (paguRevisi - sdPeriode).toLocaleString('id-ID')
                        : ''}
                    </td>
                    <td className="border-b border-slate-200 px-4 py-3 text-right text-slate-900 dark:border-slate-800 dark:text-slate-100">
                      {paguRevisi > 0 && typeof sdPeriode === 'number'
                        ? `${((sdPeriode / paguRevisi) * 100).toFixed(2)}%`
                        : ''}
                    </td>
                  </tr>
                </React.Fragment>
              );
            })}

            {isSearching && (
              <tr className="border-t-2 border-slate-300 bg-slate-100 font-bold dark:border-slate-600 dark:bg-slate-800/70">
                <td colSpan={2} className="px-6 py-2 text-sm text-slate-900 dark:text-slate-100">
                  Total Hasil Pencarian
                </td>
                <td className="px-6 py-2 text-right text-sm text-slate-900 dark:text-slate-100">
                  {(() => {
                    const dataRows = displayedData.filter(
                      row => !row.__hasChildren && !row.__isDataGroup
                    );
                    return dataRows
                      .reduce((sum, row) => sum + (Number(row[2]) || 0), 0)
                      .toLocaleString('id-ID');
                  })()}
                </td>
                <td className="px-6 py-2 text-right text-sm text-slate-900 dark:text-slate-100">
                  {(() => {
                    const dataRows = displayedData.filter(
                      row => !row.__hasChildren && !row.__isDataGroup
                    );
                    const totalPagu = dataRows.reduce((sum, row) => sum + (Number(row[2]) || 0), 0);
                    const totalRealisasi = dataRows.reduce(
                      (sum, row) => sum + (Number(row[6]) || 0),
                      0
                    );
                    return (totalPagu - totalRealisasi).toLocaleString('id-ID');
                  })()}
                </td>
                <td className="px-6 py-2 text-right text-sm text-slate-900 dark:text-slate-100">
                  {(() => {
                    const dataRows = displayedData.filter(
                      row => !row.__hasChildren && !row.__isDataGroup
                    );
                    return dataRows
                      .reduce((sum, row) => sum + (Number(row[6]) || 0), 0)
                      .toLocaleString('id-ID');
                  })()}
                </td>
                <td className="px-6 py-2 text-right text-sm text-slate-900 dark:text-slate-100">
                  {(() => {
                    const dataRows = displayedData.filter(
                      row => !row.__hasChildren && !row.__isDataGroup
                    );
                    const totalPagu = dataRows.reduce((sum, row) => sum + (Number(row[2]) || 0), 0);
                    const totalRealisasi = dataRows.reduce(
                      (sum, row) => sum + (Number(row[6]) || 0),
                      0
                    );
                    return totalPagu > 0
                      ? `${((totalRealisasi / totalPagu) * 100).toFixed(2)}%`
                      : '0%';
                  })()}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export default BudgetHierarchyTable;
