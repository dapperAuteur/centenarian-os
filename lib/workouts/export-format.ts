// lib/workouts/export-format.ts
// A saved workout template as an entry of the import file (plan 75), so a
// template or a whole program can be exported, sent to someone and imported
// into their account. The exercise ids stay behind: the import links names to
// the receiver's own library.
//
// Pure: no database. Relative imports keep their ".ts" extension so this file
// loads under `node --test --experimental-strip-types`.

import { cleanBlocks, groupForDisplay, KIND_FIELDS, type WorkoutBlock } from './blocks.ts';

type Rec = Record<string, unknown>;

const EXERCISE_FIELDS = [
  'sets', 'reps_min', 'reps_max', 'rest_sec_min', 'rest_sec_max', 'weight_lbs',
  'warmup_sets_min', 'warmup_sets_max', 'rpe_early_min', 'rpe_early_max', 'rpe_last_min', 'rpe_last_max',
  'last_set_technique', 'notes', 'tempo', 'phase',
] as const;

const present = (v: unknown) => v !== null && v !== undefined && v !== '';

function numberish(v: unknown): unknown {
  // Postgres numeric columns arrive as strings.
  return typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : v;
}

/** One saved exercise row as an import exercise: only the fields it has. */
export function exerciseToImport(row: Rec): Rec {
  const out: Rec = { name: String(row.name ?? '').trim() };
  for (const field of EXERCISE_FIELDS) if (present(row[field])) out[field] = numberish(row[field]);
  // A single rep count or rest with no range.
  if (!present(row.reps_min) && !present(row.reps_max) && present(row.reps)) out.reps = numberish(row.reps);
  if (!present(row.rest_sec_min) && !present(row.rest_sec_max) && present(row.rest_sec)) out.rest_sec = numberish(row.rest_sec);
  if (row.is_timed === true) {
    out.is_timed = true;
    if (present(row.duration_sec)) out.duration_sec = numberish(row.duration_sec);
  }
  if (row.is_bodyweight === true) out.is_bodyweight = true;
  if (row.per_side === true) out.per_side = true;
  const subs = Array.isArray(row.substitutions) ? row.substitutions : [];
  const names = subs.map((s) => (s && typeof s === 'object' ? String((s as Rec).name ?? '') : String(s ?? ''))).filter((n) => n.trim());
  if (names.length > 0) out.substitutions = names;
  return out;
}

function blockToImport(block: WorkoutBlock, exercises: Rec[]): Rec {
  const out: Rec = { kind: block.kind };
  if (block.label) out.label = block.label;
  for (const field of KIND_FIELDS[block.kind]) if (block[field] != null) out[field] = block[field];
  if (block.notes) out.notes = block.notes;
  out.exercises = exercises;
  return out;
}

/** A template row with its workout_template_exercises, as an import file template. */
export function templateToImport(template: Rec, key: string): Rec {
  const blocks = cleanBlocks(template.blocks);
  const rows = ((Array.isArray(template.workout_template_exercises) ? template.workout_template_exercises : []) as Rec[])
    .slice()
    .sort((a, b) => Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0)) as (Rec & { block_key?: string | null })[];
  const entries = groupForDisplay(rows, blocks).map((item) =>
    item.type === 'single'
      ? exerciseToImport(item.exercise)
      : blockToImport(item.block, item.exercises.map((m) => exerciseToImport(m.exercise))),
  );
  const out: Rec = { key, name: String(template.name ?? key) };
  if (present(template.description)) out.description = template.description;
  if (Array.isArray(template.purpose) && template.purpose.length > 0) out.purpose = template.purpose;
  const source = sourceToImport(template);
  if (source) out.source = source;
  // Tags and collection (migration 241).
  if (Array.isArray(template.tags) && template.tags.length > 0) out.tags = template.tags;
  if (present(template.collection)) out.collection = template.collection;
  out.exercises = entries;
  return out;
}

/** A row's source link (migration 239) as the import file's "source", or null. */
export function sourceToImport(row: Rec): Rec | null {
  if (!present(row.source_label) && !present(row.source_url)) return null;
  const out: Rec = {};
  if (present(row.source_label)) out.label = row.source_label;
  if (present(row.source_url)) out.url = row.source_url;
  return out;
}

/** Names made unique ("Upper", "Upper (2)"), so a spreadsheet can tell the workouts apart. */
export function uniqueNames(names: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return names.map((name) => {
    const k = name.trim().toLowerCase();
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    return n === 1 ? name : `${name} (${n})`;
  });
}

/** A file name from a title: "12-week strength" → "12-week-strength". */
export function fileSlug(title: string): string {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'workouts';
}
