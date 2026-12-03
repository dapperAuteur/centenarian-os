// tests/unit/workout-session-shape.test.ts
// Run: npm run test:unit
//
// Per-set sessions without a database (lib/workouts/session-shape.ts):
// checking a set, starting from a template, "last time", and history.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  exerciseHistory,
  findLastSession,
  historyPoint,
  parseSetInput,
  setsFromSummary,
  templateRowToLogInput,
  weekStart,
  weeklyTotals,
  type LoggedSet,
  type PriorExercise,
} from '../../lib/workouts/session-shape.ts';

const ROW = '11111111-1111-4111-8111-111111111111';
const EX = '33333333-3333-4333-8333-333333333333';
const NOW = new Date('2026-12-02T15:00:00.000Z');

test('a complete set is accepted and stamped as done', () => {
  const parsed = parseSetInput({ log_exercise_id: ROW, set_number: 2, weight: '185', weight_unit: 'lb', reps: '8', rpe: 8.5 }, NOW);
  assert.deepEqual(parsed, { ok: true, value: {
    log_exercise_id: ROW, kind: 'working', set_number: 2, weight: 185, weight_unit: 'lb', reps: 8,
    duration_sec: null, rpe: 8.5, technique: null, extra_reps: null, notes: null, completed_at: '2026-12-02T15:00:00.000Z',
  } });
});

test('a set can be saved without being marked done', () => {
  const parsed = parseSetInput({ log_exercise_id: ROW, set_number: 1, reps: 10, completed: false }, NOW);
  assert.equal(parsed.ok && parsed.value.completed_at, null);
});

test('a bodyweight set needs no weight, and a timed set needs no reps', () => {
  assert.equal(parseSetInput({ log_exercise_id: ROW, set_number: 1, reps: 12 }, NOW).ok, true);
  assert.equal(parseSetInput({ log_exercise_id: ROW, set_number: 1, duration_sec: 45 }, NOW).ok, true);
});

test('bad sets are refused with a message a person can act on', () => {
  const bad = (body: object) => {
    const parsed = parseSetInput({ log_exercise_id: ROW, set_number: 1, reps: 5, ...body }, NOW);
    return parsed.ok ? 'accepted' : parsed.error;
  };
  assert.match(bad({ log_exercise_id: 'nope' }), /not attached to an exercise/);
  assert.match(bad({ kind: 'cooldown' }), /warm-up set or a working set/);
  assert.match(bad({ set_number: 0 }), /between 1 and 30/);
  assert.match(bad({ set_number: 2.5 }), /between 1 and 30/);
  assert.match(bad({ weight_unit: 'stone' }), /pounds \(lb\) or kilograms \(kg\)/);
  assert.match(bad({ weight: -5 }), /weight as a number/);
  assert.match(bad({ reps: 'ten' }), /reps as a whole number/);
  assert.match(bad({ rpe: 11 }), /from 1 to 10/);
  assert.match(bad({ reps: '', weight: '' }), /Enter the reps, the weight or the time/);
});

test('an unknown technique is dropped and notes are trimmed', () => {
  const parsed = parseSetInput({ log_exercise_id: ROW, set_number: 3, reps: 6, technique: 'magic', notes: '  felt heavy  ' }, NOW);
  assert.equal(parsed.ok && parsed.value.technique, null);
  assert.equal(parsed.ok && parsed.value.notes, 'felt heavy');
});

test('starting from a template copies the plan and marks nothing done', () => {
  const input = templateRowToLogInput({
    id: 'tmpl-row', name: 'Pec Deck', exercise_id: EX, sets: 3, reps: 12, weight_lbs: 90, rest_sec: 90,
    notes: 'plan note', reps_min: 10, reps_max: 12, rest_sec_min: 60, rest_sec_max: 120, warmup_sets_min: 1, warmup_sets_max: 2,
    rpe_early_min: 8, rpe_early_max: 9, rpe_last_min: 10, rpe_last_max: 10, last_set_technique: 'failure',
    substitutions: [{ name: 'Cable Fly', exercise_id: null }],
  });
  assert.equal(input.sets_planned, 3);
  assert.deepEqual([input.sets_completed, input.reps_completed, input.weight_lbs], [null, null, null]);
  assert.deepEqual([input.reps_min, input.reps_max], [10, 12]);
  assert.equal(input.last_set_technique, 'failure');
  assert.deepEqual(input.substitutions, [{ name: 'Cable Fly', exercise_id: null }]);
  assert.equal(input.notes, null);
});

test('a template with one rep target and no range gets that target as the range', () => {
  const input = templateRowToLogInput({ name: 'Squat', sets: 5, reps: 5, rest_sec: 180 });
  assert.deepEqual([input.reps_min, input.reps_max], [5, 5]);
  assert.deepEqual([input.rest_sec_min, input.rest_sec_max], [180, 180]);
  assert.deepEqual(input.substitutions, []);
});

