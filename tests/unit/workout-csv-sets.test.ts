// tests/unit/workout-csv-sets.test.ts
// Run: npm run test:unit
//
// Per-set rows in the workout CSV (lib/workouts/csv-sets.ts): one cell per
// exercise out, the same sets back in, and export headers the import can read.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeSetDetail, encodeSetDetail, normalizeWorkoutCsvRow, type CsvSet } from '../../lib/workouts/csv-sets.ts';
import { normalizeHeader } from '../../lib/csv/normalize-header.ts';

const set = (over: Partial<CsvSet>): CsvSet => ({
  kind: 'working', set_number: 1, weight: 100, weight_unit: 'lb', reps: 12, duration_sec: null, extra_reps: null, rpe: null, ...over,
});

test('sets are written warm-ups first, each kind in order', () => {
  const cell = encodeSetDetail([
    set({ set_number: 3, reps: 9, extra_reps: 4 }),
    set({ set_number: 1 }),
    set({ kind: 'warmup', set_number: 1, weight: 45, reps: 10 }),
    set({ set_number: 2, reps: 11, rpe: 8.5 }),
  ]);
  assert.equal(cell, 'W1: 45 lb x 10; 1: 100 lb x 12; 2: 100 lb x 11 @8.5; 3: 100 lb x 9 +4');
});

test('bodyweight, kilograms and timed sets each have a form', () => {
  assert.equal(encodeSetDetail([set({ weight: null, reps: 15 })]), '1: BW x 15');
  assert.equal(encodeSetDetail([set({ weight: 0, reps: 15 })]), '1: BW x 15');
  assert.equal(encodeSetDetail([set({ weight: 42.5, weight_unit: 'kg', reps: 8 })]), '1: 42.5 kg x 8');
  assert.equal(encodeSetDetail([set({ weight: null, reps: null, duration_sec: 45 })]), '1: BW x 45s');
  assert.equal(encodeSetDetail([set({ weight: 25, reps: null, duration_sec: 60 })]), '1: 25 lb x 60s');
});

test('a set with nothing done is left out, and no sets is an empty cell', () => {
  assert.equal(encodeSetDetail([set({ reps: null, duration_sec: null })]), '');
  assert.equal(encodeSetDetail([]), '');
});

test('what is written reads back as the same sets', () => {
  const sets = [
    set({ kind: 'warmup', set_number: 1, weight: 45, reps: 10 }),
    set({ set_number: 1 }),
    set({ set_number: 2, weight: 102.5, reps: 11, rpe: 8.5 }),
    set({ set_number: 3, reps: 9, extra_reps: 4, rpe: 10 }),
    set({ set_number: 4, weight: null, reps: null, duration_sec: 45 }),
    set({ set_number: 5, weight: 40, weight_unit: 'kg', reps: 6 }),
  ];
  assert.deepEqual(decodeSetDetail(encodeSetDetail(sets)), { sets, error: null });
});

test('reading is forgiving about spacing, case and the multiplication sign', () => {
  const { sets, error } = decodeSetDetail(' w1:45lbs×10 ;1 : 100 X 12@9; 2:bw*8 +2 ;');
  assert.equal(error, null);
  assert.deepEqual(sets.map((s) => [s.kind, s.set_number, s.weight, s.weight_unit, s.reps, s.extra_reps, s.rpe]), [
    ['warmup', 1, 45, 'lb', 10, null, null],
    ['working', 1, 100, 'lb', 12, null, 9],
    ['working', 2, null, 'lb', 8, 2, null],
  ]);
});

test('an empty cell is no sets and no error', () => {
  assert.deepEqual(decodeSetDetail(''), { sets: [], error: null });
  assert.deepEqual(decodeSetDetail(undefined), { sets: [], error: null });
  assert.deepEqual(decodeSetDetail('   '), { sets: [], error: null });
});

