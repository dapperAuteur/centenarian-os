'use client';

// Selection state for bulk edit and delete (components/ui/BulkBar.tsx).
// run() sends each selected item through its own route (lib/bulk/run-bulk.ts),
// shows progress, then a summary, and drops the items that succeeded from the
// selection so a retry only touches the ones that failed.

import { useCallback, useState } from 'react';
import { runBulk, type BulkResult } from '@/lib/bulk/run-bulk';

export interface BulkSummary {
  text: string;
  error: boolean;
}

export function useBulkSelection() {
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [progress, setProgress] = useState<string | null>(null);
  const [message, setMessage] = useState<BulkSummary | null>(null);

  const toggle = useCallback((id: string) => {
    setMessage(null);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const selectMany = useCallback((ids: readonly string[]) => {
    setMessage(null);
    setSelected((prev) => new Set([...prev, ...ids]));
  }, []);

  const unselectMany = useCallback((ids: readonly string[]) => {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const id of ids) next.delete(id);
      return next;
    });
  }, []);

  const clear = useCallback(() => {
    setMessage(null);
    setSelected(new Set());
  }, []);

  const start = useCallback(() => {
    setSelecting(true);
    setMessage(null);
  }, []);

  const stop = useCallback(() => {
    setSelecting(false);
    setSelected(new Set());
    setMessage(null);
    setProgress(null);
  }, []);

  /**
   * Run `action` for every selected id. `verb` is shown as "Deleting 3 of 25".
   * `summarize` turns the result into the message under the bar.
   */
  const run = useCallback(async <R,>(
    ids: readonly string[],
    verb: string,
    action: (id: string) => Promise<R>,
    summarize: (result: BulkResult<R>) => BulkSummary,
  ): Promise<BulkResult<R>> => {
    setMessage(null);
    setProgress(`${verb} 0 of ${ids.length}`);
    const result = await runBulk(ids, action, {
      concurrency: 4,
      onProgress: (finished, total) => setProgress(`${verb} ${finished} of ${total}`),
    });
    setProgress(null);
    setSelected(new Set(result.failed.map((f) => f.id)));
    setMessage(summarize(result));
    return result;
  }, []);

  return { selecting, selected, progress, message, toggle, selectMany, unselectMany, clear, start, stop, run };
}
