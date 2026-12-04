// tests/unit/help-ingest-upsert.test.ts
// Run: npm run test:unit
//
// The admin help ingest (app/api/admin/help/ingest/route.ts) used to insert a changed article as a
// new row and delete the old one afterwards. Under UNIQUE (title, app) that insert is refused when
// the text changed but the title did not. The route now calls the knowledge sync's function
// (lib/help/sync-help-articles.ts) batch by batch, which upserts on (title, app). These tests drive
// that function the way the route does: fake db with UNIQUE (title, app), fake embedder.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  EmbedError,
  syncHelpArticlesWith,
  type HelpArticleRow,
  type HelpArticlesDb,
  type SyncHelpOptions,
} from '../../lib/help/sync-help-articles.ts';

type Row = Record<string, unknown>;

/** In-memory help_articles. Insert is refused on a (title, app) clash, like the real constraint. */
function fakeDb(rows: Row[], opts: { upsertError?: (row: HelpArticleRow) => string | null } = {}) {
  const ops: string[] = [];
  const match = (row: Row, filters: [string, unknown][]) =>
    filters.every(([c, v]) => {
      if (c.startsWith('is:')) return (row[c.slice(3)] ?? null) === v;
      if (c.startsWith('in:')) return (v as unknown[]).includes(row[c.slice(3)]);
      return row[c] === v;
    });
  const scoped = (filters: [string, unknown][], op: string) => {
    if (!filters.some(([c, v]) => c === 'app' && v === 'centenarian')) throw new Error(`unscoped ${op}`);
  };
  const db = {
    from(table: string) {
      assert.equal(table, 'help_articles');
      return {
        select(columns: string) {
          const filters: [string, unknown][] = [];
          const b = {
            eq(c: string, v: unknown) { filters.push([c, v]); return b; },
            is(c: string, v: unknown) { filters.push([`is:${c}`, v]); return b; },
            then<T>(resolve: (r: { data: Row[]; error: null }) => T) {
              ops.push('select');
              scoped(filters, 'select');
              const cols = columns.split(',').map((c) => c.trim());
              return Promise.resolve(resolve({
                data: rows.filter((r) => match(r, filters)).map((r) => Object.fromEntries(cols.map((c) => [c, r[c]]))),
                error: null,
              }));
            },
          };
          return b;
        },
        insert(row: Row) {
          ops.push('insert');
          if (rows.some((r) => r.title === row.title && r.app === row.app)) {
            return Promise.resolve({ error: { message: 'duplicate key value violates unique constraint "help_articles_title_app_key"' } });
          }
          rows.push({ id: `new-${rows.length}`, ...row });
          return Promise.resolve({ error: null });
        },
        upsert(row: HelpArticleRow, options: { onConflict: string }) {
          ops.push('upsert');
          assert.equal(row.app, 'centenarian');
          assert.equal(options.onConflict, 'title,app');
          const message = opts.upsertError?.(row) ?? null;
          if (message) return Promise.resolve({ error: { message } });
          const existing = rows.find((r) => r.title === row.title && r.app === row.app);
          if (existing) Object.assign(existing, row);
          else rows.push({ id: `new-${rows.length}`, ...row });
          return Promise.resolve({ error: null });
        },
        delete() {
          const filters: [string, unknown][] = [];
          const b = {
            eq(c: string, v: unknown) { filters.push([c, v]); return b; },
            in(c: string, v: unknown[]) { filters.push([`in:${c}`, v]); return b; },
            then<T>(resolve: (r: { error: null }) => T) {
              ops.push('delete');
              scoped(filters, 'delete');
              for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i], filters)) rows.splice(i, 1);
              return Promise.resolve(resolve({ error: null }));
            },
          };
          return b;
        },
      };
    },
  };
  return { db: db as unknown as HelpArticlesDb, rows, ops };
}

const options: SyncHelpOptions = { minIntervalMs: 0, sleep: async () => {}, random: () => 0.5 };
const embed = async () => [0.5, 0.5];
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

const contractorRows = (): Row[] => [
  { id: 'w1', title: 'How to log a job', role: 'contractor', content: 'w', app: 'contractor', embedding: null, embedding_v2: 'w-vec' },
  // Same title as a CentOS article: under UNIQUE (title, app) it is a different row and must not change.
  { id: 'w2', title: 'Shared title', role: 'all', content: 'work text', app: 'contractor', embedding: null, embedding_v2: 'w-vec' },
];

/** Runs the batches the way HelpIngestCard does: offset 0, then next_offset until null. */
async function ingestInBatches(db: HelpArticlesDb, articles: { title: string; content: string; role: string }[], limit: number, embedFn = embed) {
  const results = [];
  let offset: number | null = 0;
  while (offset !== null) {
    const r = await syncHelpArticlesWith({ db, embed: embedFn, articles, options, batch: { offset, limit } });
    results.push(r);
    offset = r.nextOffset;
  }
  return results;
}

test('the old insert path is refused for a changed article with the same title (why this fix exists)', async () => {
  const { db } = fakeDb([{ id: 'c1', title: 'A', role: 'all', content: 'old', app: 'centenarian', embedding: 'old' }]);
  const loose = db as unknown as { from(t: string): { insert(r: Row): Promise<{ error: { message: string } | null }> } };
  const { error } = await loose.from('help_articles').insert({ title: 'A', role: 'all', content: 'new', app: 'centenarian' });
  assert.match(error?.message ?? '', /unique constraint/);
});

