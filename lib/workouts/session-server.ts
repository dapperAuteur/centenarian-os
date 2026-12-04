// lib/workouts/session-server.ts
// Database work for per-set workout sessions. The routes under
// app/api/workouts/logs and app/api/workouts/history stay thin and call these.
//
// Every function takes the id of the user whose workouts are read or written
// and filters by it: the routes use the service-role client, which bypasses
// row-level security.

import type { SupabaseClient } from '@supabase/supabase-js';
import { checkOwned, ownedIds, isUuid } from '@/lib/auth/ownership';
import { insertChildRows, logExerciseColumns, referencedExerciseIds } from './exercise-rows';
import { ownedProgramDay } from './program-server';
import { storedBlocks } from './blocks-server';
import { loadTemplateSource, type TemplateSource } from './source-server';
import { rollupSets, type WeightUnit } from './prescription';
import {
  exerciseHistory,
  findLastSession,
  historyPoint,
  parseSetInput,
  sameExercise,
  templateRowToLogInput,
  periodTotals,
  sessionTotals,
  MAX_SETS_PER_EXERCISE,
  type HistoryPoint,
  type LastSession,
  type LoggedSet,
  type PriorExercise,
  type PeriodBucket,
  type PeriodTotal,
  type SessionTotal,
} from './session-shape';

type Row = Record<string, unknown>;

export type Outcome<T> = { ok: true; value: T } | { ok: false; status: 400 | 403 | 404 | 409 | 500; error: string; code?: string };

const fail = <T>(status: 400 | 404 | 409 | 500, error: string, code?: string): Outcome<T> => ({ ok: false, status, error, code });

export const NOT_READY_MESSAGE =
  'Per-set logging is not switched on yet: its database update (migration 235) has not been applied. You can still log this workout with Quick Log.';

const ID_CHUNK = 100;
/** Most workouts a history graph reads. */
const HISTORY_LOG_LIMIT = 10000;

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** True once migration 235 is applied. */
export async function perSetReady(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from('workout_log_sets').select('id').limit(1);
  return !error;
}

export async function loadWeightUnit(db: SupabaseClient, userId: string): Promise<WeightUnit> {
  // Before migration 235 the column does not exist: the read fails and pounds is used.
  const { data } = await db.from('profiles').select('weight_unit').eq('id', userId).maybeSingle();
  return (data as { weight_unit?: string } | null)?.weight_unit === 'kg' ? 'kg' : 'lb';
}

export async function saveWeightUnit(db: SupabaseClient, userId: string, unit: unknown): Promise<Outcome<{ weight_unit: WeightUnit }>> {
  if (unit !== 'lb' && unit !== 'kg') return fail(400, 'Choose pounds (lb) or kilograms (kg).');
  const { error } = await db.from('profiles').update({ weight_unit: unit }).eq('id', userId);
  if (error) return fail(409, NOT_READY_MESSAGE, 'per_set_not_ready');
  return { ok: true, value: { weight_unit: unit } };
}

// ── Starting a session ──────────────────────────────────────────────────────────

/**
 * Creates a workout log that is in progress: started now, nothing marked done.
 * From a template, each of its exercises becomes a logged exercise carrying the
 * plan (ranges, technique, substitutions, planned sets).
 */
