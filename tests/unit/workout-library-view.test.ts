// tests/unit/workout-library-view.test.ts
// Run: npm run test:unit
//
// Search, filters, sort and Group by on the Workouts page's template list
// (lib/workouts/library-view.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterChips, filterLibrary, groupLibrary, sortLibrary, type LibraryItem } from '../../lib/workouts/library-view.ts';

const items: LibraryItem[] = [
  {
    id: 'a', name: 'Knee Valgus Routine', tags: ['knee'], exercise_names: ['Foam roll adductors', 'Glute bridge'],
    groups: [{ kind: 'body', name: 'Legs' }, { kind: 'source', name: 'CES' }, { kind: 'collection', name: 'CES pack' }],
    use_count: 2, last_used: '2026-12-01', created_at: '2026-11-01',
  },
  {
    id: 'b', name: 'KB Circuit', exercise_names: ['KB swing', 'Goblet squat'],
    groups: [{ kind: 'body', name: 'Legs' }, { kind: 'body', name: 'Core' }, { kind: 'equipment', name: 'Kettlebell' }],
    use_count: 9, last_used: '2026-11-20', created_at: '2026-10-01',
  },
  {
    id: 'c', name: 'Upper Day', exercise_names: ['Bench press'], is_favorite: true,
    groups: [{ kind: 'body', name: 'Upper body' }],
    use_count: 1, last_used: null, created_at: '2026-12-02',
  },
];

test('search reads names, exercises, tags and groups; every word must match', () => {
  assert.deepEqual(filterLibrary(items, 'swing', []).map((i) => i.id), ['b']);
  assert.deepEqual(filterLibrary(items, 'knee ces', []).map((i) => i.id), ['a']);
  assert.deepEqual(filterLibrary(items, 'legs', []).map((i) => i.id), ['a', 'b']);
  assert.deepEqual(filterLibrary(items, '  ', []).length, 3);
});

test('filters combine with AND', () => {
  assert.deepEqual(filterLibrary(items, '', ['body:legs']).map((i) => i.id), ['a', 'b']);
  assert.deepEqual(filterLibrary(items, '', ['body:legs', 'equipment:kettlebell']).map((i) => i.id), ['b']);
});

test('favorites come first, then the chosen order', () => {
  assert.deepEqual(sortLibrary(items, 'most_used').map((i) => i.id), ['c', 'b', 'a']);
  assert.deepEqual(sortLibrary(items, 'recent').map((i) => i.id), ['c', 'a', 'b']);
  assert.deepEqual(sortLibrary(items, 'name').map((i) => i.id), ['c', 'b', 'a']);
  assert.deepEqual(sortLibrary(items, 'newest').map((i) => i.id), ['c', 'a', 'b']);
});

test('Group by lists a template in each of its groups and the rest last', () => {
  const body = groupLibrary(items, 'body').map((s) => [s.name, s.items.map((i) => i.id)]);
  assert.deepEqual(body, [['Upper body', ['c']], ['Legs', ['a', 'b']], ['Core', ['b']]]);
  const collections = groupLibrary(items, 'collection').map((s) => [s.name, s.items.length]);
  assert.deepEqual(collections, [['CES pack', 1], ['Not in a collection', 2]]);
  assert.deepEqual(groupLibrary(items, 'none'), [{ name: null, items }]);
});

test('chips: collections first, with counts', () => {
  const chips = filterChips(items);
  assert.equal(chips[0].key, 'collection:ces pack');
  assert.deepEqual(chips.find((c) => c.key === 'body:legs')?.count, 2);
});
