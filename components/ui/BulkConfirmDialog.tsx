'use client';

// Asks before a bulk delete, saying exactly what happens to the items and to
// anything that points at them.

import Modal from '@/components/ui/Modal';

interface Props {
  isOpen: boolean;
  title: string;
  /** What happens, in a sentence or two. */
  children: React.ReactNode;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export default function BulkConfirmDialog({ isOpen, title, children, confirmLabel, onConfirm, onCancel }: Props) {
  return (
    <Modal isOpen={isOpen} onClose={onCancel} title={title} size="sm">
      <div className="p-4 sm:p-6 space-y-4">
        <div className="text-sm text-gray-700 space-y-2">{children}</div>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-11 px-4 rounded-lg border border-gray-300 text-sm font-medium text-gray-800 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-11 px-4 rounded-lg bg-red-600 text-sm font-medium text-white hover:bg-red-700"
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
