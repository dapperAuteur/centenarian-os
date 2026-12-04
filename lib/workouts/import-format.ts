// lib/workouts/import-format.ts
// The workout import file: templates, and programs that schedule them by week
// and day. A file loads into one account only, so a program bought or written
// for one person never has to live in the app's code or seed data.
//
//   {
//     "format": "centenarianos-workouts/1",
//     "templates": [
//       { "key": "upper-a", "name": "Upper A", "description": "...",
//         "exercises": [
//           { "name": "Incline Dumbbell Press", "sets": 3, "reps_min": 8, "reps_max": 10,
//             "rest_sec_min": 120, "rest_sec_max": 180, "warmup_sets_min": 1, "warmup_sets_max": 2,
//             "rpe_early_min": 8, "rpe_early_max": 9, "rpe_last_min": 10, "rpe_last_max": 10,
//             "last_set_technique": "failure", "substitutions": ["Incline Machine Press"],
//             "notes": "Pause at the bottom" },
//           { "kind": "circuit", "label": "Finisher", "rounds": 3,
//             "rest_between_exercises_sec": 30, "rest_between_rounds_sec": 120,
//             "exercises": [ { "name": "Push-up", "reps": 12 }, { "name": "Plank", "is_timed": true, "duration_sec": 45 } ] }
//         ] } ],
//     "programs": [
//       { "name": "My 12-week program", "description": "...",
//         "source": { "label": "From my coach's 12-week plan", "url": "https://..." },
//         "days": [ { "week": 1, "day": 1, "label": "Upper", "block": "Foundation",
//                     "template": "upper-a", "rest_day_after": false } ] } ]
//   }
//
// A template or program can carry "source": { "label", "url" } (plan 76,
// migration 239): where it comes from, with an https link to learn more.
//
// A template can carry "tags" (a list, or "a, b") and a "collection" name
// (plan 76, migration 241). A "collection" at the top of the file is the
// collection of every template that does not name its own, so a file of CES
// routines arrives already grouped.
//
// An entry of a template's "exercises" that has its own "exercises" list is a
// block (plan 75): kind is straight, superset, circuit, intervals, emom or
// amrap, with that kind's settings (lib/workouts/blocks.ts). Its exercises are
// done together; the block decides their sets where it has rounds.
//
// Pure: no database. Relative imports keep their ".ts" extension so this file
// loads under `node --test --experimental-strip-types`.

import { isLastSetTechnique } from './prescription.ts';
import { BLOCK_KINDS, applyBlockSets, cleanBlock, isBlockKind, type WorkoutBlock } from './blocks.ts';
import { cleanSource, type SourceColumns } from './source-link.ts';
import { cleanCollection, cleanTags } from './library-groups.ts';

export const IMPORT_FORMAT = 'centenarianos-workouts/1';
export const IMPORT_LIMITS = { templates: 300, exercisesPerTemplate: 40, programs: 10, daysPerProgram: 400, substitutions: 4 } as const;

export interface ImportExercise {
  name: string;
  sets: number | null;
  reps: number | null;
  reps_min: number | null;
  reps_max: number | null;
  rest_sec: number | null;
  rest_sec_min: number | null;
  rest_sec_max: number | null;
  warmup_sets_min: number | null;
  warmup_sets_max: number | null;
  rpe_early_min: number | null;
  rpe_early_max: number | null;
  rpe_last_min: number | null;
  rpe_last_max: number | null;
  last_set_technique: string | null;
  substitutions: string[];
  notes: string | null;
  weight_lbs: number | null;
  duration_sec: number | null;
  is_timed: boolean;
  is_bodyweight: boolean;
  per_side: boolean;
  /** Part of a circuit or superset (plan 74 will give these rounds of their own). */
  is_circuit: boolean;
  is_superset: boolean;
  superset_group: number | null;
  tempo: string | null;
  phase: 'warmup' | 'working' | 'cooldown' | null;
  /** The block it belongs to, a key of the template's blocks, or null. */
  block_key: string | null;
}

export interface ImportTemplate {
  key: string;
  name: string;
  description: string | null;
  purpose: string[];
  exercises: ImportExercise[];
  /** Supersets, circuits, intervals, EMOM and AMRAP (plan 75). Empty when the template has none. */
  blocks: WorkoutBlock[];
  /** Where it comes from, with a link (migration 239). Null when the file gives none. */
  source: SourceColumns | null;
  /** The template's own tags and collection (migration 241). */
  tags: string[];
  collection: string | null;
}

