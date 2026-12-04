// tests/unit/workout-library-groups.test.ts
// Run: npm run test:unit
//
// The groups the app works out for a workout (lib/workouts/library-groups.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanCollection, cleanTags, compareGroupNames, templateGroups } from '../../lib/workouts/library-groups.ts';

const names = (t: Parameters<typeof templateGroups>[0], kind: string) =>
  templateGroups(t).filter((g) => g.kind === kind).map((g) => g.name);

test('a gym upper day: straight sets, upper body, dumbbell and cable, strength', () => {
  const t = {
    name: 'Upper (Strength Focus)',
    exercises: [
      { name: 'Incline Dumbbell Press', sets: 3, rest_sec_min: 120 },
      { name: 'Cable Fly', sets: 3 },
      { name: 'Seated Cable Row', sets: 3, category_name: 'Pull' },
      { name: 'EZ Bar Curl', sets: 2 },
    ],
  };
  assert.deepEqual(names(t, 'format'), ['Straight sets']);
  assert.deepEqual(names(t, 'body'), ['Upper body']);
  assert.deepEqual(names(t, 'equipment').sort(), ['Barbell', 'Cable', 'Dumbbell']);
  assert.deepEqual(names(t, 'type'), ['Strength']);
  assert.deepEqual(names(t, 'length'), ['15 to 30 min']); // 11 sets of about 45 s plus rest: 22 min
});

test('a bodyweight circuit with kettlebell and band names typed in', () => {
  const t = {
    name: 'ECS · Beginner circuit',
    source_label: 'From the ECS Specialization course (join the waitlist)',
    blocks: [{ key: 'b1', kind: 'circuit', rounds: 3 }],
    exercises: [
      { name: 'KB swing', block_key: 'b1' },
      { name: 'Band pull-apart', block_key: 'b1' },
      { name: 'Goblet squat', block_key: 'b1' },
    ],
  };
  assert.deepEqual(names(t, 'format'), ['Circuit']);
  assert.deepEqual(names(t, 'equipment').sort(), ['Elastic band', 'Kettlebell']);
  assert.deepEqual(names(t, 'source'), ['ECS']);
  assert.ok(names(t, 'body').includes('Full body'));
});

test('Tabata, intervals and HIIT from blocks; calisthenics when every move is bodyweight', () => {
  const t = {
    name: 'Fast one',
    blocks: [{ key: 'b1', kind: 'intervals', rounds: 8, work_sec: 20, rest_sec: 10 }],
    exercises: [
      { name: 'Push-up', block_key: 'b1', is_bodyweight: true },
      { name: 'Air squat', block_key: 'b1', is_bodyweight: true },
    ],
  };
  assert.deepEqual(names(t, 'format'), ['Tabata', 'HIIT']);
  assert.deepEqual(names(t, 'equipment'), ['Body weight']);
  assert.deepEqual(names(t, 'type'), ['Calisthenics']);
});

test('a CES routine: corrective, mobility, foam roller, CES; plus tags and a collection', () => {
  const t = {
    name: 'CES · Knees move inward',
    source_label: 'Based on the NASM Corrective Exercise Specialization (CES)',
    collection: 'Fit T. Cent CES pack',
    tags: ['Knee-friendly'],
    exercises: [
      { name: 'Foam roll: adductors', is_timed: true, duration_sec: 30, phase: 'warmup' },
      { name: 'Static adductor stretch', is_timed: true, duration_sec: 30, phase: 'warmup' },
      { name: 'Tube walking: side to side', phase: 'warmup' },
    ],
  };
  const groups = templateGroups(t);
  assert.ok(groups.some((g) => g.kind === 'type' && g.name === 'Corrective'));
  assert.ok(groups.some((g) => g.kind === 'type' && g.name === 'Warm-up'));
  assert.ok(groups.some((g) => g.kind === 'equipment' && g.name === 'Foam roller'));
  assert.ok(groups.some((g) => g.kind === 'equipment' && g.name === 'Elastic band'));
  assert.ok(groups.some((g) => g.kind === 'source' && g.name === 'CES'));
  assert.ok(groups.some((g) => g.kind === 'collection' && g.name === 'Fit T. Cent CES pack'));
  assert.ok(groups.some((g) => g.kind === 'tag' && g.name === 'Knee-friendly'));
  assert.deepEqual(names(t, 'length'), ['Under 15 min']);
});

test('tags and collections are cleaned; known groups sort in list order', () => {
  assert.deepEqual(cleanTags(' Morning, morning ,  knee  friendly,,'), ['Morning', 'knee friendly']);
  assert.equal(cleanCollection('  '), null);
  assert.equal(cleanCollection(' CES  pack '), 'CES pack');
  assert.deepEqual(['HIIT', 'EMOM', 'Zumba', 'Circuit'].sort(compareGroupNames), ['Circuit', 'EMOM', 'HIIT', 'Zumba']);
});

// ── Tags and collections in import files and spreadsheets (migration 241) ─────

import { parseWorkoutImport, IMPORT_FORMAT } from '../../lib/workouts/import-format.ts';
import { templateToImport } from '../../lib/workouts/export-format.ts';
import { importFileToSheetRows, sheetToImportFile } from '../../lib/workouts/sheet-import.ts';

test('an import file: the top collection groups every template that names none of its own', () => {
  const parsed = parseWorkoutImport({
    format: IMPORT_FORMAT,
    collection: 'CES pack',
    templates: [
      { name: 'Knee Valgus', tags: 'knee, Knee, lower body', exercises: [{ name: 'Glute bridge' }] },
      { name: 'Warm-up', collection: 'Warm-ups', tags: ['am'], exercises: [{ name: 'Cat cow' }] },
    ],
  });
  assert.ok(parsed.ok);
  if (!parsed.ok) return;
  assert.deepEqual(parsed.value.templates.map((t) => [t.collection, t.tags]), [['CES pack', ['knee', 'lower body']], ['Warm-ups', ['am']]]);
});

test('export, spreadsheet and back keep tags and collection', () => {
  const t = templateToImport({ name: 'Knee Valgus', tags: ['knee'], collection: 'CES pack', workout_template_exercises: [{ name: 'Glute bridge', sort_order: 0 }] }, 'Knee Valgus');
  assert.deepEqual([t.tags, t.collection], [['knee'], 'CES pack']);
  const rows = importFileToSheetRows({ format: IMPORT_FORMAT, templates: [t] });
  const back = sheetToImportFile(rows);
  assert.ok(back.ok);
  if (!back.ok) return;
  const parsed = parseWorkoutImport(back.file);
  assert.ok(parsed.ok);
  if (parsed.ok) assert.deepEqual([parsed.value.templates[0].collection, parsed.value.templates[0].tags], ['CES pack', ['knee']]);
});
