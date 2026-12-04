// lib/help/ingest-plan.ts
// Pure helpers for the help ingest (app/api/admin/help/ingest/route.ts).
//
// The ingest used to delete every article and embed all of them again, one
// Gemini call each. On Gemini's free tier (100 embedding calls a minute) a run
// stopped part way and left help search missing articles. Now an article whose
// title, role and text are already stored is kept as it is; only new and changed
// articles are embedded, and a "slow down" answer from Gemini is waited out and
// retried. Old versions are removed at the end of a run.
//
// No database and no network here, so it loads under
// `node --test --experimental-strip-types`.

export type ArticleLike = { title: string; role: string; content: string };
export type StoredRow = ArticleLike & { id: string; has_embedding: boolean };

/** One key per article version: a change to its title, role or text makes a new key. */
export function articleKey(a: ArticleLike): string {
  return `${a.title}\u0000${a.role}\u0000${a.content}`;
}

/** The articles of a batch that still need embedding (not stored, or stored without an embedding). */
export function articlesToEmbed<T extends ArticleLike>(batch: readonly T[], stored: readonly StoredRow[]): T[] {
  const ready = new Set(stored.filter((r) => r.has_embedding).map(articleKey));
  return batch.filter((a) => !ready.has(articleKey(a)));
}

/**
 * Rows to delete once every article has been checked: old versions of an
 * article, articles that no longer exist, rows with no embedding, and second
 * copies of the same version.
 */
export function staleRowIds(articles: readonly ArticleLike[], stored: readonly StoredRow[]): string[] {
  const current = new Set(articles.map(articleKey));
  const kept = new Set<string>();
  const stale: string[] = [];
  for (const row of stored) {
    const key = articleKey(row);
    if (!row.has_embedding || !current.has(key) || kept.has(key)) stale.push(row.id);
    else kept.add(key);
  }
  return stale;
}

/** How many current articles are stored with an embedding. */
export function currentCount(articles: readonly ArticleLike[], stored: readonly StoredRow[]): number {
  const ready = new Set(stored.filter((r) => r.has_embedding).map(articleKey));
  return articles.filter((a) => ready.has(articleKey(a))).length;
}

/**
 * How long Gemini asks us to wait, in milliseconds, from a 429 answer's body
 * ("retryDelay": "8s" or "Please retry in 8.39s"). Null when the body has no
 * delay, so the caller uses its own.
 */
export function retryDelayMs(body: string): number | null {
  const field = body.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/);
  if (field) return Math.ceil(Number(field[1]) * 1000);
  const text = body.match(/retry in (\d+(?:\.\d+)?)\s*s/i);
  if (text) return Math.ceil(Number(text[1]) * 1000);
  return null;
}

/** A short reason for an embedding failure, instead of Gemini's whole JSON answer. */
export function shortGeminiError(status: number, body: string): string {
  if (status === 429) {
    return /per ?day|PerDay/i.test(body)
      ? "Gemini's daily embedding limit is used up. Run the ingest again tomorrow; articles already added are kept."
      : "Gemini's per-minute embedding limit was reached and retries did not clear it. Run the ingest again in a minute; articles already added are kept.";
  }
  const message = body.match(/"message"\s*:\s*"([^"]{1,200})/);
  return `Gemini embedding error ${status}${message ? `: ${message[1]}` : ''}`;
}
