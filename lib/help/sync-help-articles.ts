// lib/help/sync-help-articles.ts
// The help-article re-embed behind syncAllKnowledge (lib/admin/syncKnowledge.ts): the nightly demo
// reset (/api/admin/demo/reset) and the admin "refresh knowledge" button
// (/api/admin/knowledge/refresh).
//
// help_articles is SHARED with Work.WitUS (contractor-os) while the two apps use one Supabase
// project. Work.WitUS's rows carry app = 'contractor'; CentenarianOS's carry app = 'centenarian'
// (migration 130: `app TEXT NOT NULL DEFAULT 'centenarian'`, so there are no NULL or legacy values).
// Every read, write and delete here is limited to app = 'centenarian' (witus task 166).
//
// How a run works, so a run that stops part way can never leave help search half-empty:
//   1. Read CentOS's stored rows (title, role, content, and which have an embedding).
//   2. Embed only the articles that are new or changed. Unchanged articles are skipped. Calls are
//      paced and a 429/503 is retried with backoff (see SyncHelpOptions).
//   3. Upsert each embedded article on (title, app) (UNIQUE help_articles_title_app_key, migration
//      131). Nothing is deleted first, so an article whose embedding failed keeps its old row.
//   4. Delete only CentOS rows whose title is no longer an article.
// The admin help ingest route calls the same function, batch by batch (SyncHelpDeps.batch), so a
// changed article is upserted in place there too instead of inserted beside its old row.
// The old sync deleted every CentOS row first and then embedded one call at a time with no retry;
// a rate-limited run left about half the articles (91 of 182 on 2026-12-04).
//
// Pacing and retry live in lib/embeddings/paced-embed.ts, shared with the lesson-embedding sync.
// syncAllKnowledge passes one pacer to both (SyncHelpDeps.pacer) so their calls never overlap.
//
// No '@/' imports, so it loads under `node --test --experimental-strip-types`.

import { createEmbedPacer, EmbedError, type EmbedPacer, type PaceOptions } from '../embeddings/paced-embed.ts';

export { EmbedError };

/** CentenarianOS's value in help_articles.app. Must match the help chat's app_filter and the ingest route. */
export const CENTOS_HELP_APP = 'centenarian';

export interface SyncableArticle {
  title: string;
  content: string;
  role: string;
  /** Unset means CentenarianOS (lib/help/articles.ts HelpArticle.app). */
  app?: string;
}

export interface HelpArticleRow {
  title: string;
  content: string;
  role: string;
  app: string;
  embedding: string;
}

type Result = { error: { message: string } | null };
type ReadResult<T> = { data: T[] | null; error: { message: string } | null };
type StoredRow = { id: string; title: string; role: string; content: string };

/** The slice of the Supabase client this sync uses. A real SupabaseClient satisfies it. */
export interface HelpArticlesDb {
  from(table: 'help_articles'): {
    select(columns: string): {
      eq(column: 'app', value: string): PromiseLike<ReadResult<StoredRow>> & {
        is(column: 'embedding', value: null): PromiseLike<ReadResult<{ id: string }>>;
      };
    };
    upsert(row: HelpArticleRow, options: { onConflict: string }): PromiseLike<Result>;
    delete(): { eq(column: 'app', value: string): { in(column: 'id', values: string[]): PromiseLike<Result> } };
  };
}

/**
 * Pacing and retry (lib/embeddings/paced-embed.ts PaceOptions) plus how many articles are embedded
 * at once. syncKnowledge.ts lets HELP_SYNC_MIN_INTERVAL_MS and HELP_SYNC_CONCURRENCY override them.
 */
export interface SyncHelpOptions extends PaceOptions {
  /** Embedding calls in flight at once. Default 1. */
  concurrency?: number;
}

export interface SyncHelpDeps {
  db: HelpArticlesDb;
  embed: (text: string) => Promise<number[]>;
  articles: readonly SyncableArticle[];
  options?: SyncHelpOptions;
  /**
   * Only check this slice of the article list (after other apps' articles and repeated titles are
   * dropped). The admin help ingest (app/api/admin/help/ingest/route.ts) runs in batches so no
   * request nears the function time limit. Deleted articles are removed only by the batch that
   * reaches the end of the list. Unset means the whole list in one run.
   */
  batch?: { offset: number; limit: number };
  /** A pacer shared with other embedding work. When set, options' pace fields are not used. */
  pacer?: EmbedPacer;
}

