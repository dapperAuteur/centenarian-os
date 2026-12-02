'use client';

import { useCallback, useRef, useState } from 'react';

/** True when the form's current state differs from the state recorded by markClean. */
export function hasUnsavedChanges(cleanSnapshot: string, current: unknown): boolean {
  return JSON.stringify(current) !== cleanSnapshot;
}

/**
 * Keeps a form from being closed with unsaved changes.
 *
 * Call markClean(state) when the form is filled in on open. Route every way of
 * closing (Cancel, the close button, Escape, a tap outside) through
 * requestClose(state): it closes at once when nothing changed, and otherwise
 * sets `confirming` so the form can ask before the work is thrown away.
 *
 * Pass the same shape, with keys in the same order, to both calls: the
 * comparison is on the JSON text.
 */
export function useUnsavedChangesGuard(onClose: () => void) {
  const cleanRef = useRef('');
  const [confirming, setConfirming] = useState(false);

  const markClean = useCallback((state: unknown) => {
    cleanRef.current = JSON.stringify(state);
    setConfirming(false);
  }, []);

  const requestClose = useCallback(
    (state: unknown) => {
      if (hasUnsavedChanges(cleanRef.current, state)) setConfirming(true);
      else onClose();
    },
    [onClose],
  );

  const keepEditing = useCallback(() => setConfirming(false), []);

  const discard = useCallback(() => {
    setConfirming(false);
    onClose();
  }, [onClose]);

  return { confirming, markClean, requestClose, keepEditing, discard };
}