export async function startSession(
  db: SupabaseClient,
  userId: string,
  input: { template_id?: unknown; name?: unknown; date?: unknown; program_day_id?: unknown },
): Promise<Outcome<{ id: string }>> {
  if (!(await perSetReady(db))) return fail(409, NOT_READY_MESSAGE, 'per_set_not_ready');

  // A day of one of the user's programs: its template is the plan, and the log is linked to the day.
  let programDay: Exclude<Awaited<ReturnType<typeof ownedProgramDay>>, 'failed'> = null;
  if (input.program_day_id != null && input.program_day_id !== '') {
    const found = await ownedProgramDay(db, userId, input.program_day_id);
    if (found === 'failed') return fail(500, 'Could not start the workout');
    if (!found) return fail(404, 'That program day was not found.');
    programDay = found;
    input = { ...input, template_id: found.template_id ?? undefined };
  }
  const day = programDay;

  let template: Row | null = null;
  if (input.template_id != null && input.template_id !== '') {
    const allowed = await checkOwned(db, userId, 'workout_templates', input.template_id, { allowPublic: true });
    if (allowed.failed) return fail(500, 'Could not start the workout');
    if (!allowed.allowed) return fail(404, 'That workout template was not found.');
    const { data, error } = await db
      .from('workout_templates')
      // '*' so the blocks column (migration 238) comes along once it exists.
      .select('*, workout_template_exercises(*)')
      .eq('id', input.template_id as string)
      .maybeSingle();
    if (error) return fail(500, 'Could not start the workout');
    template = data as Row | null;
    if (!template) return fail(404, 'That workout template was not found.');
  }

  const dayName = day ? `${day.label || (template?.name as string | undefined) || 'Workout'} (week ${day.week_number}, day ${day.day_number})` : null;
  const name = (typeof input.name === 'string' && input.name.trim()) || dayName || (template?.name as string | undefined) || 'Workout';
  const date = typeof input.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.date)
    ? input.date
    : new Date().toISOString().slice(0, 10);

  const templateRows = ((template?.workout_template_exercises as Row[] | undefined) ?? [])
    .slice()
    .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0));
  const inputs = templateRows.map(templateRowToLogInput);
  const templateBlocks = storedBlocks(template);

  // A public template can hold its author's exercise and equipment ids. Each is
  // kept only when this user may reference it, as when logging a workout.
  const [exerciseRefs, equipmentRefs] = await Promise.all([
    ownedIds(db, userId, 'exercises', referencedExerciseIds(inputs), { allowPublic: true }),
    ownedIds(db, userId, 'equipment', inputs.map((i) => i.equipment_id), { allowPublic: true }),
  ]);
  if (exerciseRefs.failed || equipmentRefs.failed) return fail(500, 'Could not start the workout');

  const { data: log, error: logError } = await db
    .from('workout_logs')
    .insert({
      user_id: userId,
      template_id: template ? (template.id as string) : null,
      name: name.slice(0, 200),
      date,
      started_at: new Date().toISOString(),
      purpose: Array.isArray(template?.purpose) ? template.purpose : [],
      ...(day ? { program_day_id: day.id } : {}),
      // The template's blocks, copied so later edits to the template leave this workout as it was.
      ...(templateBlocks.length > 0 ? { blocks: templateBlocks } : {}),
    })
    .select('id')
    .maybeSingle();
  if (logError || !log) return fail(500, 'Could not start the workout');
  const logId = (log as { id: string }).id;

  if (inputs.length > 0) {
    const refs = { exercises: exerciseRefs, equipment: equipmentRefs };
    const ownTemplate = template?.user_id === userId;
    const rows = inputs.map((ex, i) => ({
      ...logExerciseColumns(ex, refs),
      // The link back to the plan is kept only for the user's own template.
      template_exercise_id: ownTemplate ? (templateRows[i].id as string) : null,
      log_id: logId,
      sort_order: i,
    }));
    const insertError = await insertChildRows(db, 'workout_log_exercises', rows);
    if (insertError) {
      await db.from('workout_logs').delete().eq('id', logId).eq('user_id', userId);
      return fail(500, 'Could not start the workout');
    }
  }

  // The program's calendar starts with its first workout (migration 240).
  // Before 240 the column does not exist and the update fails quietly.
  if (day) {
    await db
      .from('workout_programs')
      .update({ started_on: date })
      .eq('id', day.program_id)
      .eq('user_id', userId)
      .is('started_on', null)
      .then(() => undefined, () => undefined);
  }

  if (template && template.user_id === userId) {
    await db
      .from('workout_templates')
      .update({ use_count: Number(template.use_count ?? 0) + 1 })
      .eq('id', template.id as string)
      .eq('user_id', userId);
  }
  return { ok: true, value: { id: logId } };
}

// ── Reading earlier workouts ────────────────────────────────────────────────────

interface LogRef {
  id: string;
  name: string;
  date: string;
  started_at: string | null;
  template_id?: string | null;
  duration_min?: number | null;
  overall_feeling?: number | null;
}

/** The most rows one PostgREST read returns; longer reads go page by page. */
const PAGE = 1000;

async function loadLogRefs(
  db: SupabaseClient,
  userId: string,
  options: { onOrBefore?: string; onOrAfter?: string; excludeId?: string; templateId?: string; limit: number },
): Promise<LogRef[]> {
  const out: LogRef[] = [];
  for (let start = 0; start < options.limit; start += PAGE) {
    let query = db
      .from('workout_logs')
      .select('id, name, date, started_at, template_id, duration_min, overall_feeling')
      .eq('user_id', userId)
      .order('date', { ascending: false })
      .order('started_at', { ascending: false, nullsFirst: false })
      .order('id', { ascending: true })
      .range(start, Math.min(start + PAGE, options.limit) - 1);
    if (options.onOrBefore) query = query.lte('date', options.onOrBefore);
    if (options.onOrAfter) query = query.gte('date', options.onOrAfter);
    if (options.excludeId) query = query.neq('id', options.excludeId);
    if (options.templateId) query = query.eq('template_id', options.templateId);
    const { data } = await query;
    const page = (data ?? []) as LogRef[];
    out.push(...page);
    if (page.length < Math.min(PAGE, options.limit - start)) break;
  }
  return out;
}

/** The date of the user's first workout, for an all-time range. */
async function firstWorkoutDate(db: SupabaseClient, userId: string): Promise<string | null> {
  const { data } = await db
    .from('workout_logs')
    .select('date')
    .eq('user_id', userId)
    .order('date', { ascending: true })
    .limit(1)
    .maybeSingle();
  return (data as { date?: string } | null)?.date ?? null;
}

