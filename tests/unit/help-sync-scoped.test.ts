// tests/unit/help-sync-scoped.test.ts
// Run: npm run test:unit
//
// The knowledge sync (lib/help/sync-help-articles.ts) shares help_articles with Work.WitUS
// (app = 'contractor'). It must read, write and delete only CentenarianOS's rows (app = 'centenarian').
// Witus task 166: the old sync deleted every row in the table, and then (fixed here) deleted every
// CentOS row before embedding, so a rate-limited run left help search half-empty.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CENTOS_HELP_APP,
  EmbedError,
  syncHelpArticlesWith,
  type HelpArticleRow,
  type HelpArticlesDb,
  type SyncHelpOptions,
} from '../../lib/help/sync-help-articles.ts';
import { HELP_ARTICLES } from '../../lib/help/articles.ts';

type Row = Record<string, unknown>;
type Call = { op: 'select' | 'upsert' | 'delete'; filters: [string, unknown][]; row?: Row; onConflict?: string };

/**
 * In-memory help_articles with UNIQUE (title, app). Every select and delete must be filtered by
 * app; an unscoped one (the old `.neq('id', '0000...')` pattern counts as unscoped) fails the test.
 */
function fakeDb(rows: Row[], opts: { upsertError?: (row: HelpArticleRow) => string | null } = {}) {
  const calls: Call[] = [];
  const match = (row: Row, filters: [string, unknown][]) =>
    filters.every(([c, v]) => {
      if (c.startsWith('is:')) return (row[c.slice(3)] ?? null) === v;
      if (c.startsWith('in:')) return (v as unknown[]).includes(row[c.slice(3)]);
      if (c.startsWith('neq:')) return row[c.slice(4)] !== v;
      return row[c] === v;
    });
  const requireScope = (filters: [string, unknown][], op: string) => {
    if (!filters.some(([c]) => c === 'app')) throw new Error(`unscoped ${op} on help_articles`);
  };

  const db = {
    from(table: string) {
      assert.equal(table, 'help_articles');
      return {
        select(columns: string) {
          const filters: [string, unknown][] = [];
          const builder = {
            eq(column: string, value: unknown) { filters.push([column, value]); return builder; },
            is(column: string, value: unknown) { filters.push([`is:${column}`, value]); return builder; },
            then<T>(resolve: (r: { data: Row[]; error: null }) => T) {
              calls.push({ op: 'select', filters: [...filters] });
              requireScope(filters, 'select');
              const cols = columns.split(',').map((c) => c.trim());
              const data = rows.filter((r) => match(r, filters)).map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])));
              return Promise.resolve(resolve({ data, error: null }));
            },
          };
          return builder;
        },
        upsert(row: HelpArticleRow, options: { onConflict: string }) {
          calls.push({ op: 'upsert', filters: [], row: { ...row }, onConflict: options.onConflict });
          const message = opts.upsertError?.(row) ?? null;
          if (message) return Promise.resolve({ error: { message } });
          assert.equal(options.onConflict, 'title,app');
          const existing = rows.find((r) => r.title === row.title && r.app === row.app);
          if (existing) Object.assign(existing, row);
          else rows.push({ id: `new-${rows.length}`, ...row });
          return Promise.resolve({ error: null });
        },
        delete() {
          const filters: [string, unknown][] = [];
          const builder = {
            eq(column: string, value: unknown) { filters.push([column, value]); return builder; },
            neq(column: string, value: unknown) { filters.push([`neq:${column}`, value]); return builder; },
            in(column: string, values: unknown[]) { filters.push([`in:${column}`, values]); return builder; },
            then<T>(resolve: (r: { error: null }) => T) {
              calls.push({ op: 'delete', filters: [...filters] });
              requireScope(filters, 'delete');
              for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i], filters)) rows.splice(i, 1);
              return Promise.resolve(resolve({ error: null }));
            },
          };
          return builder;
        },
      };
    },
  };
  return { db: db as unknown as HelpArticlesDb, calls, rows };
}

