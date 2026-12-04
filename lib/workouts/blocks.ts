// lib/workouts/blocks.ts
// Blocks: the way a workout groups exercises that are done together (plan 75).
//
// A template (and a log, as a copy taken when the workout starts) keeps a list
// of blocks in its `blocks` column, and each exercise row names its block with
// `block_key`. An exercise in no block is done as straight sets on its own.
// Round N of an exercise in a block is that exercise's set N, so per-set
// logging, last time, progress and history work the same inside a block.
//
// Pure functions only: no database, no React. Relative imports keep their
// ".ts" extension so this file loads under `node --test --experimental-strip-types`.

export const BLOCK_KINDS = ['straight', 'superset', 'circuit', 'intervals', 'emom', 'amrap'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number];

export interface WorkoutBlock {
  /** Short id, unique within the template: "b1". Exercise rows point at it. */
  key: string;
  label: string | null;
  kind: BlockKind;
  /** Superset, circuit and intervals. */
  rounds: number | null;
  /** Circuit. */
  rest_between_exercises_sec: number | null;
  /** Superset, circuit and intervals. */
  rest_between_rounds_sec: number | null;
  /** Intervals: seconds of work and of rest for each exercise. */
  work_sec: number | null;
  rest_sec: number | null;
  /** EMOM: a new exercise starts every this many seconds (60 = every minute). */
  interval_sec: number | null;
  /** AMRAP and EMOM: how long the block lasts. */
  time_cap_sec: number | null;
  notes: string | null;
}

export const MAX_BLOCKS = 20;
const KEY_PATTERN = /^[A-Za-z0-9_-]{1,24}$/;

export const KIND_LABELS: Record<BlockKind, string> = {
  straight: 'Straight sets',
  superset: 'Superset',
  circuit: 'Circuit',
  intervals: 'Intervals',
  emom: 'EMOM',
  amrap: 'AMRAP',
};

/** One line on what each kind means, for the form and help. */
export const KIND_HELP: Record<BlockKind, string> = {
  straight: 'Each exercise on its own: all its sets, then the next exercise.',
  superset: 'The exercises back to back with no rest, then rest, for a number of rounds.',
  circuit: 'Each exercise in order with a short rest between, then a longer rest, for a number of rounds.',
  intervals: 'Timed: work for a set time, rest for a set time, exercise after exercise, for a number of rounds.',
  emom: 'Every minute on the minute: each interval starts the next exercise, alternating; the time left over is rest.',
  amrap: 'As many rounds as possible: go through the exercises again and again until the time runs out.',
};

/** Which settings a kind uses. */
export const KIND_FIELDS: Record<BlockKind, readonly (keyof WorkoutBlock)[]> = {
  straight: [],
  superset: ['rounds', 'rest_between_rounds_sec'],
  circuit: ['rounds', 'rest_between_exercises_sec', 'rest_between_rounds_sec'],
  intervals: ['rounds', 'work_sec', 'rest_sec', 'rest_between_rounds_sec'],
  emom: ['interval_sec', 'time_cap_sec'],
  amrap: ['time_cap_sec'],
};

/** Starting values when a block of this kind is added or its kind is changed. */
export const KIND_DEFAULTS: Record<BlockKind, Partial<WorkoutBlock>> = {
  straight: {},
  superset: { rounds: 3, rest_between_rounds_sec: 90 },
  circuit: { rounds: 3, rest_between_exercises_sec: 30, rest_between_rounds_sec: 120 },
  intervals: { rounds: 3, work_sec: 40, rest_sec: 20, rest_between_rounds_sec: 60 },
  emom: { interval_sec: 60, time_cap_sec: 600 },
  amrap: { time_cap_sec: 600 },
};

const LIMITS: Record<string, [number, number]> = {
  rounds: [1, 50],
  rest_between_exercises_sec: [0, 900],
  rest_between_rounds_sec: [0, 1800],
  work_sec: [5, 1800],
  rest_sec: [0, 1800],
  interval_sec: [10, 600],
  time_cap_sec: [60, 7200],
};

