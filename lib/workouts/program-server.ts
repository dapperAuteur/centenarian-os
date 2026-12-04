// lib/workouts/program-server.ts
// Database work for workout programs and the workout import. The routes under
// app/api/workouts/programs and app/api/workouts/import stay thin and call
// these. Every function filters by the user it is given: the routes use the
// service-role client, which bypasses row-level security.

import type { SupabaseClient } from '@supabase/supabase-js';
import { isUuid } from '@/lib/auth/ownership';
import { insertChildRows, templateExerciseColumns } from './exercise-rows';
import { BLOCKS_NOT_READY, blocksReady } from './blocks-server';
import { SOURCE_NOT_READY, prepareSource, sourceReady } from './source-server';
import { LIBRARY_NOT_READY, libraryReady } from './library-server';
import { ownershipOf, sharingReady, type ProgramOwnership } from './sharing-ready';
import type { ImportExercise, ParsedImport } from './import-format';
import { parseProgramInput } from './program-builder';
import type { Outcome } from './session-server';

type Row = Record<string, unknown>;

const fail = <T>(status: 400 | 404 | 409 | 500, error: string, code?: string): Outcome<T> => ({ ok: false, status, error, code });

export const PROGRAMS_NOT_READY =
  'Programs are not switched on yet: their database update (migration 237) has not been applied. Templates in the file can still be imported once it is.';

/** True once migration 237 is applied. */
export async function programsReady(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from('workout_programs').select('id').limit(1);
  return !error;
}

// ── Linking exercise names to the user's library ───────────────────────────────────

const key = (name: string) => name.trim().toLowerCase();

interface Links {
  /** Lower-case name to the user's exercise id. */
  ids: Map<string, string>;
  /** Names found in the user's own library. */
  own: string[];
  /** Names copied (or, in a dry run, to be copied) from the system library. */
  fromSystem: { name: string; as: string }[];
  /** Names in neither library: kept as typed, with no library link. */
  typed: string[];
}

/**
 * For each name: the user's own exercise of that name; else a system library
 * exercise with that name or that other name, copied into the user's library
 * (unless this is a dry run); else nothing, and the name is kept as typed.
 */
async function linkExercises(db: SupabaseClient, userId: string, names: readonly string[], dryRun: boolean): Promise<Links> {
  const links: Links = { ids: new Map(), own: [], fromSystem: [], typed: [] };
  const { data: mine } = await db.from('exercises').select('id, name').eq('user_id', userId).eq('is_active', true);
  const own = new Map(((mine ?? []) as { id: string; name: string }[]).map((e) => [key(e.name), e.id]));

  const { data: system } = await db
    .from('system_exercises')
    .select('id, name, aliases, category, instructions, form_cues, primary_muscles, difficulty, equipment_needed')
    .eq('is_active', true);
  const bySystemName = new Map<string, Row>();
  for (const ex of (system ?? []) as Row[]) {
    bySystemName.set(key(String(ex.name)), ex);
    for (const alias of (ex.aliases as string[] | null) ?? []) if (!bySystemName.has(key(alias))) bySystemName.set(key(alias), ex);
  }

  let categories: Map<string, string> | null = null;
  const categoryId = async (name: unknown): Promise<string | null> => {
    if (typeof name !== 'string' || !name) return null;
    if (!categories) {
      const { data } = await db.from('exercise_categories').select('id, name').eq('user_id', userId);
      categories = new Map(((data ?? []) as { id: string; name: string }[]).map((c) => [key(c.name), c.id]));
    }
    const found = categories.get(key(name));
    if (found) return found;
    const { data } = await db.from('exercise_categories').insert({ user_id: userId, name }).select('id').maybeSingle();
    const id = (data as { id?: string } | null)?.id ?? null;
    if (id) categories.set(key(name), id);
    return id;
  };

  for (const name of names) {
    const k = key(name);
    const mineId = own.get(k);
    if (mineId) {
      links.ids.set(k, mineId);
      links.own.push(name);
      continue;
    }
    const sys = bySystemName.get(k);
    if (!sys) {
      links.typed.push(name);
      continue;
    }
    links.fromSystem.push({ name, as: String(sys.name) });
    // Another name for an exercise the user already has, or copied earlier in this import.
    const already = own.get(key(String(sys.name)));
    if (already) {
      links.ids.set(k, already);
      continue;
    }
    if (dryRun) continue;
    const { data: created } = await db
      .from('exercises')
      .insert({
        user_id: userId,
        name: sys.name,
        category_id: await categoryId(sys.category),
        instructions: sys.instructions ?? null,
        form_cues: sys.form_cues ?? null,
        primary_muscles: sys.primary_muscles ?? null,
        difficulty: sys.difficulty ?? null,
        equipment_needed: sys.equipment_needed ?? null,
        is_active: true,
        use_count: 0,
      })
      .select('id')
      .maybeSingle();
    const id = (created as { id?: string } | null)?.id;
    if (id) {
      own.set(key(String(sys.name)), id);
      links.ids.set(k, id);
    }
  }
  return links;
}

