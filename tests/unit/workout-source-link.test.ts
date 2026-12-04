// tests/unit/workout-source-link.test.ts
// Run: npm run test:unit
//
// A workout's source link (plan 76, migration 239): the check of what is sent,
// the tracked link, and the import file and spreadsheet carrying it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanSource, safeSourceUrl, trackedSourceHref } from '../../lib/workouts/source-link.ts';
import { parseWorkoutImport } from '../../lib/workouts/import-format.ts';
import { importFileToSheetRows, sheetToImportFile } from '../../lib/workouts/sheet-import.ts';
import { templateToImport } from '../../lib/workouts/export-format.ts';

test('a source is checked: https only, a label from the host when none is given, nothing sent leaves it alone', () => {
  assert.deepEqual(cleanSource({}), { ok: true, value: undefined });
  assert.deepEqual(cleanSource({ source: { label: ' From S1E7 ', url: 'https://example.org/c' } }), {
    ok: true,
    value: { source_label: 'From S1E7', source_url: 'https://example.org/c' },
  });
  assert.deepEqual(cleanSource({ source_url: 'https://www.nasm.org/products/x' }), {
    ok: true,
    value: { source_label: 'nasm.org', source_url: 'https://www.nasm.org/products/x' },
  });
  assert.deepEqual(cleanSource({ source_label: '', source_url: '' }), { ok: true, value: { source_label: null, source_url: null } });
  assert.equal(cleanSource({ source_url: 'http://example.org' }).ok, false);
  assert.equal(cleanSource({ source_url: 'javascript:alert(1)' }).ok, false);
  assert.equal(cleanSource({ source_url: 'not a link' }).ok, false);
});

test('the tracked link goes through the app, by id, never by URL', () => {
  assert.equal(trackedSourceHref({ templateId: 't1' }, 'preview'), '/api/workouts/out?template=t1&from=preview');
  assert.equal(trackedSourceHref({ programId: 'p1' }, 'program'), '/api/workouts/out?program=p1&from=program');
});

test('the import file, the export and the spreadsheet carry a source', () => {
  const file = {
    format: 'centenarianos-workouts/1',
    templates: [{ key: 'c', name: 'Cockpit circuit', source: { label: 'From Speedway S1E7', url: 'https://example.org/s1e7' }, exercises: [{ name: 'Plank', is_timed: true, duration_sec: 40 }] }],
    programs: [{ name: 'P', source: { url: 'ftp://bad' }, days: [{ week: 1, day: 1, template: 'c' }] }],
  };
  const bad = parseWorkoutImport(file);
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.match(bad.errors.join('\n'), /Program 1 \(P\): The source link must start with https/);

  const good = parseWorkoutImport({ ...file, programs: [] });
  assert.equal(good.ok, true);
  if (good.ok) assert.deepEqual(good.value.templates[0].source, { source_label: 'From Speedway S1E7', source_url: 'https://example.org/s1e7' });

  const exported = templateToImport({ name: 'Cockpit circuit', source_label: 'From Speedway S1E7', source_url: 'https://example.org/s1e7', workout_template_exercises: [{ name: 'Plank', sort_order: 0 }] }, 'c');
  assert.deepEqual(exported.source, { label: 'From Speedway S1E7', url: 'https://example.org/s1e7' });

  const rows = importFileToSheetRows({ templates: [exported] });
  const back = sheetToImportFile(rows);
  assert.equal(back.ok, true);
  if (back.ok) assert.deepEqual((back.file.templates as Record<string, unknown>[])[0].source, { label: 'From Speedway S1E7', url: 'https://example.org/s1e7' });
});

test('the Learn more link points at the source itself, and only at an https one', () => {
  assert.equal(safeSourceUrl('https://www.nasm.org/products/corrective-exercise-specialization'), 'https://www.nasm.org/products/corrective-exercise-specialization');
  assert.equal(safeSourceUrl('  https://learn.witus.online/bam/two-racetracks '), 'https://learn.witus.online/bam/two-racetracks');
  assert.equal(safeSourceUrl('http://example.com'), null);
  assert.equal(safeSourceUrl('javascript:alert(1)'), null);
  assert.equal(safeSourceUrl('/api/workouts/out?template=x'), null);
  assert.equal(safeSourceUrl(null), null);
});
