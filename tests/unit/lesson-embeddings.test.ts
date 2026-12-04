// tests/unit/lesson-embeddings.test.ts
// Run: npm run test:unit
//
// Lesson embeddings (lib/academy/lesson-embeddings.ts) used to embed every lesson of every published
// CYOA course in the shared `courses` table, Work.WitUS's guides included, one unpaced Gemini call
// per lesson with no retry, every run, in parallel with the help sync. These tests cover the scope
// rule, skipping unchanged lessons, the shared pacer (retry and no overlap with the help sync), and
// how failures are reported.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncLessonEmbeddingsWith, isCentosCourse, type LessonEmbeddingsDb } from '../../lib/academy/lesson-embeddings.ts';
import { CENTOS_PLATFORM_GUIDE_TITLES, PLATFORM_GUIDE_CATEGORY } from '../../lib/academy/tutorial-series.ts';
import { createEmbedPacer, EmbedError, type EmbedPacer } from '../../lib/embeddings/paced-embed.ts';
import { syncHelpArticlesWith, type HelpArticlesDb } from '../../lib/help/sync-help-articles.ts';
import { knowledgeSyncMessage } from '../../lib/admin/knowledge-sync-message.ts';

type Row = Record<string, unknown>;
type Tables = Record<string, Row[]>;

/** In-memory tables. select().eq()/.in() are thenable; upsert on one conflict column. */
function fakeDb(tables: Tables, opts: { upsertError?: (row: Row) => string | null } = {}) {
  const writes: { table: string; row: Row }[] = [];
  const db = {
    from(table: string) {
      const rows = (tables[table] ??= []);
      return {
        select(columns: string) {
          const filters: ((r: Row) => boolean)[] = [];
          const b = {
            eq(c: string, v: unknown) { filters.push((r) => r[c] === v); return b; },
            in(c: string, v: unknown[]) { filters.push((r) => v.includes(r[c])); return b; },
            then<T>(resolve: (r: { data: Row[]; error: null }) => T) {
              const cols = columns.split(',').map((c) => c.trim());
              const data = rows.filter((r) => filters.every((f) => f(r))).map((r) => Object.fromEntries(cols.map((c) => [c, r[c]])));
              return Promise.resolve(resolve({ data, error: null }));
            },
          };
          return b;
        },
        upsert(row: Row, options: { onConflict: string }) {
          const message = opts.upsertError?.(row) ?? null;
          if (message) return Promise.resolve({ error: { message } });
          writes.push({ table, row: { ...row } });
          const key = options.onConflict;
          const existing = rows.find((r) => r[key] === row[key]);
          if (existing) Object.assign(existing, row);
          else rows.push({ ...row });
          return Promise.resolve({ error: null });
        },
      };
    },
  };
  return { db: db as unknown as LessonEmbeddingsDb, tables, writes };
}

const noWaitPacer = (extra = {}) => createEmbedPacer({ minIntervalMs: 0, sleep: async () => {}, random: () => 0.5, ...extra });
const embed = async () => [0.25, 0.75];
const at = (iso: string) => () => new Date(iso);

const WORK_GUIDE = 'Contractor Work.WitUS Guide';
const CENTOS_GUIDE = 'Mastering the Planner';

