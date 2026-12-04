// lib/admin/syncKnowledge.ts
// Shared logic for syncing help articles, course embeddings, and context timestamp.
// Called by: daily cron (/api/admin/demo/reset) and on-demand (/api/admin/knowledge/refresh).
// The per-course "generate embeddings" button (app/api/academy/courses/[id]/generate-embeddings)
// calls syncCourseEmbeddings for its one course.

import { createClient } from '@supabase/supabase-js';
import { HELP_ARTICLES } from '@/lib/help/articles';
import { retryDelayMs, shortGeminiError } from '@/lib/help/ingest-plan';
import { EmbedError, syncHelpArticlesWith, type HelpArticlesDb, type SyncHelpResult } from '@/lib/help/sync-help-articles';
import { createEmbedPacer, type EmbedPacer } from '@/lib/embeddings/paced-embed';
import { syncLessonEmbeddingsWith, type LessonEmbeddingsDb, type SyncLessonsResult } from '@/lib/academy/lesson-embeddings';
import { CENTOS_PLATFORM_GUIDE_TITLES } from '@/lib/academy/tutorial-series';

const EMBEDDING_MODEL = 'gemini-embedding-001';

function getDb() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

/** Milliseconds from a Retry-After header: delay-seconds or an HTTP date. Undefined when absent or unreadable. */
function retryAfterHeaderMs(value: string | null): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now());
}

/**
 * One Gemini embedContent call. Throws EmbedError with the HTTP status and the wait the API asked
 * for (Retry-After header, else Gemini's retryDelay in the body) so the caller can retry 429/503.
 * A 429 for a per-day quota is marked not retryable: waiting seconds will not clear it.
 */