// ── Import ────────────────────────────────────────────────────────────────────────

export interface ImportResult {
  dry_run: boolean;
  templates: number;
  /** Supersets, circuits, intervals, EMOM and AMRAP blocks across the templates. */
  blocks: number;
  programs: { name: string; days: number; templates: number; id?: string }[];
  exercises: { own: number; from_system: { name: string; as: string }[]; typed: string[] };
}

function exerciseRow(ex: ImportExercise, ids: Map<string, string>): Row {
  return {
    ...ex,
    exercise_id: ids.get(key(ex.name)) ?? null,
    substitutions: ex.substitutions.map((name) => ({ name, exercise_id: ids.get(key(name)) ?? null })),
  };
}

/**
 * Creates the file's templates (private) and programs in the user's account.
 * A template a program schedules belongs to that program. With dryRun, only
 * counts what would happen and copies nothing.
 */
export async function importWorkouts(
  db: SupabaseClient,
  userId: string,
  file: ParsedImport,
  dryRun: boolean,
  /** Whether the user owns or wrote the file's programs (plan 72 Q11). Saved once migration 242 is applied. */
  options: { ownership?: ProgramOwnership; sourceNote?: string } = {},
): Promise<Outcome<ImportResult>> {
  if (file.programs.length > 0 && !(await programsReady(db))) return fail(409, PROGRAMS_NOT_READY, 'programs_not_ready');
  // Blocks need migration 238; a file without them imports either way.
  const blockCount = file.templates.reduce((sum, t) => sum + t.blocks.length, 0);
  const withBlocks = await blocksReady(db);
  if (blockCount > 0 && !withBlocks) return fail(409, BLOCKS_NOT_READY, 'blocks_not_ready');
  // Source links need migration 239; a file without them imports either way.
  const sourceCount = file.templates.filter((t) => t.source).length + file.programs.filter((p) => p.source).length;
  if (sourceCount > 0 && !(await sourceReady(db))) return fail(409, SOURCE_NOT_READY, 'source_not_ready');
  // Tags and collections need migration 241; a file without them imports either way.
  const grouped = file.templates.some((t) => t.tags.length > 0 || t.collection);
  if (grouped && !(await libraryReady(db))) return fail(409, LIBRARY_NOT_READY, 'library_not_ready');

  const links = await linkExercises(db, userId, file.exerciseNames, dryRun);
  const summary: ImportResult = {
    dry_run: dryRun,
    templates: file.templates.length,
    blocks: blockCount,
    programs: file.programs.map((p, i) => ({
      name: p.name,
      days: p.days.length,
      templates: [...file.templateProgram.values()].filter((v) => v === i).length,
    })),
    exercises: { own: links.own.length, from_system: links.fromSystem, typed: links.typed },
  };
  if (dryRun) return { ok: true, value: summary };

  // Programs first, so their templates can point at them.
  const ownership = options.ownership && file.programs.length > 0 && (await sharingReady(db)) ? { ownership: options.ownership } : {};
  const programIds: string[] = [];
  for (const program of file.programs) {
    const { data, error } = await db
      .from('workout_programs')
      .insert({
        user_id: userId,
        name: program.name,
        description: program.description,
        source_note: options.sourceNote ?? program.source_note,
        ...(program.source ?? {}),
        ...ownership,
        ...(program.progression_percent != null ? { progression_percent: program.progression_percent } : {}),
      })
      .select('id')
      .maybeSingle();
    if (error || !data) return fail(500, `The program "${program.name}" could not be saved. Nothing after it was imported.`);
    programIds.push((data as { id: string }).id);
  }

  const refs = { exercises: { has: (id: unknown) => typeof id === 'string' && [...links.ids.values()].includes(id) }, equipment: { has: () => false } };
  const templateIds = new Map<string, string>();
  for (const template of file.templates) {
    const programIndex = file.templateProgram.get(template.key);
    const { data, error } = await db
      .from('workout_templates')
      .insert({
        user_id: userId,
        name: template.name,
        description: template.description,
        purpose: template.purpose,
        visibility: 'private',
        ...(programIndex != null ? { program_id: programIds[programIndex] } : {}),
        ...(withBlocks ? { blocks: template.blocks } : {}),
        ...(template.source ?? {}),
        ...(template.tags.length > 0 || template.collection ? { tags: template.tags, collection: template.collection } : {}),
      })
      .select('id')
      .maybeSingle();
    if (error || !data) return fail(500, `The template "${template.name}" could not be saved. Templates before it were imported; delete them or the program before trying again.`);
    const templateId = (data as { id: string }).id;
    templateIds.set(template.key, templateId);
    const rows = template.exercises.map((ex, i) => ({
      // Before migration 238 there is no block_key column (and the file has no blocks).
      ...templateExerciseColumns(withBlocks ? exerciseRow(ex, links.ids) : { ...exerciseRow(ex, links.ids), block_key: undefined }, refs),
      template_id: templateId,
      sort_order: i,
    }));
    const insertError = await insertChildRows(db, 'workout_template_exercises', rows);
    if (insertError) return fail(500, `The exercises of "${template.name}" could not be saved.`);
  }

  for (const [i, program] of file.programs.entries()) {
    const days = program.days.map((d) => ({
      program_id: programIds[i],
      week_number: d.week,
      day_number: d.day,
      label: d.label,
      block_label: d.block,
      template_id: templateIds.get(d.template) ?? null,
      rest_day_after: d.rest_day_after,
    }));
    const { error } = await db.from('workout_program_days').insert(days);
    if (error) return fail(500, `The schedule of "${program.name}" could not be saved.`);
    summary.programs[i].id = programIds[i];
  }
  return { ok: true, value: summary };
}

