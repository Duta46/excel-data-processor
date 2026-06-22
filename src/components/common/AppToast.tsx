import React, { useEffect } from 'react';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

interface AppToastProps {
  open: boolean;
  title: string;
  lines?: string[];
  variant?: ToastVariant;
  autoHideMs?: number;
  onClose: () => void;
}

const variantClasses: Record<ToastVariant, { container: string; icon: string; text: string }> = {
  success: {
    container: 'border-emerald-200 bg-emerald-50 dark:border-emerald-900/40 dark:bg-emerald-900/20',
    icon: 'text-emerald-600 dark:text-emerald-300',
    text: 'text-emerald-800 dark:text-emerald-200',
  },
  error: {
    container: 'border-red-200 bg-red-50 dark:border-red-900/40 dark:bg-red-900/20',
    icon: 'text-red-600 dark:text-red-300',
    text: 'text-red-800 dark:text-red-200',
  },
  warning: {
    container: 'border-amber-200 bg-amber-50 dark:border-amber-900/40 dark:bg-amber-900/20',
    icon: 'text-amber-600 dark:text-amber-300',
    text: 'text-amber-800 dark:text-amber-200',
  },
  info: {
    container: 'border-blue-200 bg-blue-50 dark:border-blue-900/40 dark:bg-blue-900/20',
    icon: 'text-blue-600 dark:text-blue-300',
    text: 'text-blue-800 dark:text-blue-200',
  },
};

export const AppToast: React.FC<AppToastProps> = ({
  open,
  title,
  lines = [],
  variant = 'info',
  autoHideMs = 5000,
  onClose,
}) => {
  useEffect(() => {
    if (!open || autoHideMs <= 0) return;
    const timeout = window.setTimeout(onClose, autoHideMs);
    return () => window.clearTimeout(timeout);
  }, [open, autoHideMs, onClose]);

  if (!open) return null;

  const colors = variantClasses[variant];
  const iconPath =
    variant === 'success'
      ? 'M20 6 9 17l-5-5'
      : variant === 'error'
        ? 'M18 6 6 18M6 6l12 12'
        : variant === 'warning'
          ? 'M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z'
          : 'M12 8v4m0 4h.01';

  return (
    <div className={`fixed top-5 right-5 z-[60] w-full max-w-md rounded-lg border p-4 shadow-lg ${colors.container}`}>
      <div className="flex items-start gap-3">
        <div className={`mt-0.5 ${colors.icon}`}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d={iconPath}></path>
          </svg>
        </div>
        <div className="flex-1">
          <p className={`font-semibold ${colors.text}`}>{title}</p>
          {lines.map((line, idx) => (
            <p key={`${line}-${idx}`} className={`mt-1 text-sm ${colors.text}`}>
              {line}
            </p>
          ))}
        </div>
        <button
          onClick={onClose}
          className={`${colors.text} hover:opacity-80`}
          aria-label="Tutup notifikasi"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>
    </div>
  );
};

export default AppToast;