const EXERCISE_COLUMNS = 'id, log_id, name, exercise_id, sets_completed, reps_completed, weight_lbs';

/**
 * The logged exercises in the given workouts that match by library exercise or
 * by name (all of them when neither list is given), each with its sets.
 */
async function loadPriors(
  db: SupabaseClient,
  logs: readonly LogRef[],
  match?: { exerciseIds: readonly string[]; names: readonly string[] },
): Promise<PriorExercise[]> {
  const byLog = new Map(logs.map((l) => [l.id, l]));
  const found = new Map<string, Row>();

  for (const group of chunks(logs.map((l) => l.id), ID_CHUNK)) {
    const queries = [];
    if (!match) {
      queries.push(db.from('workout_log_exercises').select(EXERCISE_COLUMNS).in('log_id', group));
    } else {
      if (match.exerciseIds.length > 0) {
        queries.push(db.from('workout_log_exercises').select(EXERCISE_COLUMNS).in('log_id', group).in('exercise_id', match.exerciseIds));
      }
      if (match.names.length > 0) {
        queries.push(db.from('workout_log_exercises').select(EXERCISE_COLUMNS).in('log_id', group).in('name', match.names));
      }
    }
    for (const { data } of await Promise.all(queries)) {
      for (const row of (data ?? []) as Row[]) found.set(row.id as string, row);
    }
  }

  return attachSets(db, [...found.values()].map((row) => ({ row, log: byLog.get(row.log_id as string)! })));
}

/** Each logged exercise with its sets, as the history and "last time" rules read them. */
async function attachSets(db: SupabaseClient, items: { row: Row; log: LogRef }[]): Promise<PriorExercise[]> {
  const setsByExercise = new Map<string, LoggedSet[]>();
  for (const group of chunks(items.map((i) => i.row.id as string), ID_CHUNK)) {
    // Fails before migration 235: every workout then reads as logged in one line.
    const { data } = await db
      .from('workout_log_sets')
      .select('log_exercise_id, kind, set_number, weight, weight_unit, reps, rpe, extra_reps, duration_sec')
      .in('log_exercise_id', group);
    for (const set of (data ?? []) as (LoggedSet & { log_exercise_id: string })[]) {
      const list = setsByExercise.get(set.log_exercise_id) ?? [];
      list.push({
        kind: set.kind,
        set_number: set.set_number,
        weight: set.weight == null ? null : Number(set.weight),
        weight_unit: set.weight_unit,
        reps: set.reps,
        rpe: set.rpe == null ? null : Number(set.rpe),
        extra_reps: set.extra_reps ?? null,
        duration_sec: set.duration_sec ?? null,
      });
      setsByExercise.set(set.log_exercise_id, list);
    }
  }

  return items.map(({ row, log }) => {
    return {
      log_exercise_id: row.id as string,
      log_id: log.id,
      log_name: log.name,
      date: log.date,
      started_at: log.started_at,
      name: row.name as string,
      exercise_id: (row.exercise_id as string | null) ?? null,
      sets_completed: (row.sets_completed as number | null) ?? null,
      reps_completed: (row.reps_completed as number | null) ?? null,
      weight_lbs: row.weight_lbs == null ? null : Number(row.weight_lbs),
      sets: setsByExercise.get(row.id as string) ?? [],
    };
  });
}

/** `name` as an exact, case-insensitive ILIKE pattern: % and _ match only themselves. */
const exactILike = (name: string) => name.replace(/[\\%_]/g, (c) => `\\${c}`);

/**
 * Every logged exercise of this user that is the given library exercise or has
 * one of the given names (any case), with its sets. Read straight from the
 * exercises with their workout joined, so no count of recent workouts limits
 * how far back it reaches.
 */
async function loadMatchingPriors(
  db: SupabaseClient,
  userId: string,
  match: { exerciseIds: readonly string[]; names: readonly string[] },
  options: { onOrBefore?: string; excludeLogId?: string } = {},
): Promise<PriorExercise[]> {
  const base = () => {
    let query = db
      .from('workout_log_exercises')
      .select(`${EXERCISE_COLUMNS}, workout_logs!inner(id, name, date, started_at, user_id)`)
      .eq('workout_logs.user_id', userId);
    if (options.onOrBefore) query = query.lte('workout_logs.date', options.onOrBefore);
    if (options.excludeLogId) query = query.neq('log_id', options.excludeLogId);
    return query;
  };
  const queries = [];
  for (const group of chunks([...new Set(match.exerciseIds)], ID_CHUNK)) queries.push(base().in('exercise_id', group));
  const names = [...new Map(match.names.map((n) => [n.trim().toLowerCase(), n.trim()])).values()].filter(Boolean);
  for (const name of names) queries.push(base().ilike('name', exactILike(name)));

  const found = new Map<string, { row: Row; log: LogRef }>();
  for (const { data } of await Promise.all(queries)) {
    for (const row of (data ?? []) as Row[]) {
      const log = row.workout_logs as LogRef | null;
      if (log) found.set(row.id as string, { row, log });
    }
  }
  return attachSets(db, [...found.values()]);
}

