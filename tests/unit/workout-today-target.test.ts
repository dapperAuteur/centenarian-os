// tests/unit/workout-today-target.test.ts
// Run: npm run test:unit
//
// The plan line and today's suggestion shared by the preview before Start and
// the workout screen (lib/workouts/today-target.ts).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planLine, todayTarget } from '../../lib/workouts/today-target.ts';

test('the plan reads as one line', () => {
  assert.equal(planLine({ sets_planned: 3, reps_min: 8, reps_max: 10, rest_sec_min: 120, rest_sec_max: 180 }, 'lb'), '3 sets × 8–10 reps · rest 2–3 min');
  assert.equal(planLine({ sets_planned: 1, is_timed: true, duration_sec: 40, per_side: true }, 'lb'), '1 set × 40 s each side');
  assert.equal(planLine({ sets_planned: 2, is_timed: true, duration_sec: 90 }, 'lb'), '2 sets × 1 min 30 s');
  assert.equal(planLine({ sets_planned: 4, reps_min: 5, target_weight_lbs: 135 }, 'kg'), '4 sets × 5 reps · 61 kg');
  assert.equal(planLine({ reps_min: 10, is_bodyweight: true, target_weight_lbs: 20 }, 'lb'), '10 reps · BW+20 lb');
  assert.equal(planLine({ is_bodyweight: true }, 'lb'), 'bodyweight');
  assert.equal(planLine({}, 'lb'), '');
});

test("today's target: first time from the plan, then from last time", () => {
  const first = todayTarget({ reps_min: 8, reps_max: 10, target_weight_lbs: 100 }, 'lb');
  assert.deepEqual([first.weight, first.reps], [100, 8]);
  assert.match(first.line, /plan starts at 100 lb × 8 reps/);

  const sets = [1, 2, 3].map((n) => ({ kind: 'working' as const, set_number: n, weight: 100, weight_unit: 'lb' as const, reps: 10 }));
  const up = todayTarget({ reps_min: 8, reps_max: 10, last: { sets } }, 'lb');
  assert.deepEqual([up.weight, up.reps], [110, 8]);
  assert.match(up.line, /weight goes up/);

  assert.equal(todayTarget({ is_bodyweight: true, reps_min: 15 }, 'lb').line, 'First time logging this. Aim for 15 reps.');
  assert.match(todayTarget({ is_bodyweight: true, reps_min: 10, target_weight_lbs: 20 }, 'lb').line, /adds 20 lb for 10 reps/);

  const timed = todayTarget({ is_timed: true, reps_min: 30 }, 'lb');
  assert.deepEqual(timed, { weight: null, reps: 30, line: '' });
});