export function isBlockKind(value: unknown): value is BlockKind {
  return typeof value === 'string' && (BLOCK_KINDS as readonly string[]).includes(value);
}

type Input = Record<string, unknown>;
const asRecord = (value: unknown): Input => (value && typeof value === 'object' ? (value as Input) : {});

function bounded(value: unknown, [low, high]: [number, number]): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(high, Math.max(low, Math.round(n)));
}

function text(value: unknown, max: number): string | null {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null;
}

/** An empty block of a kind, with that kind's starting values. */
export function newBlock(key: string, kind: BlockKind = 'circuit'): WorkoutBlock {
  return cleanBlock({ key, kind, ...KIND_DEFAULTS[kind] }) as WorkoutBlock;
}

/**
 * One block from untrusted input (a form, a file, a stored row), or null when
 * it has no usable key. Settings the kind does not use are cleared; settings it
 * needs and lacks take the kind's starting values.
 */
export function cleanBlock(value: unknown): WorkoutBlock | null {
  const raw = asRecord(value);
  const key = typeof raw.key === 'string' ? raw.key.trim() : '';
  if (!KEY_PATTERN.test(key)) return null;
  const kind: BlockKind = isBlockKind(raw.kind) ? raw.kind : 'circuit';
  const used = new Set<string>(KIND_FIELDS[kind]);
  const defaults = KIND_DEFAULTS[kind] as Input;
  const setting = (field: string): number | null => {
    if (!used.has(field)) return null;
    return bounded(raw[field], LIMITS[field]) ?? (defaults[field] as number | undefined) ?? null;
  };
  return {
    key,
    label: text(raw.label, 80),
    kind,
    rounds: setting('rounds'),
    rest_between_exercises_sec: setting('rest_between_exercises_sec'),
    rest_between_rounds_sec: setting('rest_between_rounds_sec'),
    work_sec: setting('work_sec'),
    rest_sec: setting('rest_sec'),
    interval_sec: setting('interval_sec'),
    time_cap_sec: setting('time_cap_sec'),
    notes: text(raw.notes, 500),
  };
}

/** A list of blocks from untrusted input: bad entries and repeated keys dropped, at most MAX_BLOCKS. */
export function cleanBlocks(value: unknown): WorkoutBlock[] {
  if (!Array.isArray(value)) return [];
  const out: WorkoutBlock[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const block = cleanBlock(item);
    if (!block || seen.has(block.key)) continue;
    seen.add(block.key);
    out.push(block);
    if (out.length === MAX_BLOCKS) break;
  }
  return out;
}

/** The block key to save on an exercise row: kept only when the block exists. */
export function cleanBlockKey(value: unknown, blocks: readonly WorkoutBlock[]): string | null {
  return typeof value === 'string' && blocks.some((b) => b.key === value) ? value : null;
}

/** The next unused key: b1, b2, ... */
export function nextBlockKey(blocks: readonly { key: string }[]): string {
  const used = new Set(blocks.map((b) => b.key));
  for (let i = 1; ; i++) if (!used.has(`b${i}`)) return `b${i}`;
}

// ── Words ─────────────────────────────────────────────────────────────────────────

/** 45 → "45 s", 120 → "2 min", 90 → "1 min 30 s". */
export function formatSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  const min = Math.floor(seconds / 60);
  const sec = seconds % 60;
  return sec === 0 ? `${min} min` : `${min} min ${sec} s`;
}

