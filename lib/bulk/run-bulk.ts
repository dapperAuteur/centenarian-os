// lib/bulk/run-bulk.ts
// Bulk edit and delete on the Workouts, Exercises and Equipment pages. Each
// item goes through the same route as a one-at-a-time edit or delete, so the
// rules stay the same (an exercise used in a workout is retired, not deleted;
// a deleted workout's logs stay). A few run at once; one that fails does not
// stop the rest, and the result lists which failed and why.
//
// Pure apart from the action passed in. Relative imports keep their ".ts"
// extension so this file loads under `node --test --experimental-strip-types`.

export interface BulkFailure {
  id: string;
  error: string;
}

export interface BulkResult<R> {
  done: { id: string; value: R }[];
  failed: BulkFailure[];
}

/** Run `action` for every id, `concurrency` at a time, reporting progress after each. */
export async function runBulk<R>(
  ids: readonly string[],
  action: (id: string) => Promise<R>,
  options: { concurrency?: number; onProgress?: (finished: number, total: number) => void } = {},
): Promise<BulkResult<R>> {
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 4, ids.length || 1));
  const done: { id: string; value: R }[] = [];
  const failed: BulkFailure[] = [];
  let next = 0;
  let finished = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      try {
        done.push({ id, value: await action(id) });
      } catch (e) {
        failed.push({ id, error: e instanceof Error && e.message ? e.message : 'It did not save.' });
      }
      finished += 1;
      options.onProgress?.(finished, ids.length);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, worker));
  // Keep the order the ids were given in.
  const order = new Map(ids.map((id, i) => [id, i]));
  done.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  failed.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  return { done, failed };
}

/** A fetch that throws the route's error message when the answer is not ok, and returns its JSON. */
export async function fetchOrThrow(url: string, init: RequestInit): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new Error('No connection.');
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof body.error === 'string' ? body.error : `It did not save (${res.status}).`);
  return body;
}

/** A template's tags after adding and removing some (case-insensitive, no repeats, order kept). */
export function changeTags(tags: readonly string[], add: readonly string[], remove: readonly string[]): string[] {
  const gone = new Set(remove.map((t) => t.trim().toLowerCase()).filter(Boolean));
  const out: string[] = [];
  for (const tag of [...tags, ...add]) {
    const clean = tag.trim();
    if (!clean || gone.has(clean.toLowerCase())) continue;
    if (!out.some((t) => t.toLowerCase() === clean.toLowerCase())) out.push(clean);
  }
  return out;
}

/** "3 workouts", "1 workout". */
export function countOf(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}