// ── Reading programs ────────────────────────────────────────────────────────────────

export type DayStatus = 'done' | 'in_progress' | 'not_started';

export interface ProgramDayView {
  id: string;
  week_number: number;
  day_number: number;
  label: string | null;
  block_label: string | null;
  rest_day_after: boolean;
  template_id: string | null;
  template_name: string | null;
  exercise_count: number;
  status: DayStatus;
  /** The most recent workout logged for this day. */
  log_id: string | null;
  log_date: string | null;
}

export interface ProgramView {
  id: string;
  name: string;
  description: string | null;
  source_note: string | null;
  /** Where it comes from, with a link (migration 239). */
  source_label: string | null;
  source_url: string | null;
  progression_percent: number;
  /** "own" (may be sent to another account), "third_party", or null when not said (migration 242). */
  ownership: ProgramOwnership | null;
  /** The calendar (migration 240): the first workout's date, and pauses. Null and 0 before. */
  started_on: string | null;
  paused_at: string | null;
  paused_days: number;
  days: ProgramDayView[];
  /** The first day in order that is not done. */
  next_day_id: string | null;
  done: number;
}

async function programDays(db: SupabaseClient, userId: string, programIds: string[]): Promise<Map<string, ProgramDayView[]>> {
  const out = new Map<string, ProgramDayView[]>();
  if (programIds.length === 0) return out;
  const { data: days } = await db
    .from('workout_program_days')
    .select('id, program_id, week_number, day_number, label, block_label, rest_day_after, template_id, workout_templates(name, workout_template_exercises(count))')
    .in('program_id', programIds)
    .order('week_number', { ascending: true })
    .order('day_number', { ascending: true });
  const dayRows = (days ?? []) as Row[];

  // The workouts logged against these days, newest first.
  const logsByDay = new Map<string, Row>();
  const dayIds = dayRows.map((d) => d.id as string);
  for (let i = 0; i < dayIds.length; i += 100) {
    const { data: logs } = await db
      .from('workout_logs')
      .select('id, date, finished_at, started_at, program_day_id')
      .eq('user_id', userId)
      .in('program_day_id', dayIds.slice(i, i + 100))
      .order('date', { ascending: false });
    for (const log of (logs ?? []) as Row[]) {
      const dayId = log.program_day_id as string;
      const seen = logsByDay.get(dayId);
      // A finished workout outranks one still in progress.
      if (!seen || (!seen.finished_at && log.finished_at)) logsByDay.set(dayId, log);
    }
  }

  for (const d of dayRows) {
    const template = d.workout_templates as { name?: string; workout_template_exercises?: { count: number }[] } | null;
    const log = logsByDay.get(d.id as string);
    const view: ProgramDayView = {
      id: d.id as string,
      week_number: Number(d.week_number),
      day_number: Number(d.day_number),
      label: (d.label as string | null) ?? null,
      block_label: (d.block_label as string | null) ?? null,
      rest_day_after: d.rest_day_after === true,
      template_id: (d.template_id as string | null) ?? null,
      template_name: template?.name ?? null,
      exercise_count: template?.workout_template_exercises?.[0]?.count ?? 0,
      status: !log ? 'not_started' : log.finished_at ? 'done' : 'in_progress',
      log_id: (log?.id as string | undefined) ?? null,
      log_date: (log?.date as string | undefined) ?? null,
    };
    const list = out.get(d.program_id as string) ?? [];
    list.push(view);
    out.set(d.program_id as string, list);
  }
  return out;
}

