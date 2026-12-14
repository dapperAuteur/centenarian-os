// lib/planner/export.ts
// Reads every row for the planner CSV export (app/api/planner/export/route.ts).
// Hosted Supabase returns at most 1,000 rows per select unless asked for a
// range, so one select stopped the export at 1,000 tasks with no warning.
// No imports: the route and node:test can both load this file.

/** Rows asked for per request; PostgREST may return fewer (its max-rows setting). */
export const EXPORT_PAGE_SIZE = 1000;

/** A stop for a read that never ends: 500 pages is 500,000 tasks. */
const MAX_PAGES = 500;

export interface ExportDbError {
  code?: string | null;
  message?: string | null;
}

export type ExportPage<T> = PromiseLike<{ data: T[] | null; error: ExportDbError | null }>;

/**
 * Reads every row of a query, a page at a time. `page(from, to)` must apply a
 * stable order (end with a unique column) and `.range(from, to)`.
 *
 * It keeps asking until a page comes back empty, moving on by the number of
 * rows actually received, because a server capped below EXPORT_PAGE_SIZE
 * returns short pages that are not the last one. A failed read returns the
 * error and no rows, never a partial export that looks complete.
 */
export async function readAllExportRows<T>(
  page: (from: number, to: number) => ExportPage<T>,
): Promise<{ rows: T[]; error: string | null }> {
  const rows: T[] = [];
  let from = 0;
  for (let pages = 0; pages < MAX_PAGES; pages++) {
    const { data, error } = await page(from, from + EXPORT_PAGE_SIZE - 1);
    if (error) {
      // PostgREST's "range not satisfiable": the offset is past the last row.
      if (error.code === 'PGRST103') return { rows, error: null };
      return { rows: [], error: error.message || 'Could not read your tasks.' };
    }
    if (!data || data.length === 0) return { rows, error: null };
    for (const row of data) rows.push(row);
    from += data.length;
  }
  return { rows: [], error: 'Too many tasks to export at once. Narrow the date range and try again.' };
}
