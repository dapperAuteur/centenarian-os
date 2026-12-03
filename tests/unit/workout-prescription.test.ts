// tests/unit/workout-prescription.test.ts
// Run: npm run test:unit
//
// Per-set logging rules (lib/workouts/prescription.ts): units, the one-line
// summary for older readers, and the 10% suggestion for next time.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  convertWeight,
  isLastSetTechnique,
  rollupSets,
  roundToStep,
  suggestNext,
  topSet,
  volumeLb,
} from '../../lib/workouts/prescription.ts';

const set = (weight: number | null, reps: number | null, extra: object = {}) => ({ weight, reps, ...extra });

test('pounds and kilograms convert both ways', () => {
  assert.equal(Math.round(convertWeight(100, 'kg', 'lb') * 10) / 10, 220.5);
  assert.equal(Math.round(convertWeight(225, 'lb', 'kg') * 10) / 10, 102.1);
  assert.equal(convertWeight(50, 'lb', 'lb'), 50);
});

test('weights round to the nearest step', () => {
  assert.equal(roundToStep(203.5, 5), 205);
  assert.equal(roundToStep(66, 2.5), 65);
  assert.equal(roundToStep(67, 2.5), 67.5);
  assert.equal(roundToStep(12.3, 0), 12.3);
});

test('technique values are checked', () => {
  assert.equal(isLastSetTechnique('myo_reps'), true);
  assert.equal(isLastSetTechnique('superset'), false);
  assert.equal(isLastSetTechnique(null), false);
});

test('the top set is the heaviest, then the most reps; warm-ups and empty sets never count', () => {
  const sets = [set(225, 3, { kind: 'warmup' }), set(185, 8), set(185, 10), set(200, null)];
  assert.deepEqual(topSet(sets), set(185, 10));
  assert.equal(topSet([set(100, 5, { kind: 'warmup' })]), null);
});

test('the one-line summary uses the top set and reports pounds', () => {
  assert.deepEqual(rollupSets([set(135, 5, { kind: 'warmup' }), set(185, 8), set(185, 7), set(185, 6)]), {
    sets_completed: 3, reps_completed: 8, weight_lbs: 185,
  });
  assert.deepEqual(rollupSets([set(80, 10, { weight_unit: 'kg' })]), {
    sets_completed: 1, reps_completed: 10, weight_lbs: 176.4,
  });
  assert.deepEqual(rollupSets([set(null, 12), set(null, 10)]), {
    sets_completed: 2, reps_completed: 12, weight_lbs: null,
  });
  assert.deepEqual(rollupSets([]), { sets_completed: null, reps_completed: null, weight_lbs: null });
});

test('volume adds weight times reps over working sets, in pounds', () => {
  assert.equal(volumeLb([set(45, 10, { kind: 'warmup' }), set(100, 10), set(100, 8)]), 1800);
  assert.equal(volumeLb([set(100, 10, { weight_unit: 'kg' })]), 2204.6);
});

test('no history: start at the bottom of the range with no weight', () => {
  assert.deepEqual(suggestNext({ lastSets: [], repsMin: 8, repsMax: 10, unit: 'lb' }), {
    weight: null, reps: 8, basis: 'first_time',
  });
});

test('every set at the top of the range: 10% more weight, back to the bottom of the range', () => {
  const next = suggestNext({ lastSets: [set(185, 10), set(185, 10)], repsMin: 8, repsMax: 10, unit: 'lb' });
  assert.deepEqual(next, { weight: 205, reps: 8, basis: 'more_weight' });
});

test('a 10% raise smaller than one step still goes up one step', () => {
  const next = suggestNext({ lastSets: [set(20, 12)], repsMin: 10, repsMax: 12, unit: 'lb' });
  assert.deepEqual(next, { weight: 25, reps: 10, basis: 'more_weight' });
});

test('the same weight, logged in the other unit, is suggested to the nearest half', () => {
  const lastSets = [
    { kind: 'working' as const, weight: 120, weight_unit: 'lb' as const, reps: 10 },
    { kind: 'working' as const, weight: 120, weight_unit: 'lb' as const, reps: 8 },
  ];
  assert.deepEqual(suggestNext({ lastSets, repsMin: 8, repsMax: 10, unit: 'kg' }), { weight: 54.5, reps: 9, basis: 'more_reps' });
  // In the unit it was logged in, the number is left exactly as logged.
  assert.deepEqual(suggestNext({ lastSets, repsMin: 8, repsMax: 10, unit: 'lb' }), { weight: 120, reps: 9, basis: 'more_reps' });
});

test('one set short of the top: same weight, more reps, never past the top', () => {
  const next = suggestNext({ lastSets: [set(185, 10), set(185, 8)], repsMin: 8, repsMax: 10, unit: 'lb' });
  assert.deepEqual(next, { weight: 185, reps: 9, basis: 'more_reps' });
  const high = suggestNext({ lastSets: [set(50, 19)], repsMin: 15, repsMax: 20, unit: 'lb' });
  assert.deepEqual(high, { weight: 50, reps: 20, basis: 'more_reps' });
});

test('10% more reps rounds up, so high-rep sets gain more than one', () => {
  const next = suggestNext({ lastSets: [set(null, 25)], unit: 'lb' });
  assert.deepEqual(next, { weight: null, reps: 28, basis: 'more_reps' });
});

test('bodyweight at the top of the range keeps adding reps', () => {
  const next = suggestNext({ lastSets: [set(null, 12), set(null, 12)], repsMin: 8, repsMax: 12, unit: 'lb' });
  assert.deepEqual(next, { weight: null, reps: 14, basis: 'more_reps' });
});

test('a kilogram user gets kilograms, from sets logged in pounds', () => {
  const next = suggestNext({ lastSets: [set(220, 5, { weight_unit: 'lb' })], repsMin: 3, repsMax: 5, unit: 'kg' });
  // 220 lb is 99.79 kg; 10% more is 109.77, rounded to 2.5 is 110
  assert.deepEqual(next, { weight: 110, reps: 3, basis: 'more_weight' });
});

test('the percent and the step can be set per program', () => {
  const next = suggestNext({ lastSets: [set(200, 6)], repsMin: 4, repsMax: 6, unit: 'lb', percent: 5, step: 2.5 });
  assert.deepEqual(next, { weight: 210, reps: 4, basis: 'more_weight' });
});
