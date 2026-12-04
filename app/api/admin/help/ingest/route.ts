// app/api/admin/help/ingest/route.ts
// POST: embed the help articles and store them in help_articles, in batches.
//   Body { offset?: number, limit?: number }. The admin page
//   (components/admin/HelpIngestCard.tsx) calls it batch by batch until
//   next_offset is null. With no body, every article is done in one call.
//   An article already stored with the same title, role and text is kept as
//   it is, so only new and changed articles call Gemini. When Gemini answers
//   429 (the free tier allows 100 embedding calls a minute), the call waits
//   the delay Gemini gives and tries again. A changed article replaces its row
//   (upsert on the unique title and app). The last batch removes deleted
//   articles and rows left without an embedding. A run that stops part way loses nothing:
//   run it again and it carries on.
// GET: how many of the current articles are in search, out of how many exist.
// Admin-only. Uses Gemini gemini-embedding-001 (768-dim).
//
// help_articles is shared with Work.WitUS (rows with app = 'contractor'), so
// every read and delete here is limited to app = 'centenarian'.

import { NextRequest, NextResponse } from 'next/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import { HELP_ARTICLES } from '@/lib/help/articles';
import {
  articlesToEmbed,
  currentCount,
  retryDelayMs,
  shortGeminiError,
  staleRowIds,
  type StoredRow,
} from '@/lib/help/ingest-plan';

export const maxDuration = 300;

function getDb() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

// gemini-embedding-001 outputs 3072 dims by default; pin to 768 to match schema
const EMBEDDING_MODEL = 'gemini-embedding-001';
const MAX_TRIES = 4;
const MAX_WAIT_MS = 30_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function getEmbedding(text: string): Promise<number[]> {
  const apiKey = process.env.GOOGLE_GEMINI_API_KEY;
  if (!apiKey) throw new Error('GOOGLE_GEMINI_API_KEY not set');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${EMBEDDING_MODEL}:embedContent`;
  for (let attempt = 1; ; attempt++) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        content: { parts: [{ text }] },
        outputDimensionality: 768,
      }),
    });

    if (response.ok) {
      const data = await response.json();
      return data.embedding?.values ?? [];
    }

    const body = await response.text();
    const retryable = response.status === 429 || response.status >= 500;
    const daily = /per ?day|PerDay/i.test(body);
    if (!retryable || daily || attempt >= MAX_TRIES) throw new Error(shortGeminiError(response.status, body));
    await sleep(Math.min(retryDelayMs(body) ?? 2_000 * attempt, MAX_WAIT_MS) + 500);
  }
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

  const db = getDb();
  const before = await loadStored(db);
  if (before.error) {
    return NextResponse.json({ error: `Could not read the stored articles: ${before.error}` }, { status: 500 });
  }

  const batch = HELP_ARTICLES.slice(offset, offset + limit).map((a) => ({ ...a, role: a.role as string }));
  const todo = articlesToEmbed(batch, before.rows);
  const results: { title: string; ok: boolean; error?: string }[] = [];

  for (const article of todo) {
    const text = `${article.title}\n\n${article.content}`;
    try {
      const embedding = await getEmbedding(text);
      if (!embedding.length) throw new Error('Gemini returned an empty embedding vector.');

      // pgvector expects the array formatted as a bracketed string e.g. "[0.1,0.2,...]"
      // Upsert on (title, app), the table's unique key: a changed article
      // replaces its old version in place. An insert would be refused for any
      // article whose text changed but whose title did not.
      const { error } = await db.from('help_articles').upsert(
        {
          title: article.title,
          content: article.content,
          role: article.role,
          app: article.app ?? APP,
          embedding: `[${embedding.join(',')}]`,
        },
        { onConflict: 'title,app' },
      );
      if (error) throw new Error(error.message);
      results.push({ title: article.title, ok: true });
    } catch (e) {
      results.push({ title: article.title, ok: false, error: e instanceof Error ? e.message : 'Unknown' });
    }
  }

  const failed = results.filter((r) => !r.ok);
  const nextOffset = offset + limit < total ? offset + limit : null;

  // After the last batch, remove old versions and deleted articles, but only
  // when every article got in: a failed article keeps its old version so
  // search still finds something for it.
  let removed = 0;
  if (nextOffset === null) {
    const after = await loadStored(db);
    if (!after.error) {
      const currentArticles = HELP_ARTICLES.map((a) => ({ ...a, role: a.role as string }));
      const failedTitles = new Set(failed.map((f) => f.title));
      const stale = staleRowIds(currentArticles, after.rows).filter((id) => {
        const row = after.rows.find((r) => r.id === id);
        return !row || !failedTitles.has(row.title);
      });
      if (stale.length > 0) {
        const { error } = await db.from('help_articles').delete().eq('app', APP).in('id', stale);
        if (!error) removed = stale.length;
      }
    }
  }

  return NextResponse.json({
    succeeded: results.filter((r) => r.ok).length,
    unchanged: batch.length - todo.length,
    removed,
    failed: failed.length > 0 ? failed : undefined,
    total,
    done: Math.min(offset + limit, total),
    next_offset: nextOffset,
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