/** "Circuit · 3 rounds · 30 s between exercises · 2 min between rounds". */
export function blockSummary(block: WorkoutBlock): string {
  const parts: string[] = [KIND_LABELS[block.kind]];
  const rounds = block.rounds ?? 0;
  switch (block.kind) {
    case 'superset':
    case 'circuit':
      if (rounds) parts.push(`${rounds} ${rounds === 1 ? 'round' : 'rounds'}`);
      if (block.kind === 'circuit' && block.rest_between_exercises_sec) parts.push(`${formatSeconds(block.rest_between_exercises_sec)} between exercises`);
      if (block.rest_between_rounds_sec) parts.push(`${formatSeconds(block.rest_between_rounds_sec)} between rounds`);
      break;
    case 'intervals':
      if (rounds) parts.push(`${rounds} ${rounds === 1 ? 'round' : 'rounds'}`);
      if (block.work_sec) parts.push(`${formatSeconds(block.work_sec)} on, ${formatSeconds(block.rest_sec ?? 0)} off`);
      if (block.rest_between_rounds_sec) parts.push(`${formatSeconds(block.rest_between_rounds_sec)} between rounds`);
      break;
    case 'emom': {
      const every = block.interval_sec ?? 60;
      parts.push(every === 60 ? 'every minute' : `every ${formatSeconds(every)}`);
      if (block.time_cap_sec) parts.push(`for ${formatSeconds(block.time_cap_sec)}`);
      break;
    }
    case 'amrap':
      if (block.time_cap_sec) parts.push(formatSeconds(block.time_cap_sec));
      break;
    default:
      break;
  }
  return parts.join(' · ');
}