/** Before migration 240 fills started_on: the date of the earliest logged day. */
function earliestLog(days: ProgramDayView[]): string | null {
  const dates = days.map((d) => d.log_date).filter((d): d is string => !!d).sort();
  return dates[0] ?? null;
}

function toView(p: Row, days: ProgramDayView[]): ProgramView {
  return {
    id: p.id as string,
    name: p.name as string,
    description: (p.description as string | null) ?? null,
    source_note: (p.source_note as string | null) ?? null,
    source_label: (p.source_label as string | null | undefined) ?? null,
    source_url: (p.source_url as string | null | undefined) ?? null,
    progression_percent: Number(p.progression_percent ?? 10),
    ownership: ownershipOf(p.ownership) ?? null,
    started_on: (p.started_on as string | null | undefined) ?? earliestLog(days),
    paused_at: (p.paused_at as string | null | undefined) ?? null,
    paused_days: Number(p.paused_days ?? 0),
    days,
    next_day_id: days.find((d) => d.status !== 'done')?.id ?? null,
    done: days.filter((d) => d.status === 'done').length,
  };
}

export async function listPrograms(db: SupabaseClient, userId: string): Promise<Outcome<{ programs: ProgramView[]; ready: boolean }>> {
  const { data, error } = await db
    .from('workout_programs')
    // '*' so the source columns (migration 239) come along once they exist.
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  // Before migration 237 there are no programs to list.
  if (error) return { ok: true, value: { programs: [], ready: false } };
  const programs = (data ?? []) as Row[];
  const days = await programDays(db, userId, programs.map((p) => p.id as string));
  return { ok: true, value: { programs: programs.map((p) => toView(p, days.get(p.id as string) ?? [])), ready: true } };
}

export async function loadProgram(db: SupabaseClient, userId: string, programId: string): Promise<Outcome<ProgramView>> {
  if (!isUuid(programId)) return fail(404, 'That program was not found.');
  const { data, error } = await db
    .from('workout_programs')
    .select('*')
    .eq('id', programId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) return (await programsReady(db)) ? fail(500, 'Could not load the program') : fail(409, PROGRAMS_NOT_READY, 'programs_not_ready');
  if (!data) return fail(404, 'That program was not found.');
  const days = await programDays(db, userId, [programId]);
  return { ok: true, value: toView(data as Row, days.get(programId) ?? []) };
}

/** Deletes the program, its schedule and its templates. Logged workouts stay, unlinked. */
// ── Building a program ──────────────────────────────────────────────────────────────

/**
 * A copy of one of the user's templates (its exercises and blocks too) that
 * belongs to a program, so editing the original later does not change the
 * program (BAM's choice, plan 75). Returns the copy's id, or null.
 */
