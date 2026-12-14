// lib/fitness-import/workouts.ts
// Duplicate checks for workout logs brought in from a file.
//
// Data Hub workouts CSV: a workout's identity is (name, ignoring case, date),
// the same rule the import already uses to group a file's rows into one
// workout. A workout already logged under that name on that day is skipped and
// reported as "already logged". There is deliberately no unique key: logging
// by hand allows two sessions with the same name on one day (a morning and an
// evening walk), so "Import anyway" lets the person add a real second session.
//
// Device-sourced logs (scripts/import-garmin-workouts.mjs now, an in-app
// Garmin import later) carry external_id = the Garmin start-time key (the same
// key trips use) and rely on the unique index from migration 224.
//
// The workouts CSV may carry the same key in an optional external_id column
// (and the start instant in start_time), as the Garmin export converter writes
// them. A workout whose external_id is already stored is skipped whatever its
// name, so a workout renamed in Garmin, or one the script already imported, is
// not added twice; "Import anyway" can't add it (the unique index would refuse).
//
// Relative imports end in `.ts` for the unit tests.

import type { SupabaseClient } from '@supabase/supabase-js';
import { readAllRows } from './db.ts';
import type { PageResult } from './db.ts';

/** "Leg Day" on 2026-10-01 -> "leg day::2026-10-01". */
export function workoutIdentity(name: string, date: string): string {
  return `${name.trim().toLowerCase()}::${date}`;
}

export interface WorkoutGroupLike {
  name: string;
  date: string;
}

export interface ExistingWorkout {
  id: string;
  name: string;
  date: string;
}

export interface WorkoutSplit<T> {
  toInsert: T[];
  /** Groups already logged under the same name that day (skipped unless allowRepeats). */
  alreadyLogged: T[];
}

/** Splits the file's workouts into new ones and ones already logged. Pure. */
export function splitLoggedWorkouts<T extends WorkoutGroupLike>(
  groups: readonly T[],
  existing: readonly ExistingWorkout[],
  allowRepeats: boolean,
): WorkoutSplit<T> {
  const logged = new Set(existing.map((log) => workoutIdentity(log.name, log.date)));
  const toInsert: T[] = [];
  const alreadyLogged: T[] = [];
  for (const group of groups) {
    if (logged.has(workoutIdentity(group.name, group.date))) {
      alreadyLogged.push(group);
      if (allowRepeats) toInsert.push(group);
    } else {
      toInsert.push(group);
    }
  }
  return { toInsert, alreadyLogged };
}

/** Every workout log between two dates (inclusive), read page by page. */
export async function loadLoggedWorkouts(
  db: SupabaseClient,
  userId: string,
  from: string,
  to: string,
): Promise<ExistingWorkout[]> {
  return readAllRows<ExistingWorkout>('read the workouts already logged', (start, end) =>
    db
      .from('workout_logs')
      .select('id, name, date')
      .eq('user_id', userId)
      .gte('date', from)
      .lte('date', to)
      .order('id', { ascending: true })
      .range(start, end) as unknown as PageResult<ExistingWorkout>,
  );
}

export function describeWorkoutCounts(
  counts: { inserted: number; already_logged: number; imported_anyway: number; invalid: number },
  dryRun: boolean,
): string {
  const parts = [`${counts.inserted} ${counts.inserted === 1 ? 'workout' : 'workouts'} ${dryRun ? 'to add' : 'added'}`];
  if (counts.already_logged > 0) {
    parts.push(
      counts.imported_anyway > 0
        ? `${counts.already_logged} already logged that day (${dryRun ? 'will be imported' : 'imported'} anyway)`
        : `${counts.already_logged} already logged that day (skipped)`,
    );
  }
  if (counts.invalid > 0) parts.push(`${counts.invalid} unreadable ${counts.invalid === 1 ? 'row' : 'rows'}`);
  return parts.join(' · ');
}

/** Longest external_id the CSV import accepts. */
export const MAX_EXTERNAL_ID_LENGTH = 200;

/** An optional external_id cell: trimmed; null when blank or longer than MAX_EXTERNAL_ID_LENGTH. */
export function cleanExternalId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  return value && value.length <= MAX_EXTERNAL_ID_LENGTH ? value : null;
}

/**
 * An optional start_time cell -> an ISO instant, or null. Only a stamp with a
 * zone (Z or +hh:mm) is read: without one the instant is unknown.
 */
export function cleanStartTime(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value) || !/(Z|[+-]\d{2}:?\d{2})$/.test(value)) return null;
  const ms = Date.parse(value.replace(' ', 'T'));
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** Splits the file's workouts into those whose external_id is already stored and the rest. Pure. */
export function splitStoredExternalIds<T extends { external_id?: string | null }>(
  groups: readonly T[],
  storedIds: ReadonlySet<string>,
): { fresh: T[]; stored: T[] } {
  const fresh: T[] = [];
  const stored: T[] = [];
  for (const group of groups) {
    if (group.external_id && storedIds.has(group.external_id)) stored.push(group);
    else fresh.push(group);
  }
  return { fresh, stored };
}