// ── The session view ────────────────────────────────────────────────────────────

export interface SessionExercise extends Row {
  id: string;
  name: string;
  exercise_id: string | null;
  sets: Row[];
  last: LastSession | null;
  plan_notes: string | null;
  target_weight_lbs: number | null;
}

export interface SessionView {
  log: Row;
  unit: WeightUnit;
  /** The suggested-next percent: the program's when the workout is a program day, else 10. */
  progression_percent: number;
  exercises: SessionExercise[];
  /** Where the workout's template comes from, with a link (migration 239), or null. */
  source: TemplateSource | null;
}

/** One workout with its exercises, their sets, and what was done last time. */
export async function loadSession(db: SupabaseClient, userId: string, logId: string): Promise<Outcome<SessionView>> {
  if (!isUuid(logId)) return fail(404, 'Workout not found.');
  const { data: log, error } = await db.from('workout_logs').select('*').eq('id', logId).eq('user_id', userId).maybeSingle();
  if (error) return fail(500, 'Could not load the workout');
  if (!log) return fail(404, 'Workout not found.');
  if (!(await perSetReady(db))) return fail(409, NOT_READY_MESSAGE, 'per_set_not_ready');

  const { data: rowData, error: rowError } = await db
    .from('workout_log_exercises')
    .select('*, exercises(video_url, media_url, instructions, form_cues)')
    .eq('log_id', logId)
    .order('sort_order', { ascending: true });
  if (rowError) return fail(500, 'Could not load the workout');
  const rows = (rowData ?? []) as Row[];
  const rowIds = rows.map((r) => r.id as string);

  const setsByRow = new Map<string, Row[]>();
  for (const group of chunks(rowIds, ID_CHUNK)) {
    const { data } = await db
      .from('workout_log_sets')
      .select('*')
      .in('log_exercise_id', group)
      .order('set_number', { ascending: true });
    for (const set of (data ?? []) as Row[]) {
      const key = set.log_exercise_id as string;
      setsByRow.set(key, [...(setsByRow.get(key) ?? []), set]);
    }
  }

  // The plan's note and starting weight, from the user's own template row.
  const templateRowIds = rows.map((r) => r.template_exercise_id).filter(isUuid);
  const plan = new Map<string, Row>();
  if (templateRowIds.length > 0) {
    const { data } = await db
      .from('workout_template_exercises')
      .select('id, notes, weight_lbs, workout_templates!inner(user_id)')
      .in('id', templateRowIds)
      .eq('workout_templates.user_id', userId);
    for (const row of (data ?? []) as Row[]) plan.set(row.id as string, row);
  }

  // Last time: walk back through earlier workouts, newest first, until every
  // exercise has a match or the lookback runs out.
  const exerciseIds = [...new Set(rows.map((r) => r.exercise_id).filter(isUuid))];
  const names = [...new Set(rows.map((r) => String(r.name ?? '')).filter(Boolean))];
  const priors = await loadMatchingPriors(db, userId, { exerciseIds, names }, {
    onOrBefore: (log as Row).date as string,
    excludeLogId: logId,
  });
  const lastByRow = new Map<string, LastSession>();
  for (const row of rows) {
    const last = findLastSession({ name: String(row.name ?? ''), exercise_id: (row.exercise_id as string | null) ?? null }, priors);
    if (last) lastByRow.set(row.id as string, last);
  }

  const [unit, source] = await Promise.all([
    loadWeightUnit(db, userId),
    loadTemplateSource(db, userId, (log as Row).template_id),
  ]);
  let progressionPercent = 10;
  const programDayId = (log as Row).program_day_id;
  if (isUuid(programDayId)) {
    const { data: day } = await db
      .from('workout_program_days')
      .select('workout_programs!inner(user_id, progression_percent)')
      .eq('id', programDayId)
      .eq('workout_programs.user_id', userId)
      .maybeSingle();
    const percent = Number((day as { workout_programs?: { progression_percent?: unknown } } | null)?.workout_programs?.progression_percent);
    if (Number.isFinite(percent) && percent > 0) progressionPercent = percent;
  }
  return {
    ok: true,
    value: {
      log: log as Row,
      unit,
      progression_percent: progressionPercent,
      source,
      exercises: rows.map((row) => {
        const planRow = isUuid(row.template_exercise_id) ? plan.get(row.template_exercise_id) : undefined;
        return {
          ...row,
          id: row.id as string,
          name: String(row.name ?? ''),
          exercise_id: (row.exercise_id as string | null) ?? null,
          sets: setsByRow.get(row.id as string) ?? [],
          last: lastByRow.get(row.id as string) ?? null,
          plan_notes: (planRow?.notes as string | null) ?? null,
          target_weight_lbs: planRow?.weight_lbs == null ? null : Number(planRow.weight_lbs),
        };
      }),
    },
  };
}

