// lib/admin/knowledge-sync-message.ts
// The one-line result the admin Refresh knowledge button shows (app/admin/academy/page.tsx,
// app/admin/education/page.tsx), from the /api/admin/knowledge/refresh response (SyncResult in
// lib/admin/syncKnowledge.ts). Help articles and lesson embeddings are reported the same way:
// "N updated, M unchanged, K failed". A failed item keeps its old version when it had one.
//
// No '@/' imports, so it loads under `node --test --experimental-strip-types`.

type Part = { succeeded?: number; skipped?: number; failed?: number; error?: string } | null | undefined;

function describe(part: Part): string {
  if (!part) return 'no result';
  if (part.error) return `stopped (${part.error})`;
  const failed = part.failed ? `, ${part.failed} failed (any old version kept)` : '';
  return `${part.succeeded ?? 0} updated, ${part.skipped ?? 0} unchanged${failed}`;
}

export function knowledgeSyncMessage(d: { helpArticles?: Part; courses?: Part }): string {
  return `Help: ${describe(d.helpArticles)} · Lessons: ${describe(d.courses)}`;
}
