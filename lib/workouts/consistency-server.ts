// lib/workouts/consistency-server.ts
// Days trained against your past and your weekly goal, the weekly goal itself,
// and pausing a program (plan 76, part 2; migration 240).
//
// The service-role client bypasses row-level security, so every query here is
// filtered by the user's id.

import type { SupabaseClient } from '@supabase/supabase-js';
import { isUuid } from '@/lib/auth/ownership';
import { DEFAULT_WEEKLY_GOAL, consistency, consistencySince, daysBetween, type Consistency } from './consistency';
import type { Outcome } from './session-server';

const fail = <T>(status: 400 | 404 | 409 | 500, error: string, code?: string): Outcome<T> => ({ ok: false, status, error, code });

export const SCHEDULE_NOT_READY =
  'Pausing programs and a weekly goal are not switched on yet: their database update (migration 240) has not been applied.';

/** True once migration 240 is applied. */
export async function scheduleReady(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from('workout_settings').select('user_id').limit(1);
  return !error;
}

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

export interface ConsistencyView extends Consistency {
  /** Where the goal comes from: set by the user, a program's days a week, or the default of 3. */
  goal_source: 'set' | 'program' | 'default';
  /** The goal the app suggests: the program's days a week, or 3. */
  suggested_goal: number;
  /** The program the suggestion comes from, when there is one. */
  suggested_from: string | null;
  scope: 'all' | 'program' | 'template';
  /** False before migration 240: the goal cannot be changed yet. */
  goal_editable: boolean;
}

/** Training days a week of a program: the most days any one week has. */
async function programDaysPerWeek(db: SupabaseClient, programId: string): Promise<number> {
  const { data } = await db.from('workout_program_days').select('week_number').eq('program_id', programId);
  const perWeek = new Map<number, number>();
  for (const row of (data ?? []) as { week_number: number }[]) perWeek.set(row.week_number, (perWeek.get(row.week_number) ?? 0) + 1);
  return Math.min(7, Math.max(0, ...perWeek.values()));
}

/** The program a suggestion comes from: the one given, or the most recently started (else created) one. */
async function currentProgram(db: SupabaseClient, userId: string, programId?: string): Promise<{ id: string; name: string } | null> {
  if (programId) {
    const { data } = await db.from('workout_programs').select('id, name').eq('id', programId).eq('user_id', userId).maybeSingle();
    return (data as { id: string; name: string } | null) ?? null;
  }
  const { data, error } = await db
    .from('workout_programs')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error || !data || data.length === 0) return null;
  const rows = data as { id: string; name: string; started_on?: string | null }[];
  const started = rows.filter((r) => r.started_on).sort((a, b) => String(b.started_on).localeCompare(String(a.started_on)));
  const pick = started[0] ?? rows[0];
  return { id: pick.id, name: pick.name };
}

