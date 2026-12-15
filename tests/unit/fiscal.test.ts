// tests/unit/fiscal.test.ts
// Fiscal period boundaries (lib/fiscal.ts) must not shift by a day in a time
// zone ahead of UTC. The module builds dates at local midnight; formatting
// them with toISOString() (UTC) made every boundary one day early east of UTC.
// Run: npm run test:unit
//
// Each test file runs in its own process under node --test, so setting TZ here
// does not leak into other files. Node applies a new process.env.TZ at once.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getFiscalPeriods, getFiscalQuarter, getFiscalYear } from '../../lib/fiscal.ts';

process.env.TZ = 'Europe/Berlin';

const calendar = { startMonth: 1, startDay: 1 };
const july = { startMonth: 7, startDay: 1 };

test('runs in a zone ahead of UTC', () => {
  // Local midnight on 2026-03-15 in Berlin is 23:00 UTC the day before.
  assert.equal(new Date('2026-03-15T00:00:00').toISOString(), '2026-03-14T23:00:00.000Z');
});

test('calendar fiscal year starts Jan 1 and ends Dec 31 east of UTC', () => {
  const fy = getFiscalYear('2026-03-15', calendar);
  assert.equal(fy.start, '2026-01-01');
  assert.equal(fy.end, '2026-12-31');
  assert.equal(fy.label, 'FY 2026');
});

test('July fiscal year keeps its boundaries east of UTC', () => {
  const fy = getFiscalYear('2026-03-15', july);
  assert.equal(fy.start, '2025-07-01');
  assert.equal(fy.end, '2026-06-30');
  assert.equal(fy.label, 'FY 2025-26');
});

test('fiscal quarter boundaries are the local calendar dates', () => {
  const q = getFiscalQuarter('2026-03-15', july);
  assert.equal(q.quarter, 3);
  assert.equal(q.start, '2026-01-01');
  assert.equal(q.end, '2026-03-31');
});

test('fiscal periods list four quarters that tile the year east of UTC', () => {
  const { fullYear, quarters, ytd } = getFiscalPeriods(calendar, '2026-05-10');
  assert.equal(fullYear.start, '2026-01-01');
  assert.equal(ytd.start, '2026-01-01');
  assert.deepEqual(
    quarters.map((q) => [q.start, q.end]),
    [
      ['2026-01-01', '2026-03-31'],
      ['2026-04-01', '2026-06-30'],
      ['2026-07-01', '2026-09-30'],
      ['2026-10-01', '2026-12-31'],
    ],
  );
});