export interface SyncHelpResult {
  /** Articles embedded and written this run. */
  succeeded: number;
  /** Articles whose embed or write failed. Their old row, if any, is untouched. */
  failed: number;
  /** Articles already stored with the same title, role and text and an embedding, so not re-embedded. */
  skipped: number;
  /** CentOS rows deleted because their title is no longer an article. */
  removed: number;
  /** Total CentOS articles in the list (unique titles). */
  total: number;
  /** Articles checked so far: the end of this batch, or total when there is no batch. */
  done: number;
  /** Where the next batch starts, or null when this run reached the end of the list. */
  nextOffset: number | null;
  failedTitles: { title: string; error: string }[];
  /** Titles that appear more than once in the article list; only the first copy is written (UNIQUE (title, app)). */
  duplicateTitles: string[];
  /** Set when removing deleted articles' rows failed; the rows stay and the next run tries again. */
  removeError?: string;
}

/** Upsert CentOS's changed help articles and remove deleted ones. Never touches other apps' rows. */
export async function syncHelpArticlesWith({ db, embed, articles, options = {}, batch, pacer }: SyncHelpDeps): Promise<SyncHelpResult> {
  const concurrency = Math.max(1, Math.floor(options.concurrency ?? 1));
  const paced = pacer ?? createEmbedPacer(options);

  // An article that names another app is not CentOS's to write (none do today). A repeated title
  // would overwrite the first copy under UNIQUE (title, app), so only the first is kept and reported.
  const own: SyncableArticle[] = [];
  const seen = new Set<string>();
  const duplicateTitles: string[] = [];
  for (const a of articles) {
    if ((a.app ?? CENTOS_HELP_APP) !== CENTOS_HELP_APP) continue;
    if (seen.has(a.title)) { duplicateTitles.push(a.title); continue; }
    seen.add(a.title);
    own.push(a);
  }

  // 1. What is stored. Two small reads instead of fetching every 768-number embedding.
  const table = () => db.from('help_articles');
  const stored = await table().select('id, title, role, content').eq('app', CENTOS_HELP_APP);
  if (stored.error) throw new Error(`Could not read CentenarianOS help rows: ${stored.error.message}`);
  const noEmbedding = await table().select('id').eq('app', CENTOS_HELP_APP).is('embedding', null);
  if (noEmbedding.error) throw new Error(`Could not read CentenarianOS help rows: ${noEmbedding.error.message}`);
  const missing = new Set((noEmbedding.data ?? []).map((r) => r.id));
  const ready = new Set(
    (stored.data ?? []).filter((r) => !missing.has(r.id)).map((r) => `${r.title}\u0000${r.role}\u0000${r.content}`),
  );
  const offset = batch ? Math.max(0, Math.floor(batch.offset) || 0) : 0;
  const end = batch ? Math.min(own.length, offset + Math.max(1, Math.floor(batch.limit) || 1)) : own.length;
  const slice = own.slice(offset, end);
  const nextOffset = end < own.length ? end : null;
  const todo = slice.filter((a) => !ready.has(`${a.title}\u0000${a.role}\u0000${a.content}`));

  // 2 and 3. Embed with pacing and retry; upsert each success. A failure writes nothing.
  const embedWithRetry = (text: string) => paced(() => embed(text));

  let succeeded = 0;
  const failedTitles: { title: string; error: string }[] = [];
  let index = 0;
  const worker = async () => {
    while (index < todo.length) {
      const article = todo[index++];
      try {
        const embedding = await embedWithRetry(`${article.title}\n\n${article.content}`);
        if (!embedding.length) throw new Error('Empty embedding');
        const { error } = await table().upsert(
          {
            title: article.title,
            content: article.content,
            role: article.role,
            app: CENTOS_HELP_APP,
            embedding: `[${embedding.join(',')}]`,
          },
          { onConflict: 'title,app' },
        );
        if (error) throw new Error(error.message);
        succeeded++;
      } catch (err) {
        failedTitles.push({ title: article.title, error: err instanceof Error ? err.message : String(err) });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, todo.length) }, worker));

  // 4. Remove rows for articles that no longer exist. Rows of current articles are never deleted
  // here, whether their re-embed worked or not. An empty article list deletes nothing, and in a
  // batched run only the batch that reaches the end of the list removes anything.
  let removed = 0;
  let removeError: string | undefined;
  const current = new Set(own.map((a) => a.title));
  const stale = own.length === 0 || nextOffset !== null
    ? []
    : (stored.data ?? []).filter((r) => !current.has(r.title)).map((r) => r.id);
  if (stale.length > 0) {
    const { error } = await table().delete().eq('app', CENTOS_HELP_APP).in('id', stale);
    if (error) removeError = error.message;
    else removed = stale.length;
  }

  return {
    succeeded,
    failed: failedTitles.length,
    skipped: slice.length - todo.length,
    removed,
    total: own.length,
    done: end,
    nextOffset,
    failedTitles,
    duplicateTitles,
    ...(removeError ? { removeError } : {}),
  };
}