export interface ImportProgramDay {
  week: number;
  day: number;
  label: string | null;
  block: string | null;
  template: string;
  rest_day_after: boolean;
}

export interface ImportProgram {
  name: string;
  description: string | null;
  source_note: string | null;
  progression_percent: number | null;
  days: ImportProgramDay[];
  source: SourceColumns | null;
}

/** A template's or program's "source", or null. A bad link is listed as a problem. */
function parseSource(raw: Record<string, unknown>, where: string, errors: string[]): SourceColumns | null {
  if (raw.source === undefined && raw.source_label === undefined && raw.source_url === undefined) return null;
  const cleaned = cleanSource(raw);
  if (!cleaned.ok) {
    errors.push(`${where}: ${cleaned.error}`);
    return null;
  }
  const value = cleaned.value;
  return value && (value.source_label || value.source_url) ? value : null;
}

export interface ParsedImport {
  templates: ImportTemplate[];
  programs: ImportProgram[];
  /** Template key to the index of the program it belongs to (the first that schedules it). */
  templateProgram: Map<string, number>;
  /** Every exercise and substitution name in the file, deduplicated without regard to case. */
  exerciseNames: string[];
}

export type ImportParse = { ok: true; value: ParsedImport } | { ok: false; errors: string[] };

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => !!v && typeof v === 'object' && !Array.isArray(v);

const text = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, max) : null;
};

/** A number in range, or null when absent. NaN marks a value that is present but wrong. */
function num(v: unknown, min: number, max: number, whole = true): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = typeof v === 'string' ? Number(v.trim()) : typeof v === 'number' ? v : NaN;
  if (!Number.isFinite(n) || n < min || n > max) return NaN;
  return whole ? Math.round(n) : Math.round(n * 10) / 10;
}

const PHASES = new Set(['warmup', 'working', 'cooldown']);

function parseExercise(raw: unknown, where: string, errors: string[]): ImportExercise | null {
  if (!isRec(raw)) {
    errors.push(`${where}: an exercise must be an object with a name.`);
    return null;
  }
  const name = text(raw.name, 120);
  if (!name) {
    errors.push(`${where}: an exercise has no name.`);
    return null;
  }
  const at = `${where}, ${name}`;
  const field = (key: string, min: number, max: number, whole = true) => {
    const n = num(raw[key], min, max, whole);
    if (Number.isNaN(n)) {
      errors.push(`${at}: ${key} must be a number from ${min} to ${max}.`);
      return null;
    }
    return n;
  };
  const technique = text(raw.last_set_technique, 40);
  if (technique && !isLastSetTechnique(technique)) {
    errors.push(`${at}: last_set_technique "${technique}" is not one of failure, failure_partials, myo_reps, static_stretch, drop_set, rest_pause.`);
  }
  const subs = Array.isArray(raw.substitutions) ? raw.substitutions : [];
  const substitutions = [...new Map(
    subs
      .map((s) => text(isRec(s) ? s.name : s, 120))
      .filter((s): s is string => !!s && s.toLowerCase() !== name.toLowerCase())
      .map((s) => [s.toLowerCase(), s]),
  ).values()].slice(0, IMPORT_LIMITS.substitutions);
  const phase = text(raw.phase, 20);

  const ex: ImportExercise = {
    name,
    sets: field('sets', 0, 30),
    reps: field('reps', 0, 1000),
    reps_min: field('reps_min', 0, 1000),
    reps_max: field('reps_max', 0, 1000),
    rest_sec: field('rest_sec', 0, 3600),
    rest_sec_min: field('rest_sec_min', 0, 3600),
    rest_sec_max: field('rest_sec_max', 0, 3600),
    warmup_sets_min: field('warmup_sets_min', 0, 10),
    warmup_sets_max: field('warmup_sets_max', 0, 10),
    rpe_early_min: field('rpe_early_min', 1, 10, false),
    rpe_early_max: field('rpe_early_max', 1, 10, false),
    rpe_last_min: field('rpe_last_min', 1, 10, false),
    rpe_last_max: field('rpe_last_max', 1, 10, false),
    last_set_technique: technique && isLastSetTechnique(technique) ? technique : null,
    substitutions,
    notes: text(raw.notes, 2000),
    weight_lbs: field('weight_lbs', 0, 2000, false),
    duration_sec: field('duration_sec', 0, 36000),
    is_timed: raw.is_timed === true,
    is_bodyweight: raw.is_bodyweight === true,
    per_side: raw.per_side === true,
    is_circuit: raw.is_circuit === true,
    is_superset: raw.is_superset === true,
    superset_group: field('superset_group', 1, 50),
    tempo: text(raw.tempo, 20),
    phase: phase && PHASES.has(phase) ? (phase as ImportExercise['phase']) : null,
    block_key: null,
  };
  for (const [low, high] of [['reps_min', 'reps_max'], ['rest_sec_min', 'rest_sec_max'], ['warmup_sets_min', 'warmup_sets_max'], ['rpe_early_min', 'rpe_early_max'], ['rpe_last_min', 'rpe_last_max']] as const) {
    const a = ex[low];
    const b = ex[high];
    if (a != null && b != null && a > b) errors.push(`${at}: ${low} (${a}) is more than ${high} (${b}).`);
  }
  // One number given for a range: it is both ends, and the single fields
  // (read by the one-line Log form) are filled from the range.
  if (ex.reps == null) ex.reps = ex.reps_max ?? ex.reps_min;
  if (ex.rest_sec == null) ex.rest_sec = ex.rest_sec_min ?? ex.rest_sec_max;
  if (ex.is_timed && ex.duration_sec == null) errors.push(`${at}: a timed exercise needs duration_sec.`);
  return ex;
}

