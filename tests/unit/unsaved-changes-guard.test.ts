// tests/unit/unsaved-changes-guard.test.ts
// The dirty check behind the workout forms' "Discard?" prompt. A form records
// its state on open (markClean) and compares against it when the user tries to
// close. A wrong "clean" answer here means work is thrown away without asking.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasUnsavedChanges } from '../../lib/hooks/useUnsavedChangesGuard.ts';

const blankLog = () => ({
  form: { name: '', date: '2026-12-02', duration_min: '', notes: '' },
  startedAt: '',
  purpose: [] as string[],
  overallFeeling: null as number | null,
  warmupNotes: '',
  cooldownNotes: '',
  exercises: [{ name: '', sets_completed: null as number | null, reps_completed: null as number | null, weight_lbs: null as number | null, rest_sec: 60 }],
});

test('an untouched form is clean', () => {
  const clean = JSON.stringify(blankLog());
  assert.equal(hasUnsavedChanges(clean, blankLog()), false);
});

test('typing a name makes the form dirty', () => {
  const clean = JSON.stringify(blankLog());
  const current = blankLog();
  current.form = { ...current.form, name: 'Upper' };
  assert.equal(hasUnsavedChanges(clean, current), true);
});

test('entering one set value makes the form dirty', () => {
  const clean = JSON.stringify(blankLog());
  const current = blankLog();
  current.exercises = current.exercises.map((ex) => ({ ...ex, weight_lbs: 135 }));
  assert.equal(hasUnsavedChanges(clean, current), true);
});

test('adding or removing an exercise row makes the form dirty', () => {
  const clean = JSON.stringify(blankLog());
  const added = blankLog();
  added.exercises = [...added.exercises, { ...added.exercises[0] }];
  assert.equal(hasUnsavedChanges(clean, added), true);
  const removed = blankLog();
  removed.exercises = [];
  assert.equal(hasUnsavedChanges(clean, removed), true);
});

test('changing a value and changing it back is clean again', () => {
  const clean = JSON.stringify(blankLog());
  const current = blankLog();
  current.form = { ...current.form, notes: 'x' };
  current.form = { ...current.form, notes: '' };
  assert.equal(hasUnsavedChanges(clean, current), false);
});

test('a template-prefilled row with undefined optional fields stays clean', () => {
  // Template rows carry optional keys that are often undefined. JSON drops them
  // on both sides, so a prefilled form the user has not touched is not dirty.
  const prefilled = () => ({
    exercises: [{ name: 'Leg Press', exercise_id: undefined as string | undefined, sets_completed: 3, rpe: undefined as number | undefined }],
  });
  const clean = JSON.stringify(prefilled());
  assert.equal(hasUnsavedChanges(clean, prefilled()), false);
});

test('before markClean runs, any state counts as unsaved', () => {
  // The guard starts with an empty snapshot. Failing toward "ask first" is the safe side.
  assert.equal(hasUnsavedChanges('', blankLog()), true);
});
