'use client';

// components/admin/HelpIngestCard.tsx
// Re-runs the help article ingest from the admin dashboard: embeds every
// article in lib/help/articles.ts for help search and the help chat. Runs in
// batches so no single request gets near the function time limit, and shows
// how far it has got. Run it after a change to the help articles ships.

import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';

type Status = { count: number; total: number } | null;

const BATCH = 25;

export default function HelpIngestCard() {
  const [status, setStatus] = useState<Status>(null);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [failed, setFailed] = useState<{ title: string; error?: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [finished, setFinished] = useState(false);

  const loadStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/help/ingest');
      if (res.ok) setStatus(await res.json());
    } catch {
      // The card still works without the count.
    }
  }, []);

  useEffect(() => {
    loadStatus();
  }, [loadStatus]);

  async function run() {
    setRunning(true);
    setError(null);
    setFailed([]);
    setFinished(false);
    let offset: number | null = 0;
    const misses: { title: string; error?: string }[] = [];
    try {
      while (offset != null) {
        const res: Response = await fetch('/api/admin/help/ingest', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ offset, limit: BATCH }),
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(body.error ?? `The ingest stopped (${res.status}).`);
        if (Array.isArray(body.failed)) misses.push(...body.failed);
        setProgress({ done: body.done ?? 0, total: body.total ?? 0 });
        offset = typeof body.next_offset === 'number' ? body.next_offset : null;
      }
      setFinished(true);
    } catch (e) {
      setError(
        `${e instanceof Error ? e.message : 'The ingest stopped.'} Help search may be missing articles until it runs to the end; run it again.`,
      );
    } finally {
      setFailed(misses);
      setRunning(false);
      loadStatus();
    }
  }

  const complete = status != null && status.count === status.total;

  return (
    <section aria-labelledby="help-ingest-heading" className="bg-gray-900 border border-gray-800 rounded-xl p-5">
      <h2 id="help-ingest-heading" className="text-sm font-semibold text-white mb-1">Help search</h2>
      <p className="text-xs text-gray-400 mb-3">
        Re-reads every help article into help search and the help chat. Run it after a change to the help articles
        ships. It takes a minute or two; leave this page open until it finishes.
      </p>
      <p className="text-sm text-gray-200 mb-4" role="status">
        {status == null
          ? 'Checking how many articles are in search...'
          : `${status.count} of ${status.total} articles are in search${complete ? '.' : '. Run the ingest to add the rest.'}`}
      </p>

      <button
        type="button"
        onClick={run}
        disabled={running}
        className="min-h-11 inline-flex items-center gap-2 px-4 rounded-lg bg-sky-600 text-white text-sm font-medium hover:bg-sky-500 disabled:opacity-60"
      >
        {running ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <RefreshCw className="w-4 h-4" aria-hidden="true" />}
        {running ? 'Re-running help ingest...' : 'Re-run help ingest'}
      </button>

      {running && progress && (
        <p className="text-xs text-gray-300 mt-3" role="status">
          {progress.done} of {progress.total} articles done
        </p>
      )}
      {finished && !running && (
        <p className="text-xs text-emerald-300 mt-3" role="status">
          Finished.{failed.length > 0 ? ` ${failed.length} ${failed.length === 1 ? 'article' : 'articles'} could not be added:` : ' Every article is in search.'}
        </p>
      )}
      {failed.length > 0 && (
        <ul className="mt-2 space-y-1 text-xs text-amber-200 list-disc pl-5">
          {failed.slice(0, 10).map((f) => (
            <li key={f.title}>
              {f.title}
              {f.error ? `: ${f.error.slice(0, 160)}` : ''}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role="alert" className="text-xs text-red-300 mt-3">
          {error}
        </p>
      )}
    </section>
  );
}
