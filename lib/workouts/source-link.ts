// lib/workouts/source-link.ts
// Where a workout or program comes from, with a link (plan 76, migration 239):
// "From Speedway S1E7, The Driver's Body", linking to the course. Checks what a
// form or import file sends, and builds the tracked link the app shows.
//
// Pure. No database, so it loads under `node --test --experimental-strip-types`.

export interface SourceColumns {
  source_label: string | null;
  source_url: string | null;
}

export type SourceResult =
  | { ok: true; value: SourceColumns | undefined }
  | { ok: false; error: string };

export const SOURCE_PLACEMENTS = ['card', 'preview', 'session', 'finish', 'program'] as const;
export type SourcePlacement = (typeof SOURCE_PLACEMENTS)[number];

const MAX_LABEL = 200;
const MAX_URL = 500;

const asRecord = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

/**
 * The source from a body that has `source_label` / `source_url`, or
 * `source: { label, url }` (the import file). Undefined when the body says
 * nothing about a source, so an edit leaves it alone. Empty values clear it.
 */
export function cleanSource(body: unknown): SourceResult {
  const input = asRecord(body);
  const nested = input.source !== undefined ? asRecord(input.source) : null;
  const hasFlat = 'source_label' in input || 'source_url' in input;
  if (!nested && !hasFlat && input.source === undefined) return { ok: true, value: undefined };

  const rawLabel = nested ? nested.label : input.source_label;
  const rawUrl = nested ? nested.url : input.source_url;
  const label = typeof rawLabel === 'string' ? rawLabel.trim() : '';
  const url = typeof rawUrl === 'string' ? rawUrl.trim() : '';

  if (label.length > MAX_LABEL) return { ok: false, error: `The source is at most ${MAX_LABEL} characters.` };
  if (url) {
    if (url.length > MAX_URL) return { ok: false, error: `The source link is at most ${MAX_URL} characters.` };
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return { ok: false, error: 'The source link is not a web address. Paste the full link, starting with https://' };
    }
    if (parsed.protocol !== 'https:') return { ok: false, error: 'The source link must start with https://' };
  }
  return {
    ok: true,
    value: {
      source_label: label || (url ? new URL(url).hostname.replace(/^www\./, '') : null),
      source_url: url || null,
    },
  };
}

/**
 * The app's count URL for a click. The link itself points at the source, so it
 * opens without signing in (a private window, a copied link); a tap in the app
 * sends this URL a beacon (POST) to count it. GET still counts and redirects,
 * for links saved before.
 */
export function trackedSourceHref(target: { templateId?: string | null; programId?: string | null }, placement: SourcePlacement): string {
  const params = new URLSearchParams();
  if (target.templateId) params.set('template', target.templateId);
  else if (target.programId) params.set('program', target.programId);
  params.set('from', placement);
  return `/api/workouts/out?${params.toString()}`;
}

/** The source link's own address when it is https, else null (never a script or relative link). */
export function safeSourceUrl(url: string | null | undefined): string | null {
  return typeof url === 'string' && /^https:\/\/[^\s]+$/i.test(url.trim()) ? url.trim() : null;
}