/** A, B, ... Z, AA, AB ... */
export function letterFor(index: number): string {
  let n = index;
  let out = '';
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

// ── Grouping exercises for display ────────────────────────────────────────────────

export type DisplayItem<T> =
  | { type: 'single'; letter: string; exercise: T; index: number }
  | { type: 'block'; letter: string; block: WorkoutBlock; exercises: { exercise: T; index: number }[] };

/**
 * The exercises as the screen shows them: an exercise in no block (or in a
 * block that no longer exists) stands alone; a block's exercises are gathered
 * where its first exercise is. Each item gets a letter (A, B, ...), so a
 * block's exercises read A1, A2 and a lone exercise reads B1, as printed sheets do.
 */
export function groupForDisplay<T extends { block_key?: string | null }>(
  exercises: readonly T[],
  blocks: readonly WorkoutBlock[],
): DisplayItem<T>[] {
  const byKey = new Map(blocks.map((b) => [b.key, b]));
  const items: DisplayItem<T>[] = [];
  const blockItem = new Map<string, Extract<DisplayItem<T>, { type: 'block' }>>();
  exercises.forEach((exercise, index) => {
    const block = exercise.block_key ? byKey.get(exercise.block_key) : undefined;
    if (!block) {
      items.push({ type: 'single', letter: letterFor(items.length), exercise, index });
      return;
    }
    const existing = blockItem.get(block.key);
    if (existing) {
      existing.exercises.push({ exercise, index });
      return;
    }
    const item: Extract<DisplayItem<T>, { type: 'block' }> = { type: 'block', letter: letterFor(items.length), block, exercises: [{ exercise, index }] };
    blockItem.set(block.key, item);
    items.push(item);
  });
  return items;
}

/** Row index → "A1", "A2", "B1" ... in the order the screen shows them. */
export function exerciseLabels<T extends { block_key?: string | null }>(exercises: readonly T[], blocks: readonly WorkoutBlock[]): string[] {
  const labels: string[] = new Array(exercises.length).fill('');
  for (const item of groupForDisplay(exercises, blocks)) {
    if (item.type === 'single') labels[item.index] = `${item.letter}1`;
    else item.exercises.forEach((e, i) => { labels[e.index] = `${item.letter}${i + 1}`; });
  }
  return labels;
}

/**
 * The rows in display order: a block's exercises next to each other. Saving
 * in this order keeps a template's sort_order matching what the screens show.
 */
export function orderForSave<T extends { block_key?: string | null }>(exercises: readonly T[], blocks: readonly WorkoutBlock[]): T[] {
  return groupForDisplay(exercises, blocks).flatMap((item) =>
    item.type === 'single' ? [item.exercise] : item.exercises.map((e) => e.exercise),
  );
}

// ── Planned sets ──────────────────────────────────────────────────────────────────

/** How many slots an EMOM has: one per interval over its length. */
export function emomSlots(block: WorkoutBlock): number {
  const every = block.interval_sec ?? 60;
  return block.time_cap_sec ? Math.floor(block.time_cap_sec / every) : 0;
}

/**
 * The sets an exercise in a block is planned for: the rounds of a superset,
 * circuit or intervals block; its share of an EMOM's slots (exercises
 * alternate, so with 10 slots and 3 exercises: 4, 3, 3). Null when the block
 * does not decide it (straight sets keep their own; an AMRAP is open-ended).
 */
export function plannedSets(block: WorkoutBlock, exerciseCount: number, index: number): number | null {
  switch (block.kind) {
    case 'superset':
    case 'circuit':
    case 'intervals':
      return block.rounds;
    case 'emom': {
      const slots = emomSlots(block);
      if (exerciseCount < 1 || index < 0 || index >= exerciseCount) return null;
      return index >= slots ? 0 : Math.ceil((slots - index) / exerciseCount);
    }
    default:
      return null;
  }
}

/**
 * Sets each exercise row to the sets its block plans (in place of its own
 * "sets"), for rows of a template. Rows in no block, or in a block that does
 * not decide sets, are returned as they were.
 */
export function applyBlockSets<T extends { block_key?: string | null; sets?: unknown }>(rows: readonly T[], blocks: readonly WorkoutBlock[]): T[] {
  const members = new Map<string, number[]>();
  rows.forEach((row, i) => {
    if (row.block_key && blocks.some((b) => b.key === row.block_key)) {
      members.set(row.block_key, [...(members.get(row.block_key) ?? []), i]);
    }
  });
  return rows.map((row, i) => {
    const block = row.block_key ? blocks.find((b) => b.key === row.block_key) : undefined;
    if (!block) return row;
    const group = members.get(block.key) ?? [];
    const planned = plannedSets(block, group.length, group.indexOf(i));
    return planned == null ? row : { ...row, sets: planned };
  });
}

// ── Running a block ───────────────────────────────────────────────────────────────

/**
 * Where a superset, circuit or AMRAP stands, from how many working sets each
 * of its exercises has saved: the round in progress, the exercise up now
 * (the first one short of that round), and whether the planned rounds are done.
 */
export function roundState(block: WorkoutBlock, counts: readonly number[]): { round: number; exercise: number; done: boolean } {
  if (counts.length === 0) return { round: 1, exercise: 0, done: false };
  const fewest = Math.min(...counts);
  const limit = block.kind === 'amrap' ? null : block.rounds;
  if (limit != null && fewest >= limit) return { round: limit, exercise: counts.length - 1, done: true };
  const round = fewest + 1;
  return { round, exercise: counts.findIndex((c) => c < round), done: false };
}

/**
 * What comes after a set is saved inside a block: the rest (seconds, or null
 * for none) and the exercise to move to. Between exercises of a round a
 * circuit rests its short rest and a superset none; after a round's last
 * exercise comes the rest between rounds.
 */
export function afterSet(
  block: WorkoutBlock,
  before: readonly number[],
  after: readonly number[],
): { restSec: number | null; next: number | null; roundDone: boolean; blockDone: boolean } {
  const was = roundState(block, before);
  const now = roundState(block, after);
  if (now.done) return { restSec: null, next: null, roundDone: true, blockDone: true };
  const roundDone = now.round > was.round;
  const rest = roundDone
    ? block.rest_between_rounds_sec
    : block.kind === 'circuit'
      ? block.rest_between_exercises_sec
      : null;
  return { restSec: rest && rest > 0 ? rest : null, next: now.exercise, roundDone, blockDone: false };
}

export interface ScoredSet {
  kind?: string;
  set_number: number;
  reps: number | null;
}

/**
 * An AMRAP's result: full rounds (every exercise has that set) and the reps of
 * the round that was started but not finished.
 */
export function amrapScore(setsPerExercise: readonly (readonly ScoredSet[])[]): { rounds: number; extraReps: number } {
  if (setsPerExercise.length === 0) return { rounds: 0, extraReps: 0 };
  const working = setsPerExercise.map((sets) => sets.filter((s) => (s.kind ?? 'working') === 'working'));
  let rounds = 0;
  while (working.every((sets) => sets.some((s) => s.set_number === rounds + 1))) rounds++;
  const extraReps = working.reduce(
    (sum, sets) => sum + sets.filter((s) => s.set_number === rounds + 1).reduce((t, s) => t + (s.reps ?? 0), 0),
    0,
  );
  return { rounds, extraReps };
}

/** "5 rounds + 7 reps". */
export function amrapScoreText(score: { rounds: number; extraReps: number }): string {
  const rounds = `${score.rounds} ${score.rounds === 1 ? 'round' : 'rounds'}`;
  return score.extraReps > 0 ? `${rounds} + ${score.extraReps} ${score.extraReps === 1 ? 'rep' : 'reps'}` : rounds;
}

// ── Timers ────────────────────────────────────────────────────────────────────────

export type PhaseKind = 'work' | 'rest' | 'round_rest';

export interface TimerStep {
  kind: PhaseKind;
  /** 1-based. */
  round: number;
  /** Index of the exercise within the block; -1 for an AMRAP's single step. */
  exercise: number;
  seconds: number;
}

/**
 * The timed steps of an intervals, EMOM or AMRAP block, in order. Empty for
 * kinds without a block clock.
 *
 * - Intervals: work and rest for each exercise; after a round's last exercise,
 *   the rest between rounds (or the usual rest when none is set); nothing after
 *   the last round.
 * - EMOM: one step per interval, exercises alternating (minute 1 the first
 *   exercise, minute 2 the second ...).
 * - AMRAP: one step as long as the block.
 */
export function timerSteps(block: WorkoutBlock, exerciseCount: number): TimerStep[] {
  const steps: TimerStep[] = [];
  if (exerciseCount < 1) return steps;
  if (block.kind === 'intervals') {
    const rounds = block.rounds ?? 1;
    const work = block.work_sec ?? 0;
    const rest = block.rest_sec ?? 0;
    for (let r = 1; r <= rounds; r++) {
      for (let i = 0; i < exerciseCount; i++) {
        if (work > 0) steps.push({ kind: 'work', round: r, exercise: i, seconds: work });
        const lastInRound = i === exerciseCount - 1;
        if (!lastInRound) {
          if (rest > 0) steps.push({ kind: 'rest', round: r, exercise: i + 1, seconds: rest });
        } else if (r < rounds) {
          const between = block.rest_between_rounds_sec ?? rest;
          if (between > 0) steps.push({ kind: 'round_rest', round: r + 1, exercise: 0, seconds: between });
        }
      }
    }
  } else if (block.kind === 'emom') {
    const every = block.interval_sec ?? 60;
    const slots = emomSlots(block);
    for (let s = 0; s < slots; s++) {
      steps.push({ kind: 'work', round: Math.floor(s / exerciseCount) + 1, exercise: s % exerciseCount, seconds: every });
    }
  } else if (block.kind === 'amrap' && block.time_cap_sec) {
    steps.push({ kind: 'work', round: 1, exercise: -1, seconds: block.time_cap_sec });
  }
  return steps;
}

export interface TimerPosition {
  /** Null once every step has run. */
  step: TimerStep | null;
  /** Index into the steps. Equal to steps.length when done. */
  index: number;
  /** Whole seconds left in this step, counted up (2.1 s left shows 3). */
  secondsLeft: number;
  totalSeconds: number;
  done: boolean;
}

/** Where a block clock is after `elapsedSec` seconds. */
export function timerPosition(steps: readonly TimerStep[], elapsedSec: number): TimerPosition {
  const totalSeconds = steps.reduce((sum, s) => sum + s.seconds, 0);
  let start = 0;
  for (let i = 0; i < steps.length; i++) {
    const end = start + steps[i].seconds;
    if (elapsedSec < end) {
      return { step: steps[i], index: i, secondsLeft: Math.max(1, Math.ceil(end - Math.max(0, elapsedSec))), totalSeconds, done: false };
    }
    start = end;
  }
  return { step: null, index: steps.length, secondsLeft: 0, totalSeconds, done: true };
}