async function copyTemplateIntoProgram(db: SupabaseClient, userId: string, templateId: string, programId: string): Promise<string | null> {
  const { data: source } = await db
    .from('workout_templates')
    .select('*, workout_template_exercises(*)')
    .eq('id', templateId)
    .eq('user_id', userId)
    .maybeSingle();
  if (!source) return null;
  const t = source as Row;
  const { data: created, error } = await db
    .from('workout_templates')
    .insert({
      user_id: userId,
      name: t.name,
      description: t.description ?? null,
      category: t.category ?? null,
      category_id: t.category_id ?? null,
      estimated_duration_min: t.estimated_duration_min ?? null,
      purpose: Array.isArray(t.purpose) ? t.purpose : [],
      visibility: 'private',
      program_id: programId,
      ...(Array.isArray(t.blocks) ? { blocks: t.blocks } : {}),
      ...(t.source_url !== undefined ? { source_label: t.source_label ?? null, source_url: t.source_url ?? null } : {}),
    })
    .select('id')
    .maybeSingle();
  if (error || !created) return null;
  const copyId = (created as { id: string }).id;
  const rows = ((t.workout_template_exercises as Row[] | undefined) ?? []).map((row) => {
    const copy: Row = { ...row, template_id: copyId };
    delete copy.id;
    delete copy.created_at;
    return copy;
  });
  if (rows.length > 0) {
    const insertError = await insertChildRows(db, 'workout_template_exercises', rows);
    if (insertError) {
      await db.from('workout_templates').delete().eq('id', copyId).eq('user_id', userId);
      return null;
    }
  }
  return copyId;
}

export interface SavedProgram {
  id: string;
  /** Templates copied into the program this time. */
  copied: number;
  /** Days removed from the schedule. Workouts logged on them stay in history. */
  removed_days: number;
}

/**
 * Creates (no programId) or updates a program from the builder. Each day's
 * workout is a template that belongs to the program: a template chosen from
 * the user's library is copied in once, however many days use it. Days are
 * matched by week and day, so a day that was logged keeps its link to the log.
 * The program's own templates no longer on any day are removed.
 */