const set = (n: number, weight: number | null, reps: number | null, kind: 'warmup' | 'working' = 'working'): LoggedSet =>
  ({ kind, set_number: n, weight, weight_unit: 'lb', reps });

const prior = (over: Partial<PriorExercise>): PriorExercise => ({
  log_exercise_id: 'le', log_id: 'log', log_name: 'Upper', date: '2026-11-20', name: 'Pec Deck', exercise_id: EX,
  sets_completed: null, reps_completed: null, weight_lbs: null, sets: [], ...over,
});

test('last time is the most recent earlier session with numbers in it', () => {
  const priors = [
    prior({ log_id: 'old', date: '2026-11-10', sets: [set(1, 80, 12)] }),
    prior({ log_id: 'newest-but-empty', date: '2026-11-28', sets: [] }),
    prior({ log_id: 'recent', date: '2026-11-24', sets: [set(2, 90, 10), set(1, 90, 12), set(1, 45, 10, 'warmup')] }),
  ];
  const last = findLastSession({ name: 'Pec Deck', exercise_id: EX }, priors);
  assert.equal(last?.log_id, 'recent');
  assert.equal(last?.from_summary, false);
  assert.deepEqual(last?.sets.map((s) => `${s.kind}${s.set_number}`), ['warmup1', 'working1', 'working2']);
});

test('last time matches by library exercise, or by name when either has no library link', () => {
  const priors = [
    prior({ log_id: 'other-exercise', date: '2026-11-30', exercise_id: 'different', sets: [set(1, 50, 5)] }),
    prior({ log_id: 'by-name', date: '2026-11-15', exercise_id: null, name: 'pec deck ', sets: [set(1, 70, 12)] }),
  ];
  assert.equal(findLastSession({ name: 'Pec Deck', exercise_id: EX }, priors)?.log_id, 'by-name');
  assert.equal(findLastSession({ name: 'Something Else', exercise_id: null }, priors), null);
});

test('a workout logged as one line counts as last time, as equal sets', () => {
  const priors = [prior({ log_id: 'one-line', sets_completed: 3, reps_completed: 10, weight_lbs: 135 })];
  const last = findLastSession({ name: 'Pec Deck', exercise_id: EX }, priors);
  assert.equal(last?.from_summary, true);
  assert.deepEqual(last?.sets.map((s) => [s.set_number, s.weight, s.reps]), [[1, 135, 10], [2, 135, 10], [3, 135, 10]]);
  assert.deepEqual(setsFromSummary({ sets_completed: null, reps_completed: null, weight_lbs: 50 }), []);
  assert.equal(setsFromSummary({ sets_completed: null, reps_completed: 8, weight_lbs: 50 }).length, 1);
});

test('a timed set counts as last time', () => {
  const priors = [prior({ log_id: 'hold', name: 'Plank', exercise_id: null, sets: [{ kind: 'working', set_number: 1, weight: null, weight_unit: 'lb', reps: null, duration_sec: 45 }] })];
  assert.equal(findLastSession({ name: 'Plank', exercise_id: null }, priors)?.log_id, 'hold');
});

test('two workouts on one date: the later start wins', () => {
  const priors = [
    prior({ log_id: 'am', started_at: '2026-11-20T08:00:00Z', sets: [set(1, 80, 10)] }),
    prior({ log_id: 'pm', started_at: '2026-11-20T18:00:00Z', sets: [set(1, 85, 10)] }),
  ];
  assert.equal(findLastSession({ name: 'Pec Deck', exercise_id: EX }, priors)?.log_id, 'pm');
});

test('a history point reports the top set and volume in the unit asked for', () => {
  const p = prior({ sets: [set(1, 45, 10, 'warmup'), set(1, 100, 10), set(2, 110, 8), set(3, 110, 6)] });
  assert.deepEqual(historyPoint(p, 'lb'), {
    date: '2026-11-20', log_id: 'log', log_name: 'Upper', top_weight: 110, top_reps: 8, volume: 2540,
    working_sets: 3, total_reps: 24, from_summary: false,
  });
  const kg = historyPoint(p, 'kg');
  assert.equal(kg?.top_weight, 49.9);
  assert.equal(kg?.volume, 1152);
  assert.equal(historyPoint(prior({}), 'lb'), null);
});

test('history is oldest first and includes one-line workouts', () => {
  const points = exerciseHistory([
    prior({ log_id: 'b', date: '2026-11-20', sets: [set(1, 100, 10)] }),
    prior({ log_id: 'a', date: '2026-10-01', sets_completed: 2, reps_completed: 10, weight_lbs: 90 }),
    prior({ log_id: 'none', date: '2026-11-25' }),
  ], 'lb');
  assert.deepEqual(points.map((p) => [p.log_id, p.top_weight, p.from_summary]), [['a', 90, true], ['b', 100, false]]);
});

