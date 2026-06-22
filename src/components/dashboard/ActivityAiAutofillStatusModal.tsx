import React from 'react';

type ModalStatus = 'processing' | 'success' | 'error' | 'info';
type StepStatus = 'pending' | 'processing' | 'success' | 'error';

interface ActivityAiAutofillStage {
  key: string;
  label: string;
  detail?: string;
  durationLabel: string;
  durationValue: string;
  extras: string[];
  status: StepStatus;
  progress: number;
}

interface ActivityAiAutofillStatusModalProps {
  isOpen: boolean;
  status: ModalStatus;
  title: string;
  message: string;
  stages: ActivityAiAutofillStage[];
  totalDuration: string;
  onClose: () => void;
}

const getStepStyles = (status: StepStatus) => {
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
      bar: 'bg-blue-500 animate-pulse',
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

const ActivityAiAutofillStatusModal: React.FC<ActivityAiAutofillStatusModalProps> = ({
  isOpen,
  status,
  title,
  message,
  stages,
  totalDuration,
  onClose,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[999] flex items-center justify-center p-4">
      <div className="app-overlay fixed inset-0 transition-opacity" onClick={onClose}></div>
      <div className="app-modal relative w-full max-w-lg overflow-hidden rounded-2xl border border-slate-200/80 shadow-2xl duration-200 animate-in fade-in zoom-in-95 dark:border-slate-800">
        <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-cyan-500 via-blue-500 to-indigo-500"></div>
        <div className="p-6">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div
                className={`flex h-9 w-9 items-center justify-center rounded-full ${
                  status === 'success'
                    ? 'bg-emerald-500 text-white'
                    : status === 'error'
                      ? 'bg-red-500 text-white'
                      : status === 'processing'
                        ? 'bg-blue-500 text-white'
                        : 'bg-slate-400 text-white'
                }`}
              >
                {status === 'success' && (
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
                {status === 'processing' && (
                  <svg
                    className="h-5 w-5 animate-spin"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                  >
                    <circle className="opacity-25" cx="12" cy="12" r="10" strokeWidth="3"></circle>
                    <path
                      className="opacity-90"
                      strokeWidth="3"
                      strokeLinecap="round"
                      d="M4 12a8 8 0 018-8"
                    ></path>
                  </svg>
                )}
                {status === 'error' && (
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
                {status === 'info' && (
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
                <h3 className="text-lg font-semibold text-slate-900 dark:text-white">{title}</h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Progress pemrosesan AI real-time
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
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
          <div className="mt-3 space-y-4 text-sm text-slate-700 dark:text-slate-300">
            <p>{message}</p>
            {stages.length > 0 && (
              <div className="app-surface-subtle space-y-3 rounded-xl border border-slate-200/80 p-3 dark:border-slate-800">
                {stages.map(stage => {
                  const styles = getStepStyles(stage.status);
                  const badgeText =
                    stage.status === 'success'
                      ? 'OK'
                      : stage.status === 'error'
                        ? 'ERR'
                        : stage.status === 'processing'
                          ? 'RUN'
                          : '...';

                  return (
                    <div
                      key={stage.key}
                      className={`rounded-lg border px-3 py-2 transition-colors ${styles.card}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className={`font-semibold ${styles.title}`}>{stage.label}</p>
                          {stage.detail && (
                            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">
                              {stage.detail}
                            </p>
                          )}
                          {stage.extras.map((extra, index) => (
                            <p
                              key={`${stage.key}-extra-${index}`}
                              className="mt-1 text-xs text-slate-600 dark:text-slate-300"
                            >
                              {extra}
                            </p>
                          ))}
                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                            {stage.durationLabel}: {stage.durationValue}
                          </p>
                        </div>
                        <span
                          className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-2 text-[11px] font-semibold ${styles.badge}`}
                        >
                          {badgeText}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 w-full rounded-full bg-white/80 dark:bg-slate-950/70">
                        <div
                          className={`h-1.5 rounded-full transition-all duration-500 ${styles.bar}`}
                          style={{ width: `${stage.progress}%` }}
                        ></div>
                      </div>
                    </div>
                  );
                })}

                <div className="rounded-lg border border-blue-200 bg-gradient-to-r from-blue-50 to-cyan-50 px-3 py-2 text-xs text-blue-900 dark:border-blue-900/40 dark:from-blue-500/10 dark:to-cyan-500/10 dark:text-blue-200">
                  <p className="font-semibold">Total Proses: {totalDuration}</p>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="app-surface-subtle flex justify-end border-t border-slate-200/80 px-6 py-4 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700"
          >
            {status === 'processing' ? 'Tutup' : 'Selesai'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ActivityAiAutofillStatusModal;