export async function loadConsistency(
  db: SupabaseClient,
  userId: string,
  input: { today?: unknown; program?: unknown; template?: unknown },
): Promise<Outcome<ConsistencyView>> {
  const today = isDate(input.today) ? input.today : new Date().toISOString().slice(0, 10);
  const programId = isUuid(input.program) ? input.program : undefined;
  const templateId = !programId && isUuid(input.template) ? input.template : undefined;
  if ((input.program && !programId) || (input.template && !templateId && !programId)) return fail(404, 'Not found.');

  const since = consistencySince(today);
  const base = () => db.from('workout_logs').select('date').eq('user_id', userId).gte('date', since).lte('date', today).limit(5000);
  const dates: string[] = [];
  const add = (rows: unknown) => { for (const l of (rows ?? []) as { date: string }[]) dates.push(l.date); };
  if (programId) {
    const { data: program } = await db.from('workout_programs').select('id').eq('id', programId).eq('user_id', userId).maybeSingle();
    if (!program) return fail(404, 'That program was not found.');
    const { data: days } = await db.from('workout_program_days').select('id').eq('program_id', programId);
    const ids = ((days ?? []) as { id: string }[]).map((d) => d.id);
    for (let i = 0; i < ids.length; i += 100) {
      const { data, error } = await base().in('program_day_id', ids.slice(i, i + 100));
      if (error) return fail(500, 'Could not load your training days');
      add(data);
    }
  } else {
    const { data, error } = templateId ? await base().eq('template_id', templateId) : await base();
    if (error) return fail(500, 'Could not load your training days');
    add(data);
  }

  const ready = await scheduleReady(db);
  let setGoal: number | null = null;
  if (ready) {
    const { data } = await db.from('workout_settings').select('weekly_goal_days').eq('user_id', userId).maybeSingle();
    const n = Number((data as { weekly_goal_days?: unknown } | null)?.weekly_goal_days);
    if (Number.isInteger(n) && n >= 1 && n <= 7) setGoal = n;
  }
  const program = await currentProgram(db, userId, programId);
  const programGoal = program ? await programDaysPerWeek(db, program.id) : 0;
  const suggested = programGoal > 0 ? programGoal : DEFAULT_WEEKLY_GOAL;
  const goal = setGoal ?? suggested;

  return {
    ok: true,
    value: {
      ...consistency(dates, today, goal),
      goal_source: setGoal != null ? 'set' : programGoal > 0 ? 'program' : 'default',
      suggested_goal: suggested,
      suggested_from: programGoal > 0 && program ? program.name : null,
      scope: programId ? 'program' : templateId ? 'template' : 'all',
      goal_editable: ready,
    },
  };
}

/** Sets the weekly goal (1 to 7 days), or clears it (null) to follow the suggestion again. */
export async function saveWeeklyGoal(db: SupabaseClient, userId: string, value: unknown): Promise<Outcome<{ weekly_goal_days: number | null }>> {
  if (!(await scheduleReady(db))) return fail(409, SCHEDULE_NOT_READY, 'schedule_not_ready');
  const n = value === null || value === '' ? null : Number(value);
  if (n !== null && (!Number.isInteger(n) || n < 1 || n > 7)) return fail(400, 'The weekly goal is 1 to 7 days.');
  const { error } = await db
    .from('workout_settings')
    .upsert({ user_id: userId, weekly_goal_days: n, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
  if (error) return fail(500, 'Could not save the weekly goal');
  return { ok: true, value: { weekly_goal_days: n } };
}

/** Pauses a program (the calendar stops) or resumes it (the paused days are added up). */
export async function setProgramPaused(
  db: SupabaseClient,
  userId: string,
  programId: string,
  paused: unknown,
  today: unknown,
): Promise<Outcome<{ paused_at: string | null; paused_days: number }>> {
  if (!isUuid(programId)) return fail(404, 'That program was not found.');
  if (typeof paused !== 'boolean') return fail(400, 'Say whether to pause or resume.');
  if (!(await scheduleReady(db))) return fail(409, SCHEDULE_NOT_READY, 'schedule_not_ready');
  const { data, error } = await db
    .from('workout_programs')
    .select('id, paused_at, paused_days')
    .eq('id', programId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return fail(500, 'Could not change the program');
  if (!data) return fail(404, 'That program was not found.');
  const row = data as { paused_at: string | null; paused_days: number | null };
  const day = isDate(today) ? today : new Date().toISOString().slice(0, 10);

  let next: { paused_at: string | null; paused_days: number };
  if (paused) {
    // Already paused: keep the original start of the pause.
    next = { paused_at: row.paused_at ?? `${day}T12:00:00Z`, paused_days: Number(row.paused_days ?? 0) };
  } else {
    const extra = row.paused_at ? Math.max(0, daysBetween(row.paused_at.slice(0, 10), day)) : 0;
    next = { paused_at: null, paused_days: Number(row.paused_days ?? 0) + extra };
  }
  const { error: updateError } = await db
    .from('workout_programs')
    .update({ ...next, updated_at: new Date().toISOString() })
    .eq('id', programId)
    .eq('user_id', userId);
  if (updateError) return fail(500, 'Could not change the program');
  return { ok: true, value: next };
}
