// tests/unit/workout-import-external-id.test.ts
// The workouts CSV import takes an optional external_id and start_time, so a Garmin
// workout from the converter's file is tied to the key scripts/import-garmin-workouts.mjs
// stores, and it has the function time a large file needs (plans/bugs/06, item 5).
// Run: npm run test:unit

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MAX_EXTERNAL_ID_LENGTH,
  cleanExternalId,
  cleanStartTime,
  splitStoredExternalIds,
} from '../../lib/fitness-import/workouts.ts';
import { GARMIN_START_PREFIX as LIB_PREFIX, garminStartKey } from '../../lib/fitness-import/activity-keys.ts';
import { GARMIN_START_PREFIX, WORKOUT_COLUMNS, buildWorkoutRows, prepareActivities } from '../../scripts/garmin-export-to-centos.mjs';

test('cleanExternalId: trimmed, blank and over-long values left out', () => {
  assert.equal(cleanExternalId('  garmin:start:2026-01-05 07:05:00 '), 'garmin:start:2026-01-05 07:05:00');
  assert.equal(cleanExternalId(''), null);
  assert.equal(cleanExternalId(undefined), null);
  assert.equal(cleanExternalId('x'.repeat(MAX_EXTERNAL_ID_LENGTH + 1)), null);
});

test('cleanStartTime: only a time with a zone becomes an instant', () => {
  assert.equal(cleanStartTime('2026-01-05T12:05:00.000Z'), '2026-01-05T12:05:00.000Z');
  assert.equal(cleanStartTime('2026-01-05 07:05:00-05:00'), '2026-01-05T12:05:00.000Z');
  assert.equal(cleanStartTime('2026-01-05 07:05:00'), null);
  assert.equal(cleanStartTime('soon'), null);
  assert.equal(cleanStartTime(''), null);
});

test('splitStoredExternalIds: a stored key is skipped whatever the name; no key goes on', () => {
  const renamed = { name: 'Morning lift', external_id: 'garmin:start:2026-01-05 07:05:00' };
  const fresh = { name: 'Strength', external_id: 'garmin:start:2026-01-06 07:05:00' };
  const plain = { name: 'Walk', external_id: null };
  const { fresh: go, stored } = splitStoredExternalIds([renamed, fresh, plain], new Set([renamed.external_id]));
  assert.deepEqual(stored, [renamed]);
  assert.deepEqual(go, [fresh, plain]);
});

test('the converter writes the same key the workout script stores', () => {
  assert.equal(GARMIN_START_PREFIX, LIB_PREFIX);
  assert.ok(WORKOUT_COLUMNS.includes('external_id'));
  assert.ok(WORKOUT_COLUMNS.includes('start_time'));
  const start = Date.UTC(2026, 0, 5, 7, 5, 0);
  const { workouts } = prepareActivities([
    { activityId: 1, name: 'Strength', activityType: 'strength_training', startTimeLocal: start, beginTimestamp: start + 5 * 3600 * 1000, duration: 1800000 },
  ]);
  const { rows } = buildWorkoutRows(workouts);
  assert.equal(rows[0].external_id, garminStartKey('2026-01-05 07:05:00'));
  assert.equal(rows[0].start_time, '2026-01-05T12:05:00.000Z');
});

test('the import route reads both columns, stores them and has time for a large file', () => {
  const route = readFileSync(new URL('../../app/api/workouts/logs/import/route.ts', import.meta.url), 'utf8');
  assert.match(route, /export const maxDuration = \d+;/);
  assert.match(route, /cleanExternalId\(row\.external_id\)/);
  assert.match(route, /cleanStartTime\(row\.start_time\)/);
  assert.match(route, /external_id: group\.external_id/);
  assert.match(route, /started_at: group\.started_at/);
  assert.match(route, /splitStoredExternalIds\(/);
});
