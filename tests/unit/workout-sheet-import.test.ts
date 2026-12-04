// tests/unit/workout-sheet-import.test.ts
// Run: npm run test:unit
//
// Workouts and programs from a spreadsheet (lib/workouts/sheet-import.ts), and
// the same file written back out as rows.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SHEET_COLUMNS, importFileToSheetRows, sheetToImportFile } from '../../lib/workouts/sheet-import.ts';
import { parseWorkoutImport } from '../../lib/workouts/import-format.ts';

const sheet = (header: string[], rows: unknown[][]) => [header, ...rows];

test('a program sheet: workouts listed once, scheduled again by a short row, blocks gathered', () => {
  const result = sheetToImportFile(sheet(
    ['Program', 'Week', 'Day', 'Day label', 'Phase', 'Rest day after', 'Workout', 'Block', 'Block kind', 'Block rounds', 'Block minutes', 'Exercise', 'Sets', 'Reps', 'Seconds', 'Substitutions', 'Bodyweight'],
    [
      ['Starter', 1, 1, 'Upper', 'Foundation', 'yes', 'Upper A', '', '', '', '', 'Push-up', 3, 12, '', 'Knee Push-up; Incline Push-up', 'x'],
      ['Starter', 1, 1, '', '', '', 'Upper A', 'Finisher', 'circuit', 3, '', 'Plank', '', '', 45, '', ''],
      ['Starter', 1, 1, '', '', '', 'Upper A', 'Finisher', '', '', '', 'Dead Bug', 1, 10, '', '', ''],
      ['Starter', 1, 2, 'Lower', 'Foundation', '', 'Lower A', 'Burner', 'amrap', '', 8, 'Air Squat', '', 15, '', '', ''],
      ['Starter', 2, 1, 'Upper', 'Build', '', 'Upper A', '', '', '', '', '', '', '', '', '', ''],
      [],
      ['', '', '', '', '', '', 'Mobility', '', '', '', '', 'Hip Circles', 1, 10, '', '', ''],
    ],
  ));
  assert.equal(result.ok, true, !result.ok ? result.errors.join('\n') : '');
  if (!result.ok) return;
  const parsed = parseWorkoutImport(result.file);
  assert.equal(parsed.ok, true, !parsed.ok ? parsed.errors.join('\n') : '');
  if (!parsed.ok) return;
  const [upper, lower, mobility] = parsed.value.templates;
  assert.deepEqual(upper.exercises.map((e) => [e.name, e.block_key, e.sets]), [['Push-up', null, 3], ['Plank', 'b1', 3], ['Dead Bug', 'b1', 3]]);
  assert.deepEqual(upper.blocks.map((b) => [b.kind, b.label, b.rounds]), [['circuit', 'Finisher', 3]]);
  assert.deepEqual(upper.exercises[0].substitutions, ['Knee Push-up', 'Incline Push-up']);
  assert.equal(upper.exercises[0].is_bodyweight, true);
  assert.equal(upper.exercises[1].is_timed, true);
  assert.equal(upper.exercises[1].duration_sec, 45);
  assert.equal(lower.blocks[0].time_cap_sec, 480);
  assert.equal(mobility.name, 'Mobility');
  const days = parsed.value.programs[0].days;
  assert.deepEqual(days.map((d) => `${d.week}.${d.day}:${d.template}:${d.block}:${d.rest_day_after}`), [
    '1.1:Upper A:Foundation:true', '1.2:Lower A:Foundation:false', '2.1:Upper A:Build:false',
  ]);
  assert.equal(parsed.value.templateProgram.has('Mobility'), false);
});

test('problems are listed with their row numbers', () => {
  const result = sheetToImportFile(sheet(
    ['program', 'week', 'day', 'workout', 'exercise', 'reps'],
    [
      ['P', 1, 1, 'A', 'Squat', 5],
      ['P', 1, 1, 'B', 'Row', 5],
      ['P', 'x', 1, 'A', 'Squat', 5],
      ['', '', '', '', 'Curl', 10],
      ['P', 2, 1, 'A', 'Lunge', 8],
      ['', '', '', 'C', '', ''],
    ],
  ));
  assert.equal(result.ok, false);
  const errors = !result.ok ? result.errors.join('\n') : '';
  assert.match(errors, /Row 3: P week 1 day 1 already has the workout "A"/);
  assert.match(errors, /Row 4: a scheduled row needs a program name, a week and a day/);
  assert.match(errors, /Row 5: the workout name is empty/);
  assert.match(errors, /Row 6: "A" is listed with different exercises than on its first day/);
  assert.match(errors, /Row 7: no exercise, and no program day to put "C" on/);
});

