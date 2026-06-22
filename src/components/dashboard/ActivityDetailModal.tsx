import React from 'react';
import { createPortal } from 'react-dom';
import { Activity, ActivityAttachment } from '@/types';

interface ActivityDetailModalProps {
  activity: Activity | null;
  onClose: () => void;
  formatOptionalText: (value?: string | null) => string;
  formatActivitySchedule: (activity: Activity) => string;
  formatActivityExecutionTime: (activity: Activity) => string;
  isInlinePreview: (fileName: string) => boolean;
  getAttachmentDownloadUrl: (activityId: string, attachment: ActivityAttachment) => string;
}

const ActivityDetailModal: React.FC<ActivityDetailModalProps> = ({
  activity,
  onClose,
  formatOptionalText,
  formatActivitySchedule,
  formatActivityExecutionTime,
  isInlinePreview,
  getAttachmentDownloadUrl,
}) => {
  if (!activity) return null;

  return createPortal(
    <div
      className="app-overlay fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="app-modal max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-6 shadow-2xl"
        onClick={event => event.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between">
          <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Detail Kegiatan</h2>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <svg
              className="h-6 w-6"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              xmlns="http://www.w3.org/2000/svg"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <h3 className="break-words text-lg font-medium text-slate-900 dark:text-white">
              {activity.nama}
            </h3>
            <div className="mt-1">
              <span className="inline-flex items-center rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-medium text-blue-800 dark:bg-blue-500/15 dark:text-blue-200">
                {formatOptionalText(activity.status)}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 border-b border-slate-200 py-3 dark:border-slate-800 md:grid-cols-2">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Tanggal Rencana
              </p>
              <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                {formatActivitySchedule(activity)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Waktu Rencana
              </p>
              <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100">
                {formatActivityExecutionTime(activity)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 border-b border-slate-200 py-3 dark:border-slate-800 md:grid-cols-2">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Lokasi
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-900 dark:text-slate-100">
                {formatOptionalText(activity.lokasi)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Penyelenggara
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-900 dark:text-slate-100">
                {formatOptionalText(activity.penyelenggara)}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                PIC/ Dispo Kepada
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-900 dark:text-slate-100">
                {formatOptionalText(activity.penanggung_jawab)}
              </p>
            </div>
            <div className="md:col-span-2">
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Keterangan
              </p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-900 dark:text-slate-100">
                {formatOptionalText(activity.keterangan)}
              </p>
            </div>
          </div>

          <div className="border-b border-slate-200 py-3 dark:border-slate-800">
            <h4 className="mb-2 font-medium text-slate-700 dark:text-slate-200">Lampiran</h4>
            {activity.attachments && activity.attachments.length > 0 ? (
              <div className="space-y-2">
                {activity.attachments.map((attachment, index) => {
                  const inlinePreview = isInlinePreview(attachment.fileName || '');
                  let href = '#';

                  if (inlinePreview && attachment.filePath) {
                    href = attachment.filePath;
                  } else if (attachment.attachmentId) {
                    href = getAttachmentDownloadUrl(activity.id, attachment);
                  }

                  return (
                    <div
                      key={attachment.attachmentId || index}
                      className="app-surface-subtle flex items-center justify-between rounded-lg border border-slate-200/80 px-3 py-2 text-sm dark:border-slate-800"
                    >
                      <span className="break-all pr-4 text-slate-600 dark:text-slate-300">
                        {attachment.fileName || 'File Tanpa Nama'}
                      </span>
                      <a
                        href={href}
                        className="inline-flex items-center rounded-md border border-blue-500 px-3 py-1.5 text-blue-600 transition hover:bg-blue-50 dark:border-blue-500/60 dark:text-blue-300 dark:hover:bg-blue-500/10"
                        {...(inlinePreview
                          ? { target: '_blank', rel: 'noopener noreferrer' }
                          : { download: attachment.fileName || 'download' })}
                        onClick={event => {
                          if (href === '#') {
                            event.preventDefault();
                            console.warn('Invalid attachment link');
                          }
                        }}
                      >
                        {inlinePreview ? 'Buka' : 'Unduh'}
                      </a>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-sm text-slate-500 dark:text-slate-400">-</p>
            )}
          </div>

          <div className="flex justify-end space-x-3 pt-4">
            <button
              onClick={onClose}
              className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default ActivityDetailModal;