function catalog(): Tables {
  return {
    courses: [
      { id: 'c-own', title: 'Longevity basics', category: 'Health', is_published: true, navigation_mode: 'cyoa' },
      { id: 'c-guide', title: CENTOS_GUIDE, category: PLATFORM_GUIDE_CATEGORY, is_published: true, navigation_mode: 'cyoa' },
      { id: 'c-work', title: WORK_GUIDE, category: PLATFORM_GUIDE_CATEGORY, is_published: true, navigation_mode: 'cyoa' },
      { id: 'c-work2', title: 'Getting Started with Work.WitUS', category: PLATFORM_GUIDE_CATEGORY, is_published: true, navigation_mode: 'cyoa' },
      { id: 'c-linear', title: 'Linear course', category: 'Health', is_published: true, navigation_mode: 'linear' },
      { id: 'c-draft', title: 'Draft', category: 'Health', is_published: false, navigation_mode: 'cyoa' },
    ],
    lessons: [
      { id: 'l1', course_id: 'c-own', title: 'One', text_content: 'a', updated_at: '2026-11-01T00:00:00Z' },
      { id: 'l2', course_id: 'c-guide', title: 'Two', text_content: 'b', updated_at: '2026-11-01T00:00:00Z' },
      { id: 'l3', course_id: 'c-work', title: 'Work lesson', text_content: 'w', updated_at: '2026-11-01T00:00:00Z' },
      { id: 'l4', course_id: 'c-work2', title: 'Work lesson 2', text_content: 'w', updated_at: '2026-11-01T00:00:00Z' },
      { id: 'l5', course_id: 'c-linear', title: 'Linear', text_content: 'x', updated_at: '2026-11-01T00:00:00Z' },
      { id: 'l6', course_id: 'c-own', title: null, text_content: '  ', updated_at: '2026-11-01T00:00:00Z' },
    ],
    lesson_embeddings: [],
  };
}

test('scope: Work.WitUS Platform Guides are excluded; CentOS guides and other courses are kept', async () => {
  const { db, tables, writes } = fakeDb(catalog());
  const r = await syncLessonEmbeddingsWith({ db, embed, pacer: noWaitPacer(), centosGuideTitles: CENTOS_PLATFORM_GUIDE_TITLES, now: at('2026-12-04T12:00:00Z') });

  assert.deepEqual(r.excludedCourses.sort(), [WORK_GUIDE, 'Getting Started with Work.WitUS'].sort());
  assert.equal(r.courses, 2);
  assert.deepEqual(writes.map((w) => w.row.lesson_id).sort(), ['l1', 'l2'], 'only CentOS lessons; empty lesson l6 skipped; linear and draft not read');
  assert.equal(tables.lesson_embeddings.some((e) => e.lesson_id === 'l3' || e.lesson_id === 'l4'), false);
  assert.equal(r.total, 2);
});

test('scope rule: the guide title lists', () => {
  assert.equal(CENTOS_PLATFORM_GUIDE_TITLES.has(CENTOS_GUIDE), true);
  for (const t of [WORK_GUIDE, 'Getting Started with Work.WitUS', 'Lister & Crew Coordinator Guide', 'Navigating the Work.WitUS Academy']) {
    assert.equal(CENTOS_PLATFORM_GUIDE_TITLES.has(t), false, t);
    assert.equal(isCentosCourse({ title: t, category: PLATFORM_GUIDE_CATEGORY }, CENTOS_PLATFORM_GUIDE_TITLES), false, t);
  }
  assert.equal(isCentosCourse({ title: WORK_GUIDE, category: 'Health' }, CENTOS_PLATFORM_GUIDE_TITLES), true, 'only the Platform Guide category is checked');
  assert.equal(isCentosCourse({ title: 'Anything', category: null }, CENTOS_PLATFORM_GUIDE_TITLES), true);
});

test('one course (the per-course button): a Work.WitUS guide is refused by scope, a CentOS course is embedded', async () => {
  const { db, writes } = fakeDb(catalog());
  const work = await syncLessonEmbeddingsWith({ db, embed, pacer: noWaitPacer(), centosGuideTitles: CENTOS_PLATFORM_GUIDE_TITLES, courseId: 'c-work' });
  assert.equal(work.courses, 0);
  assert.deepEqual(work.excludedCourses, [WORK_GUIDE]);
  const draft = await syncLessonEmbeddingsWith({ db, embed, pacer: noWaitPacer(), centosGuideTitles: CENTOS_PLATFORM_GUIDE_TITLES, courseId: 'c-draft' });
  assert.equal(draft.courses, 1, 'a teacher can embed an unpublished course');
  assert.deepEqual(writes.map((w) => w.row.lesson_id), []);
});

