'use client';

// The bar shown while items are selected for a bulk edit or delete: how many
// are selected, Select all shown, Clear, Edit, Delete and Done. It sits above
// the phone's tab bar (64px) and at the bottom of the window on a desktop.
// While a bulk action runs it shows its progress; afterwards, what happened.

import { Pencil, Trash2, X } from 'lucide-react';

interface Props {
  /** "workout", "exercise": the bar says "3 workouts selected". */
  one: string;
  many: string;
  selected: number;
  /** How many are shown with the search and filters in place. */
  shown: number;
  onSelectAllShown: () => void;
  onClear: () => void;
  onDone: () => void;
  onEdit?: () => void;
  onDelete: () => void;
  /** "Deleting 3 of 25" while a bulk action runs. */
  progress?: string | null;
  /** What the last bulk action did, or why some failed. */
  message?: string | null;
  messageIsError?: boolean;
}

export default function BulkBar({
  one, many, selected, shown, onSelectAllShown, onClear, onDone, onEdit, onDelete, progress, message, messageIsError,
}: Props) {
  const busy = !!progress;
  const allShown = shown > 0 && selected >= shown;
  const button = 'min-h-11 px-3 inline-flex items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition disabled:opacity-50';
  return (
    <>
      {/* Room at the end of the page so the bar never covers the last item. */}
      <div className="h-36 sm:h-24" aria-hidden="true" />
      <div
        className="fixed inset-x-0 bottom-16 lg:bottom-0 z-40 border-t border-gray-200 bg-white shadow-[0_-2px_8px_rgba(0,0,0,0.08)]"
        role="region"
        aria-label={`Selected ${many}`}
      >
        <div className="max-w-5xl mx-auto px-4 py-2 space-y-1">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <p className="text-sm font-semibold text-gray-900 sm:mr-auto" aria-live="polite">
              {progress ?? `${selected} ${selected === 1 ? one : many} selected`}
            </p>
            <div className="flex flex-wrap gap-2 sm:flex-nowrap">
              <button
                type="button"
                onClick={allShown ? onClear : onSelectAllShown}
                disabled={busy || shown === 0}
                className={`${button} border border-gray-300 text-gray-800 hover:bg-gray-50`}
              >
                {allShown ? 'Clear' : `Select all ${shown}`}
              </button>
              {onEdit && (
                <button
                  type="button"
                  onClick={onEdit}
                  disabled={busy || selected === 0}
                  className={`${button} bg-sky-600 text-white hover:bg-sky-700`}
                >
                  <Pencil className="w-4 h-4" aria-hidden="true" /> Edit
                </button>
              )}
              <button
                type="button"
                onClick={onDelete}
                disabled={busy || selected === 0}
                className={`${button} bg-red-600 text-white hover:bg-red-700`}
              >
                <Trash2 className="w-4 h-4" aria-hidden="true" /> Delete
              </button>
              <button
                type="button"
                onClick={onDone}
                disabled={busy}
                aria-label="Stop selecting"
                className={`${button} min-w-11 text-gray-700 hover:bg-gray-100`}
              >
                <X className="w-4 h-4" aria-hidden="true" /> <span className="hidden sm:inline">Done</span>
              </button>
            </div>
          </div>
          {message && (
            <p role={messageIsError ? 'alert' : 'status'} className={`text-sm ${messageIsError ? 'text-red-700' : 'text-gray-700'}`}>
              {message}
            </p>
          )}
        </div>
      </div>
    </>
  );
}
