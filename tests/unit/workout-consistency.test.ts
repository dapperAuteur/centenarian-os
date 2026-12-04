// tests/unit/workout-consistency.test.ts
// Run: npm run test:unit
//
// Days trained against your past and your goal, and a program against its
// calendar (lib/workouts/consistency.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consistency, consistencySince, programSchedule, scheduleText } from '../../lib/workouts/consistency.ts';

// 2026-12-04 is a Friday; its week starts Monday 2026-11-30.
const today = '2026-12-04';

test('this week, this month, your usual, the strip and the streak', () => {
  const dates = [
    '2026-12-01', '2026-12-01', '2026-12-03', // this week: 2 days (a repeat counts once)
    '2026-11-24', '2026-11-25', '2026-11-27', // last week: 3
    '2026-11-17', '2026-11-18', '2026-11-19', // the week before: 3
    '2026-11-10', // 1
    '2026-12-05', // tomorrow: not counted
  ];
  const c = consistency(dates, today, 3);
  assert.equal(c.this_week, 2);
  assert.equal(c.this_month, 2);
  assert.equal(c.weeks.length, 12);
  assert.equal(c.weeks.at(-1)?.week_start, '2026-11-30');
  assert.deepEqual(c.weeks.slice(-4).map((w) => w.days), [1, 3, 3, 2]);
  assert.equal(c.streak_weeks, 2, 'the two full weeks before this one met 3');
  assert.equal(c.usual_week, 0.5); // 7 days over 13 weeks
  assert.equal(c.usual_month, round(7 / 3)); // 7 days in Sep to Nov
  assert.equal(c.compared, 'more');
  assert.equal(consistency([...dates, '2026-12-04'], today, 3).streak_weeks, 3, 'this week counts once it meets the goal');
});

const round = (n: number) => Math.round(n * 10) / 10;

test('consistencySince reaches back far enough for weeks and months', () => {
  assert.equal(consistencySince(today), '2026-08-31');
});

test('a program against its calendar', () => {
  const base = { paused_at: null, paused_days: 0, days_per_week: 3, weeks: 4, total_days: 12, today };
  assert.equal(programSchedule({ ...base, started_on: null, done: 0 }).state, 'not_started');
  // Started Monday 2026-11-16: today is in week 3.
  const behind = programSchedule({ ...base, started_on: '2026-11-16', done: 4 });
  assert.deepEqual([behind.state, behind.week_now, behind.by], ['behind', 3, 2]);
  assert.equal(scheduleText(behind), 'Week 3 of 4. 2 days behind.');
  assert.equal(programSchedule({ ...base, started_on: '2026-11-16', done: 7 }).state, 'on_schedule');
  const ahead = programSchedule({ ...base, started_on: '2026-11-16', done: 10 });
  assert.deepEqual([ahead.state, ahead.by], ['ahead', 1]);
  // Seven paused days push the calendar back a week.
  assert.equal(programSchedule({ ...base, started_on: '2026-11-16', paused_days: 7, done: 4 }).state, 'on_schedule');
  const paused = programSchedule({ ...base, started_on: '2026-11-16', paused_at: '2026-12-01T10:00:00Z', done: 4 });
  assert.deepEqual([paused.state, paused.week_now, paused.paused_for], ['paused', 3, 3]);
  assert.match(scheduleText(paused), /Paused for 3 days/);
  assert.equal(programSchedule({ ...base, started_on: '2026-11-16', done: 12 }).state, 'complete');
});
