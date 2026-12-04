// lib/workouts/exercise-rows.ts
// The one place that turns an exercise sent by a form into a database row, for
// workout templates (workout_template_exercises) and for workout logs
// (workout_log_exercises), and that saves a list of them without replacing rows.
//
// Rows are updated in place by id. A logged exercise owns its per-set rows
// (workout_log_sets, deleted with it), so deleting and re-inserting the exercise
// on every edit would delete the sets with it.
//
// Relative imports keep their ".ts" extension so this file loads under
// `node --test --experimental-strip-types` (it is imported by lib/capture).

import { isLastSetTechnique } from './prescription.ts';

type Input = Record<string, unknown>;

export interface RefSet {
  has(id: unknown): boolean;
}

/** Ids the caller may reference (their own or public), from lib/auth/ownership. */
export interface ExerciseRefs {
  exercises: RefSet;
  equipment: RefSet;
}

/** Columns added by migration 235. Written only when a form sends them. */
export const PRESCRIPTION_KEYS = [
  'reps_min', 'reps_max',
  'rest_sec_min', 'rest_sec_max',
  'warmup_sets_min', 'warmup_sets_max',
  'rpe_early_min', 'rpe_early_max',
  'rpe_last_min', 'rpe_last_max',
  'last_set_technique',
  'substitutions',
] as const;

export const MAX_SUBSTITUTIONS = 4;

export interface Substitution {
  name: string;
  exercise_id: string | null;
}

const asRecord = (value: unknown): Input => (value && typeof value === 'object' ? (value as Input) : {});

function wholeNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

function effort(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 1 && n <= 10 ? Math.round(n * 10) / 10 : null;
}

/** A low and a high value, in order. One value alone is kept where it was given. */
function range(low: number | null, high: number | null): [number | null, number | null] {
  return low != null && high != null && low > high ? [high, low] : [low, high];
}

export function cleanSubstitutions(value: unknown, exercises: RefSet): Substitution[] {
  if (!Array.isArray(value)) return [];
  const out: Substitution[] = [];
  for (const item of value) {
    const sub = asRecord(item);
    const name = typeof sub.name === 'string' ? sub.name.trim().slice(0, 120) : '';
    if (!name) continue;
    out.push({ name, exercise_id: exercises.has(sub.exercise_id) ? (sub.exercise_id as string) : null });
    if (out.length === MAX_SUBSTITUTIONS) break;
  }
  return out;
}

/** True when the form sent at least one prescription field. */
export function hasPrescription(ex: unknown): boolean {
  const row = asRecord(ex);
  return PRESCRIPTION_KEYS.some((key) => row[key] !== undefined);
}

/**
 * The prescription columns, or nothing at all when the form sent none of them.
 * Sending none leaves the columns untouched on update, and keeps forms that do
 * not know about them working before migration 235 is applied.
 */
export function prescriptionColumns(ex: unknown, refs: ExerciseRefs): Input {
  if (!hasPrescription(ex)) return {};
  const row = asRecord(ex);
  const [repsMin, repsMax] = range(wholeNumber(row.reps_min), wholeNumber(row.reps_max));
  const [restMin, restMax] = range(wholeNumber(row.rest_sec_min), wholeNumber(row.rest_sec_max));
  const [warmMin, warmMax] = range(wholeNumber(row.warmup_sets_min), wholeNumber(row.warmup_sets_max));
  const [earlyMin, earlyMax] = range(effort(row.rpe_early_min), effort(row.rpe_early_max));
  const [lastMin, lastMax] = range(effort(row.rpe_last_min), effort(row.rpe_last_max));
  return {
    reps_min: repsMin,
    reps_max: repsMax,
    rest_sec_min: restMin,
    rest_sec_max: restMax,
    warmup_sets_min: warmMin,
    warmup_sets_max: warmMax,
    rpe_early_min: earlyMin,
    rpe_early_max: earlyMax,
    rpe_last_min: lastMin,
    rpe_last_max: lastMax,
    last_set_technique: isLastSetTechnique(row.last_set_technique) ? row.last_set_technique : null,
    substitutions: cleanSubstitutions(row.substitutions, refs.exercises),
  };
}

