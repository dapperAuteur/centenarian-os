// tests/unit/exercise-search.test.ts
// Run: npm run test:unit
//
// Finding an exercise by its name or by another name it goes by
// (lib/exercises/search.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchesExerciseSearch, normalizeExerciseSearch, rankExerciseMatches } from '../../lib/exercises/search.ts';

const rdl = { name: 'Dumbbell Romanian Deadlift', aliases: ['DB RDL', 'Dumbbell RDL'] };
const barbellRdl = { name: 'Romanian Deadlift', aliases: ['Barbell RDL', 'RDL'] };
const pullUp = { name: 'Pull-Up', aliases: [] };
const wide = { name: 'Wide-Grip Pull-Up' };
const old = { name: 'Plank', aliases: null };

test('an empty search matches everything', () => {
  assert.equal(matchesExerciseSearch(pullUp, ''), true);
  assert.equal(matchesExerciseSearch(pullUp, '   '), true);
});

test('a search matches the name without regard to case', () => {
  assert.equal(matchesExerciseSearch(rdl, 'romanian'), true);
  assert.equal(matchesExerciseSearch(rdl, 'ROMANIAN dead'), true);
});

test('a search matches an alias', () => {
  assert.equal(matchesExerciseSearch(rdl, 'DB RDL'), true);
  assert.equal(matchesExerciseSearch(rdl, 'db rdl'), true);
});

test('words may come in any order, but all must be in one name', () => {
  assert.equal(matchesExerciseSearch(rdl, 'deadlift dumbbell'), true);
  // "db" is only in an alias and "romanian" only in the name
  assert.equal(matchesExerciseSearch(rdl, 'db romanian'), false);
});

test('hyphens and spaces are interchangeable', () => {
  assert.equal(normalizeExerciseSearch('Pull-Up'), 'pull up');
  assert.equal(matchesExerciseSearch(pullUp, 'pull up'), true);
  assert.equal(matchesExerciseSearch(wide, 'wide grip pull-up'), true);
});

test('an exercise with no aliases column still matches by name', () => {
  assert.equal(matchesExerciseSearch(old, 'plank'), true);
  assert.equal(matchesExerciseSearch(wide, 'chin'), false);
});

test('ranking puts an exact name or alias first, then names that start with the search', () => {
  const ranked = rankExerciseMatches([wide, rdl, pullUp, barbellRdl], 'rdl');
  assert.deepEqual(ranked.map((e) => e.name), ['Romanian Deadlift', 'Dumbbell Romanian Deadlift']);
  const pulls = rankExerciseMatches([wide, pullUp], 'pull up');
  assert.deepEqual(pulls.map((e) => e.name), ['Pull-Up', 'Wide-Grip Pull-Up']);
});

test('ranking drops exercises that do not match', () => {
  assert.deepEqual(rankExerciseMatches([pullUp, old], 'squat'), []);
});