test('weeks start on Monday', () => {
  assert.equal(weekStart('2026-12-02'), '2026-11-30');
  assert.equal(weekStart('2026-11-30'), '2026-11-30');
  assert.equal(weekStart('2026-12-06'), '2026-11-30');
  assert.equal(weekStart('2027-01-01'), '2026-12-28');
});

test('weekly totals cover every week, with zeros where nothing was done', () => {
  const totals = weeklyTotals([
    { date: '2026-12-01', log_id: 'x', working_sets: 3, volume: 1000 },
    { date: '2026-12-01', log_id: 'x', working_sets: 2, volume: 500 },
    { date: '2026-12-02', log_id: 'y', working_sets: 4, volume: 700.4 },
    { date: '2026-11-17', log_id: 'z', working_sets: 1, volume: 100 },
    { date: '2026-10-01', log_id: 'too-old', working_sets: 9, volume: 9999 },
  ], 3, '2026-12-02');
  assert.deepEqual(totals, [
    { week_start: '2026-11-16', workouts: 1, working_sets: 1, volume: 100 },
    { week_start: '2026-11-23', workouts: 0, working_sets: 0, volume: 0 },
    { week_start: '2026-11-30', workouts: 2, working_sets: 9, volume: 2200 },
  ]);
});

// ── Any date range ──────────────────────────────────────────────────────────────

import { bucketFor, bucketStarts, monthStart, periodTotals, sessionTotals, MAX_WEEKLY_SPAN } from '../../lib/workouts/session-shape.ts';

test('a range up to 26 weeks goes week by week, a longer one month by month', () => {
  assert.equal(MAX_WEEKLY_SPAN, 26);
  assert.equal(bucketFor('2026-06-08', '2026-12-02'), 'week'); // 26 weeks
  assert.equal(bucketFor('2026-06-01', '2026-12-02'), 'month'); // 27 weeks
  assert.equal(bucketFor('2026-12-02', '2026-12-02'), 'week');
});

test('month starts cross the year, and a week list runs Monday to Monday', () => {
  assert.equal(monthStart('2026-12-31'), '2026-12-01');
  assert.deepEqual(bucketStarts('2025-11-15', '2026-02-03', 'month'), ['2025-11-01', '2025-12-01', '2026-01-01', '2026-02-01']);
  assert.deepEqual(bucketStarts('2026-11-18', '2026-12-02', 'week'), ['2026-11-16', '2026-11-23', '2026-11-30']);
});

test('period totals keep empty periods and leave out points outside the range', () => {
  const { bucket, periods } = periodTotals([
    { date: '2026-01-05', log_id: 'a', working_sets: 3, volume: 100 },
    { date: '2026-01-20', log_id: 'b', working_sets: 2, volume: 50.6 },
    { date: '2026-03-02', log_id: 'c', working_sets: 4, volume: 10 },
    { date: '2026-03-02', log_id: 'c', working_sets: 1, volume: 0 },
    { date: '2025-12-31', log_id: 'too-early', working_sets: 9, volume: 999 },
    { date: '2026-08-01', log_id: 'too-late', working_sets: 9, volume: 999 },
  ], '2026-01-01', '2026-07-31');
  assert.equal(bucket, 'month');
  assert.equal(periods.length, 7);
  assert.deepEqual(periods.slice(0, 3), [
    { start: '2026-01-01', workouts: 2, working_sets: 5, volume: 151 },
    { start: '2026-02-01', workouts: 0, working_sets: 0, volume: 0 },
    { start: '2026-03-01', workouts: 1, working_sets: 5, volume: 10 },
  ]);
});

test('session totals sum each workout and keep a workout with no numbers', () => {
  const totals = sessionTotals(
    [
      { id: 'late', date: '2026-11-20', name: 'Upper', started_at: '2026-11-20T18:00:00Z', duration_min: 55, overall_feeling: 4 },
      { id: 'early', date: '2026-11-20', name: 'Upper', started_at: '2026-11-20T08:00:00Z' },
      { id: 'first', date: '2026-11-13', name: 'Upper' },
    ],
    [
      { log_id: 'late', working_sets: 3, total_reps: 30, volume: 1000.4 },
      { log_id: 'late', working_sets: 2, total_reps: 20, volume: 500 },
      { log_id: 'first', working_sets: 1, total_reps: 8, volume: 80 },
    ],
  );
  assert.deepEqual(totals.map((t) => t.log_id), ['first', 'early', 'late']);
  assert.deepEqual(totals[2], { log_id: 'late', date: '2026-11-20', name: 'Upper', duration_min: 55, overall_feeling: 4, working_sets: 5, total_reps: 50, volume: 1500, exercises: 2 });
  assert.equal(totals[1].working_sets, 0);
});
