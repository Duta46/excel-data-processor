import React from 'react';

interface DocumentLockBannerProps {
  documentLabel: string;
  snapshot: {
    signed_by?: string | null;
    signed_at: string;
  };
  onUnlock: () => void;
  isAdmin?: boolean;
}

const DocumentLockBanner: React.FC<DocumentLockBannerProps> = ({
  documentLabel,
  snapshot,
  onUnlock,
  isAdmin = false,
}) => {
  const formattedDate = new Date(snapshot.signed_at).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-blue-200 bg-blue-50/70 p-4 dark:border-blue-900/40 dark:bg-blue-950/20 sm:flex-row sm:items-center sm:justify-between animate-fade-in">
      <div className="flex items-center gap-3">
        <div className="rounded-full bg-blue-500/10 p-2 text-blue-600 dark:bg-blue-400/10 dark:text-blue-400">
          <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
            />
          </svg>
        </div>
        <div className="text-sm text-blue-800 dark:text-blue-300">
          Dokumen {documentLabel} bulan ini telah disahkan oleh{' '}
          <span className="font-semibold">{snapshot.signed_by || 'Staf'}</span> pada{' '}
          <span className="font-semibold">{formattedDate}</span>.
        </div>
      </div>
      {!isAdmin && (
        <button
          type="button"
          onClick={onUnlock}
          className="rounded-lg bg-blue-600 px-4 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-500 transition-colors cursor-pointer"
        >
          Buka Kunci
        </button>
      )}
    </div>
  );
};

export default DocumentLockBanner;