test('unchanged lessons are skipped; edited, missing and unreadable-stamp lessons are embedded; the stamp is the run start', async () => {
  const tables: Tables = {
    courses: [{ id: 'c', title: 'Course', category: 'Health', is_published: true, navigation_mode: 'cyoa' }],
    lessons: [
      { id: 'same', course_id: 'c', title: 'Same', text_content: 't', updated_at: '2026-11-01T00:00:00Z' },
      { id: 'edited', course_id: 'c', title: 'Edited', text_content: 't', updated_at: '2026-12-01T00:00:00Z' },
      { id: 'new', course_id: 'c', title: 'New', text_content: 't', updated_at: '2026-11-01T00:00:00Z' },
      { id: 'nostamp', course_id: 'c', title: 'No stamp', text_content: 't', updated_at: '2026-11-01T00:00:00Z' },
    ],
    lesson_embeddings: [
      { lesson_id: 'same', embedding: 'old', created_at: '2026-11-15T00:00:00Z' },
      { lesson_id: 'edited', embedding: 'old', created_at: '2026-11-15T00:00:00Z' },
      { lesson_id: 'nostamp', embedding: 'old', created_at: null },
    ],
  };
  const { db, writes } = fakeDb(tables);
  const r = await syncLessonEmbeddingsWith({ db, embed, pacer: noWaitPacer(), centosGuideTitles: CENTOS_PLATFORM_GUIDE_TITLES, now: at('2026-12-04T12:00:00Z') });

  assert.deepEqual({ succeeded: r.succeeded, skipped: r.skipped, failed: r.failed, total: r.total }, { succeeded: 3, skipped: 1, failed: 0, total: 4 });
  assert.deepEqual(writes.map((w) => w.row.lesson_id).sort(), ['edited', 'new', 'nostamp']);
  for (const w of writes) {
    assert.equal(w.row.created_at, '2026-12-04T12:00:00.000Z');
    assert.equal(w.row.embedding, '[0.25,0.75]');
  }
  assert.equal(tables.lesson_embeddings.find((e) => e.lesson_id === 'same')?.embedding, 'old');

  // A second run right after has nothing to do.
  const again = await syncLessonEmbeddingsWith({ db, embed, pacer: noWaitPacer(), centosGuideTitles: CENTOS_PLATFORM_GUIDE_TITLES, now: at('2026-12-04T12:05:00Z') });
  assert.deepEqual({ succeeded: again.succeeded, skipped: again.skipped }, { succeeded: 0, skipped: 4 });

  // force re-embeds everything.
  const forced = await syncLessonEmbeddingsWith({ db, embed, pacer: noWaitPacer(), centosGuideTitles: CENTOS_PLATFORM_GUIDE_TITLES, force: true });
  assert.equal(forced.succeeded, 4);
});

test('failures are reported by course and lesson title and leave the old embedding', async () => {
  const tables: Tables = {
    courses: [{ id: 'c', title: 'Course', category: 'Health', is_published: true, navigation_mode: 'cyoa' }],
    lessons: [
      { id: 'a', course_id: 'c', title: 'Quota', text_content: 't', updated_at: '2026-12-01T00:00:00Z' },
      { id: 'b', course_id: 'c', title: 'Write fails', text_content: 't', updated_at: '2026-12-01T00:00:00Z' },
      { id: 'c1', course_id: 'c', title: 'Empty', text_content: 't', updated_at: '2026-12-01T00:00:00Z' },
      { id: 'd', course_id: 'c', title: 'Fine', text_content: 't', updated_at: '2026-12-01T00:00:00Z' },
    ],
    lesson_embeddings: [{ lesson_id: 'a', embedding: 'old', created_at: '2026-11-01T00:00:00Z' }],
  };
  const { db } = fakeDb(tables, { upsertError: (row) => (row.lesson_id === 'b' ? 'db down' : null) });
  let quotaCalls = 0;
  const flaky = async (text: string) => {
    if (text.startsWith('Quota')) { quotaCalls++; throw new EmbedError('daily quota', { status: 429, retryable: false }); }
    if (text.startsWith('Empty')) return [];
    return [1];
  };
  const r = await syncLessonEmbeddingsWith({ db, embed: flaky, pacer: noWaitPacer(), centosGuideTitles: CENTOS_PLATFORM_GUIDE_TITLES });

  assert.equal(quotaCalls, 1, 'a per-day quota is not retried');
  assert.equal(r.succeeded, 1);
  assert.equal(r.failed, 3);
  assert.deepEqual(r.failedTitles, [
    { title: 'Course: Quota', error: 'daily quota' },
    { title: 'Course: Write fails', error: 'db down' },
    { title: 'Course: Empty', error: 'Empty embedding' },
  ]);
  assert.equal(tables.lesson_embeddings.find((e) => e.lesson_id === 'a')?.embedding, 'old');
});