test('missing columns and empty sheets are refused plainly', () => {
  const noColumns = sheetToImportFile([['name', 'sets'], ['Squat', 3]]);
  assert.equal(noColumns.ok, false);
  assert.match(!noColumns.ok ? noColumns.errors[0] : '', /at least "workout" and "exercise"/);
  assert.deepEqual(sheetToImportFile([]), { ok: false, errors: ['The spreadsheet is empty.'] });
  assert.equal(sheetToImportFile([['workout', 'exercise']]).ok, false);
});

test('a file written out as rows reads back the same', () => {
  const file = {
    format: 'centenarianos-workouts/1',
    templates: [
      { key: 'u', name: 'Upper', description: 'Push day', exercises: [
        { name: 'Bench Press', sets: 3, reps_min: 6, reps_max: 8, rest_sec_min: 120, substitutions: [{ name: 'Push-up', exercise_id: null }], last_set_technique: 'failure' },
        { kind: 'emom', interval_sec: 60, time_cap_sec: 600, exercises: [{ name: 'Burpee', reps: 5 }, { name: 'Plank', is_timed: true, duration_sec: 30 }] },
      ] },
      { key: 'l', name: 'Lower', exercises: [{ name: 'Squat', sets: 5, reps: 5, weight_lbs: 135 }] },
    ],
    programs: [{ name: 'Two weeks', days: [
      { week: 1, day: 1, template: 'u', label: 'Upper', block: 'Base' },
      { week: 1, day: 2, template: 'l', rest_day_after: true },
      { week: 2, day: 1, template: 'u' },
    ] }],
  };
  const rows = importFileToSheetRows(file);
  assert.deepEqual(rows[0], [...SHEET_COLUMNS]);
  const back = sheetToImportFile(rows);
  assert.equal(back.ok, true, !back.ok ? back.errors.join('\n') : '');
  if (!back.ok) return;
  const a = parseWorkoutImport(file);
  const b = parseWorkoutImport(back.file);
  assert.equal(a.ok && b.ok, true);
  if (!a.ok || !b.ok) return;
  const shape = (p: typeof a.value) => ({
    templates: p.templates.map((t) => ({ name: t.name, blocks: t.blocks.map((x) => [x.kind, x.interval_sec, x.time_cap_sec]), // A single rep count reads back as the range from it to itself: the same plan.
    ex: t.exercises.map((e) => [e.name, e.sets, e.reps, e.reps_min ?? e.reps, e.reps_max ?? e.reps, e.rest_sec_min, e.weight_lbs, e.is_timed, e.duration_sec, e.block_key, e.substitutions.join(','), e.last_set_technique]) })),
    days: p.programs[0].days.map((d) => [d.week, d.day, d.label, d.block, d.rest_day_after]),
  });
  assert.deepEqual(shape(b.value), shape(a.value));
});

test('a saved template exports as an import template: blocks in place, links left behind', async () => {
  const { templateToImport, uniqueNames, fileSlug } = await import('../../lib/workouts/export-format.ts');
  const t = templateToImport({
    name: 'Upper', description: 'Push day', purpose: [],
    blocks: [{ key: 'b1', kind: 'superset', rounds: 3, rest_between_rounds_sec: 90 }],
    workout_template_exercises: [
      { name: 'Row', sort_order: 2, block_key: 'b1', sets: 3, reps: 10, rest_sec: 60, substitutions: [] },
      { name: 'Bench', sort_order: 0, block_key: null, sets: 3, reps_min: 6, reps_max: 8, weight_lbs: '135.0', exercise_id: 'x', substitutions: [{ name: 'Push-up', exercise_id: 'y' }], is_bodyweight: false },
      { name: 'Push-up', sort_order: 1, block_key: 'b1', sets: 3, reps: 12, is_bodyweight: true },
    ],
  }, 'Upper');
  assert.deepEqual(t.exercises, [
    { name: 'Bench', sets: 3, reps_min: 6, reps_max: 8, weight_lbs: 135, substitutions: ['Push-up'] },
    { kind: 'superset', rounds: 3, rest_between_rounds_sec: 90, exercises: [
      { name: 'Push-up', sets: 3, reps: 12, is_bodyweight: true },
      { name: 'Row', sets: 3, reps: 10, rest_sec: 60 },
    ] },
  ]);
  assert.deepEqual(uniqueNames(['Upper', 'Lower', 'upper']), ['Upper', 'Lower', 'upper (2)']);
  assert.equal(fileSlug('12-Week Strength!'), '12-week-strength');
  const parsed = parseWorkoutImport({ format: 'centenarianos-workouts/1', templates: [t] });
  assert.equal(parsed.ok, true);
});