/** Reads and checks an import file. Every problem is listed, so one pass fixes the file. */
export function parseWorkoutImport(input: unknown): ImportParse {
  const errors: string[] = [];
  if (!isRec(input)) return { ok: false, errors: ['The file is not a JSON object.'] };
  if (input.format !== IMPORT_FORMAT) {
    errors.push(`The file's "format" must be "${IMPORT_FORMAT}".`);
  }
  const rawTemplates = Array.isArray(input.templates) ? input.templates : [];
  const rawPrograms = Array.isArray(input.programs) ? input.programs : [];
  if (rawTemplates.length === 0) errors.push('The file has no templates.');
  if (rawTemplates.length > IMPORT_LIMITS.templates) errors.push(`At most ${IMPORT_LIMITS.templates} templates per file.`);
  if (rawPrograms.length > IMPORT_LIMITS.programs) errors.push(`At most ${IMPORT_LIMITS.programs} programs per file.`);

  const templates: ImportTemplate[] = [];
  const keys = new Set<string>();
  const fileCollection = cleanCollection(input.collection);
  rawTemplates.slice(0, IMPORT_LIMITS.templates).forEach((raw, i) => {
    const where = `Template ${i + 1}`;
    if (!isRec(raw)) {
      errors.push(`${where} is not an object.`);
      return;
    }
    const name = text(raw.name, 200);
    const key = text(raw.key, 100) ?? name;
    if (!name || !key) {
      errors.push(`${where} has no name.`);
      return;
    }
    if (keys.has(key)) errors.push(`${where} (${name}): the key "${key}" is used twice.`);
    keys.add(key);
    const rawEntries = Array.isArray(raw.exercises) ? raw.exercises : [];
    // An entry with its own "exercises" list is a block; the rest are exercises.
    const blocks: WorkoutBlock[] = [];
    const parsed: ImportExercise[] = [];
    rawEntries.forEach((entry, j) => {
      if (isRec(entry) && Array.isArray(entry.exercises)) {
        const blockWhere = `${where} (${name}), block ${blocks.length + 1}`;
        if (entry.kind !== undefined && !isBlockKind(entry.kind)) {
          errors.push(`${blockWhere}: kind "${String(entry.kind)}" is not one of ${BLOCK_KINDS.join(', ')}.`);
        }
        const block = cleanBlock({ ...entry, key: `b${blocks.length + 1}` });
        if (!block) return;
        if (entry.exercises.length === 0) errors.push(`${blockWhere} has no exercises.`);
        blocks.push(block);
        entry.exercises.forEach((e, k) => {
          const ex = parseExercise(e, `${blockWhere}, exercise ${k + 1}`, errors);
          if (ex) parsed.push({ ...ex, block_key: block.key });
        });
        return;
      }
      const ex = parseExercise(entry, `${where} (${name}), exercise ${j + 1}`, errors);
      if (ex) parsed.push(ex);
    });
    if (rawEntries.length === 0) errors.push(`${where} (${name}) has no exercises.`);
    if (parsed.length > IMPORT_LIMITS.exercisesPerTemplate) {
      errors.push(`${where} (${name}): at most ${IMPORT_LIMITS.exercisesPerTemplate} exercises.`);
    }
    // A block with rounds decides its exercises' sets.
    const exercises = applyBlockSets(parsed.slice(0, IMPORT_LIMITS.exercisesPerTemplate), blocks);
    const purpose = Array.isArray(raw.purpose)
      ? raw.purpose.map((p) => text(p, 40)).filter((p): p is string => !!p).slice(0, 10)
      : [];
    const source = parseSource(raw, `${where} (${name})`, errors);
    const tags = cleanTags(raw.tags);
    const collection = raw.collection !== undefined ? cleanCollection(raw.collection) : fileCollection;
    templates.push({ key, name, description: text(raw.description, 2000), purpose, exercises, blocks, source, tags, collection });
  });

  const programs: ImportProgram[] = [];
  const templateProgram = new Map<string, number>();
  rawPrograms.slice(0, IMPORT_LIMITS.programs).forEach((raw, i) => {
    const where = `Program ${i + 1}`;
    if (!isRec(raw)) {
      errors.push(`${where} is not an object.`);
      return;
    }
    const name = text(raw.name, 200);
    if (!name) {
      errors.push(`${where} has no name.`);
      return;
    }
    const rawDays = Array.isArray(raw.days) ? raw.days : [];
    if (rawDays.length === 0) errors.push(`${where} (${name}) has no days.`);
    if (rawDays.length > IMPORT_LIMITS.daysPerProgram) errors.push(`${where} (${name}): at most ${IMPORT_LIMITS.daysPerProgram} days.`);
    const slots = new Set<string>();
    const days: ImportProgramDay[] = [];
    rawDays.slice(0, IMPORT_LIMITS.daysPerProgram).forEach((d, j) => {
      const at = `${where} (${name}), day ${j + 1}`;
      if (!isRec(d)) {
        errors.push(`${at} is not an object.`);
        return;
      }
      const week = num(d.week, 1, 104);
      const day = num(d.day, 1, 14);
      const template = text(d.template, 100);
      if (week == null || Number.isNaN(week)) errors.push(`${at}: week must be a number from 1 to 104.`);
      if (day == null || Number.isNaN(day)) errors.push(`${at}: day must be a number from 1 to 14.`);
      if (!template || !keys.has(template)) errors.push(`${at}: template "${template ?? ''}" is not a template key in this file.`);
      if (week == null || day == null || Number.isNaN(week) || Number.isNaN(day) || !template) return;
      const slot = `${week}:${day}`;
      if (slots.has(slot)) errors.push(`${at}: week ${week} day ${day} is listed twice.`);
      slots.add(slot);
      if (!templateProgram.has(template)) templateProgram.set(template, programs.length);
      days.push({ week, day, label: text(d.label, 200), block: text(d.block, 100), template, rest_day_after: d.rest_day_after === true });
    });
    const percent = num(raw.progression_percent, 0.5, 50, false);
    if (Number.isNaN(percent)) errors.push(`${where} (${name}): progression_percent must be from 0.5 to 50.`);
    days.sort((a, b) => a.week - b.week || a.day - b.day);
    programs.push({
      name,
      description: text(raw.description, 4000),
      source_note: text(raw.source_note, 500),
      progression_percent: Number.isNaN(percent) ? null : percent,
      days,
      source: parseSource(raw, `${where} (${name})`, errors),
    });
  });

  if (errors.length > 0) return { ok: false, errors };
  const names = new Map<string, string>();
  for (const t of templates) {
    for (const e of t.exercises) {
      for (const n of [e.name, ...e.substitutions]) if (!names.has(n.toLowerCase())) names.set(n.toLowerCase(), n);
    }
  }
  return { ok: true, value: { templates, programs, templateProgram, exerciseNames: [...names.values()] } };
}
