// tests/unit/help-sync-scoped.test.ts
// Run: npm run test:unit
//
// The knowledge sync (lib/help/sync-help-articles.ts) shares help_articles with Work.WitUS
// (app = 'contractor'). It must delete and insert only CentenarianOS's rows (app = 'centenarian').
// Witus task 166: the old sync deleted every row in the table.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CENTOS_HELP_APP,
  syncHelpArticlesWith,
  type HelpArticleRow,
  type HelpArticlesDb,
} from '../../lib/help/sync-help-articles.ts';

type Row = Record<string, unknown>;
type Call = { op: 'delete' | 'insert'; filters: [string, unknown][]; row?: Row };

/**
 * In-memory help_articles. A delete only runs once a filter is applied; awaiting an unfiltered
 * delete (the old `.neq('id', '0000...')` pattern counts as unscoped too) fails the test.
 */
function fakeDb(rows: Row[], opts: { deleteError?: string } = {}) {
  const calls: Call[] = [];
  const db = {
    from(table: string) {
      assert.equal(table, 'help_articles');
      return {
        delete() {
          const filters: [string, unknown][] = [];
          const builder = {
            eq(column: string, value: unknown) {
              filters.push([column, value]);
              return builder;
            },
            neq(column: string, value: unknown) {
              filters.push([`neq:${column}`, value]);
              return builder;
            },
            then<T>(resolve: (r: { error: { message: string } | null }) => T) {
              calls.push({ op: 'delete', filters: [...filters] });
              const scoped = filters.some(([c]) => c === 'app');
              if (!scoped) throw new Error('unscoped delete on help_articles');
              if (opts.deleteError) return Promise.resolve(resolve({ error: { message: opts.deleteError } }));
              for (let i = rows.length - 1; i >= 0; i--) {
                if (filters.every(([c, v]) => rows[i][c] === v)) rows.splice(i, 1);
              }
              return Promise.resolve(resolve({ error: null }));
            },
          };
          return builder;
        },
        insert(row: HelpArticleRow) {
          calls.push({ op: 'insert', filters: [], row: { ...row } });
          rows.push({ id: `new-${rows.length}`, ...row });
          return Promise.resolve({ error: null });
        },
      };
    },
  };
  return { db: db as unknown as HelpArticlesDb, calls, rows };
}

const embed = async () => [0.1, 0.2, 0.3];

const existing = (): Row[] => [
  { id: 'c1', title: 'Old CentOS article', role: 'all', app: 'centenarian' },
  { id: 'w1', title: 'How to log a job', role: 'contractor', app: 'contractor' },
  { id: 'w2', title: 'Union dues', role: 'all', app: 'contractor' },
];

test('the delete is scoped to app = centenarian and Work.WitUS rows survive', async () => {
  const { db, calls, rows } = fakeDb(existing());
  const result = await syncHelpArticlesWith({
    db,
    embed,
    articles: [{ title: 'New CentOS article', content: 'text', role: 'student' }],
  });

  assert.equal(CENTOS_HELP_APP, 'centenarian');
  const deletes = calls.filter((c) => c.op === 'delete');
  assert.equal(deletes.length, 1);
  assert.deepEqual(deletes[0].filters, [['app', 'centenarian']]);

  assert.deepEqual(result, { succeeded: 1, failed: 0 });
  assert.deepEqual(
    rows.filter((r) => r.app === 'contractor').map((r) => r.id),
    ['w1', 'w2'],
  );
  assert.equal(rows.some((r) => r.id === 'c1'), false, 'the old CentOS row is replaced');
});

test('every insert sets app = centenarian explicitly', async () => {
  const { db, calls } = fakeDb(existing());
  await syncHelpArticlesWith({
    db,
    embed,
    articles: [
      { title: 'A', content: 'one', role: 'student' },
      { title: 'B', content: 'two', role: 'all', app: 'centenarian' },
    ],
  });
  const inserts = calls.filter((c) => c.op === 'insert');
  assert.equal(inserts.length, 2);
  for (const c of inserts) assert.equal(c.row?.app, 'centenarian');
  assert.equal(inserts[0].row?.embedding, '[0.1,0.2,0.3]');
});

test('an article that names another app is not written', async () => {
  const { db, calls } = fakeDb(existing());
  const result = await syncHelpArticlesWith({
    db,
    embed,
    articles: [
      { title: 'Mine', content: 'x', role: 'all' },
      { title: 'Theirs', content: 'y', role: 'contractor', app: 'contractor' },
    ],
  });
  const inserts = calls.filter((c) => c.op === 'insert');
  assert.deepEqual(inserts.map((c) => c.row?.title), ['Mine']);
  assert.deepEqual(result, { succeeded: 1, failed: 0 });
});

test('a failed delete stops the sync before any insert', async () => {
  const { db, calls, rows } = fakeDb(existing(), { deleteError: 'boom' });
  await assert.rejects(
    syncHelpArticlesWith({ db, embed, articles: [{ title: 'A', content: 'one', role: 'all' }] }),
    /boom/,
  );
  assert.equal(calls.some((c) => c.op === 'insert'), false);
  assert.equal(rows.length, 3);
});

test('an empty embedding counts as failed and inserts nothing', async () => {
  const { db, calls } = fakeDb(existing());
  const result = await syncHelpArticlesWith({
    db,
    embed: async () => [],
    articles: [{ title: 'A', content: 'one', role: 'all' }],
  });
  assert.deepEqual(result, { succeeded: 0, failed: 1 });
  assert.equal(calls.some((c) => c.op === 'insert'), false);
});

test('the fake rejects the old unscoped delete', async () => {
  const { db } = fakeDb(existing());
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
