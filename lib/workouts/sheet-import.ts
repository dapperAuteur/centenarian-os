// lib/workouts/sheet-import.ts
// Workouts and programs written in a spreadsheet (plan 75): one row per
// exercise, saved as CSV from Excel or Google Sheets, or an .xlsx file. The
// rows become the same import file as a .json one (lib/workouts/import-format.ts),
// so the check, the preview and the import are the same. The reverse,
// importFileToSheetRows, writes a file back out as rows, for export.
//
// The rules, in words (also in the help article):
// - The first row names the columns. Only "workout" and "exercise" are needed.
// - Rows with the same workout name are one workout, its exercises in row order.
// - A workout on several program days lists its exercises once, on its first
//   day; on later days a row with just program, week, day and workout puts it
//   there again.
// - Rows with a program, week and day schedule that workout on that day.
//   Rows without them make workout templates outside any program.
// - Rows with the same block name in a workout are one block; its kind and
//   settings come from the first of its rows that gives them.
//
// Pure: no database, no browser. Relative imports keep their ".ts" extension
// so this file loads under `node --test --experimental-strip-types`.

import { IMPORT_FORMAT } from './import-format.ts';
import { KIND_LABELS, letterFor, type WorkoutBlock } from './blocks.ts';

/** The columns of the spreadsheet template, in order. */
export const SHEET_COLUMNS = [
  'program', 'week', 'day', 'day_label', 'phase', 'rest_day_after',
  'workout', 'workout_description', 'workout_source', 'workout_source_link', 'workout_collection', 'workout_tags',
  'block', 'block_kind', 'block_rounds', 'block_rest_between_exercises_sec', 'block_rest_between_rounds_sec',
  'block_work_sec', 'block_rest_sec', 'block_interval_sec', 'block_minutes',
  'exercise', 'sets', 'reps_min', 'reps_max', 'rest_sec_min', 'rest_sec_max', 'weight_lbs', 'seconds',
  'bodyweight', 'per_side', 'warmup_sets_min', 'warmup_sets_max',
  'rpe_early_min', 'rpe_early_max', 'rpe_last_min', 'rpe_last_max', 'last_set_technique',
  'substitutions', 'notes',
] as const;

type Column = (typeof SHEET_COLUMNS)[number];

/** Other names a header may use. */
const ALIASES: Record<string, Column> = {
  template: 'workout',
  workout_name: 'workout',
  exercise_name: 'exercise',
  reps: 'reps_max',
  rest_sec: 'rest_sec_min',
  rest: 'rest_sec_min',
  duration_sec: 'seconds',
  time_sec: 'seconds',
  weight: 'weight_lbs',
  is_bodyweight: 'bodyweight',
  kind: 'block_kind',
  rounds: 'block_rounds',
  description: 'workout_description',
  source: 'workout_source',
  source_link: 'workout_source_link',
  source_url: 'workout_source_link',
  collection: 'workout_collection',
  tags: 'workout_tags',
  label: 'day_label',
  block_label: 'phase',
};

type Cell = unknown;
type Rec = Record<string, unknown>;

