import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { getPublishedArticles, Article, getSetting } from '@/services/apiService';
import { renderArticleContent } from '@/utils/articleContent';
import 'ckeditor5/ckeditor5-content.css';

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '';
  return new Date(dateStr).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

// Module-level cache to prevent loading state when switching tabs
let articlesCache: Article[] | null = null;
let tabOrderCache: string[] | null = null;

const InformasiSection: React.FC = () => {
  const [articles, setArticles] = useState<Article[]>(() => articlesCache || []);
  const [isLoading, setIsLoading] = useState(() => !articlesCache);
  const [activeTab, setActiveTab] = useState<string | null>(null);
  const [expandedArticles, setExpandedArticles] = useState<Record<string, boolean>>({});
  const [manualTabOrder, setManualTabOrder] = useState<string[]>(() => tabOrderCache || []);

  const toggleExpand = (id: string) => {
    setExpandedArticles(prev => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const loadArticles = useCallback(() => getPublishedArticles(), []);

  useEffect(() => {
    let cancelled = false;

    // Fetch manual tab order
    void (async () => {
      const orderJson = await getSetting('articleTabOrder', '0');
      if (orderJson && !cancelled) {
        try {
          const parsed = JSON.parse(orderJson);
          tabOrderCache = parsed;
          setManualTabOrder(parsed);
        } catch (e) {
          console.error('Failed to parse tab order', e);
        }
      }
    })();

    void (async () => {
      const data = await loadArticles();

      if (cancelled) return;

      // Sort articles by date (oldest first) as requested: "tanggal artikel yg duluan"
      const sortedData = [...data].sort((a, b) => {
        const dateA = a.published_at || a.created_at;
        const dateB = b.published_at || b.created_at;
        return dateA.localeCompare(dateB);
      });

      articlesCache = sortedData;
      setArticles(sortedData);
      setIsLoading(false);

      // Auto-select first tab
      if (data.length > 0) {
        const tabs = getUniqueTabs(data);
        if (tabs.length > 0) {
          setActiveTab(prev => prev || tabs[0]);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loadArticles]);

  // Extract unique tab names (tags field) from articles, preserving order of first occurrence
  const getUniqueTabs = (articleList: Article[], manualOrder: string[] = []): string[] => {
    const seen = new Set<string>();
    const tabsWithFirstArticleDate: Record<string, string> = {};
    const tabs: string[] = [];

    for (const article of articleList) {
      const tag = (article.tags || '').trim();
      if (tag && !seen.has(tag)) {
        seen.add(tag);
        tabs.push(tag);
        tabsWithFirstArticleDate[tag] = article.published_at || article.created_at;
      }
    }

    // Sort based on manualOrder if provided, else fallback to chronological
    return tabs.sort((a, b) => {
      const indexA = manualOrder.indexOf(a);
      const indexB = manualOrder.indexOf(b);

      if (indexA !== -1 && indexB !== -1) return indexA - indexB;
      if (indexA !== -1) return -1;
      if (indexB !== -1) return 1;

      // Fallback: chronological (oldest first)
      return (tabsWithFirstArticleDate[a] || '').localeCompare(tabsWithFirstArticleDate[b] || '');
    });
  };

  const tabs = useMemo(() => getUniqueTabs(articles, manualTabOrder), [articles, manualTabOrder]);

  // Articles for the active tab, sorted newest first
  const activeArticles = articles
    .filter(a => (a.tags || '').trim() === activeTab)
    .sort((a, b) => {
      const dateA = a.published_at || a.created_at;
      const dateB = b.published_at || b.created_at;
      return dateB.localeCompare(dateA);
    });

  // Set first tab if activeTab becomes invalid
  useEffect(() => {
    if (tabs.length > 0 && (!activeTab || !tabs.includes(activeTab))) {
      setActiveTab(tabs[0]);
    }
    // Reset expansion state when tab changes to ensure default collapse for multiple articles
    setExpandedArticles({});
  }, [tabs, activeTab]);

  return (
    <div className="space-y-3">
      {/* Sub-tabs Navigation — matching Program tab style */}
      <div className="border-b border-slate-200/80 dark:border-slate-800">
        <nav className="-mb-px flex space-x-8" aria-label="Tabs">
          {isLoading ? (
            // Skeleton tabs while loading
            <>
              {[1, 2, 3].map(i => (
                <div
                  key={i}
                  className="h-10 w-24 animate-pulse rounded bg-slate-200 dark:bg-slate-700 my-1"
                />
              ))}
            </>
          ) : tabs.length === 0 ? (
            <span className="py-1 text-sm text-slate-400 dark:text-slate-500">
              Belum ada artikel
            </span>
          ) : (
            tabs.map(tab => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                className={`${
                  activeTab === tab
                    ? 'border-blue-500 text-blue-600'
                    : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:border-slate-600'
                } inline-flex items-center gap-2 whitespace-nowrap py-2 px-1 border-b-2 font-medium text-sm transition-colors duration-200`}
              >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                <span>{tab}</span>
              </button>
            ))
          )}
        </nav>
      </div>

      {/* Content area */}
      <div className="max-w-[900px] mx-auto">
        {isLoading ? (
          <div className="space-y-4">
            <div className="h-6 w-48 animate-pulse rounded bg-slate-200 dark:bg-slate-700" />
            <div className="h-4 w-full animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            <div className="h-4 w-5/6 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
            <div className="h-4 w-4/6 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
          </div>
        ) : activeArticles.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 py-20 text-center dark:border-slate-800">
            <svg
              className="mb-3 h-12 w-12 text-slate-300 dark:text-slate-700"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z"
              />
            </svg>
            <p className="font-medium text-slate-500 dark:text-slate-400">Belum ada artikel</p>
            <p className="mt-1 text-sm text-slate-400 dark:text-slate-500">
              Artikel akan muncul di sini setelah admin mempublikasikannya.
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {activeArticles.map(article => {
              const isOnlyArticle = activeArticles.length === 1;
              const isExpanded = isOnlyArticle || expandedArticles[article.id];

              return (
                <div
                  key={article.id}
                  className="app-surface rounded-2xl border border-slate-200/80 shadow-sm dark:border-slate-800 overflow-hidden transition-all duration-300"
                >
                  {/* Article header */}
                  <div
                    className={`px-6 pt-6 pb-5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-900/30 flex items-start justify-between gap-4 ${
                      !isOnlyArticle
                        ? 'cursor-pointer hover:bg-slate-100/50 dark:hover:bg-slate-800/50 transition-colors'
                        : ''
                    }`}
                    onClick={() => !isOnlyArticle && toggleExpand(article.id)}
                  >
                    <div className="min-w-0">
                      <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 leading-tight">
                        {article.title}
                      </h3>
                      <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        {article.author_name && (
                          <span className="flex items-center gap-1.5">
                            <svg
                              className="h-3.5 w-3.5"
                              fill="none"
                              viewBox="0 0 24 24"
                              stroke="currentColor"
                              strokeWidth={2}
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
                              />
                            </svg>
                            {article.author_name}
                          </span>
                        )}
                        {article.published_at && (
                          <span className="flex items-center gap-1.5">
                            <svg
                              className="h-3.5 w-3.5"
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
                            {formatDate(article.published_at)}
                          </span>
                        )}
                      </div>
                    </div>

                    {!isOnlyArticle && (
                      <div className="mt-1 shrink-0">
                        <svg
                          className={`h-5 w-5 text-slate-400 transition-transform duration-300 ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                          fill="none"
                          viewBox="0 0 24 24"
                          stroke="currentColor"
                          strokeWidth={2}
                        >
                          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                        </svg>
                      </div>
                    )}
                  </div>

                  {/* Full Article content */}
                  {isExpanded && (
                    <div className="px-6 py-6 sm:px-8 sm:py-8 animate-in fade-in slide-in-from-top-2 duration-300">
                      <div
                        className="ck-content app-article-content max-w-none text-base text-slate-700 dark:text-slate-300"
                        dangerouslySetInnerHTML={{ __html: renderArticleContent(article.content) }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default InformasiSection;
