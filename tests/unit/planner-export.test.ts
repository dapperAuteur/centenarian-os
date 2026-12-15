// tests/unit/planner-export.test.ts
// The planner CSV export must not stop at Supabase's 1,000-row response cap.
// Run: npm run test:unit
//
// The fake server below caps every response at 1,000 rows, as hosted Supabase
// does, and holds 2,500 made-up tasks. Nothing touches a database.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXPORT_PAGE_SIZE, readAllExportRows } from '../../lib/planner/export.ts';

const SERVER_CAP = 1000;

function fakeServer(total: number, cap = SERVER_CAP) {
  const all = Array.from({ length: total }, (_, i) => ({ id: i }));
  const calls: Array<[number, number]> = [];
  const page = (from: number, to: number) => {
    calls.push([from, to]);
    const end = Math.min(to + 1, from + cap);
    return Promise.resolve({ data: all.slice(from, end), error: null });
  };
  return { page, calls };
}

test('reads every task past the 1,000-row cap', async () => {
  const { page } = fakeServer(2500);
  const { rows, error } = await readAllExportRows(page);
  assert.equal(error, null);
  assert.equal(rows.length, 2500);
  assert.deepEqual(rows.map((r) => r.id), Array.from({ length: 2500 }, (_, i) => i));
});

test('keeps going when the server caps pages below the page size', async () => {
  const { page } = fakeServer(1234, 300);
  const { rows } = await readAllExportRows(page);
  assert.equal(rows.length, 1234);
  assert.equal(new Set(rows.map((r) => r.id)).size, 1234);
});

test('asks for ranges no larger than the page size', async () => {
  const { page, calls } = fakeServer(10);
  await readAllExportRows(page);
  assert.deepEqual(calls[0], [0, EXPORT_PAGE_SIZE - 1]);
});

test('a failed read returns the error and no rows', async () => {
  let n = 0;
  const { rows, error } = await readAllExportRows<{ id: number }>(() => {
    n += 1;
    if (n === 1) return Promise.resolve({ data: Array.from({ length: 1000 }, (_, i) => ({ id: i })), error: null });
    return Promise.resolve({ data: null, error: { code: '08006', message: 'connection lost' } });
  });
  assert.equal(error, 'connection lost');
  assert.deepEqual(rows, []);
});

test('an offset past the last row ends the read cleanly', async () => {
  let n = 0;
  const { rows, error } = await readAllExportRows<{ id: number }>(() => {
    n += 1;
    if (n === 1) return Promise.resolve({ data: [{ id: 1 }], error: null });
    return Promise.resolve({ data: null, error: { code: 'PGRST103', message: 'Requested range not satisfiable' } });
  });
  assert.equal(error, null);
  assert.equal(rows.length, 1);
});

test('the export route reads in pages with a unique last sort column', () => {
  const route = readFileSync(new URL('../../app/api/planner/export/route.ts', import.meta.url), 'utf8');
  assert.match(route, /readAllExportRows\(/);
  assert.match(route, /\.range\(/);
  assert.match(route, /\.order\('id'/);
});