// ── The preview before Start ───────────────────────────────────────────────────

export interface PreviewExercise {
  id: string;
  name: string;
  exercise_id: string | null;
  block_key: string | null;
  sets_planned: number | null;
  reps_min: number | null;
  reps_max: number | null;
  rest_sec_min: number | null;
  rest_sec_max: number | null;
  duration_sec: number | null;
  target_weight_lbs: number | null;
  is_timed: boolean;
  is_bodyweight: boolean;
  per_side: boolean;
  phase: string | null;
  notes: string | null;
  last: LastSession | null;
}

export interface WorkoutPreview {
  template: { id: string; name: string; description: string | null; blocks: unknown; source_label: string | null; source_url: string | null };
  unit: WeightUnit;
  progression_percent: number;
  exercises: PreviewExercise[];
}

const numberOrNull = (v: unknown) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/**
 * A template's exercises as the workout screen would start them, with what was
 * done last time on each, so the user can see the workout before pressing
 * Start. Reads only: nothing is created.
 */
export async function loadWorkoutPreview(db: SupabaseClient, userId: string, templateId: string): Promise<Outcome<WorkoutPreview>> {
  if (!isUuid(templateId)) return fail(404, 'That workout template was not found.');
  const allowed = await checkOwned(db, userId, 'workout_templates', templateId, { allowPublic: true });
  if (allowed.failed) return fail(500, 'Could not load the workout');
  if (!allowed.allowed) return fail(404, 'That workout template was not found.');
  const { data, error } = await db
    .from('workout_templates')
    // '*' so blocks and program_id come along once their migrations exist.
    .select('*, workout_template_exercises(*)')
    .eq('id', templateId)
    .maybeSingle();
  if (error) return fail(500, 'Could not load the workout');
  const template = data as Row | null;
  if (!template) return fail(404, 'That workout template was not found.');

  const rows = ((template.workout_template_exercises as Row[] | undefined) ?? [])
    .slice()
    .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0));
  const inputs = rows.map(templateRowToLogInput);

  const exerciseIds = [...new Set(inputs.map((r) => r.exercise_id).filter(isUuid))];
  const names = [...new Set(inputs.map((r) => String(r.name ?? '')).filter(Boolean))];
  const priors = await perSetReady(db)
    ? await loadMatchingPriors(db, userId, { exerciseIds, names }, { onOrBefore: new Date().toISOString().slice(0, 10) })
    : [];

  const [unit, progressionPercent] = await Promise.all([
    loadWeightUnit(db, userId),
    (async () => {
      if (!isUuid(template.program_id)) return 10;
      const { data: program } = await db
        .from('workout_programs')
        .select('progression_percent')
        .eq('id', template.program_id)
        .eq('user_id', userId)
        .maybeSingle();
      const percent = Number((program as Row | null)?.progression_percent);
      return Number.isFinite(percent) && percent > 0 ? percent : 10;
    })(),
  ]);

  return {
    ok: true,
    value: {
      template: {
        id: template.id as string,
        name: String(template.name ?? ''),
        description: (template.description as string | null) ?? null,
        blocks: storedBlocks(template),
        source_label: (template.source_label as string | null | undefined) ?? null,
        source_url: (template.source_url as string | null | undefined) ?? null,
      },
      unit,
      progression_percent: progressionPercent,
      exercises: rows.map((row, i) => {
        const input = inputs[i];
        const name = String(input.name ?? '');
        const exerciseId = isUuid(input.exercise_id) ? (input.exercise_id as string) : null;
        return {
          id: String(row.id),
          name,
          exercise_id: exerciseId,
          block_key: (row.block_key as string | null | undefined) ?? null,
          sets_planned: numberOrNull(input.sets_planned),
          reps_min: numberOrNull(input.reps_min),
          reps_max: numberOrNull(input.reps_max),
          rest_sec_min: numberOrNull(input.rest_sec_min),
          rest_sec_max: numberOrNull(input.rest_sec_max),
          duration_sec: numberOrNull(input.duration_sec),
          target_weight_lbs: numberOrNull(row.weight_lbs),
          is_timed: input.is_timed === true,
          is_bodyweight: input.is_bodyweight === true,
          per_side: input.per_side === true,
          phase: (input.phase as string | null) ?? null,
          notes: (row.notes as string | null) ?? null,
          last: findLastSession({ name, exercise_id: exerciseId }, priors),
        };
      }),
    },
  };
}

// ── Sets ────────────────────────────────────────────────────────────────────────

