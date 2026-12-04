// tests/unit/workout-program-builder.test.ts
// Run: npm run test:unit
//
// The program builder's grid and the check of what it sends
// (lib/workouts/program-builder.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cellKey,
  copyWeek,
  daysFromGrid,
  droppedByResize,
  emptyGrid,
  gridFromDays,
  parseProgramInput,
  resizeGrid,
} from '../../lib/workouts/program-builder.ts';

test('a grid resizes, keeping what fits and counting what a shrink would drop', () => {
  let grid = emptyGrid(2, 3);
  assert.equal(Object.keys(grid.cells).length, 6);
  grid.cells[cellKey(2, 3)] = { template_id: 't1', label: 'Lower', rest_day_after: false };
  grid.phases[2] = 'Ramp';
  assert.equal(droppedByResize(grid, 2, 2), 1);
  assert.equal(droppedByResize(grid, 3, 3), 0);
  grid = resizeGrid(grid, 3, 3);
  assert.equal(grid.cells[cellKey(2, 3)].template_id, 't1');
  assert.equal(grid.cells[cellKey(3, 1)].template_id, null);
  grid = resizeGrid(grid, 1, 3);
  assert.equal(grid.cells[cellKey(2, 3)], undefined);
  assert.deepEqual(grid.phases, {});
  assert.equal(resizeGrid(grid, 500, 0).weeks, 104);
  assert.equal(resizeGrid(grid, 500, 0).daysPerWeek, 1);
});

test('copying a week copies its days and phase name, as copies', () => {
  let grid = emptyGrid(3, 2);
  grid.cells[cellKey(1, 1)] = { template_id: 'a', label: 'Upper', rest_day_after: true };
  grid.phases[1] = 'Foundation';
  grid = copyWeek(grid, 1, [2, 3, 9]);
  assert.deepEqual(grid.cells[cellKey(3, 1)], { template_id: 'a', label: 'Upper', rest_day_after: true });
  assert.equal(grid.phases[3], 'Foundation');
  grid.cells[cellKey(3, 1)].label = 'changed';
  assert.equal(grid.cells[cellKey(1, 1)].label, 'Upper', 'a copy, not the same object');
});

test('days to save: only days with a workout, in order, with the week phase', () => {
  const grid = emptyGrid(2, 2);
  grid.cells[cellKey(2, 1)] = { template_id: 'b', label: ' ', rest_day_after: false };
  grid.cells[cellKey(1, 2)] = { template_id: 'a', label: 'Lower', rest_day_after: true };
  grid.phases[2] = 'Ramp';
  const { days, empty } = daysFromGrid(grid);
  assert.equal(empty, 2);
  assert.deepEqual(days, [
    { week: 1, day: 2, label: 'Lower', block_label: null, template_id: 'a', rest_day_after: true },
    { week: 2, day: 1, label: null, block_label: 'Ramp', template_id: 'b', rest_day_after: false },
  ]);
  const back = gridFromDays(days.map((d) => ({ week_number: d.week, day_number: d.day, label: d.label, block_label: d.block_label, template_id: d.template_id, rest_day_after: d.rest_day_after })));
  assert.equal(back.weeks, 2);
  assert.equal(back.daysPerWeek, 2);
  assert.equal(back.phases[2], 'Ramp');
  assert.equal(back.cells[cellKey(1, 2)].rest_day_after, true);
});

test('parseProgramInput: a good program, and every problem listed', () => {
  const good = parseProgramInput({ name: ' Strength ', progression_percent: '7.5', days: [{ week: 2, day: 1, template_id: 't2' }, { week: 1, day: 1, template_id: 't1', label: 'A', rest_day_after: true }] });
  assert.equal(good.ok, true);
  if (good.ok) {
    assert.equal(good.value.name, 'Strength');
    assert.equal(good.value.progression_percent, 7.5);
    assert.deepEqual(good.value.days.map((d) => `${d.week}.${d.day}`), ['1.1', '2.1']);
  }
  const bad = parseProgramInput({ name: '', progression_percent: 80, days: [{ week: 0, day: 1, template_id: 'x' }, { week: 1, day: 1 }, { week: 1, day: 2, template_id: 'y' }, { week: 1, day: 2, template_id: 'z' }] });
  assert.equal(bad.ok, false);
  const errors = !bad.ok ? bad.errors.join('\n') : '';
  assert.match(errors, /Give the program a name/);
  assert.match(errors, /percent for suggested weights/);
  assert.match(errors, /Day 1: week must be 1 to 104/);
  assert.match(errors, /Week 1, day 1 has no workout/);
  assert.match(errors, /Week 1, day 2 is listed twice/);
  assert.deepEqual(parseProgramInput({ name: 'X', days: [] }), { ok: false, errors: ['Choose a workout for at least one day.'] });
});
