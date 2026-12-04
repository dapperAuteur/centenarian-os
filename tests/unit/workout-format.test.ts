// tests/unit/workout-format.test.ts
// Run: npm run test:unit
//
// Wording on the set-by-set workout screen (lib/workouts/format.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  displayWeight,
  formatClock,
  formatRange,
  formatRest,
  formatSet,
  formatSetsLine,
  suggestionText,
  targetParts,
} from '../../lib/workouts/format.ts';

test('ranges', () => {
  assert.equal(formatRange(8, 10), '8–10');
  assert.equal(formatRange(5, 5), '5');
  assert.equal(formatRange(null, 12), '12');
  assert.equal(formatRange(6, undefined), '6');
  assert.equal(formatRange(null, null), '');
});

test('rest reads in minutes when it can, otherwise seconds or m:ss', () => {
  assert.equal(formatRest(120, 180), '2–3 min');
  assert.equal(formatRest(60, 60), '1 min');
  assert.equal(formatRest(90, 90), '90 sec');
  assert.equal(formatRest(30, 60), '30–60 sec');
  assert.equal(formatRest(90, 150), '1:30–2:30');
  assert.equal(formatRest(null, null), '');
  assert.equal(formatClock(125.9), '2:05');
  assert.equal(formatClock(-3), '0:00');
});

test('a set reads as weight by reps, in the unit shown', () => {
  assert.equal(formatSet({ weight: 185, reps: 10 }, 'lb'), '185 × 10');
  assert.equal(formatSet({ weight: null, reps: 12 }, 'lb'), 'BW × 12');
  assert.equal(formatSet({ weight: 0, reps: 12 }, 'lb'), 'BW × 12');
  // 60 lb is 27.2 kg, shown to the nearest half
  assert.equal(formatSet({ weight: 60, reps: 12, extra_reps: 4 }, 'kg'), '27 × 12 + 4');
  assert.equal(formatSet({ weight: 100, weight_unit: 'kg', reps: 5 }, 'lb'), '220.5 × 5');
  assert.equal(formatSet({ weight: null, reps: null, duration_sec: 45 }, 'lb'), '45 sec');
  assert.equal(formatSet({ weight: 25, reps: null, duration_sec: 30 }, 'lb'), '25 × 30 sec');
  // A bodyweight exercise reads a weight as load added to the body.
  assert.equal(formatSet({ weight: 20, reps: 10 }, 'lb', { bodyweight: true }), 'BW+20 × 10');
  assert.equal(formatSet({ weight: null, reps: 10 }, 'lb', { bodyweight: true }), 'BW × 10');
  assert.equal(formatSet({ weight: 10, reps: null, duration_sec: 60 }, 'kg', { bodyweight: true }), 'BW+4.5 × 60 sec');
});

test('a converted weight shows to the nearest half; an unconverted one is untouched', () => {
  assert.equal(displayWeight({ weight: 82.25, weight_unit: 'kg', reps: 1 }, 'kg'), 82.25);
  assert.equal(displayWeight({ weight: 225, weight_unit: 'lb', reps: 1 }, 'kg'), 102);
  assert.equal(displayWeight({ weight: null, reps: 1 }, 'kg'), null);
});

test('a line of sets leaves out warm-ups and sets with nothing entered', () => {
  const line = formatSetsLine([
    { kind: 'warmup', weight: 95, reps: 10 },
    { weight: 185, reps: 10 },
    { weight: 185, reps: 9 },
    { weight: 185, reps: null },
  ], 'lb');
  assert.equal(line, '185 × 10, 185 × 9');
});

test('the target lists what the plan asks for, and nothing it does not', () => {
  assert.deepEqual(targetParts({
    sets_planned: 3, reps_min: 8, reps_max: 10, rest_sec_min: 120, rest_sec_max: 180,
    warmup_sets_min: 1, warmup_sets_max: 2, rpe_early_min: 8, rpe_early_max: 9, rpe_last_min: 10, rpe_last_max: 10,
    last_set_technique: 'failure',
  }), [
    { label: 'Sets', value: '3' },
    { label: 'Reps', value: '8–10' },
    { label: 'Effort (RPE)', value: '8–9, last set 10' },
    { label: 'Rest', value: '2–3 min' },
    { label: 'Warm-up sets', value: '1–2' },
    { label: 'Last set', value: 'To failure' },
  ]);
  assert.deepEqual(targetParts({ sets_planned: 3, reps_min: 5, reps_max: 5, rest_sec: 90 }), [
    { label: 'Sets', value: '3' },
    { label: 'Reps', value: '5' },
    { label: 'Rest', value: '90 sec' },
  ]);
  assert.deepEqual(targetParts({ reps_min: 30, reps_max: 45, is_timed: true, per_side: true, warmup_sets_min: 0, warmup_sets_max: 0 }), [
    { label: 'Seconds', value: '30–45 each side' },
  ]);
  assert.deepEqual(targetParts({}), []);
});

test('the suggestion says what to aim for and why', () => {
  assert.equal(
    suggestionText({ weight: 205, reps: 8, basis: 'more_weight' }, 'lb', 10),
    'Aim for 205 lb × 8 reps. Every set reached 10 last time, so the weight goes up.',
  );
  assert.equal(
    suggestionText({ weight: 185, reps: 9, basis: 'more_reps' }, 'lb', 10),
    'Aim for 185 lb × 9 reps. Same weight, more reps, until every set reaches 10.',
  );
  assert.equal(
    suggestionText({ weight: null, reps: 14, basis: 'more_reps' }, 'lb', 12),
    'Aim for 14 reps. Same weight, more reps.',
  );
  assert.equal(
    suggestionText({ weight: null, reps: 8, basis: 'first_time' }, 'kg', 10),
    'First time logging this. Start with a weight you can do for 8 reps.',
  );
  assert.equal(suggestionText({ weight: null, reps: null, basis: 'first_time' }, 'kg', null), '');
});