/**
 * The prescription columns of a row read from the database, for a copy of it.
 * Nothing when the row has none (before migration 235). `keepLinks: false`
 * drops the substitutions' exercise ids, for a copy of another user's workout.
 */
export function copyPrescription(row: unknown, options: { keepLinks?: boolean } = {}): Input {
  const source = asRecord(row);
  if (!hasPrescription(source)) return {};
  const out: Input = {};
  for (const key of PRESCRIPTION_KEYS) out[key] = source[key] ?? null;
  const subs = Array.isArray(source.substitutions) ? source.substitutions : [];
  out.substitutions = subs
    .map((item) => asRecord(item))
    .filter((sub) => typeof sub.name === 'string' && sub.name.trim())
    .slice(0, MAX_SUBSTITUTIONS)
    .map((sub) => ({
      name: (sub.name as string).trim(),
      exercise_id: options.keepLinks === false || typeof sub.exercise_id !== 'string' ? null : sub.exercise_id,
    }));
  return out;
}

/** Every exercise id a list refers to: each row's own, and its substitutions'. */
export function referencedExerciseIds(exercises: readonly unknown[]): unknown[] {
  const ids: unknown[] = [];
  for (const item of exercises) {
    const row = asRecord(item);
    ids.push(row.exercise_id);
    if (Array.isArray(row.substitutions)) {
      for (const sub of row.substitutions) ids.push(asRecord(sub).exercise_id);
    }
  }
  return ids;
}

// Columns both tables share. The expressions match what the routes wrote before
// this file existed, so saved values do not change.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function sharedColumns(ex: any, refs: ExerciseRefs): Input {
  return {
    name: ex.name,
    exercise_id: refs.exercises.has(ex.exercise_id) ? ex.exercise_id : null,
    weight_lbs: ex.weight_lbs ? Number(ex.weight_lbs) : null,
    duration_sec: ex.duration_sec ? Number(ex.duration_sec) : null,
    rest_sec: ex.rest_sec ?? 60,
    notes: ex.notes ?? null,
    equipment_id: refs.equipment.has(ex.equipment_id) ? ex.equipment_id : null,
    is_circuit: ex.is_circuit ?? false,
    is_negative: ex.is_negative ?? false,
    is_isometric: ex.is_isometric ?? false,
    to_failure: ex.to_failure ?? false,
    is_superset: ex.is_superset ?? false,
    superset_group: ex.superset_group ?? null,
    is_balance: ex.is_balance ?? false,
    is_unilateral: ex.is_unilateral ?? false,
    percent_of_max: ex.percent_of_max ?? null,
    rpe: ex.rpe ?? null,
    tempo: ex.tempo || null,
    distance_miles: ex.distance_miles ?? null,
    hold_sec: ex.hold_sec ?? null,
    phase: ex.phase || null,
    is_bodyweight: ex.is_bodyweight ?? false,
    is_timed: ex.is_timed ?? false,
    per_side: ex.per_side ?? false,
  };
}

/**
 * The block_key column (migration 238), only when the caller sent one: a row
 * saved without it keeps its block, and forms that do not know about blocks
 * keep working before the migration is applied. The caller checks that the
 * key names one of the template's blocks (lib/workouts/blocks-server.ts).
 */
function blockKeyColumn(row: Input): Input {
  if (row.block_key === undefined) return {};
  return { block_key: typeof row.block_key === 'string' && row.block_key.trim() ? row.block_key.trim().slice(0, 24) : null };
}

/** Columns for one workout_template_exercises row (no template_id, no sort_order). */
export function templateExerciseColumns(ex: unknown, refs: ExerciseRefs): Input {
  const row = asRecord(ex);
  return {
    ...sharedColumns(row, refs),
    sets: row.sets ?? null,
    reps: row.reps ?? null,
    ...prescriptionColumns(row, refs),
    ...blockKeyColumn(row),
  };
}