/** No real waiting: sleeps are recorded and advance a fake clock. */
function fastOptions(extra: SyncHelpOptions = {}) {
  let clock = 0;
  const sleeps: number[] = [];
  const options: SyncHelpOptions = {
    sleep: async (ms) => { sleeps.push(ms); clock += ms; },
    now: () => clock,
    random: () => 0.5,
    ...extra,
  };
  return { options, sleeps };
}

const embed = async () => [0.1, 0.2, 0.3];

const contractorRows = (): Row[] => [
  { id: 'w1', title: 'How to log a job', role: 'contractor', content: 'w', app: 'contractor', embedding: 'w-vec' },
  { id: 'w2', title: 'Union dues', role: 'all', content: 'w', app: 'contractor', embedding: 'w-vec' },
];

const snapshot = (rows: Row[]) => JSON.parse(JSON.stringify(rows)) as Row[];

test('reads, writes and deletes are all scoped to app = centenarian; Work.WitUS rows are untouched (d)', async () => {
  const start: Row[] = [
    { id: 'c1', title: 'Old CentOS article', role: 'all', content: 'old', app: 'centenarian', embedding: 'old-vec' },
    ...contractorRows(),
  ];
  const { db, calls, rows } = fakeDb(snapshot(start));
  const { options } = fastOptions();
  const result = await syncHelpArticlesWith({
    db,
    embed,
    articles: [{ title: 'New CentOS article', content: 'text', role: 'student' }],
    options,
  });

  assert.equal(CENTOS_HELP_APP, 'centenarian');
  for (const c of calls.filter((c) => c.op !== 'upsert')) {
    assert.ok(c.filters.some(([col, v]) => col === 'app' && v === 'centenarian'), `${c.op} is scoped`);
  }
  for (const c of calls.filter((c) => c.op === 'upsert')) assert.equal(c.row?.app, 'centenarian');
  assert.equal(result.succeeded, 1);
  assert.equal(result.removed, 1);
  assert.deepEqual(rows.filter((r) => r.app === 'contractor'), contractorRows(), 'contractor rows byte-for-byte unchanged');
});

test('a 429 on some calls is retried, honoring Retry-After, and the run completes (a)', async () => {
  const { db, rows } = fakeDb(contractorRows());
  const { options, sleeps } = fastOptions({ minIntervalMs: 0 });
  let calls = 0;
  const flaky = async () => {
    calls++;
    if (calls === 2) throw new EmbedError('slow down', { status: 429, retryAfterMs: 7000 });
    if (calls === 4) throw new EmbedError('unavailable', { status: 503 });
    return [1, 2, 3];
  };
  const articles = ['A', 'B', 'C'].map((title) => ({ title, content: title, role: 'all' }));
  const result = await syncHelpArticlesWith({ db, embed: flaky, articles, options });

  assert.equal(calls, 5, 'three articles, two retries');
  assert.deepEqual(
    { succeeded: result.succeeded, failed: result.failed, skipped: result.skipped },
    { succeeded: 3, failed: 0, skipped: 0 },
  );
  assert.ok(sleeps.includes(7000), 'waited the Retry-After of 7s');
  // The 503 had no Retry-After: first backoff 2000 ms with jitter, 2000/2 + (2000/2) * 0.5 = 1500.
  assert.ok(sleeps.includes(1500), 'waited the jittered backoff for the 503');
  assert.equal(rows.filter((r) => r.app === 'centenarian').length, 3);
});

