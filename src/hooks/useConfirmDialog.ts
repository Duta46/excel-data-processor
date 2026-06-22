import { useState, useCallback, ReactNode } from 'react';

export type ConfirmDialogType = 'danger' | 'warning' | 'info';

interface ConfirmDialogState {
  isOpen: boolean;
  title: string;
  message: ReactNode;
  onConfirm: () => void | Promise<void>;
  type: ConfirmDialogType;
  showCancel?: boolean;
  confirmText?: string;
}

export function useConfirmDialog() {
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => { },
    type: 'danger',
    showCancel: true,
  });

  /**
   * Show a confirmation dialog
   */
  const showConfirmDialog = useCallback(
    (options: {
      title: string;
      message: ReactNode;
      onConfirm: () => void | Promise<void>;
      type?: ConfirmDialogType;
      showCancel?: boolean;
      confirmText?: string;
    }) => {
      setConfirmDialog({
        isOpen: true,
        title: options.title,
        message: options.message,
        onConfirm: options.onConfirm,
        type: options.type || 'danger',
        showCancel: options.showCancel !== false,
        confirmText: options.confirmText,
      });
    },
    []
  );

  /**
   * Close the confirmation dialog
   */
  const closeConfirmDialog = useCallback(() => {
    setConfirmDialog(prev => ({ ...prev, isOpen: false }));
  }, []);

  /**
   * Handle confirm action and close dialog
   */
  const handleConfirm = useCallback(async () => {
    const { onConfirm } = confirmDialog;
    closeConfirmDialog();
    await onConfirm();
  }, [confirmDialog, closeConfirmDialog]);

  /**
   * Show a delete confirmation dialog with standard messaging
   */
  const showDeleteConfirmation = useCallback(
    (options: {
      itemName: string;
      itemType?: string;
      onConfirm: () => void | Promise<void>;
      additionalInfo?: string;
    }) => {
      const itemType = options.itemType || 'item';
      const message =
        `Apakah Anda yakin ingin menghapus ${itemType} "${options.itemName}"?${options.additionalInfo ? ` ${options.additionalInfo}` : ''
        } Tindakan ini tidak dapat dibatalkan.`;

      showConfirmDialog({
        title: `Hapus ${itemType.charAt(0).toUpperCase() + itemType.slice(1)}`,
        message,
        onConfirm: options.onConfirm,
        type: 'danger',
      });
    },
    [showConfirmDialog]
  );

  /**
   * Show a warning confirmation dialog
   */
  const showWarningConfirmation = useCallback(
    (options: {
      title: string;
      message: ReactNode;
      onConfirm: () => void | Promise<void>;
      showCancel?: boolean;
      confirmText?: string;
    }) => {
      showConfirmDialog({
        ...options,
        type: 'warning',
      });
    },
    [showConfirmDialog]
  );

  /**
   * Show an info confirmation dialog
   */
  const showInfoConfirmation = useCallback(
    (options: {
      title: string;
      message: ReactNode;
      onConfirm: () => void | Promise<void>;
      showCancel?: boolean;
      confirmText?: string;
    }) => {
      showConfirmDialog({
        ...options,
        type: 'info',
      });
    },
    [showConfirmDialog]
  );

  return {
    // State
    confirmDialog,

    // Actions
    showConfirmDialog,
    closeConfirmDialog,
    handleConfirm,

    // Convenience methods
    showDeleteConfirmation,
    showWarningConfirmation,
    showInfoConfirmation,
  };
}