/** The logged exercise, when it belongs to this workout of this user. */
async function ownedLogExercise(db: SupabaseClient, userId: string, logId: string, rowId: unknown): Promise<Row | null | 'failed'> {
  if (!isUuid(logId) || !isUuid(rowId)) return null;
  const { data, error } = await db
    .from('workout_log_exercises')
    .select('*, workout_logs!inner(user_id)')
    .eq('id', rowId)
    .eq('log_id', logId)
    .eq('workout_logs.user_id', userId)
    .maybeSingle();
  if (error) return 'failed';
  return (data as Row | null) ?? null;
}

/** Rewrites the one-line summary of a logged exercise from its sets. */
async function refreshSummary(db: SupabaseClient, logExerciseId: string): Promise<Row> {
  const { data } = await db
    .from('workout_log_sets')
    .select('kind, weight, weight_unit, reps')
    .eq('log_exercise_id', logExerciseId);
  const sets = ((data ?? []) as Row[]).map((s) => ({
    kind: s.kind as 'warmup' | 'working',
    weight: s.weight == null ? null : Number(s.weight),
    weight_unit: s.weight_unit as WeightUnit,
    reps: (s.reps as number | null) ?? null,
  }));
  const summary = rollupSets(sets);
  await db.from('workout_log_exercises').update(summary).eq('id', logExerciseId);
  return summary;
}

/**
 * Saves one set. The same exercise, kind and set number always lands on the
 * same row, so a retry or an offline replay cannot double a set.
 */
export async function saveSet(db: SupabaseClient, userId: string, logId: string, body: unknown): Promise<Outcome<{ set: Row; summary: Row }>> {
  const parsed = parseSetInput(body);
  if (!parsed.ok) return fail(400, parsed.error);
  const owner = await ownedLogExercise(db, userId, logId, parsed.value.log_exercise_id);
  if (owner === 'failed') return fail(500, 'Could not save the set');
  if (!owner) return fail(404, 'That exercise is not part of this workout. Reload and try again.');

  const { data, error } = await db
    .from('workout_log_sets')
    .upsert({ ...parsed.value, user_id: userId }, { onConflict: 'log_exercise_id,kind,set_number' })
    .select('*')
    .maybeSingle();
  if (error || !data) {
    return (await perSetReady(db)) ? fail(500, 'Could not save the set') : fail(409, NOT_READY_MESSAGE, 'per_set_not_ready');
  }
  const summary = await refreshSummary(db, parsed.value.log_exercise_id);
  return { ok: true, value: { set: data as Row, summary } };
}

export async function deleteSet(
  db: SupabaseClient,
  userId: string,
  logId: string,
  target: { log_exercise_id: unknown; kind: unknown; set_number: unknown },
): Promise<Outcome<{ summary: Row }>> {
  const owner = await ownedLogExercise(db, userId, logId, target.log_exercise_id);
  if (owner === 'failed') return fail(500, 'Could not remove the set');
  if (!owner) return fail(404, 'That exercise is not part of this workout. Reload and try again.');
  const kind = target.kind === 'warmup' ? 'warmup' : 'working';
  const setNumber = Number(target.set_number);
  if (!Number.isInteger(setNumber) || setNumber < 1 || setNumber > MAX_SETS_PER_EXERCISE) {
    return fail(400, 'Choose the set to remove.');
  }
  const { error } = await db
    .from('workout_log_sets')
    .delete()
    .eq('log_exercise_id', owner.id as string)
    .eq('user_id', userId)
    .eq('kind', kind)
    .eq('set_number', setNumber);
  if (error) return fail(500, 'Could not remove the set');
  return { ok: true, value: { summary: await refreshSummary(db, owner.id as string) } };
}

// ── Exercises within a session ──────────────────────────────────────────────────

/** Adds an exercise to the end of a workout in progress. */
export async function addSessionExercise(db: SupabaseClient, userId: string, logId: string, body: unknown): Promise<Outcome<{ id: string }>> {
  const owned = await checkOwned(db, userId, 'workout_logs', logId);
  if (owned.failed) return fail(500, 'Could not add the exercise');
  if (!owned.allowed) return fail(404, 'Workout not found.');
  const input = (body && typeof body === 'object' ? body : {}) as Row;
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 120) : '';
  if (!name) return fail(400, 'Choose or type an exercise name.');

  const [exerciseRefs, equipmentRefs] = await Promise.all([
    ownedIds(db, userId, 'exercises', referencedExerciseIds([input]), { allowPublic: true }),
    ownedIds(db, userId, 'equipment', [input.equipment_id], { allowPublic: true }),
  ]);
  if (exerciseRefs.failed || equipmentRefs.failed) return fail(500, 'Could not add the exercise');

  const { data: lastRow } = await db
    .from('workout_log_exercises')
    .select('sort_order')
    .eq('log_id', logId)
    .order('sort_order', { ascending: false })
    .limit(1)
    .maybeSingle();
  const sortOrder = lastRow ? Number((lastRow as Row).sort_order ?? 0) + 1 : 0;

  const columns = logExerciseColumns(
    { ...input, name, substitutions: input.substitutions ?? [], sets_planned: input.sets_planned ?? 3 },
    { exercises: exerciseRefs, equipment: equipmentRefs },
  );
  const { data, error } = await db
    .from('workout_log_exercises')
    .insert({ ...columns, sets_completed: null, reps_completed: null, weight_lbs: null, log_id: logId, sort_order: sortOrder })
    .select('id')
    .maybeSingle();
  if (error || !data) {
    return (await perSetReady(db)) ? fail(500, 'Could not add the exercise') : fail(409, NOT_READY_MESSAGE, 'per_set_not_ready');
  }
  return { ok: true, value: { id: (data as { id: string }).id } };
}