test('persistent failure leaves the old rows untouched and reports the titles (b)', async () => {
  const start: Row[] = [
    { id: 'c1', title: 'Kept', role: 'all', content: 'old text', app: 'centenarian', embedding: 'old-vec' },
    { id: 'c2', title: 'Updated', role: 'all', content: 'old text', app: 'centenarian', embedding: 'old-vec' },
    ...contractorRows(),
  ];
  const { db, rows } = fakeDb(snapshot(start));
  const { options } = fastOptions({ maxAttempts: 3 });
  let keptCalls = 0;
  const embedSome = async (text: string) => {
    if (text.startsWith('Kept')) {
      keptCalls++;
      throw new EmbedError('rate limited', { status: 429 });
    }
    return [9, 9];
  };
  const result = await syncHelpArticlesWith({
    db,
    embed: embedSome,
    articles: [
      { title: 'Kept', content: 'new text', role: 'all' },
      { title: 'Updated', content: 'new text', role: 'all' },
    ],
    options,
  });

  assert.equal(keptCalls, 3, 'capped at maxAttempts');
  assert.equal(result.succeeded, 1);
  assert.equal(result.failed, 1);
  assert.deepEqual(result.failedTitles.map((f) => f.title), ['Kept']);
  assert.deepEqual(rows.find((r) => r.id === 'c1'), start[0], 'the failed article keeps its old row as it was');
  assert.equal(rows.find((r) => r.id === 'c2')?.content, 'new text');
  assert.equal(rows.find((r) => r.id === 'c2')?.embedding, '[9,9]');
});

test('a non-retryable error (daily quota, 400) is not retried', async () => {
  const { db } = fakeDb([]);
  const { options } = fastOptions();
  let calls = 0;
  const result = await syncHelpArticlesWith({
    db,
    embed: async () => { calls++; throw new EmbedError('daily', { status: 429, retryable: false }); },
    articles: [{ title: 'A', content: 'a', role: 'all' }],
    options,
  });
  assert.equal(calls, 1);
  assert.equal(result.failed, 1);
});

test('a failed upsert counts as failed and leaves the old row', async () => {
  const start: Row[] = [{ id: 'c1', title: 'A', role: 'all', content: 'old', app: 'centenarian', embedding: 'old-vec' }];
  const { db, rows } = fakeDb(snapshot(start), { upsertError: () => 'db down' });
  const { options } = fastOptions();
  const result = await syncHelpArticlesWith({ db, embed, articles: [{ title: 'A', content: 'new', role: 'all' }], options });
  assert.deepEqual(result.failedTitles, [{ title: 'A', error: 'db down' }]);
  assert.deepEqual(rows, start);
});

test('removed articles are deleted, but only CentOS rows (c)', async () => {
  const start: Row[] = [
    { id: 'c1', title: 'Still here', role: 'all', content: 'same', app: 'centenarian', embedding: 'v' },
    { id: 'c2', title: 'Gone', role: 'all', content: 'x', app: 'centenarian', embedding: 'v' },
    // A contractor row with the same title as a removed CentOS article must survive.
    { id: 'w3', title: 'Gone', role: 'all', content: 'x', app: 'contractor', embedding: 'v' },
    ...contractorRows(),
  ];
  const { db, calls, rows } = fakeDb(snapshot(start));
  const { options } = fastOptions();
  const result = await syncHelpArticlesWith({
    db,
    embed,
    articles: [{ title: 'Still here', content: 'same', role: 'all' }],
    options,
  });

  assert.equal(result.removed, 1);
  assert.equal(result.skipped, 1, 'the unchanged article is not re-embedded');
  assert.equal(result.succeeded, 0);
  assert.equal(calls.filter((c) => c.op === 'upsert').length, 0);
  assert.deepEqual(rows.map((r) => r.id).sort(), ['c1', 'w1', 'w2', 'w3']);
  const del = calls.find((c) => c.op === 'delete');
  assert.deepEqual(del?.filters, [['app', 'centenarian'], ['in:id', ['c2']]]);
});

