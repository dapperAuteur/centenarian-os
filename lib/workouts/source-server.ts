// lib/workouts/source-server.ts
// Saving a workout's or program's source link (migration 239), and the counts
// the admin dashboard shows.
//
// Before migration 239 the columns do not exist: a save without a source works
// as it always did, and one with a source is refused with a message naming the
// migration.

import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanSource, type SourceColumns } from './source-link';

export const SOURCE_NOT_READY =
  'Source links on workouts are not switched on yet: their database update (migration 239) has not been applied. Save without the source, or try again once it is applied.';

/** True once migration 239 is applied. */
export async function sourceReady(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from('workout_templates').select('source_url').limit(1);
  return !error;
}

export type PreparedSource =
  | { ok: true; columns: Partial<SourceColumns> }
  | { ok: false; status: 400 | 409; error: string; code?: 'source_not_ready' };

/** The source columns to write ({} to leave them alone). */
export async function prepareSource(db: SupabaseClient, body: unknown): Promise<PreparedSource> {
  const cleaned = cleanSource(body);
  if (!cleaned.ok) return { ok: false, status: 400, error: cleaned.error };
  if (cleaned.value === undefined) return { ok: true, columns: {} };
  const empty = cleaned.value.source_label == null && cleaned.value.source_url == null;
  if (!(await sourceReady(db))) {
    // Clearing a source that cannot exist yet is not an error.
    return empty ? { ok: true, columns: {} } : { ok: false, status: 409, error: SOURCE_NOT_READY, code: 'source_not_ready' };
  }
  return { ok: true, columns: cleaned.value };
}

export interface SourceLinkStats {
  url: string;
  label: string | null;
  templates: number;
  workouts_started: number;
  clicks_30_days: number;
  clicks_all_time: number;
  clicks_by_placement: Record<string, number>;
}

/** Per source link: how many templates carry it, workouts started from them, and clicks. */
export async function loadSourceLinkStats(db: SupabaseClient): Promise<{ ready: boolean; links: SourceLinkStats[] }> {
  if (!(await sourceReady(db))) return { ready: false, links: [] };
  const [templates, clicks] = await Promise.all([
    db.from('workout_templates').select('id, source_url, source_label').not('source_url', 'is', null).limit(10000),
    db.from('workout_link_clicks').select('url, label, placement, clicked_at').limit(100000),
  ]);
  const byUrl = new Map<string, SourceLinkStats & { ids: string[] }>();
  const entry = (url: string, label: string | null) => {
    let e = byUrl.get(url);
    if (!e) {
      e = { url, label, templates: 0, workouts_started: 0, clicks_30_days: 0, clicks_all_time: 0, clicks_by_placement: {}, ids: [] };
      byUrl.set(url, e);
    }
    if (!e.label && label) e.label = label;
    return e;
  };
  for (const t of (templates.data ?? []) as { id: string; source_url: string; source_label: string | null }[]) {
    const e = entry(t.source_url, t.source_label);
    e.templates += 1;
    e.ids.push(t.id);
  }
  const since = Date.now() - 30 * 24 * 60 * 60 * 1000;
  for (const c of (clicks.data ?? []) as { url: string; label: string | null; placement: string; clicked_at: string }[]) {
    const e = entry(c.url, c.label);
    e.clicks_all_time += 1;
    if (Date.parse(c.clicked_at) >= since) e.clicks_30_days += 1;
    e.clicks_by_placement[c.placement] = (e.clicks_by_placement[c.placement] ?? 0) + 1;
  }
  for (const e of byUrl.values()) {
    for (let i = 0; i < e.ids.length; i += 100) {
      const { count } = await db
        .from('workout_logs')
        .select('id', { count: 'exact', head: true })
        .in('template_id', e.ids.slice(i, i + 100));
      e.workouts_started += count ?? 0;
    }
  }
  return {
    ready: true,
    links: [...byUrl.values()]
      .map((e): SourceLinkStats => ({
        url: e.url,
        label: e.label,
        templates: e.templates,
        workouts_started: e.workouts_started,
        clicks_30_days: e.clicks_30_days,
        clicks_all_time: e.clicks_all_time,
        clicks_by_placement: e.clicks_by_placement,
      }))
      .sort((a, b) => b.clicks_all_time - a.clicks_all_time || b.workouts_started - a.workouts_started),
  };
}

export interface TemplateSource {
  template_id: string;
  source_label: string | null;
  source_url: string | null;
}

/** A template's source link, when the caller may see the template (their own or public) and it has one. */
export async function loadTemplateSource(db: SupabaseClient, userId: string, templateId: unknown): Promise<TemplateSource | null> {
  if (typeof templateId !== 'string' || !templateId) return null;
  const { data, error } = await db
    .from('workout_templates')
    .select('id, user_id, visibility, source_label, source_url')
    .eq('id', templateId)
    .maybeSingle();
  // Before migration 239 the read fails: no source.
  if (error || !data) return null;
  const t = data as { id: string; user_id: string; visibility: string | null; source_label: string | null; source_url: string | null };
  if (t.user_id !== userId && t.visibility !== 'public') return null;
  if (!t.source_label && !t.source_url) return null;
  return { template_id: t.id, source_label: t.source_label, source_url: t.source_url };
}
