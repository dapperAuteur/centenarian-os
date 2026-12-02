'use client';

import { useEffect, useRef } from 'react';

interface Props {
  /** What will be lost, for example "this workout". */
  subject: string;
  onKeep: () => void;
  onDiscard: () => void;
}

/**
 * Shown in place of a form's button bar when the user tries to close it with
 * unsaved changes. Keeping the work is the first choice and takes focus, so a
 * stray tap or a second Escape cannot throw the work away.
 */
export default function DiscardChangesPrompt({ subject, onKeep, onDiscard }: Props) {
  const keepRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    keepRef.current?.focus();
  }, []);

  return (
    <div role="alert" className="w-full">
      <p className="text-sm font-semibold text-gray-900">Discard {subject}?</p>
      <p className="text-sm text-gray-700 mt-0.5">
        You have changes that are not saved. Closing now loses them.
      </p>
      <div className="flex flex-col sm:flex-row gap-3 mt-3">
        <button
          ref={keepRef}
          type="button"
          onClick={onKeep}
          className="min-h-11 flex-1 bg-sky-600 text-white rounded-xl px-4 text-sm font-medium hover:bg-sky-700 transition"
        >
          Keep editing
        </button>
        <button
          type="button"
          onClick={onDiscard}
          className="min-h-11 flex-1 border border-red-300 text-red-700 rounded-xl px-4 text-sm font-medium hover:bg-red-50 transition"
        >
          Discard changes
        </button>
      </div>
    </div>
  );
}
