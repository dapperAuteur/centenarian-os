// lib/workouts/session-shape.ts
// Per-set workout sessions, the parts that need no database: checking a set a
// client sends, turning a template's exercises into a new log's exercises,
// finding what was done last time, and summarizing sessions for history graphs.
//
// Relative imports keep their ".ts" extension so this file loads under
// `node --test --experimental-strip-types`.

import {
  convertWeight,
  isLastSetTechnique,
  topSet,
  volumeLb,
  workingSets,
  type PerformedSet,
  type WeightUnit,
} from './prescription.ts';
import { copyPrescription, hasPrescription } from './exercise-rows.ts';

type Input = Record<string, unknown>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const asRecord = (value: unknown): Input => (value && typeof value === 'object' ? (value as Input) : {});

export const MAX_SETS_PER_EXERCISE = 30;
export const SET_KINDS = ['warmup', 'working'] as const;
export type SetKind = (typeof SET_KINDS)[number];

/** One workout_log_sets row, without its id and owner. */
export interface SetValues {
  log_exercise_id: string;
  kind: SetKind;
  set_number: number;
  weight: number | null;
  weight_unit: WeightUnit;
  reps: number | null;
  duration_sec: number | null;
  rpe: number | null;
  technique: string | null;
  extra_reps: number | null;
  notes: string | null;
  completed_at: string | null;
}

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

function optionalNumber(value: unknown, min: number, max: number, whole: boolean): number | null | 'bad' {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < min || n > max) return 'bad';
  return whole ? Math.round(n) : Math.round(n * 100) / 100;
}

/**
 * Checks one set sent by the workout screen. `completed` (default true) stamps
 * the set as done now; false saves the numbers without marking it done.
 */
export function parseSetInput(body: unknown, now: Date = new Date()): Parsed<SetValues> {
  const input = asRecord(body);
  const fail = (error: string): Parsed<SetValues> => ({ ok: false, error });

  if (typeof input.log_exercise_id !== 'string' || !UUID.test(input.log_exercise_id)) {
    return fail('This set is not attached to an exercise. Reload the workout and try again.');
  }
  const kind = (input.kind ?? 'working') as SetKind;
  if (!SET_KINDS.includes(kind)) return fail('A set is either a warm-up set or a working set.');

  const setNumber = Number(input.set_number);
  if (!Number.isInteger(setNumber) || setNumber < 1 || setNumber > MAX_SETS_PER_EXERCISE) {
    return fail(`The set number must be between 1 and ${MAX_SETS_PER_EXERCISE}.`);
  }
  const unit = (input.weight_unit ?? 'lb') as WeightUnit;
  if (unit !== 'lb' && unit !== 'kg') return fail('Weight is in pounds (lb) or kilograms (kg).');

  const weight = optionalNumber(input.weight, 0, 5000, false);
  if (weight === 'bad') return fail('Enter the weight as a number of 0 or more.');
  const reps = optionalNumber(input.reps, 0, 1000, true);
  if (reps === 'bad') return fail('Enter the reps as a whole number of 0 or more.');
  const duration = optionalNumber(input.duration_sec, 0, 86400, true);
  if (duration === 'bad') return fail('Enter the time in seconds.');
  const extra = optionalNumber(input.extra_reps, 0, 1000, true);
  if (extra === 'bad') return fail('Enter the extra reps as a whole number of 0 or more.');
  const rpe = optionalNumber(input.rpe, 1, 10, false);
  if (rpe === 'bad') return fail('Effort (RPE) is a number from 1 to 10.');

  if (weight === null && reps === null && duration === null) {
    return fail('Enter the reps, the weight or the time for this set.');
  }

  const notes = typeof input.notes === 'string' && input.notes.trim() ? input.notes.trim().slice(0, 500) : null;
  return {
    ok: true,
    value: {
      log_exercise_id: input.log_exercise_id.toLowerCase(),
      kind,
      set_number: setNumber,
      weight,
      weight_unit: unit,
      reps,
      duration_sec: duration,
      rpe: rpe === null ? null : Math.round(rpe * 10) / 10,
      technique: isLastSetTechnique(input.technique) ? input.technique : null,
      extra_reps: extra,
      notes,
      completed_at: input.completed === false ? null : now.toISOString(),
    },
  };
}

/**
 * A template's exercise, as the input for the logged exercise a new session
 * starts with. Nothing is marked done: the three summary columns stay empty
 * until sets are saved. A template with one rep target and no range gets that
 * target as both ends of the range, so the screen has something to aim at.
 */