test('a cell that cannot be read in full gives no sets and says why', () => {
  const bad = (cell: string) => {
    const result = decodeSetDetail(cell);
    assert.deepEqual(result.sets, []);
    return result.error ?? '';
  };
  assert.match(bad('1: 100 lb x 12; three sets of ten'), /"three sets of ten" is not a set/);
  assert.match(bad('0: 100 lb x 12'), /between 1 and 30/);
  assert.match(bad('31: 100 lb x 12'), /between 1 and 30/);
  assert.match(bad('1: 100 lb x 12; 1: 100 lb x 10'), /listed twice/);
  assert.match(bad('1: 100 lb x 12 @11'), /from 1 to 10/);
  assert.match(bad('1: -5 lb x 12'), /is not a set/);
});

test('a warm-up and a working set may share a number', () => {
  assert.equal(decodeSetDetail('W1: 45 lb x 10; 1: 100 lb x 12').sets.length, 2);
});

test('every header the export writes becomes a key the import reads', () => {
  const exportHeaders = [
    'Date', 'Workout Name', 'Duration Min', 'Purpose', 'Overall Feeling',
    'Exercise', 'Sets', 'Reps', 'Weight lbs', 'Duration Sec', 'Rest Sec',
    'RPE', 'Tempo', 'Percent of Max', 'Distance Miles', 'Hold Sec',
    'Phase', 'Side', 'Feeling',
    'Circuit', 'Negative', 'Isometric', 'To Failure', 'Superset', 'Superset Group',
    'Balance', 'Unilateral', 'Notes', 'Set Detail',
  ];
  const row = normalizeWorkoutCsvRow(Object.fromEntries(exportHeaders.map((h) => [normalizeHeader(h), `value of ${h}`])));
  const importKeys = [
    'date', 'name', 'duration_min', 'purpose', 'overall_feeling', 'exercise_name', 'sets_completed', 'reps_completed',
    'weight_lbs', 'duration_sec', 'rest_sec', 'rpe', 'tempo', 'percent_of_max', 'distance_miles', 'hold_sec', 'phase',
    'side', 'feeling', 'is_circuit', 'is_negative', 'is_isometric', 'to_failure', 'is_superset', 'superset_group',
    'is_balance', 'is_unilateral', 'notes', 'set_detail',
  ];
  for (const key of importKeys) assert.ok(row[key] !== undefined, `missing ${key}`);
  assert.equal(row.name, 'value of Workout Name');
  assert.equal(row.sets_completed, 'value of Sets');
});

test('a row that already uses the import keys is left as it is', () => {
  const row = normalizeWorkoutCsvRow({ name: 'Push', workout_name: 'ignored', sets_completed: '4' });
  assert.equal(row.name, 'Push');
  assert.equal(row.sets_completed, '4');
});

// ── The import template ──────────────────────────────────────────────────────

import { readFileSync } from 'node:fs';
import Papa from 'papaparse';
import { rollupSets } from '../../lib/workouts/prescription.ts';

test('the import template parses cleanly, with every value under its header', () => {
  const text = readFileSync(new URL('../../public/templates/workouts-import-template.csv', import.meta.url), 'utf8');
  const parsed = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true, transformHeader: normalizeHeader });
  assert.deepEqual(parsed.errors, []);
  assert.equal(parsed.data.length, 4);
  for (const row of parsed.data) {
    assert.match(row.date, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(row.notes.length > 5, 'the notes column holds the note');
    for (const flag of ['is_circuit', 'is_negative', 'is_isometric', 'to_failure', 'is_superset', 'is_balance', 'is_unilateral']) {
      assert.ok(row[flag] === '' || row[flag] === 'true', `${flag} is a flag`);
    }
  }
});

test("the template's set detail reads, and agrees with the row's one-line summary", () => {
  const text = readFileSync(new URL('../../public/templates/workouts-import-template.csv', import.meta.url), 'utf8');
  const row = Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: true }).data[0];
  const { sets, error } = decodeSetDetail(row.set_detail);
  assert.equal(error, null);
  assert.equal(sets.length, 5);
  assert.deepEqual(rollupSets(sets), {
    sets_completed: Number(row.sets_completed),
    reps_completed: Number(row.reps_completed),
    weight_lbs: Number(row.weight_lbs),
  });
});