test('a 429 or 503 is retried with backoff through the pacer, honoring Retry-After', async () => {
  const tables = catalog();
  const { db } = fakeDb(tables);
  const sleeps: number[] = [];
  const pacer = createEmbedPacer({ minIntervalMs: 0, sleep: async (ms) => { sleeps.push(ms); }, random: () => 0.5 });
  let calls = 0;
  const flaky = async () => {
    calls++;
    if (calls === 1) throw new EmbedError('slow down', { status: 429, retryAfterMs: 9000 });
    if (calls === 2) throw new EmbedError('unavailable', { status: 503 });
    return [1, 2];
  };
  const r = await syncLessonEmbeddingsWith({ db, embed: flaky, pacer, centosGuideTitles: CENTOS_PLATFORM_GUIDE_TITLES });
  assert.equal(r.succeeded, 2);
  assert.equal(r.failed, 0);
  assert.equal(calls, 4, 'two lessons, two retries');
  assert.ok(sleeps.includes(9000), 'waited the Retry-After');
  // Second attempt's backoff: 2000 * 2 = 4000, jittered 4000/2 + (4000/2) * 0.5 = 3000.
  assert.ok(sleeps.includes(3000), 'jittered backoff for the 503');
});

test('help sync and lesson sync share one pacer: call starts stay minIntervalMs apart across both', async () => {
  const minIntervalMs = 30;
  const pacer: EmbedPacer = createEmbedPacer({ minIntervalMs, now: () => performance.now() });
  const starts: { what: string; t: number }[] = [];

  const helpRows: Row[] = [];
  const helpDb = {
    from() {
      return {
        select() {
          const b = { eq() { return b; }, is() { return b; }, then<T>(res: (r: { data: Row[]; error: null }) => T) { return Promise.resolve(res({ data: [], error: null })); } };
          return b;
        },
        upsert(row: Row) { helpRows.push(row); return Promise.resolve({ error: null }); },
        delete() { throw new Error('not expected'); },
      };
    },
  } as unknown as HelpArticlesDb;

  const help = await syncHelpArticlesWith({
    db: helpDb,
    embed: async () => { starts.push({ what: 'help', t: performance.now() }); return [1]; },
    articles: ['A', 'B'].map((title) => ({ title, content: title, role: 'all' })),
    pacer,
  });
  const { db } = fakeDb(catalog());
  const lessons = await syncLessonEmbeddingsWith({
    db,
    embed: async () => { starts.push({ what: 'lesson', t: performance.now() }); return [1]; },
    pacer,
    centosGuideTitles: CENTOS_PLATFORM_GUIDE_TITLES,
  });

  assert.equal(help.succeeded, 2);
  assert.equal(lessons.succeeded, 2);
  assert.deepEqual(starts.map((s) => s.what), ['help', 'help', 'lesson', 'lesson']);
  // 2 ms of slack for timer rounding, including the help-to-lesson boundary.
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i].t - starts[i - 1].t >= minIntervalMs - 2, `gap ${i}: ${starts[i].t - starts[i - 1].t}`);
});

test('the Refresh knowledge message reports help and lessons the same way', () => {
  assert.equal(
    knowledgeSyncMessage({ helpArticles: { succeeded: 2, skipped: 178, failed: 2 }, courses: { succeeded: 5, skipped: 40, failed: 0 } }),
    'Help: 2 updated, 178 unchanged, 2 failed (any old version kept) · Lessons: 5 updated, 40 unchanged',
  );
  assert.equal(
    knowledgeSyncMessage({ helpArticles: { succeeded: 0, failed: 182, error: 'Could not read' }, courses: { succeeded: 0, failed: 0, error: 'Could not read courses: x' } }),
    'Help: stopped (Could not read) · Lessons: stopped (Could not read courses: x)',
  );
});
