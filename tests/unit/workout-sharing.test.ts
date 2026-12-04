// tests/unit/workout-sharing.test.ts
// Run: npm run test:unit
//
// The pure rules of workout sharing (lib/workouts/sharing-rules.ts, plan 77).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeProgramChange, isRole, lastWeekStart, maskDays, weekCounts } from '../../lib/workouts/sharing-rules.ts';

test('only viewer and trainer are roles', () => {
  assert.equal(isRole('viewer'), true);
  assert.equal(isRole('trainer'), true);
  assert.equal(isRole('admin'), false);
  assert.equal(isRole(undefined), false);
});

test('"from today only" hides the link and date of days logged before it, and keeps the status', () => {
  const days = [
    { id: 'a', status: 'done', log_id: 'l1', log_date: '2026-11-30' },
    { id: 'b', status: 'done', log_id: 'l2', log_date: '2026-12-04' },
    { id: 'c', status: 'not_started', log_id: null, log_date: null },
  ];
  const masked = maskDays(days, '2026-12-01');
  assert.deepEqual(masked[0], { id: 'a', status: 'done', log_id: null, log_date: null });
  assert.deepEqual(masked[1], days[1]);
  assert.deepEqual(masked[2], days[2]);
  // All history: nothing changes.
  assert.deepEqual(maskDays(days, null), days);
});

const day = (week_number: number, day_number: number, template_name: string, label: string | null = null) => ({
  week_number, day_number, template_name, label,
});

test('a trainer edit is described in one line for the client', () => {
  const before = { name: 'Strength', progression_percent: 10, days: [day(1, 1, 'Upper'), day(1, 2, 'Lower'), day(1, 3, 'Full')] };
  const after = { name: 'Strength block', progression_percent: 5, days: [day(1, 1, 'Upper'), day(1, 2, 'Legs'), day(2, 1, 'Upper')] };
  assert.equal(
    describeProgramChange(before, after),
    'Edited "Strength block": renamed it from "Strength", changed the suggested increase from 10% to 5%, changed 1 day, added 1 day, removed 1 day.',
  );
});

test('a label change counts as a changed day; an empty label equals no label', () => {
  const before = { name: 'P', progression_percent: 10, days: [day(1, 1, 'Upper', null), day(1, 2, 'Lower', 'Legs')] };
  const after = { name: 'P', progression_percent: 10, days: [day(1, 1, 'Upper', ''), day(1, 2, 'Lower', 'Heavy legs')] };
  assert.equal(describeProgramChange(before, after), 'Edited "P": changed 1 day.');
  assert.equal(describeProgramChange(before, before), 'Saved "P" without changes.');
});

test('week counts: days with a workout this week and last week, not workouts, not the future', () => {
  // 2026-12-04 is a Friday; the week starts Monday 2026-11-30.
  assert.equal(lastWeekStart('2026-12-04'), '2026-11-23');
  const dates = ['2026-12-01', '2026-12-01', '2026-12-03', '2026-11-29', '2026-11-23', '2026-11-22', '2026-12-05'];
  assert.deepEqual(weekCounts(dates, '2026-12-04'), { this_week: 2, last_week: 2 });
  assert.deepEqual(weekCounts([], '2026-12-04'), { this_week: 0, last_week: 0 });
});