export function templateRowToLogInput(templateRow: unknown): Input {
  const row = asRecord(templateRow);
  const prescription: Input = hasPrescription(row) ? copyPrescription(row) : {};
  if (prescription.reps_min == null && prescription.reps_max == null && row.reps != null) {
    prescription.reps_min = row.reps;
    prescription.reps_max = row.reps;
  }
  if (prescription.rest_sec_min == null && prescription.rest_sec_max == null && row.rest_sec != null) {
    prescription.rest_sec_min = row.rest_sec;
    prescription.rest_sec_max = row.rest_sec;
  }
  if (!('substitutions' in prescription)) prescription.substitutions = [];
  if (!('last_set_technique' in prescription)) prescription.last_set_technique = null;
  return {
    name: row.name,
    exercise_id: row.exercise_id ?? null,
    equipment_id: row.equipment_id ?? null,
    duration_sec: row.duration_sec ?? null,
    rest_sec: row.rest_sec ?? 60,
    notes: null,
    is_circuit: row.is_circuit ?? false,
    is_negative: row.is_negative ?? false,
    is_isometric: row.is_isometric ?? false,
    to_failure: row.to_failure ?? false,
    is_superset: row.is_superset ?? false,
    superset_group: row.superset_group ?? null,
    is_balance: row.is_balance ?? false,
    is_unilateral: row.is_unilateral ?? false,
    percent_of_max: row.percent_of_max ?? null,
    rpe: row.rpe ?? null,
    tempo: row.tempo ?? null,
    distance_miles: row.distance_miles ?? null,
    hold_sec: row.hold_sec ?? null,
    phase: row.phase ?? null,
    is_bodyweight: row.is_bodyweight ?? false,
    is_timed: row.is_timed ?? false,
    per_side: row.per_side ?? false,
    sets_completed: null,
    reps_completed: null,
    weight_lbs: null,
    ...prescription,
    sets_planned: row.sets ?? null,
  };
}

// ── Last time ───────────────────────────────────────────────────────────────────

export interface LoggedSet extends PerformedSet {
  kind: SetKind;
  set_number: number;
  weight_unit: WeightUnit;
  rpe?: number | null;
  extra_reps?: number | null;
  /** Timed sets (holds, carries) record seconds, not reps. */
  duration_sec?: number | null;
}

/** A logged exercise from an earlier workout that might be "last time". */
export interface PriorExercise {
  log_exercise_id: string;
  log_id: string;
  log_name: string;
  date: string;
  /** Tie-break for two workouts on one date. */
  started_at?: string | null;
  name: string;
  exercise_id: string | null;
  sets_completed: number | null;
  reps_completed: number | null;
  weight_lbs: number | null;
  sets: LoggedSet[];
}

export interface LastSession {
  log_id: string;
  log_name: string;
  date: string;
  sets: LoggedSet[];
  /** True when the workout was logged as one line, so every set is the same. */
  from_summary: boolean;
}

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The same movement: by library exercise when both have one, otherwise by name. */
export function sameExercise(
  a: { name: string; exercise_id: string | null },
  b: { name: string; exercise_id: string | null },
): boolean {
  return a.exercise_id && b.exercise_id ? a.exercise_id === b.exercise_id : sameName(a.name, b.name);
}

/** Sets for an exercise that was logged as one line: N equal sets. */
export function setsFromSummary(prior: Pick<PriorExercise, 'sets_completed' | 'reps_completed' | 'weight_lbs'>): LoggedSet[] {
  const count = Math.min(prior.sets_completed ?? (prior.reps_completed != null ? 1 : 0), MAX_SETS_PER_EXERCISE);
  if (count <= 0 || prior.reps_completed == null) return [];
  return Array.from({ length: count }, (_, i) => ({
    kind: 'working' as const,
    set_number: i + 1,
    weight: prior.weight_lbs,
    weight_unit: 'lb' as const,
    reps: prior.reps_completed,
  }));
}

/**
 * The most recent earlier time this exercise was done, with numbers in it.
 * Matched by library exercise when both have one, otherwise by name.
 */