test('changed text with the same title updates the row in place (same id, one row)', async () => {
  const start: Row[] = [
    { id: 'c1', title: 'A', role: 'all', content: 'old text', app: 'centenarian', embedding: 'old-vec' },
    { id: 'c2', title: 'B', role: 'all', content: 'same', app: 'centenarian', embedding: 'b-vec' },
  ];
  const { db, rows, ops } = fakeDb(copy(start));
  const [r] = await ingestInBatches(db, [
    { title: 'A', content: 'new text', role: 'all' },
    { title: 'B', content: 'same', role: 'all' },
  ], 25);

  assert.equal(r.succeeded, 1);
  assert.equal(r.skipped, 1, 'B is unchanged and not re-embedded');
  assert.equal(r.failed, 0);
  assert.equal(ops.includes('insert'), false, 'the route path never inserts');
  const a = rows.filter((x) => x.title === 'A');
  assert.equal(a.length, 1);
  assert.equal(a[0].id, 'c1', 'same row, updated in place');
  assert.equal(a[0].content, 'new text');
  assert.equal(a[0].embedding, '[0.5,0.5]');
  assert.deepEqual(rows.find((x) => x.id === 'c2'), start[1]);
});

test('batches report done and next offset, and only the last batch removes deleted articles', async () => {
  const start: Row[] = [
    { id: 'c0', title: 'Deleted article', role: 'all', content: 'x', app: 'centenarian', embedding: 'v' },
    ...contractorRows(),
  ];
  const { db, rows } = fakeDb(copy(start));
  const articles = ['A', 'B', 'C', 'D', 'E'].map((t) => ({ title: t, content: t, role: 'all' }));
  const results = await ingestInBatches(db, articles, 2);

  assert.deepEqual(results.map((r) => [r.done, r.nextOffset, r.removed]), [[2, 2, 0], [4, 4, 0], [5, null, 1]]);
  assert.equal(results.reduce((n, r) => n + r.succeeded, 0), 5);
  assert.equal(results.every((r) => r.total === 5), true);
  assert.equal(rows.some((r) => r.id === 'c0'), false, 'removed after the last batch');
  assert.equal(rows.filter((r) => r.app === 'centenarian').length, 5);
});

test('contractor rows are untouched by a full batched run, including one with the same title', async () => {
  const { db, rows } = fakeDb([...contractorRows()]);
  await ingestInBatches(db, [
    { title: 'Shared title', content: 'centos text', role: 'all' },
    { title: 'Another', content: 'x', role: 'student' },
  ], 1);

  assert.deepEqual(rows.filter((r) => r.app === 'contractor'), contractorRows(), 'byte-for-byte unchanged');
  assert.equal(rows.filter((r) => r.app === 'centenarian' && r.title === 'Shared title').length, 1);
});

test('a failed article keeps its old row, and a later batch does not remove it', async () => {
  const start: Row[] = [
    { id: 'c1', title: 'Fails', role: 'all', content: 'old', app: 'centenarian', embedding: 'old-vec' },
    { id: 'c2', title: 'Works', role: 'all', content: 'old', app: 'centenarian', embedding: 'old-vec' },
    ...contractorRows(),
  ];
  const { db, rows } = fakeDb(copy(start));
  const flaky = async (text: string) => {
    if (text.startsWith('Fails')) throw new EmbedError('quota', { status: 429, retryable: false });
    return [1, 2];
  };
  const results = await ingestInBatches(db, [
    { title: 'Fails', content: 'new', role: 'all' },
    { title: 'Works', content: 'new', role: 'all' },
  ], 1, flaky);

  assert.deepEqual(results.flatMap((r) => r.failedTitles.map((f) => f.title)), ['Fails']);
  assert.deepEqual(rows.find((r) => r.id === 'c1'), start[0], 'old row kept as it was');
  assert.equal(rows.find((r) => r.id === 'c2')?.content, 'new');
  assert.deepEqual(rows.filter((r) => r.app === 'contractor'), contractorRows());
});

test('a failed upsert keeps the old row and reports the title', async () => {
  const start: Row[] = [{ id: 'c1', title: 'A', role: 'all', content: 'old', app: 'centenarian', embedding: 'v' }];
  const { db, rows } = fakeDb(copy(start), { upsertError: () => 'db down' });
  const [r] = await ingestInBatches(db, [{ title: 'A', content: 'new', role: 'all' }], 25);
  assert.deepEqual(r.failedTitles, [{ title: 'A', error: 'db down' }]);
  assert.deepEqual(rows, start);
});

test('the ingest route has one code path: it calls the shared sync and never inserts', () => {
  const src = readFileSync(new URL('../../app/api/admin/help/ingest/route.ts', import.meta.url), 'utf8');
  assert.match(src, /syncHelpArticles\(/);
  assert.doesNotMatch(src, /\.insert\(/);
  assert.doesNotMatch(src, /\.delete\(\)/);
  assert.doesNotMatch(src, /:embedContent/, 'no Gemini call of its own');
});
