// tests/unit/bulk-run.test.ts
// Run: npm run test:unit
//
// Bulk edit and delete runner (lib/bulk/run-bulk.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeTags, countOf, runBulk } from '../../lib/bulk/run-bulk.ts';

test('runs every id, keeps going after a failure, and keeps the order', async () => {
  const progress: number[] = [];
  let running = 0;
  let most = 0;
  const result = await runBulk(['a', 'b', 'c', 'd', 'e'], async (id) => {
    running += 1;
    most = Math.max(most, running);
    await new Promise((r) => setTimeout(r, id === 'a' ? 15 : 2));
    running -= 1;
    if (id === 'c') throw new Error('Not found');
    return id.toUpperCase();
  }, { concurrency: 2, onProgress: (f) => progress.push(f) });
  assert.deepEqual(result.done.map((d) => d.value), ['A', 'B', 'D', 'E']);
  assert.deepEqual(result.failed, [{ id: 'c', error: 'Not found' }]);
  assert.deepEqual(progress, [1, 2, 3, 4, 5]);
  assert.ok(most <= 2);
});

test('an empty list does nothing', async () => {
  assert.deepEqual(await runBulk([], async () => 1), { done: [], failed: [] });
});

test('tags: add without repeats, remove regardless of case', () => {
  assert.deepEqual(changeTags(['knee', 'Morning'], ['morning', ' hips '], ['KNEE']), ['Morning', 'hips']);
  assert.deepEqual(changeTags([], [], []), []);
  assert.equal(countOf(1, 'workout', 'workouts'), '1 workout');
  assert.equal(countOf(3, 'workout', 'workouts'), '3 workouts');
});
