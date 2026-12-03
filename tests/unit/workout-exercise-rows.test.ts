// tests/unit/workout-exercise-rows.test.ts
// Run: npm run test:unit
//
// Turning a form's exercise into a database row, and saving a list of rows
// without replacing them (lib/workouts/exercise-rows.ts). The database is a
// small fake.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanSubstitutions,
  logExerciseColumns,
  prescriptionColumns,
  referencedExerciseIds,
  syncChildRows,
  templateExerciseColumns,
} from '../../lib/workouts/exercise-rows.ts';

const MINE = '11111111-1111-4111-8111-111111111111';
const THEIRS = '22222222-2222-4222-8222-222222222222';
const refs = {
  exercises: { has: (id: unknown) => id === MINE },
  equipment: { has: () => false },
};

test('a form that sends no prescription fields writes none of those columns', () => {
  const row = templateExerciseColumns({ name: 'Squat', sets: 3, reps: 5 }, refs);
  assert.equal('reps_min' in row, false);
  assert.equal('substitutions' in row, false);
  assert.equal(row.name, 'Squat');
  assert.equal(row.sets, 3);
  assert.equal(row.rest_sec, 60);
});

test('an exercise id the caller may not reference is saved as no link', () => {
  assert.equal(templateExerciseColumns({ name: 'A', exercise_id: MINE }, refs).exercise_id, MINE);
  assert.equal(templateExerciseColumns({ name: 'A', exercise_id: THEIRS }, refs).exercise_id, null);
});

test('prescription ranges are cleaned: order, bounds and blanks', () => {
  const row = prescriptionColumns({
    reps_min: 10, reps_max: 8,
    rest_sec_min: '120', rest_sec_max: '',
    warmup_sets_min: 1, warmup_sets_max: 2,
    rpe_early_min: 7, rpe_early_max: 8,
    rpe_last_min: 9.5, rpe_last_max: 11,
    last_set_technique: 'myo_reps',
  }, refs);
  assert.deepEqual([row.reps_min, row.reps_max], [8, 10]);
  assert.deepEqual([row.rest_sec_min, row.rest_sec_max], [120, null]);
  assert.deepEqual([row.rpe_last_min, row.rpe_last_max], [9.5, null]);
  assert.equal(row.last_set_technique, 'myo_reps');
  assert.deepEqual(row.substitutions, []);
});

test('an unknown technique is dropped', () => {
  assert.equal(prescriptionColumns({ last_set_technique: 'cheat reps' }, refs).last_set_technique, null);
});

test('substitutions keep a name, drop blanks, and lose ids the caller may not use', () => {
  const subs = cleanSubstitutions([
    { name: ' Hack Squat ', exercise_id: MINE },
    { name: '' },
    { name: 'Leg Press', exercise_id: THEIRS },
    'nonsense',
  ], refs.exercises);
  assert.deepEqual(subs, [
    { name: 'Hack Squat', exercise_id: MINE },
    { name: 'Leg Press', exercise_id: null },
  ]);
  assert.equal(cleanSubstitutions(Array(9).fill({ name: 'X' }), refs.exercises).length, 4);
});

test('ids to check include the substitutions', () => {
  const ids = referencedExerciseIds([
    { exercise_id: MINE, substitutions: [{ name: 'B', exercise_id: THEIRS }] },
    { name: 'no id' },
  ]);
  assert.deepEqual(ids, [MINE, THEIRS, undefined]);
});

test('a logged exercise keeps the old columns and adds the planned set count only when sent', () => {
  const plain = logExerciseColumns({ name: 'Row', sets_completed: 3, reps_completed: 8, weight_lbs: '135', feeling: '4' }, refs);
  assert.equal(plain.weight_lbs, 135);
  assert.equal(plain.feeling, 4);
  assert.equal('sets_planned' in plain, false);
  const planned = logExerciseColumns({ name: 'Row', sets_planned: 3, substituted_for: ' Barbell Row ' }, refs);
  assert.equal(planned.sets_planned, 3);
  assert.equal(planned.substituted_for, 'Barbell Row');
});

// ── syncChildRows ───────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;

function fakeDb(initial: Row[], failOn?: 'insert' | 'update' | 'delete') {
  const rows = initial.map((r) => ({ ...r }));
  const calls: string[] = [];
  let nextId = 100;
  const error = { message: 'boom' };
  const db = {
    from() {
      return {
        select() {
          return { eq: async (column: string, value: string) => ({ data: rows.filter((r) => r[column] === value).map((r) => ({ id: r.id })), error: null }) };
        },
        insert: async (batch: Row[]) => {
          calls.push(`insert ${batch.length}`);
          if (failOn === 'insert') return { error };
          for (const r of batch) rows.push({ id: `new-${nextId++}`, ...r });
          return { error: null };
        },
        update(values: Row) {
          return { eq: async (_column: string, id: string) => {
            calls.push(`update ${id}`);
            if (failOn === 'update') return { error };
            Object.assign(rows.find((r) => r.id === id)!, values);
            return { error: null };
          } };
        },
        delete() {
          return { in: async (_column: string, ids: string[]) => {
            calls.push(`delete ${ids.join('+')}`);
            if (failOn === 'delete') return { error };
            for (const id of ids) rows.splice(rows.findIndex((r) => r.id === id), 1);
            return { error: null };
          } };
        },
      };
    },
  };
  return { db, rows, calls };
}

