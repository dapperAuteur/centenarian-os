// tests/unit/workout-blocks.test.ts
// Run: npm run test:unit
//
// Workout blocks (lib/workouts/blocks.ts): cleaning input, labels, planned
// sets, round-by-round progress, the AMRAP score and the block clocks.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  afterSet,
  amrapScore,
  amrapScoreText,
  applyBlockSets,
  blockSummary,
  cleanBlockKey,
  cleanBlocks,
  exerciseLabels,
  groupForDisplay,
  letterFor,
  newBlock,
  nextBlockKey,
  orderForSave,
  plannedSets,
  roundState,
  timerPosition,
  timerSteps,
  type WorkoutBlock,
} from '../../lib/workouts/blocks.ts';

const block = (over: Partial<WorkoutBlock>): WorkoutBlock => ({ ...newBlock('b1', over.kind ?? 'circuit'), ...over });

test('cleanBlocks keeps good blocks, clears settings a kind does not use, fills what it needs', () => {
  const blocks = cleanBlocks([
    { key: 'b1', kind: 'circuit', rounds: '4', rest_between_exercises_sec: 30, work_sec: 40, label: '  Upper  ' },
    { key: 'b1', kind: 'amrap' },
    { key: 'bad key!', kind: 'emom' },
    { key: 'b2', kind: 'amrap', time_cap_sec: 5 },
    { key: 'b3', kind: 'nonsense', rounds: 999 },
    'not an object',
  ]);
  assert.deepEqual(blocks.map((b) => b.key), ['b1', 'b2', 'b3']);
  assert.equal(blocks[0].rounds, 4);
  assert.equal(blocks[0].work_sec, null, 'a circuit has no work time');
  assert.equal(blocks[0].rest_between_rounds_sec, 120, 'missing setting takes the default');
  assert.equal(blocks[0].label, 'Upper');
  assert.equal(blocks[1].time_cap_sec, 60, 'held to the lower limit');
  assert.equal(blocks[2].kind, 'circuit', 'an unknown kind reads as a circuit');
  assert.equal(blocks[2].rounds, 50, 'held to the upper limit');
  assert.deepEqual(cleanBlocks('x'), []);
});

test('block keys: only existing blocks, and the next free key', () => {
  const blocks = [block({ key: 'b1' }), block({ key: 'b3' })];
  assert.equal(cleanBlockKey('b3', blocks), 'b3');
  assert.equal(cleanBlockKey('b2', blocks), null);
  assert.equal(cleanBlockKey(7, blocks), null);
  assert.equal(nextBlockKey(blocks), 'b2');
  assert.equal(nextBlockKey([]), 'b1');
});

test('summaries read the way a sheet does', () => {
  assert.equal(blockSummary(block({ kind: 'circuit', rounds: 3, rest_between_exercises_sec: 30, rest_between_rounds_sec: 120 })), 'Circuit · 3 rounds · 30 s between exercises · 2 min between rounds');
  assert.equal(blockSummary(block({ kind: 'superset', rounds: 1, rest_between_rounds_sec: 90 })), 'Superset · 1 round · 1 min 30 s between rounds');
  assert.equal(blockSummary(newBlock('b1', 'intervals')), 'Intervals · 3 rounds · 40 s on, 20 s off · 1 min between rounds');
  assert.equal(blockSummary(newBlock('b1', 'emom')), 'EMOM · every minute · for 10 min');
  assert.equal(blockSummary(newBlock('b1', 'amrap')), 'AMRAP · 10 min');
  assert.equal(blockSummary(newBlock('b1', 'straight')), 'Straight sets');
});

test('letters and labels: a block reads A1, A2; a lone exercise B1; a block is gathered at its first exercise', () => {
  assert.deepEqual([0, 1, 25, 26, 27].map(letterFor), ['A', 'B', 'Z', 'AA', 'AB']);
  const blocks = [block({ key: 'b1' })];
  const rows = [{ block_key: 'b1', n: 'push' }, { block_key: null, n: 'plank' }, { block_key: 'b1', n: 'row' }, { block_key: 'gone', n: 'curl' }];
  assert.deepEqual(exerciseLabels(rows, blocks), ['A1', 'B1', 'A2', 'C1']);
  const items = groupForDisplay(rows, blocks);
  assert.equal(items.length, 3);
  assert.deepEqual(orderForSave(rows, blocks).map((r) => r.n), ['push', 'row', 'plank', 'curl']);
});