test('an empty article list deletes nothing', async () => {
  const start: Row[] = [{ id: 'c1', title: 'A', role: 'all', content: 'a', app: 'centenarian', embedding: 'v' }];
  const { db, calls, rows } = fakeDb(snapshot(start));
  const result = await syncHelpArticlesWith({ db, embed, articles: [], options: fastOptions().options });
  assert.equal(result.removed, 0);
  assert.equal(calls.some((c) => c.op === 'delete'), false);
  assert.equal(rows.length, 1);
});

test('a stored row with no embedding is re-embedded, not skipped', async () => {
  const start: Row[] = [{ id: 'c1', title: 'A', role: 'all', content: 'a', app: 'centenarian', embedding: null }];
  const { db, rows } = fakeDb(snapshot(start));
  const result = await syncHelpArticlesWith({
    db, embed, articles: [{ title: 'A', content: 'a', role: 'all' }], options: fastOptions().options,
  });
  assert.equal(result.succeeded, 1);
  assert.equal(result.skipped, 0);
  assert.equal(rows[0].embedding, '[0.1,0.2,0.3]');
});

test('calls are paced: starts are at least minIntervalMs apart, even with concurrency 2', async () => {
  // Real timers with a short interval: a fake clock cannot model two sleepers at once.
  const { db } = fakeDb([]);
  const starts: number[] = [];
  const result = await syncHelpArticlesWith({
    db,
    embed: async () => { starts.push(performance.now()); return [1]; },
    articles: ['A', 'B', 'C', 'D'].map((title) => ({ title, content: title, role: 'all' })),
    options: { minIntervalMs: 40, concurrency: 2, now: () => performance.now() },
  });
  assert.equal(result.succeeded, 4);
  starts.sort((a, b) => a - b);
  // 2 ms of slack for timer rounding.
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i] - starts[i - 1] >= 38, `gap ${i}: ${starts[i] - starts[i - 1]}`);
});

test('every upsert sets app = centenarian and conflicts on (title, app); other apps and duplicates are skipped', async () => {
  const { db, calls } = fakeDb(contractorRows());
  const result = await syncHelpArticlesWith({
    db,
    embed,
    articles: [
      { title: 'Mine', content: 'x', role: 'all' },
      { title: 'Theirs', content: 'y', role: 'contractor', app: 'contractor' },
      { title: 'Mine', content: 'second copy', role: 'all' },
    ],
    options: fastOptions().options,
  });
  const upserts = calls.filter((c) => c.op === 'upsert');
  assert.deepEqual(upserts.map((c) => [c.row?.title, c.row?.app, c.onConflict, c.row?.content]), [
    ['Mine', 'centenarian', 'title,app', 'x'],
  ]);
  assert.equal(upserts[0].row?.embedding, '[0.1,0.2,0.3]');
  assert.deepEqual(result.duplicateTitles, ['Mine']);
  assert.equal(result.total, 1);
});

test('an empty embedding counts as failed and writes nothing', async () => {
  const { db, calls } = fakeDb([]);
  const result = await syncHelpArticlesWith({
    db,
    embed: async () => [],
    articles: [{ title: 'A', content: 'one', role: 'all' }],
    options: fastOptions().options,
  });
  assert.equal(result.failed, 1);
  assert.equal(calls.some((c) => c.op === 'upsert'), false);
});

test('the fake rejects the old unscoped delete', async () => {
  const { db } = fakeDb(contractorRows());
  const loose = db as unknown as {
    from(t: string): { delete(): { neq(c: string, v: string): PromiseLike<unknown> } };
  };
  await assert.rejects(
    (async () => {
      await loose.from('help_articles').delete().neq('id', '00000000-0000-0000-0000-000000000000');
    })(),
    /unscoped delete/,
  );
});

test('the shipped help articles have unique titles (UNIQUE (title, app) keeps one row per title)', () => {
  const titles = HELP_ARTICLES.map((a) => a.title);
  const dups = titles.filter((t, i) => titles.indexOf(t) !== i);
  assert.deepEqual(dups, []);
});