const start = () => fakeDb([
  { id: 'a', log_id: 'L', name: 'Squat', sort_order: 0, sets_completed: 3, weight_lbs: 225 },
  { id: 'b', log_id: 'L', name: 'Curl', sort_order: 1, sets_completed: 2, weight_lbs: 30 },
  { id: 'z', log_id: 'OTHER', name: 'Someone else', sort_order: 0 },
]);

test('rows are updated in place, added, and removed; ids survive an edit', async () => {
  const { db, rows } = start();
  const result = await syncChildRows(db, 'workout_log_exercises', 'log_id', 'L', [
    { id: 'b', columns: { name: 'Curl', weight_lbs: 35 } },
    { columns: { name: 'Plank' } },
  ]);
  assert.deepEqual(result, { ok: true, updated: 1, inserted: 1, deleted: 1 });
  const mine = rows.filter((r) => r.log_id === 'L').sort((x, y) => Number(x.sort_order) - Number(y.sort_order));
  assert.deepEqual(mine.map((r) => [r.id === 'b' ? 'b' : 'new', r.name, r.sort_order]), [['b', 'Curl', 0], ['new', 'Plank', 1]]);
  assert.equal(mine[0].weight_lbs, 35);
  assert.equal(rows.some((r) => r.id === 'z'), true);
});

test('an id that belongs to another parent is treated as a new row, never updated', async () => {
  const { db, rows } = start();
  const result = await syncChildRows(db, 'workout_log_exercises', 'log_id', 'L', [
    { id: 'a', columns: { name: 'Squat' } },
    { id: 'b', columns: { name: 'Curl' } },
    { id: 'z', columns: { name: 'Hijack' } },
  ]);
  assert.deepEqual(result, { ok: true, updated: 2, inserted: 1, deleted: 0 });
  assert.equal(rows.find((r) => r.id === 'z')!.name, 'Someone else');
});

test('protected columns are left alone on the rows named', async () => {
  const { db, rows } = start();
  await syncChildRows(db, 'workout_log_exercises', 'log_id', 'L', [
    { id: 'a', columns: { name: 'Back Squat', sets_completed: 1, weight_lbs: 45 } },
    { id: 'b', columns: { name: 'Curl', sets_completed: 9, weight_lbs: 99 } },
  ], { ids: new Set(['a']), keys: ['sets_completed', 'weight_lbs'] });
  const a = rows.find((r) => r.id === 'a')!;
  const b = rows.find((r) => r.id === 'b')!;
  assert.deepEqual([a.name, a.sets_completed, a.weight_lbs], ['Back Squat', 3, 225]);
  assert.deepEqual([b.sets_completed, b.weight_lbs], [9, 99]);
});

test('rows with different column sets go in separate inserts', async () => {
  const { db, calls } = fakeDb([]);
  await syncChildRows(db, 't', 'log_id', 'L', [
    { columns: { name: 'A' } },
    { columns: { name: 'B', reps_min: 8 } },
    { columns: { name: 'C' } },
  ]);
  assert.deepEqual(calls.filter((c) => c.startsWith('insert')).sort(), ['insert 1', 'insert 2']);
});

test('the same id sent twice updates once and inserts the second', async () => {
  const { db } = start();
  const result = await syncChildRows(db, 't', 'log_id', 'L', [
    { id: 'a', columns: { name: 'Squat' } },
    { id: 'a', columns: { name: 'Squat again' } },
    { id: 'b', columns: { name: 'Curl' } },
  ]);
  assert.deepEqual(result, { ok: true, updated: 2, inserted: 1, deleted: 0 });
});

test('a failed write is reported', async () => {
  for (const step of ['insert', 'update', 'delete'] as const) {
    const { db } = fakeDb([{ id: 'a', log_id: 'L', name: 'Squat' }, { id: 'b', log_id: 'L', name: 'Curl' }], step);
    const result = await syncChildRows(db, 't', 'log_id', 'L', [{ id: 'a', columns: { name: 'Squat' } }, { columns: { name: 'New' } }]);
    assert.deepEqual(result, { ok: false, error: 'boom' }, step);
  }
});