test('planned sets: rounds, an EMOM shared by alternating exercises, nothing for AMRAP', () => {
  assert.equal(plannedSets(block({ kind: 'circuit', rounds: 4 }), 3, 2), 4);
  const emom = block({ kind: 'emom', interval_sec: 60, time_cap_sec: 600 });
  assert.deepEqual([0, 1, 2].map((i) => plannedSets(emom, 3, i)), [4, 3, 3]);
  assert.deepEqual([0, 1].map((i) => plannedSets(block({ kind: 'emom', interval_sec: 60, time_cap_sec: 60 }), 2, i)), [1, 0]);
  assert.equal(plannedSets(newBlock('b1', 'amrap'), 2, 0), null);
  assert.equal(plannedSets(newBlock('b1', 'straight'), 2, 0), null);

  const rows = applyBlockSets(
    [{ block_key: 'b1', sets: 1 }, { block_key: null, sets: 5 }, { block_key: 'b1', sets: 9 }],
    [block({ key: 'b1', kind: 'superset', rounds: 3 })],
  );
  assert.deepEqual(rows.map((r) => r.sets), [3, 5, 3]);
});

test('round by round: the round in progress and who is up', () => {
  const circuit = block({ kind: 'circuit', rounds: 3 });
  assert.deepEqual(roundState(circuit, [0, 0, 0]), { round: 1, exercise: 0, done: false });
  assert.deepEqual(roundState(circuit, [1, 1, 0]), { round: 1, exercise: 2, done: false });
  assert.deepEqual(roundState(circuit, [2, 1, 1]), { round: 2, exercise: 1, done: false });
  assert.equal(roundState(circuit, [3, 3, 3]).done, true);
  assert.equal(roundState(newBlock('b1', 'amrap'), [9, 9]).done, false, 'an AMRAP has no planned end');
});

test('after a set: short rest inside a circuit round, none in a superset, the round rest after the last', () => {
  const circuit = block({ kind: 'circuit', rounds: 2, rest_between_exercises_sec: 30, rest_between_rounds_sec: 120 });
  assert.deepEqual(afterSet(circuit, [0, 0], [1, 0]), { restSec: 30, next: 1, roundDone: false, blockDone: false });
  assert.deepEqual(afterSet(circuit, [1, 0], [1, 1]), { restSec: 120, next: 0, roundDone: true, blockDone: false });
  assert.deepEqual(afterSet(circuit, [2, 1], [2, 2]), { restSec: null, next: null, roundDone: true, blockDone: true });
  const superset = block({ kind: 'superset', rounds: 3, rest_between_rounds_sec: 90 });
  assert.equal(afterSet(superset, [0, 0], [1, 0]).restSec, null);
  assert.equal(afterSet(superset, [1, 0], [1, 1]).restSec, 90);
});

test('AMRAP score: full rounds plus the reps of the unfinished one', () => {
  const score = amrapScore([
    [{ set_number: 1, reps: 10 }, { set_number: 2, reps: 10 }, { set_number: 3, reps: 6 }],
    [{ set_number: 1, reps: 15 }, { set_number: 2, reps: 15 }, { kind: 'warmup', set_number: 3, reps: 99 }],
  ]);
  assert.deepEqual(score, { rounds: 2, extraReps: 6 });
  assert.equal(amrapScoreText(score), '2 rounds + 6 reps');
  assert.equal(amrapScoreText({ rounds: 1, extraReps: 0 }), '1 round');
  assert.deepEqual(amrapScore([]), { rounds: 0, extraReps: 0 });
});

test('intervals clock: work, rest, the round rest, nothing after the last round', () => {
  const steps = timerSteps(block({ kind: 'intervals', rounds: 2, work_sec: 40, rest_sec: 20, rest_between_rounds_sec: 60 }), 2);
  assert.deepEqual(steps.map((s) => `${s.kind}:${s.round}:${s.exercise}:${s.seconds}`), [
    'work:1:0:40', 'rest:1:1:20', 'work:1:1:40', 'round_rest:2:0:60',
    'work:2:0:40', 'rest:2:1:20', 'work:2:1:40',
  ]);
  const at = timerPosition(steps, 41.5);
  assert.equal(at.step?.kind, 'rest');
  assert.equal(at.secondsLeft, 19);
  assert.equal(at.totalSeconds, 260);
  assert.equal(timerPosition(steps, 260).done, true);
});

test('EMOM clock alternates exercises each interval; AMRAP is one step', () => {
  const steps = timerSteps(block({ kind: 'emom', interval_sec: 60, time_cap_sec: 240 }), 2);
  assert.deepEqual(steps.map((s) => `${s.round}:${s.exercise}`), ['1:0', '1:1', '2:0', '2:1']);
  assert.equal(timerPosition(steps, 61).step?.exercise, 1);
  assert.deepEqual(timerSteps(newBlock('b1', 'amrap'), 3), [{ kind: 'work', round: 1, exercise: -1, seconds: 600 }]);
  assert.deepEqual(timerSteps(newBlock('b1', 'circuit'), 3), [], 'a circuit has no block clock');
  assert.deepEqual(timerSteps(newBlock('b1', 'emom'), 0), []);
});