/**
 * Changes one exercise of a workout: the planned set count, the note, or a swap
 * to another exercise. A swap remembers what the plan asked for; swapping back
 * to it clears that.
 */
export async function updateSessionExercise(db: SupabaseClient, userId: string, logId: string, rowId: string, body: unknown): Promise<Outcome<{ id: string }>> {
  const row = await ownedLogExercise(db, userId, logId, rowId);
  if (row === 'failed') return fail(500, 'Could not save the change');
  if (!row) return fail(404, 'That exercise is not part of this workout. Reload and try again.');
  const input = (body && typeof body === 'object' ? body : {}) as Row;
  const updates: Row = {};

  if (input.sets_planned !== undefined) {
    const planned = Number(input.sets_planned);
    if (!Number.isInteger(planned) || planned < 0 || planned > MAX_SETS_PER_EXERCISE) {
      return fail(400, `Planned sets must be between 0 and ${MAX_SETS_PER_EXERCISE}.`);
    }
    updates.sets_planned = planned;
  }
  if (input.notes !== undefined) {
    updates.notes = typeof input.notes === 'string' && input.notes.trim() ? input.notes.trim().slice(0, 1000) : null;
  }
  if (input.swap_to !== undefined) {
    const swap = (input.swap_to && typeof input.swap_to === 'object' ? input.swap_to : {}) as Row;
    const name = typeof swap.name === 'string' ? swap.name.trim().slice(0, 120) : '';
    if (!name) return fail(400, 'Choose the exercise to swap in.');
    const refs = await ownedIds(db, userId, 'exercises', [swap.exercise_id], { allowPublic: true });
    if (refs.failed) return fail(500, 'Could not save the change');
    const planned = (row.substituted_for as string | null) ?? (row.name as string);
    updates.name = name;
    updates.exercise_id = refs.has(swap.exercise_id) ? swap.exercise_id : null;
    updates.substituted_for = name.toLowerCase() === planned.trim().toLowerCase() ? null : planned;
  }
  if (Object.keys(updates).length === 0) return fail(400, 'Nothing to change.');

  const { error } = await db.from('workout_log_exercises').update(updates).eq('id', row.id as string);
  if (error) return fail(500, 'Could not save the change');
  return { ok: true, value: { id: row.id as string } };
}

/** Removes an exercise, and its sets, from a workout. */
export async function removeSessionExercise(db: SupabaseClient, userId: string, logId: string, rowId: string): Promise<Outcome<{ id: string }>> {
  const row = await ownedLogExercise(db, userId, logId, rowId);
  if (row === 'failed') return fail(500, 'Could not remove the exercise');
  if (!row) return fail(404, 'That exercise is not part of this workout. Reload and try again.');
  const { error } = await db.from('workout_log_exercises').delete().eq('id', row.id as string);
  if (error) return fail(500, 'Could not remove the exercise');
  return { ok: true, value: { id: row.id as string } };
}

// ── History ─────────────────────────────────────────────────────────────────────

export interface ExerciseOption {
  key: string;
  name: string;
  exercise_id: string | null;
  sessions: number;
  last_date: string;
}

export interface WorkoutOption {
  /** The template's id, or "name:<name>" for workouts logged without a template. */
  key: string;
  name: string;
  template_id: string | null;
  sessions: number;
  last_date: string;
}

export interface HistorySummary {
  unit: WeightUnit;
  from: string;
  to: string;
  bucket: PeriodBucket;
  periods: PeriodTotal[];
  exercises: ExerciseOption[];
  workouts: WorkoutOption[];
}

/** A YYYY-MM-DD string, or null. */
const asDate = (value: unknown): string | null =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;

/**
 * Totals per week or month from `from` to `to`, and the exercises and
 * workouts done in that time. With no `from`, the range starts at the
 * user's first workout (all time).
 */