const headerName = (cell: Cell): string =>
  String(cell ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_').replace(/[^a-z0-9_]/g, '');

function cellText(cell: Cell): string {
  if (cell == null) return '';
  if (cell instanceof Date) return Number.isNaN(cell.getTime()) ? '' : cell.toISOString().slice(0, 10);
  return String(cell).trim();
}

const YES = new Set(['yes', 'y', 'true', '1', 'x']);

export type SheetResult = { ok: true; file: Rec; rows: number } | { ok: false; errors: string[] };

interface SheetRow {
  line: number;
  get(column: Column): string;
}

/** Reads spreadsheet rows (the first row names the columns) into an import file. */
export function sheetToImportFile(rows: readonly (readonly Cell[])[]): SheetResult {
  const errors: string[] = [];
  const headerIndex = rows.findIndex((r) => r.some((c) => cellText(c) !== ''));
  if (headerIndex < 0) return { ok: false, errors: ['The spreadsheet is empty.'] };
  const header = rows[headerIndex].map(headerName);
  const columnAt = new Map<Column, number>();
  header.forEach((name, i) => {
    const column = ((SHEET_COLUMNS as readonly string[]).includes(name) ? name : ALIASES[name]) as Column | undefined;
    if (column && !columnAt.has(column)) columnAt.set(column, i);
  });
  if (!columnAt.has('workout') || !columnAt.has('exercise')) {
    return { ok: false, errors: ['The first row must name the columns, with at least "workout" and "exercise". Download the sample spreadsheet to see them all.'] };
  }

  const data: SheetRow[] = [];
  rows.slice(headerIndex + 1).forEach((r, i) => {
    if (!r.some((c) => cellText(c) !== '')) return;
    data.push({
      line: headerIndex + i + 2,
      get: (column) => {
        const at = columnAt.get(column);
        return at == null ? '' : cellText(r[at]);
      },
    });
  });
  if (data.length === 0) return { ok: false, errors: ['The spreadsheet has column names but no rows under them.'] };

  const num = (row: SheetRow, column: Column): number | string | undefined => {
    const t = row.get(column);
    if (t === '') return undefined;
    const n = Number(t.replace(/,/g, ''));
    return Number.isFinite(n) ? n : t; // a word where a number belongs is left for the file check to report
  };
  const yes = (row: SheetRow, column: Column) => YES.has(row.get(column).toLowerCase());

  // ── Workouts and where each is scheduled ─────────────────────────────────────────
  interface Workout {
    name: string;
    description: string | null;
    /** "From Speedway S1E7" and its link (migration 239). */
    sourceLabel: string | null;
    sourceUrl: string | null;
    /** Its collection and tags (migration 241), from its first row that has them. */
    collection: string | null;
    tags: string | null;
    /** Where its exercises were first listed: "program|week|day", or "" outside a program. */
    source: string | null;
    rows: SheetRow[];
    /** Exercise rows listed on other days, by place, to compare with the first listing. */
    elsewhere: Map<string, SheetRow[]>;
  }
  const workouts = new Map<string, Workout>();
  const order: string[] = [];
  interface Day { program: string; week: number; day: number; workout: string; label: string | null; phase: string | null; rest: boolean; line: number }
  const days = new Map<string, Day>();
  const programOrder: string[] = [];

  for (const row of data) {
    const workoutName = row.get('workout');
    if (!workoutName) {
      errors.push(`Row ${row.line}: the workout name is empty.`);
      continue;
    }
    const wkey = workoutName.toLowerCase();
    if (!workouts.has(wkey)) {
      workouts.set(wkey, { name: workoutName, description: null, sourceLabel: null, sourceUrl: null, collection: null, tags: null, source: null, rows: [], elsewhere: new Map() });
      order.push(wkey);
    }
    const workout = workouts.get(wkey) as Workout;
    if (!workout.description && row.get('workout_description')) workout.description = row.get('workout_description');
    if (!workout.sourceLabel && row.get('workout_source')) workout.sourceLabel = row.get('workout_source');
    if (!workout.sourceUrl && row.get('workout_source_link')) workout.sourceUrl = row.get('workout_source_link');
    if (!workout.collection && row.get('workout_collection')) workout.collection = row.get('workout_collection');
    if (!workout.tags && row.get('workout_tags')) workout.tags = row.get('workout_tags');

    const program = row.get('program');
    const weekText = row.get('week');
    const dayText = row.get('day');
    let place = '';
    if (program || weekText || dayText) {
      const week = Number(weekText);
      const day = Number(dayText);
      if (!program || !Number.isInteger(week) || !Number.isInteger(day) || week < 1 || day < 1) {
        errors.push(`Row ${row.line}: a scheduled row needs a program name, a week and a day (whole numbers from 1).`);
        continue;
      }
      place = `${program.toLowerCase()}|${week}|${day}`;
      if (!programOrder.some((p) => p.toLowerCase() === program.toLowerCase())) programOrder.push(program);
      const existing = days.get(place);
      if (existing && existing.workout !== wkey) {
        errors.push(`Row ${row.line}: ${program} week ${week} day ${day} already has the workout "${workouts.get(existing.workout)?.name}". One workout per day.`);
        continue;
      }
      if (!existing) {
        days.set(place, { program, week, day, workout: wkey, label: row.get('day_label') || null, phase: row.get('phase') || null, rest: yes(row, 'rest_day_after'), line: row.line });
      } else {
        existing.label ??= row.get('day_label') || null;
        existing.phase ??= row.get('phase') || null;
        existing.rest ||= yes(row, 'rest_day_after');
      }
    }

    if (!row.get('exercise')) {
      if (!place) errors.push(`Row ${row.line}: no exercise, and no program day to put "${workoutName}" on.`);
      continue;
    }
    if (workout.source == null) workout.source = place;
    if (workout.source === place) workout.rows.push(row);
    else workout.elsewhere.set(place, [...(workout.elsewhere.get(place) ?? []), row]);
  }

  // A workout listed again on another day must list the same exercises.
  const signature = (list: SheetRow[]) => list.map((r) => SHEET_COLUMNS.filter((c) => !['program', 'week', 'day', 'day_label', 'phase', 'rest_day_after', 'workout_description', 'workout_source', 'workout_source_link', 'workout_collection', 'workout_tags'].includes(c)).map((c) => r.get(c).toLowerCase()).join('\u0001')).join('\u0002');
  for (const workout of workouts.values()) {
    if (workout.rows.length === 0) {
      errors.push(`The workout "${workout.name}" has no exercises. List them on the first day it appears.`);
      continue;
    }
    const first = signature(workout.rows);
    for (const list of workout.elsewhere.values()) {
      if (signature(list) !== first) {
        errors.push(`Row ${list[0].line}: "${workout.name}" is listed with different exercises than on its first day. Give one of them another name.`);
      }
    }
  }
  if (errors.length > 0) return { ok: false, errors };

  // ── The import file ──────────────────────────────────────────────────────────────
  const exerciseOf = (row: SheetRow): Rec => {
    const seconds = num(row, 'seconds');
    const out: Rec = {
      name: row.get('exercise'),
      sets: num(row, 'sets'),
      reps_min: num(row, 'reps_min'),
      reps_max: num(row, 'reps_max'),
      rest_sec_min: num(row, 'rest_sec_min'),
      rest_sec_max: num(row, 'rest_sec_max'),
      weight_lbs: num(row, 'weight_lbs'),
      warmup_sets_min: num(row, 'warmup_sets_min'),
      warmup_sets_max: num(row, 'warmup_sets_max'),
      rpe_early_min: num(row, 'rpe_early_min'),
      rpe_early_max: num(row, 'rpe_early_max'),
      rpe_last_min: num(row, 'rpe_last_min'),
      rpe_last_max: num(row, 'rpe_last_max'),
      last_set_technique: row.get('last_set_technique') || undefined,
      substitutions: row.get('substitutions') ? row.get('substitutions').split(/[;|]/).map((s) => s.trim()).filter(Boolean) : undefined,
      notes: row.get('notes') || undefined,
      is_bodyweight: yes(row, 'bodyweight') || undefined,
      per_side: yes(row, 'per_side') || undefined,
      ...(seconds !== undefined ? { is_timed: true, duration_sec: seconds } : {}),
    };
    for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
    return out;
  };

  const templates = order.map((wkey) => {
    const workout = workouts.get(wkey) as Workout;
    const entries: Rec[] = [];
    const blocks = new Map<string, Rec>();
    for (const row of workout.rows) {
      const blockName = row.get('block');
      if (!blockName) {
        entries.push(exerciseOf(row));
        continue;
      }
      const bkey = blockName.toLowerCase();
      let block = blocks.get(bkey);
      if (!block) {
        block = { label: blockName, exercises: [] as Rec[] };
        blocks.set(bkey, block);
        entries.push(block);
      }
      // Settings from the first row of the block that gives each.
      const setting = (field: string, value: number | string | undefined) => {
        if (value !== undefined && block![field] === undefined) block![field] = value;
      };
      if (row.get('block_kind') && block.kind === undefined) block.kind = row.get('block_kind').toLowerCase();
      setting('rounds', num(row, 'block_rounds'));
      setting('rest_between_exercises_sec', num(row, 'block_rest_between_exercises_sec'));
      setting('rest_between_rounds_sec', num(row, 'block_rest_between_rounds_sec'));
      setting('work_sec', num(row, 'block_work_sec'));
      setting('rest_sec', num(row, 'block_rest_sec'));
      setting('interval_sec', num(row, 'block_interval_sec'));
      const minutes = num(row, 'block_minutes');
      setting('time_cap_sec', typeof minutes === 'number' ? Math.round(minutes * 60) : minutes);
      (block.exercises as Rec[]).push(exerciseOf(row));
    }
    const source = workout.sourceLabel || workout.sourceUrl
      ? { source: { ...(workout.sourceLabel ? { label: workout.sourceLabel } : {}), ...(workout.sourceUrl ? { url: workout.sourceUrl } : {}) } }
      : {};
    return {
      key: workout.name,
      name: workout.name,
      ...(workout.description ? { description: workout.description } : {}),
      ...source,
      ...(workout.collection ? { collection: workout.collection } : {}),
      ...(workout.tags ? { tags: workout.tags } : {}),
      exercises: entries,
    };
  });

  const programs = programOrder.map((program) => ({
    name: program,
    days: [...days.values()]
      .filter((d) => d.program.toLowerCase() === program.toLowerCase())
      .sort((a, b) => a.week - b.week || a.day - b.day)
      .map((d) => ({
        week: d.week,
        day: d.day,
        template: (workouts.get(d.workout) as Workout).name,
        ...(d.label ? { label: d.label } : {}),
        ...(d.phase ? { block: d.phase } : {}),
        ...(d.rest ? { rest_day_after: true } : {}),
      })),
  }));

  return { ok: true, file: { format: IMPORT_FORMAT, templates, ...(programs.length > 0 ? { programs } : {}) }, rows: data.length };
}

// ── Writing a file back out as rows ─────────────────────────────────────────────────

const str = (v: unknown): string => (v === null || v === undefined || v === false ? '' : v === true ? 'yes' : String(v));

/**
 * The rows of a spreadsheet (header first) for an import file: each workout's
 * exercises on its first program day (or with no day when no program uses it),
 * and a short row for each later day it is on. Reads back with sheetToImportFile.
 */
export function importFileToSheetRows(file: unknown): string[][] {
  const f = (file && typeof file === 'object' ? file : {}) as Rec;
  const templates = (Array.isArray(f.templates) ? f.templates : []) as Rec[];
  const programs = (Array.isArray(f.programs) ? f.programs : []) as Rec[];
  const out: string[][] = [[...SHEET_COLUMNS]];
  const row = (values: Partial<Record<Column, unknown>>) => out.push(SHEET_COLUMNS.map((c) => str(values[c])));

  const byKey = new Map(templates.map((t) => [String(t.key ?? t.name), t]));
  const written = new Set<string>();

  const exerciseRows = (t: Rec, place: Partial<Record<Column, unknown>>) => {
    const entries = (Array.isArray(t.exercises) ? t.exercises : []) as Rec[];
    let blockIndex = 0;
    let first = true;
    const one = (ex: Rec, block: Rec | null, blockName: string) => {
      row({
        ...place,
        ...(first ? {} : { day_label: '', phase: '', rest_day_after: '' }),
        workout: t.name,
        workout_description: first ? t.description : '',
        workout_source: first && t.source && typeof t.source === 'object' ? (t.source as Rec).label : '',
        workout_source_link: first && t.source && typeof t.source === 'object' ? (t.source as Rec).url : '',
        workout_collection: first ? (t.collection ?? f.collection) : '',
        workout_tags: first && Array.isArray(t.tags) ? t.tags.join(', ') : '',
        ...(block ? {
          block: blockName,
          block_kind: block.kind,
          block_rounds: block.rounds,
          block_rest_between_exercises_sec: block.rest_between_exercises_sec,
          block_rest_between_rounds_sec: block.rest_between_rounds_sec,
          block_work_sec: block.work_sec,
          block_rest_sec: block.rest_sec,
          block_interval_sec: block.interval_sec,
          block_minutes: typeof block.time_cap_sec === 'number' ? Math.round((block.time_cap_sec / 60) * 100) / 100 : '',
        } : {}),
        exercise: ex.name,
        sets: ex.sets,
        reps_min: ex.reps_min ?? ex.reps,
        reps_max: ex.reps_max ?? ex.reps,
        rest_sec_min: ex.rest_sec_min ?? ex.rest_sec,
        rest_sec_max: ex.rest_sec_max,
        weight_lbs: ex.weight_lbs,
        seconds: ex.is_timed ? ex.duration_sec : '',
        bodyweight: ex.is_bodyweight === true,
        per_side: ex.per_side === true,
        warmup_sets_min: ex.warmup_sets_min,
        warmup_sets_max: ex.warmup_sets_max,
        rpe_early_min: ex.rpe_early_min,
        rpe_early_max: ex.rpe_early_max,
        rpe_last_min: ex.rpe_last_min,
        rpe_last_max: ex.rpe_last_max,
        last_set_technique: ex.last_set_technique,
        substitutions: Array.isArray(ex.substitutions)
          ? ex.substitutions.map((s) => (s && typeof s === 'object' ? (s as Rec).name : s)).filter(Boolean).join('; ')
          : '',
        notes: ex.notes,
      });
      first = false;
    };
    for (const entry of entries) {
      if (Array.isArray(entry.exercises)) {
        const kind = typeof entry.kind === 'string' && entry.kind in KIND_LABELS ? (entry.kind as WorkoutBlock['kind']) : 'circuit';
        const name = (typeof entry.label === 'string' && entry.label) || `Block ${letterFor(blockIndex)} (${KIND_LABELS[kind]})`;
        blockIndex++;
        for (const ex of entry.exercises as Rec[]) one(ex, entry, name);
      } else {
        one(entry, null, '');
      }
    }
  };

  for (const program of programs) {
    const days = ((Array.isArray(program.days) ? program.days : []) as Rec[])
      .slice()
      .sort((a, b) => Number(a.week) - Number(b.week) || Number(a.day) - Number(b.day));
    for (const d of days) {
      const t = byKey.get(String(d.template));
      if (!t) continue;
      const place = { program: program.name, week: d.week, day: d.day, day_label: d.label, phase: d.block, rest_day_after: d.rest_day_after === true };
      const key = String(t.key ?? t.name);
      if (written.has(key)) row({ ...place, workout: t.name });
      else {
        written.add(key);
        exerciseRows(t, place);
      }
    }
  }
  for (const t of templates) {
    const key = String(t.key ?? t.name);
    if (!written.has(key)) {
      written.add(key);
      exerciseRows(t, {});
    }
  }
  return out;
}
