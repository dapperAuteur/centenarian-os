// app/api/admin/help/ingest/route.ts
// POST: embed the help articles and store them in help_articles, in batches.
//   Body { offset?: number, limit?: number }. The admin page
//   (components/admin/HelpIngestCard.tsx) calls it batch by batch until
//   next_offset is null. With no body, every article is done in one call.
//   It runs the same code as the knowledge sync (syncHelpArticles in
//   lib/admin/syncKnowledge.ts, lib/help/sync-help-articles.ts): an article
//   already stored with the same title, role and text is kept as it is, so
//   only new and changed articles call Gemini; calls are paced and a 429 or
//   503 is retried with backoff (a per-day quota is not retried); a changed
//   article is upserted on (title, app), so it replaces its row in place (the
//   old insert was refused under UNIQUE (title, app) whenever the text changed
//   but the title did not); a failed article keeps its old row. The batch that
//   reaches the end of the list removes articles that no longer exist. A run
//   that stops part way loses nothing: run it again and it carries on.
// GET: how many of the current articles are in search, out of how many exist.
// Admin-only. Uses Gemini gemini-embedding-001 (768-dim).
//
// help_articles is shared with Work.WitUS (rows with app = 'contractor'), so
// every read, write and delete here is limited to app = 'centenarian'.

import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { HELP_ARTICLES } from '@/lib/help/articles';
import { currentCount, type StoredRow } from '@/lib/help/ingest-plan';
import { syncHelpArticles } from '@/lib/admin/syncKnowledge';

export const maxDuration = 300;

function getDb() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

const APP = 'centenarian';
const DEFAULT_BATCH = 25;

async function loadStored(db: ReturnType<typeof getDb>): Promise<{ rows: StoredRow[]; error?: string }> {
  // Two small reads instead of fetching every 768-number embedding.
  const [withEmbedding, without] = await Promise.all([
    db.from('help_articles').select('id, title, role, content').eq('app', APP).not('embedding', 'is', null),
    db.from('help_articles').select('id, title, role, content').eq('app', APP).is('embedding', null),
  ]);
  const error = withEmbedding.error ?? without.error;
  if (error) return { rows: [], error: error.message };
  const toRow = (hasEmbedding: boolean) => (r: Record<string, unknown>): StoredRow => ({
    id: String(r.id),
    title: String(r.title ?? ''),
    role: String(r.role ?? ''),
    content: String(r.content ?? ''),
    has_embedding: hasEmbedding,
  });
  return { rows: [...(withEmbedding.data ?? []).map(toRow(true)), ...(without.data ?? []).map(toRow(false))] };
}

export async function POST(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.email !== process.env.ADMIN_EMAIL) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  if (!process.env.GOOGLE_GEMINI_API_KEY) {
    return NextResponse.json(
      { error: 'GOOGLE_GEMINI_API_KEY is not set in environment variables.' },
      { status: 500 },
    );
  }

  const body = await req.json().catch(() => ({})) as { offset?: unknown; limit?: unknown };
  const batched = body && (body.offset !== undefined || body.limit !== undefined);
  const total = HELP_ARTICLES.length;
  const offset = Math.max(0, Math.floor(Number(body?.offset) || 0));
  const limit = batched ? Math.min(Math.max(1, Math.floor(Number(body?.limit) || DEFAULT_BATCH)), 100) : total;
  if (offset >= total) {
    return NextResponse.json({ error: `offset ${offset} is past the last article (${total}).` }, { status: 400 });
  }

  let result;
  try {
    result = await syncHelpArticles(batched ? { batch: { offset, limit } } : {});
  } catch (e) {
    // Only the first read of the stored rows throws; nothing was written.
    return NextResponse.json({ error: e instanceof Error ? e.message : 'The ingest failed.' }, { status: 500 });
  }

  return NextResponse.json({
    succeeded: result.succeeded,
    unchanged: result.skipped,
    removed: result.removed,
    failed: result.failedTitles.length > 0 ? result.failedTitles : undefined,
    total: result.total,
    done: result.done,
    next_offset: result.nextOffset,
    ...(result.removeError ? { remove_error: result.removeError } : {}),
  });
}

export async function GET(req: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || user.email !== process.env.ADMIN_EMAIL) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  // ?diagnose=1 → list models available to this API key
  const diagnose = new URL(req.url).searchParams.get('diagnose');
  if (diagnose) {
    const apiKey = process.env.GOOGLE_GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ error: 'GOOGLE_GEMINI_API_KEY not set' }, { status: 500 });
    const r = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models',
      { headers: { 'x-goog-api-key': apiKey } },
    );
    const data = await r.json();
    // Extract just the names and supported methods for embedding
    const models = (data.models ?? []).map((m: { name: string; supportedGenerationMethods?: string[] }) => ({
      name: m.name,
      supportsEmbed: (m.supportedGenerationMethods ?? []).includes('embedContent'),
      supportsGenerate: (m.supportedGenerationMethods ?? []).includes('generateContent'),
    }));
    return NextResponse.json({ models, raw: r.ok ? undefined : data });
  }

  const stored = await loadStored(getDb());
  const articles = HELP_ARTICLES.map((a) => ({ ...a, role: a.role as string }));
  return NextResponse.json({ count: currentCount(articles, stored.rows), total: HELP_ARTICLES.length });
}
