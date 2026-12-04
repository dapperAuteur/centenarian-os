// tests/unit/workout-import-format.test.ts
// Run: npm run test:unit
//
// The workout import file (lib/workouts/import-format.ts): what is accepted,
// what is refused, and how a program's templates are tied to it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { IMPORT_FORMAT, parseWorkoutImport } from '../../lib/workouts/import-format.ts';

const file = (over: Record<string, unknown> = {}) => ({
  format: IMPORT_FORMAT,
  templates: [
    {
      key: 'upper', name: 'Upper A',
      exercises: [
        { name: 'Incline Dumbbell Press', sets: 3, reps_min: 8, reps_max: 10, rest_sec_min: 120, rest_sec_max: 180,
          rpe_early_min: 8, rpe_early_max: 9, rpe_last_min: 10, rpe_last_max: 10, last_set_technique: 'failure',
          substitutions: ['Incline Machine Press', 'incline dumbbell press', { name: 'Incline Machine Press' }] },
        { name: 'Plank', sets: 3, is_timed: true, duration_sec: 45, is_bodyweight: true },
      ],
    },
    { key: 'lower', name: 'Lower A', exercises: [{ name: 'Leg Press', sets: 2, reps: 10 }] },
    { key: 'extra', name: 'Mobility', exercises: [{ name: 'Hip Swings', sets: 1, reps: 10, per_side: true }] },
  ],
  programs: [
    { name: '2-week test', days: [
      { week: 2, day: 1, template: 'upper', label: 'Upper', block: 'Ramping' },
      { week: 1, day: 2, template: 'lower', rest_day_after: true },
      { week: 1, day: 1, template: 'upper' },
    ] },
  ],
  ...over,
});

test('a good file is read: ranges, substitutions, timed sets, day order', () => {
  const parsed = parseWorkoutImport(file());
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const { templates, programs, templateProgram, exerciseNames } = parsed.value;
  const press = templates[0].exercises[0];
  assert.deepEqual([press.reps_min, press.reps_max, press.reps, press.rest_sec], [8, 10, 10, 120]);
  assert.deepEqual(press.substitutions, ['Incline Machine Press'], 'deduplicated, never the exercise itself');
  assert.equal(templates[0].exercises[1].duration_sec, 45);
  assert.deepEqual(programs[0].days.map((d) => `${d.week}.${d.day}`), ['1.1', '1.2', '2.1']);
  assert.equal(programs[0].days[1].rest_day_after, true);
  assert.equal(templateProgram.get('upper'), 0);
  assert.equal(templateProgram.has('extra'), false, 'a template no program schedules stays a plain template');
  assert.deepEqual(exerciseNames, ['Incline Dumbbell Press', 'Incline Machine Press', 'Plank', 'Leg Press', 'Hip Swings']);
});

test('the format line is required', () => {
  const parsed = parseWorkoutImport(file({ format: 'something-else' }));
  assert.equal(parsed.ok, false);
  assert.match(!parsed.ok ? parsed.errors.join(' ') : '', /"format" must be "centenarianos-workouts\/1"/);
});

test('every problem is listed at once, each saying where it is', () => {
  const parsed = parseWorkoutImport(file({
    templates: [
      { key: 'a', name: 'A', exercises: [
        { name: 'Squat', reps_min: 12, reps_max: 8, rpe_last_min: 11, last_set_technique: 'forever' },
        { sets: 3 },
        { name: 'Hold', is_timed: true },
      ] },
      { key: 'a', name: 'B', exercises: [] },
    ],
    programs: [{ name: 'P', days: [{ week: 1, day: 1, template: 'missing' }, { week: 0, day: 1, template: 'a' }, { week: 1, day: 2, template: 'a' }, { week: 1, day: 2, template: 'a' }] }],
  }));
  assert.equal(parsed.ok, false);
  const errors = !parsed.ok ? parsed.errors.join('\n') : '';
  assert.match(errors, /Template 1 \(A\), exercise 1, Squat: reps_min \(12\) is more than reps_max \(8\)/);
  assert.match(errors, /rpe_last_min must be a number from 1 to 10/);
  assert.match(errors, /last_set_technique "forever" is not one of/);
  assert.match(errors, /exercise 2: an exercise has no name/);
  assert.match(errors, /Hold: a timed exercise needs duration_sec/);
  assert.match(errors, /Template 2 \(B\): the key "a" is used twice/);
  assert.match(errors, /Template 2 \(B\) has no exercises/);
  assert.match(errors, /template "missing" is not a template key in this file/);
  assert.match(errors, /week must be a number from 1 to 104/);
  assert.match(errors, /week 1 day 2 is listed twice/);
});

test('not an object, or no templates, is refused plainly', () => {
  assert.deepEqual(parseWorkoutImport([]), { ok: false, errors: ['The file is not a JSON object.'] });
  const parsed = parseWorkoutImport({ format: IMPORT_FORMAT, templates: [] });
  assert.equal(parsed.ok, false);
  assert.match(!parsed.ok ? parsed.errors.join(' ') : '', /no templates/);
});

test('a template key may be left out: the name is the key', () => {
  const parsed = parseWorkoutImport({
    format: IMPORT_FORMAT,
    templates: [{ name: 'Core', exercises: [{ name: 'Dead Bug', reps: 10 }] }],
    programs: [{ name: 'P', days: [{ week: 1, day: 1, template: 'Core' }] }],
  });
  assert.equal(parsed.ok, true);
});

test('a block entry groups its exercises, takes its kind settings and sets their sets', () => {
  const parsed = parseWorkoutImport({
    format: IMPORT_FORMAT,
    templates: [{
      name: 'Circuit day',
      exercises: [
        { name: 'Goblet Squat', sets: 4, reps: 8 },
        { kind: 'circuit', label: 'Finisher', rounds: 3, rest_between_exercises_sec: 30, exercises: [
          { name: 'Push-up', sets: 1, reps: 12 },
          { name: 'Plank', is_timed: true, duration_sec: 45 },
        ] },
        { kind: 'amrap', time_cap_sec: 600, exercises: [{ name: 'Burpee', reps: 5 }] },
      ],
    }],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  const t = parsed.value.templates[0];
  assert.deepEqual(t.blocks.map((b) => [b.key, b.kind, b.label]), [['b1', 'circuit', 'Finisher'], ['b2', 'amrap', null]]);
  assert.equal(t.blocks[0].rest_between_rounds_sec, 120, 'a missing setting takes the default');
  assert.deepEqual(t.exercises.map((e) => [e.name, e.block_key, e.sets]), [
    ['Goblet Squat', null, 4], ['Push-up', 'b1', 3], ['Plank', 'b1', 3], ['Burpee', 'b2', null],
  ]);
});

test('a block with an unknown kind or no exercises is reported', () => {
  const parsed = parseWorkoutImport({
    format: IMPORT_FORMAT,
    templates: [{ name: 'T', exercises: [{ kind: 'tabata', exercises: [{ name: 'Squat' }] }, { kind: 'emom', exercises: [] }] }],
  });
  assert.equal(parsed.ok, false);
  const errors = !parsed.ok ? parsed.errors.join('\n') : '';
  assert.match(errors, /block 1: kind "tabata" is not one of/);
  assert.match(errors, /block 2 has no exercises/);
});