export async function saveProgram(db: SupabaseClient, userId: string, body: unknown, programId?: string): Promise<Outcome<SavedProgram>> {
  if (!(await programsReady(db))) return fail(409, PROGRAMS_NOT_READY, 'programs_not_ready');
  const parsed = parseProgramInput(body);
  if (!parsed.ok) return fail(400, parsed.errors.join(' '));
  const input = parsed.value;

  if (programId !== undefined) {
    if (!isUuid(programId)) return fail(404, 'That program was not found.');
    const { data, error } = await db.from('workout_programs').select('id').eq('id', programId).eq('user_id', userId).maybeSingle();
    if (error) return fail(500, 'Could not save the program');
    if (!data) return fail(404, 'That program was not found.');
  }

  // Every chosen workout must be one of the user's own templates.
  const chosen = [...new Set(input.days.map((d) => d.template_id))];
  if (!chosen.every(isUuid)) return fail(400, 'One of the chosen workouts was not found. Reload the page and choose it again.');
  const { data: found, error: findError } = await db
    .from('workout_templates')
    .select('id, program_id')
    .in('id', chosen)
    .eq('user_id', userId);
  if (findError) return fail(500, 'Could not save the program');
  const owner = new Map(((found ?? []) as { id: string; program_id: string | null }[]).map((t) => [t.id, t.program_id]));
  if (chosen.some((id) => !owner.has(id))) return fail(400, 'One of the chosen workouts was not found. Reload the page and choose it again.');

  // Where it comes from, with a link (migration 239); left alone when not sent.
  const source = await prepareSource(db, body);
  if (!source.ok) return fail(source.status, source.error, source.code);

  // Who it belongs to (migration 242): as sent, or "own" for a new program made here.
  const isNew = programId === undefined;
  const sentOwnership = body && typeof body === 'object' ? ownershipOf((body as Row).ownership) : undefined;
  const ownership = sentOwnership ?? (isNew ? 'own' : undefined);
  const ownershipColumn = ownership && (await sharingReady(db)) ? { ownership } : {};

  // The program itself.
  const fields = {
    name: input.name,
    description: input.description,
    progression_percent: input.progression_percent,
    ...source.columns,
    ...ownershipColumn,
  };
  let id = programId;
  if (isNew) {
    const { data, error } = await db.from('workout_programs').insert({ user_id: userId, ...fields }).select('id').maybeSingle();
    if (error || !data) return fail(500, 'Could not save the program');
    id = (data as { id: string }).id;
  } else {
    const { error } = await db.from('workout_programs').update({ ...fields, updated_at: new Date().toISOString() }).eq('id', id as string).eq('user_id', userId);
    if (error) return fail(500, 'Could not save the program');
  }
  const pid = id as string;
  const undo = async () => {
    if (isNew) await db.from('workout_programs').delete().eq('id', pid).eq('user_id', userId);
  };

  // Copy in each template that does not already belong to this program.
  const target = new Map<string, string>();
  let copied = 0;
  for (const templateId of chosen) {
    if (owner.get(templateId) === pid) {
      target.set(templateId, templateId);
      continue;
    }
    const copyId = await copyTemplateIntoProgram(db, userId, templateId, pid);
    if (!copyId) {
      await undo();
      return fail(500, 'A workout could not be copied into the program. Nothing was changed; try again.');
    }
    target.set(templateId, copyId);
    copied++;
  }

  // The schedule, matched by week and day.
  const { data: existingDays, error: daysError } = await db
    .from('workout_program_days')
    .select('id, week_number, day_number')
    .eq('program_id', pid);
  if (daysError) {
    await undo();
    return fail(500, 'Could not save the schedule');
  }
  const slot = (w: number, d: number) => `${w}-${d}`;
  const bySlot = new Map(((existingDays ?? []) as { id: string; week_number: number; day_number: number }[]).map((d) => [slot(d.week_number, d.day_number), d.id]));
  const inserts: Row[] = [];
  for (const day of input.days) {
    const values = {
      label: day.label,
      block_label: day.block_label,
      template_id: target.get(day.template_id) ?? null,
      rest_day_after: day.rest_day_after,
    };
    const existing = bySlot.get(slot(day.week, day.day));
    if (existing) {
      const { error } = await db.from('workout_program_days').update(values).eq('id', existing).eq('program_id', pid);
      if (error) return fail(500, 'Could not save the schedule');
      bySlot.delete(slot(day.week, day.day));
    } else {
      inserts.push({ program_id: pid, week_number: day.week, day_number: day.day, ...values });
    }
  }
  if (inserts.length > 0) {
    const { error } = await db.from('workout_program_days').insert(inserts);
    if (error) {
      await undo();
      return fail(500, 'Could not save the schedule');
    }
  }
  const removed = [...bySlot.values()];
  if (removed.length > 0) {
    const { error } = await db.from('workout_program_days').delete().in('id', removed).eq('program_id', pid);
    if (error) return fail(500, 'Could not save the schedule');
  }

  // The program's own templates that no day uses any more.
  const inUse = new Set(target.values());
  const { data: own } = await db.from('workout_templates').select('id').eq('program_id', pid).eq('user_id', userId);
  const unused = ((own ?? []) as { id: string }[]).map((t) => t.id).filter((tid) => !inUse.has(tid));
  if (unused.length > 0) await db.from('workout_templates').delete().in('id', unused).eq('user_id', userId);

  return { ok: true, value: { id: pid, copied, removed_days: removed.length } };
}

export async function deleteProgram(db: SupabaseClient, userId: string, programId: string): Promise<Outcome<{ deleted: true }>> {
  if (!isUuid(programId)) return fail(404, 'That program was not found.');
  const { data, error } = await db.from('workout_programs').delete().eq('id', programId).eq('user_id', userId).select('id');
  if (error) return fail(500, 'Could not delete the program');
  if (!data || data.length === 0) return fail(404, 'That program was not found.');
  return { ok: true, value: { deleted: true } };
}

/**
 * The program day a workout is started from, when it is the user's: its
 * template and label. Null when the id is not one of the user's days.
 */
export async function ownedProgramDay(
  db: SupabaseClient,
  userId: string,
  dayId: unknown,
): Promise<{ id: string; program_id: string; template_id: string | null; label: string | null; program_name: string; week_number: number; day_number: number } | null | 'failed'> {
  if (!isUuid(dayId)) return null;
  const { data, error } = await db
    .from('workout_program_days')
    .select('id, program_id, template_id, label, week_number, day_number, workout_programs!inner(user_id, name)')
    .eq('id', dayId)
    .eq('workout_programs.user_id', userId)
    .maybeSingle();
  if (error) return 'failed';
  if (!data) return null;
  const row = data as Row;
  const program = row.workout_programs as { name?: string } | null;
  return {
    id: row.id as string,
    program_id: row.program_id as string,
    template_id: (row.template_id as string | null) ?? null,
    label: (row.label as string | null) ?? null,
    program_name: program?.name ?? '',
    week_number: Number(row.week_number),
    day_number: Number(row.day_number),
  };
}
