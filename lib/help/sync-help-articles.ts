// lib/help/sync-help-articles.ts
// The help-article re-embed behind syncAllKnowledge (lib/admin/syncKnowledge.ts): the nightly demo
// reset (/api/admin/demo/reset) and the admin "refresh knowledge" button
// (/api/admin/knowledge/refresh).
//
// help_articles is SHARED with Work.WitUS (contractor-os) while the two apps use one Supabase
// project. Work.WitUS's rows carry app = 'contractor' (contractor-os lib/admin/syncKnowledge.ts,
// `const APP = 'contractor'`); CentenarianOS's carry app = 'centenarian'. This sync used to run
// `delete().neq('id', '0000...')`, which erased Work.WitUS's help articles too (witus task 166).
// Now every delete is filtered to app = 'centenarian' and every insert sets it explicitly.
//
// No NULL or legacy app value to handle: migration 130 added `app TEXT NOT NULL DEFAULT
// 'centenarian'`, so every row that existed then, and every row this sync inserted before it set
// `app` itself, already reads 'centenarian'. Scoping the delete to that value removes exactly
// CentOS's own rows and nothing of Work.WitUS's. No backfill migration is needed.
//
// No '@/' imports, so it loads under `node --test --experimental-strip-types`.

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

/** The slice of the Supabase client this sync uses. A real SupabaseClient satisfies it. */
export interface HelpArticlesDb {
  from(table: 'help_articles'): {
    delete(): { eq(column: 'app', value: string): PromiseLike<Result> };
    insert(row: HelpArticleRow): PromiseLike<Result>;
  };
}

export interface SyncHelpDeps {
  db: HelpArticlesDb;
  embed: (text: string) => Promise<number[]>;
  articles: readonly SyncableArticle[];
}

/** Delete CentOS's own help rows, then embed and insert CentOS's articles. Never touches other apps' rows. */
export async function syncHelpArticlesWith(
  { db, embed, articles }: SyncHelpDeps,
): Promise<{ succeeded: number; failed: number }> {
  // An article that names another app is not CentOS's to write (none do today).
  const own = articles.filter((a) => (a.app ?? CENTOS_HELP_APP) === CENTOS_HELP_APP);

  // Scoped delete. Never delete unscoped: the table holds Work.WitUS's rows too.
  const { error: deleteError } = await db.from('help_articles').delete().eq('app', CENTOS_HELP_APP);
  // Stop rather than insert next to rows that are still there (UNIQUE (title, app), migration 131).
  if (deleteError) throw new Error(`Could not clear CentenarianOS help rows: ${deleteError.message}`);

  let succeeded = 0;
  let failed = 0;

  for (const article of own) {
    const text = `${article.title}\n\n${article.content}`;
    try {
      const embedding = await embed(text);
      if (!embedding.length) throw new Error('Empty embedding');

      const { error } = await db.from('help_articles').insert({
        title: article.title,
        content: article.content,
        role: article.role,
        app: CENTOS_HELP_APP,
        embedding: `[${embedding.join(',')}]`,
      });
      if (error) throw new Error(error.message);
      succeeded++;
    } catch {
      failed++;
    }
  }

  return { succeeded, failed };
}