export function findLastSession(
  exercise: { name: string; exercise_id: string | null },
  priors: readonly PriorExercise[],
): LastSession | null {
  let best: { prior: PriorExercise; sets: LoggedSet[]; fromSummary: boolean } | null = null;
  for (const prior of priors) {
    if (!sameExercise(exercise, prior)) continue;
    const logged = prior.sets.filter((s) => s.kind === 'working' && (s.reps != null || s.duration_sec != null));
    const sets = logged.length > 0 ? prior.sets : setsFromSummary(prior);
    if (sets.length === 0) continue;
    const newer =
      !best ||
      prior.date > best.prior.date ||
      (prior.date === best.prior.date && (prior.started_at ?? '') > (best.prior.started_at ?? ''));
    if (newer) best = { prior, sets, fromSummary: logged.length === 0 };
  }
  if (!best) return null;
  return {
    log_id: best.prior.log_id,
    log_name: best.prior.log_name,
    date: best.prior.date,
    sets: [...best.sets].sort((a, b) => (a.kind === b.kind ? a.set_number - b.set_number : a.kind === 'warmup' ? -1 : 1)),
    from_summary: best.fromSummary,
  };
}

// ── History ─────────────────────────────────────────────────────────────────────

export interface HistoryPoint {
  date: string;
  log_id: string;
  log_name: string;
  /** Heaviest working set, in the unit asked for. Null for bodyweight work. */
  top_weight: number | null;
  top_reps: number | null;
  /** Weight times reps over the working sets, in the unit asked for. */
  volume: number;
  working_sets: number;
  total_reps: number;
  from_summary: boolean;
}

/** One point on an exercise's history graph, or null when nothing was recorded. */
export function historyPoint(prior: PriorExercise, unit: WeightUnit): HistoryPoint | null {
  const logged = workingSets(prior.sets);
  const sets = logged.length > 0 ? prior.sets : setsFromSummary(prior);
  const done = workingSets(sets);
  if (done.length === 0) return null;
  const top = topSet(done);
  const topWeight = top?.weight == null ? null : convertWeight(top.weight, top.weight_unit ?? 'lb', unit);
  return {
    date: prior.date,
    log_id: prior.log_id,
    log_name: prior.log_name,
    top_weight: topWeight == null ? null : Math.round(topWeight * 10) / 10,
    top_reps: top?.reps ?? null,
    volume: Math.round(convertWeight(volumeLb(done), 'lb', unit)),
    working_sets: done.length,
    total_reps: done.reduce((sum, s) => sum + (s.reps ?? 0), 0),
    from_summary: logged.length === 0,
  };
}

/** Points for one exercise, oldest first. Two workouts on a date stay two points. */
export function exerciseHistory(priors: readonly PriorExercise[], unit: WeightUnit): HistoryPoint[] {
  return priors
    .map((prior) => ({ prior, point: historyPoint(prior, unit) }))
    .filter((x): x is { prior: PriorExercise; point: HistoryPoint } => x.point !== null)
    .sort((a, b) =>
      a.prior.date === b.prior.date
        ? (a.prior.started_at ?? '').localeCompare(b.prior.started_at ?? '')
        : a.prior.date.localeCompare(b.prior.date))
    .map((x) => x.point);
}

/** The Monday of the week a YYYY-MM-DD date falls in, as YYYY-MM-DD. */
export function weekStart(date: string): string {
  const d = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - sinceMonday);
  return d.toISOString().slice(0, 10);
}

export interface WeekTotal {
  week_start: string;
  workouts: number;
  working_sets: number;
  volume: number;
}

/**
 * Totals per week (Monday to Sunday) for the weeks ending with `today`'s week,
 * oldest first. Weeks with no workout are included with zeros, so a gap shows.
 */
export function weeklyTotals(
  points: readonly { date: string; log_id: string; working_sets: number; volume: number }[],
  weeks: number,
  today: string,
): WeekTotal[] {
  const last = weekStart(today);
  const starts: string[] = [];
  const cursor = new Date(`${last}T00:00:00Z`);
  cursor.setUTCDate(cursor.getUTCDate() - 7 * (weeks - 1));
  for (let i = 0; i < weeks; i++) {
    starts.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }
  const totals = new Map<string, WeekTotal & { logs: Set<string> }>(
    starts.map((s) => [s, { week_start: s, workouts: 0, working_sets: 0, volume: 0, logs: new Set<string>() }]),
  );
  for (const point of points) {
    const bucket = totals.get(weekStart(point.date));
    if (!bucket) continue;
    bucket.logs.add(point.log_id);
    bucket.working_sets += point.working_sets;
    bucket.volume += point.volume;
  }
  return starts.map((s) => {
    const t = totals.get(s)!;
    return { week_start: t.week_start, workouts: t.logs.size, working_sets: t.working_sets, volume: Math.round(t.volume) };
  });
}
