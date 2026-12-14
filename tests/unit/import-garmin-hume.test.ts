// tests/unit/import-garmin-hume.test.ts
// scripts/import-garmin-hume.mjs only adds and reads days the way the converter does
// (plans/bugs/06, item 3). Run: npm run test:unit
//
// Every value here is made up. Nothing touches a database: the script's database
// step runs only when it is the program being run, not when a test imports it.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { garminDayRows, humeDayRows, humeLocalDate } from '../../scripts/import-garmin-hume.mjs';

process.env.TZ = 'America/New_York';

test('Garmin: resting HR is that day\'s, not the sleep average or the 7-day average', () => {
  const rows = garminDayRows({
    uds: [{ calendarDate: '2026-01-05', version: 1, totalSteps: 8000, currentDayRestingHeartRate: 55, restingHeartRate: 60 }],
    sleep: [{ calendarDate: '2026-01-05', deepSleepSeconds: 3600, lightSleepSeconds: 14400, remSleepSeconds: 3600, spo2SleepSummary: { averageHR: 50, averageSPO2: 95 } }],
    bio: [],
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].logged_date, '2026-01-05');
  assert.equal(rows[0].values.resting_hr, 55);
  assert.equal(rows[0].values.steps, 8000);
  assert.equal(rows[0].values.sleep_hours, 6);
});

test('Garmin: activity minutes are moderate + vigorous intensity minutes', () => {
  const rows = garminDayRows({
    uds: [{ calendarDate: '2026-01-05', version: 1, moderateIntensityMinutes: 25, vigorousIntensityMinutes: 10 }],
    sleep: [],
    bio: [],
  });
  assert.equal(rows[0].values.activity_min, 35);
});

test('Garmin: a weigh-in is dated by Garmin\'s local calendarDate, not its GMT stamp', () => {
  // 21:30 local on Jan 5 at UTC-4 is 01:30 GMT on Jan 6; the old script dated it Jan 6.
  const rows = garminDayRows({
    uds: [],
    sleep: [],
    bio: [{ metaData: { calendarDate: '2026-01-05T21:30:00.0' }, version: 1, weight: { weight: 81646.6, timestampGMT: '2026-01-06T01:30:00.0' } }],
  });
  assert.deepEqual(rows.map((r) => r.logged_date), ['2026-01-05']);
  assert.equal(rows[0].values.weight_lbs, 180);
});

test('Hume: a stamp with a zone becomes the local day; one without keeps its date', () => {
  assert.equal(humeLocalDate('2026-01-06T02:00:00Z'), '2026-01-05');
  assert.equal(humeLocalDate('2026-01-06T02:00:00.000+00:00'), '2026-01-05');
  assert.equal(humeLocalDate('2026-01-06 02:00:00'), '2026-01-06');
  assert.equal(humeLocalDate(''), null);
  assert.equal(humeLocalDate('yesterday'), null);
});

test('Hume: the latest reading of each local day, converted to pounds', () => {
  const csv = [
    'time,weight,bmi,fatRate,muscleMass',
    '2026-01-05T13:00:00Z,80,24.1,20.5,50',
    '2026-01-06T02:00:00Z,81,24.3,20.7,51',
    '2026-01-06T14:00:00Z,82,24.5,21,52',
  ].join('\n');
  const rows = humeDayRows(csv);
  assert.deepEqual(rows.map((r) => r.logged_date), ['2026-01-05', '2026-01-06']);
  // 02:00Z on Jan 6 is the evening of Jan 5 in New York, and later than 13:00Z, so it wins Jan 5.
  assert.equal(rows[0].values.weight_lbs, Math.round(81 * 2.20462 * 100) / 100);
  assert.equal(rows[0].values.muscle_mass_lbs, Math.round(51 * 0.6 * 2.20462 * 100) / 100);
  assert.equal(rows[1].values.body_fat_pct, 21);
});

test('the script only adds: it writes through importDailyMetrics in add_only mode, never its own upsert', () => {
  const script = readFileSync(new URL('../../scripts/import-garmin-hume.mjs', import.meta.url), 'utf8');
  assert.match(script, /importDailyMetrics\(db, \{[^}]*mode: 'add_only'/);
  assert.doesNotMatch(script, /\.upsert\(/);
  // The export folders are arguments; the old hardcoded folder is gone.
  assert.doesNotMatch(script, /const BASE = /);
  assert.match(script, /argValue\(args, '--garmin'\)/);
});