/** Columns for one workout_log_exercises row (no log_id, no sort_order). */
export function logExerciseColumns(ex: unknown, refs: ExerciseRefs): Input {
  const row = asRecord(ex);
  const columns: Input = {
    ...sharedColumns(row, refs),
    sets_completed: row.sets_completed ?? null,
    reps_completed: row.reps_completed ?? null,
    side: row.side || null,
    feeling: row.feeling ? Number(row.feeling) : null,
    ...prescriptionColumns(row, refs),
    ...blockKeyColumn(row),
  };
  if (row.sets_planned !== undefined) columns.sets_planned = wholeNumber(row.sets_planned);
  if (row.substituted_for !== undefined) {
    columns.substituted_for =
      typeof row.substituted_for === 'string' && row.substituted_for.trim()
        ? row.substituted_for.trim().slice(0, 120)
        : null;
  }
  return columns;
}

/** The one-line summary columns. Derived from the sets once a row has any. */
export const ROLLUP_KEYS = ['sets_completed', 'reps_completed', 'weight_lbs'] as const;

// ── Saving a list of rows without replacing them ───────────────────────────────

interface QueryResult {
  data?: unknown;
  error: { message: string } | null;
}

/* The small part of the Supabase client this file uses. */
interface RowsTable {
  select(columns: string): { eq(column: string, value: string): PromiseLike<QueryResult> };
  insert(rows: Input[]): PromiseLike<QueryResult>;
  update(values: Input): { eq(column: string, value: string): PromiseLike<QueryResult> };
  delete(): { in(column: string, values: string[]): PromiseLike<QueryResult> };
}

export interface RowsDb {
  from(table: string): unknown;
}

export interface ChildRow {
  /** The row's id when the form loaded it from the database. */
  id?: unknown;
  columns: Input;
}

/**
 * Inserts rows, one request per set of column names: a batch must share its
 * keys, and rows with and without prescription fields do not. Returns the
 * error message, or null when every row was saved.
 */
export async function insertChildRows(db: RowsDb, table: string, rows: readonly Input[]): Promise<string | null> {
  const batches = new Map<string, Input[]>();
  for (const row of rows) {
    const signature = Object.keys(row).sort().join(',');
    batches.set(signature, [...(batches.get(signature) ?? []), row]);
  }
  for (const batch of batches.values()) {
    const res = await (db.from(table) as RowsTable).insert(batch);
    if (res.error) return res.error.message;
  }
  return null;
}

export type SyncResult =
  | { ok: true; updated: number; inserted: number; deleted: number }
  | { ok: false; error: string };

/**
 * Makes the parent's child rows match the list: rows whose id already belongs
 * to the parent are updated, rows without one are inserted, and rows left out
 * are deleted. sort_order follows the list.
 *
 * `protect` names columns to leave alone on particular existing rows (the
 * one-line summary of a logged exercise that has per-set rows).
 */
export async function syncChildRows(
  db: RowsDb,
  table: string,
  parentColumn: string,
  parentId: string,
  rows: readonly ChildRow[],
  protect: { ids: ReadonlySet<string>; keys: readonly string[] } = { ids: new Set(), keys: [] },
): Promise<SyncResult> {
  const tbl = () => db.from(table) as RowsTable;

  const existing = await tbl().select('id').eq(parentColumn, parentId);
  if (existing.error) return { ok: false, error: existing.error.message };
  const existingIds = new Set(
    (Array.isArray(existing.data) ? (existing.data as { id: string }[]) : []).map((r) => r.id),
  );

  const kept = new Set<string>();
  const inserts: Input[] = [];
  let updated = 0;

  for (let i = 0; i < rows.length; i++) {
    const { id, columns } = rows[i];
    const values: Input = { ...columns, sort_order: i };
    if (typeof id === 'string' && existingIds.has(id) && !kept.has(id)) {
      kept.add(id);
      if (protect.ids.has(id)) for (const key of protect.keys) delete values[key];
      const res = await tbl().update(values).eq('id', id);
      if (res.error) return { ok: false, error: res.error.message };
      updated++;
    } else {
      inserts.push({ ...values, [parentColumn]: parentId });
    }
  }

  const insertError = await insertChildRows(db, table, inserts);
  if (insertError) return { ok: false, error: insertError };

  const removed = [...existingIds].filter((id) => !kept.has(id));
  if (removed.length > 0) {
    const res = await tbl().delete().in('id', removed);
    if (res.error) return { ok: false, error: res.error.message };
  }

  return { ok: true, updated, inserted: inserts.length, deleted: removed.length };
}