export async function loadHistorySummary(
  db: SupabaseClient,
  userId: string,
  range: { from?: unknown; to: string },
): Promise<HistorySummary> {
  const unit = await loadWeightUnit(db, userId);
  const to = range.to;
  const from = asDate(range.from) ?? (await firstWorkoutDate(db, userId)) ?? to;
  const logs = await loadLogRefs(db, userId, { onOrAfter: from, onOrBefore: to, limit: HISTORY_LOG_LIMIT });
  const priors = await loadPriors(db, logs);

  const points: HistoryPoint[] = [];
  const options = new Map<string, ExerciseOption & { logs: Set<string> }>();
  for (const prior of priors) {
    const point = historyPoint(prior, unit);
    if (!point) continue;
    points.push(point);
    const key = prior.exercise_id ?? `name:${prior.name.trim().toLowerCase()}`;
    const option = options.get(key) ?? { key, name: prior.name, exercise_id: prior.exercise_id, sessions: 0, last_date: prior.date, logs: new Set<string>() };
    option.logs.add(prior.log_id);
    if (prior.date >= option.last_date) {
      option.last_date = prior.date;
      option.name = prior.name;
    }
    options.set(key, option);
  }

  // Workouts, grouped by template (or by name for ones logged without one).
  const workouts = new Map<string, WorkoutOption>();
  for (const log of logs) {
    const key = log.template_id ?? `name:${log.name.trim().toLowerCase()}`;
    const option = workouts.get(key) ?? { key, name: log.name, template_id: log.template_id ?? null, sessions: 0, last_date: log.date };
    option.sessions += 1;
    if (log.date >= option.last_date) {
      option.last_date = log.date;
      option.name = log.name;
    }
    workouts.set(key, option);
  }

  const { bucket, periods } = periodTotals(points, from, to);
  return {
    unit,
    from,
    to,
    bucket,
    periods,
    exercises: [...options.values()]
      .map(({ logs: seen, ...option }) => ({ ...option, sessions: seen.size }))
      .sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name)),
    workouts: [...workouts.values()].sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name)),
  };
}

/**
 * Every session of one workout from `from` to `to` (all time when `from` is
 * empty): its totals, and each of its exercises' points so one exercise can
 * be followed within that workout. `key` is a template id, or "name:<name>"
 * for a workout logged without a template.
 */
export async function loadWorkoutSessions(
  db: SupabaseClient,
  userId: string,
  key: string,
  range: { from?: unknown; to: string },
): Promise<{ unit: WeightUnit; sessions: SessionTotal[]; exercises: { name: string; exercise_id: string | null; points: HistoryPoint[] }[] }> {
  const unit = await loadWeightUnit(db, userId);
  const from = asDate(range.from) ?? undefined;
  const byName = key.startsWith('name:') ? key.slice(5) : null;
  if (!byName && !isUuid(key)) return { unit, sessions: [], exercises: [] };
  let logs = await loadLogRefs(db, userId, {
    onOrAfter: from,
    onOrBefore: range.to,
    templateId: byName ? undefined : key,
    limit: HISTORY_LOG_LIMIT,
  });
  if (byName) logs = logs.filter((l) => !l.template_id && l.name.trim().toLowerCase() === byName);
  const priors = await loadPriors(db, logs);
  const points = priors.map((p) => ({ prior: p, point: historyPoint(p, unit) })).filter((x) => x.point !== null) as { prior: PriorExercise; point: HistoryPoint }[];

  const byExercise = new Map<string, { name: string; exercise_id: string | null; priors: PriorExercise[] }>();
  for (const { prior } of points) {
    const k = prior.exercise_id ?? `name:${prior.name.trim().toLowerCase()}`;
    const entry = byExercise.get(k) ?? { name: prior.name, exercise_id: prior.exercise_id, priors: [] };
    entry.priors.push(prior);
    byExercise.set(k, entry);
  }
  return {
    unit,
    sessions: sessionTotals(logs, points.map((x) => x.point)),
    exercises: [...byExercise.values()]
      .map((e) => ({ name: e.name, exercise_id: e.exercise_id, points: exerciseHistory(e.priors, unit) }))
      .sort((a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name)),
  };
}

/** Every recorded session of one exercise, oldest first. */
export async function loadExerciseHistory(
  db: SupabaseClient,
  userId: string,
  exercise: { exercise_id?: string | null; name?: string | null },
): Promise<{ unit: WeightUnit; points: HistoryPoint[] }> {
  const unit = await loadWeightUnit(db, userId);
  const exerciseIds = isUuid(exercise.exercise_id) ? [exercise.exercise_id] : [];
  const names = exercise.name?.trim() ? [exercise.name.trim()] : [];
  if (exerciseIds.length === 0 && names.length === 0) return { unit, points: [] };
  const priors = await loadMatchingPriors(db, userId, { exerciseIds, names });
  const target = { name: names[0] ?? '', exercise_id: exerciseIds[0] ?? null };
  // The same matching rule as "last time": by library exercise when both have one.
  return { unit, points: exerciseHistory(priors.filter((prior) => sameExercise(target, prior)), unit) };
}