async function getEmbedding(text: string): Promise<number[]> {
  const apiKey = process.env.GOOGLE_GEMINI_API_KEY;
  if (!apiKey) throw new Error('GOOGLE_GEMINI_API_KEY not set');

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${EMBEDDING_MODEL}:embedContent`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      content: { parts: [{ text }] },
      outputDimensionality: 768,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    const daily = response.status === 429 && /per ?day|PerDay/i.test(body);
    throw new EmbedError(shortGeminiError(response.status, body), {
      status: response.status,
      retryAfterMs: retryAfterHeaderMs(response.headers.get('retry-after')) ?? retryDelayMs(body) ?? undefined,
      ...(daily ? { retryable: false } : {}),
    });
  }

  const data = await response.json();
  return data.embedding?.values ?? [];
}

/** A positive number from an env var, else undefined (the sync's own default applies). */
function envNumber(name: string): number | undefined {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

/**
 * The one pacer for a process's Gemini embedding calls. Pace: HELP_SYNC_MIN_INTERVAL_MS (gap
 * between call starts), optional; set it from the Gemini project's quota page, not from a guess.
 */
export function createKnowledgePacer(): EmbedPacer {
  return createEmbedPacer({ minIntervalMs: envNumber('HELP_SYNC_MIN_INTERVAL_MS') });
}

export type HelpSyncSummary = SyncHelpResult | (Pick<SyncHelpResult, 'succeeded' | 'failed'> & { error: string });

export type CourseSyncSummary = SyncLessonsResult | (Pick<SyncLessonsResult, 'succeeded' | 'failed'> & { error: string });

export interface SyncResult {
  helpArticles: HelpSyncSummary;
  courses: CourseSyncSummary;
  timestamp: string;
}

/**
 * Re-embed CentenarianOS's new and changed help articles into help_articles. help_articles is
 * shared with Work.WitUS, so only rows with app = 'centenarian' are written or deleted, and an
 * article whose embedding fails keeps its old row (lib/help/sync-help-articles.ts; witus task 166).
 * Pace: HELP_SYNC_MIN_INTERVAL_MS (gap between call starts) and HELP_SYNC_CONCURRENCY, both
 * optional; set them from the Gemini project's quota page, not from a guess.
 * `batch` limits the run to a slice of the articles: the admin help ingest route
 * (app/api/admin/help/ingest/route.ts) uses it, so both paths share this one code path.
 */
export async function syncHelpArticles(
  { batch, pacer }: { batch?: { offset: number; limit: number }; pacer?: EmbedPacer } = {},
): Promise<SyncHelpResult> {
  const result = await syncHelpArticlesWith({
    batch,
    pacer,
    // Cast: supabase-js's select-string generics are too deep for tsc to match against the narrow
    // interface (TS2589). The calls used are select/eq/is, upsert(onConflict), delete/eq/in.
    db: getDb() as unknown as HelpArticlesDb,
    embed: getEmbedding,
    articles: HELP_ARTICLES,
    options: {
      minIntervalMs: envNumber('HELP_SYNC_MIN_INTERVAL_MS'),
      concurrency: envNumber('HELP_SYNC_CONCURRENCY'),
    },
  });
  const log = result.failed > 0 || result.removeError || result.duplicateTitles.length > 0 ? console.warn : console.log;
  log('[knowledge] help sync', {
    succeeded: result.succeeded,
    failed: result.failed,
    skipped: result.skipped,
    removed: result.removed,
    total: result.total,
    ...(batch ? { done: result.done, nextOffset: result.nextOffset } : {}),
    failedTitles: result.failedTitles,
    duplicateTitles: result.duplicateTitles,
    removeError: result.removeError,
  });
  return result;
}

/**
 * Embed the new and changed lessons of CentOS's published CYOA courses, or of one course
 * (courseId). Work.WitUS's Platform Guide courses in the shared `courses` table are left out, and
 * unchanged lessons are skipped (lib/academy/lesson-embeddings.ts). `force` re-embeds every lesson.
 */
export async function syncCourseEmbeddings(
  { pacer, courseId, force }: { pacer?: EmbedPacer; courseId?: string; force?: boolean } = {},
): Promise<SyncLessonsResult> {
  const result = await syncLessonEmbeddingsWith({
    db: getDb() as unknown as LessonEmbeddingsDb,
    embed: getEmbedding,
    pacer: pacer ?? createKnowledgePacer(),
    centosGuideTitles: CENTOS_PLATFORM_GUIDE_TITLES,
    courseId,
    force,
  });
  const log = result.failed > 0 ? console.warn : console.log;
  log('[knowledge] lesson embeddings', {
    succeeded: result.succeeded,
    failed: result.failed,
    skipped: result.skipped,
    total: result.total,
    courses: result.courses,
    excludedCourses: result.excludedCourses,
    failedTitles: result.failedTitles,
    ...(courseId ? { courseId } : {}),
    ...(force ? { force } : {}),
  });
  return result;
}

/** Update the knowledge sync timestamp in platform_settings. */
export async function updateContextTimestamp(): Promise<string> {
  const db = getDb();
  const now = new Date().toISOString();

  await db
    .from('platform_settings')
    .upsert({ key: 'knowledge_last_synced_at', value: now }, { onConflict: 'key' });

  return now;
}

/**
 * Run all sync tasks. Returns combined results. The help sync and the lesson sync share ONE pacer
 * and run one after the other, so their Gemini calls never overlap and the gap between call starts
 * holds across both. `forceCourses` re-embeds every lesson in scope.
 */
export async function syncAllKnowledge({ forceCourses = false }: { forceCourses?: boolean } = {}): Promise<SyncResult> {
  const pacer = createKnowledgePacer();
  const settle = async <T>(run: () => Promise<T>): Promise<PromiseSettledResult<T>> => {
    try {
      return { status: 'fulfilled', value: await run() };
    } catch (reason) {
      return { status: 'rejected', reason };
    }
  };
  const helpResult = await settle(() => syncHelpArticles({ pacer }));
  const courseResult = await settle(() => syncCourseEmbeddings({ pacer, force: forceCourses }));

  const message = (reason: unknown) => (reason instanceof Error ? reason.message : String(reason));
  if (helpResult.status === 'rejected') console.error('[knowledge] help sync failed:', helpResult.reason);
  const helpArticles: HelpSyncSummary = helpResult.status === 'fulfilled'
    ? helpResult.value
    : { succeeded: 0, failed: HELP_ARTICLES.length, error: message(helpResult.reason) };

  if (courseResult.status === 'rejected') console.error('[knowledge] lesson embeddings failed:', courseResult.reason);
  const courses: CourseSyncSummary = courseResult.status === 'fulfilled'
    ? courseResult.value
    : { succeeded: 0, failed: 0, error: message(courseResult.reason) };

  const timestamp = await updateContextTimestamp();

  return { helpArticles, courses, timestamp };
}
