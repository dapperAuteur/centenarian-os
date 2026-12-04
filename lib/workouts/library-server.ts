// lib/workouts/library-server.ts
// Tags, favorites and collections on workout templates (migration 241), and the
// groups each template belongs to, for the Workouts page's search, filters and
// Group by (plan 76, part 1).
//
// Before migration 241 the columns do not exist: a save without them works as
// it always did, and one that sets them is refused with a message naming the
// migration. The groups the app works out still show; tags, favorites and
// collections wait for the migration.

import type { SupabaseClient } from '@supabase/supabase-js';
import { cleanCollection, cleanTags, templateGroups, type Group, type GroupExercise } from './library-groups';

export const LIBRARY_NOT_READY =
  'Tags, favorites and collections are not switched on yet: their database update (migration 241) has not been applied. Save without them, or try again once it is applied.';

/** True once migration 241 is applied. */
export async function libraryReady(db: SupabaseClient): Promise<boolean> {
  const { error } = await db.from('workout_templates').select('collection').limit(1);
  return !error;
}

export interface LibraryColumns {
  tags: string[];
  is_favorite: boolean;
  collection: string | null;
}

export type PreparedLibrary =
  | { ok: true; columns: Partial<LibraryColumns> }
  | { ok: false; status: 409; error: string; code: 'library_not_ready' };

/** The library columns a save sends ({} when it sends none). */
export function libraryColumnsOf(body: Record<string, unknown>): Partial<LibraryColumns> {
  const out: Partial<LibraryColumns> = {};
  if ('tags' in body) out.tags = cleanTags(body.tags);
  if ('is_favorite' in body) out.is_favorite = body.is_favorite === true;
  if ('collection' in body) out.collection = cleanCollection(body.collection);
  return out;
}

const isEmpty = (c: Partial<LibraryColumns>) =>
  (c.tags === undefined || c.tags.length === 0) && !c.is_favorite && (c.collection === undefined || c.collection === null);

/** The library columns to write, or a 409 before migration 241 when the save sets any. */
export async function prepareLibrary(db: SupabaseClient, body: Record<string, unknown>): Promise<PreparedLibrary> {
  const columns = libraryColumnsOf(body);
  if (Object.keys(columns).length === 0) return { ok: true, columns: {} };
  if (await libraryReady(db)) return { ok: true, columns };
  // Clearing what cannot exist yet is not an error.
  return isEmpty(columns) ? { ok: true, columns: {} } : { ok: false, status: 409, error: LIBRARY_NOT_READY, code: 'library_not_ready' };
}

/** The columns a copy of `original` carries: its tags and collection, never the favorite mark. */
export function libraryColumnsForCopy(original: Record<string, unknown>): Partial<LibraryColumns> {
  if (!('collection' in original) && !('tags' in original)) return {};
  return { tags: cleanTags(original.tags), collection: cleanCollection(original.collection) };
}

export interface TemplateLibraryInfo {
  id: string;
  groups: Group[];
  last_used: string | null;
  exercise_names: string[];
}

export interface LibraryInfo {
  /** Migration 241 applied: tags, favorites and collections can be saved. */
  ready: boolean;
  templates: TemplateLibraryInfo[];
  collections: string[];
  tags: string[];
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

async function byIds(db: SupabaseClient, table: string, columns: string, ids: string[]): Promise<Map<string, Row>> {
  const out = new Map<string, Row>();
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += 200) {
    const { data } = await db.from(table).select(columns).in('id', unique.slice(i, i + 200));
    for (const row of (data ?? []) as unknown as Row[]) out.set(String(row.id), row);
  }
  return out;
}

/** Every template of the user's with its groups, when it was last done, and its exercise names (for search). */
export async function loadLibraryInfo(db: SupabaseClient, userId: string): Promise<LibraryInfo> {
  const [ready, templatesRes, logsRes] = await Promise.all([
    libraryReady(db),
    db.from('workout_templates').select('*, workout_template_exercises(*)').eq('user_id', userId).limit(2000),
    db.from('workout_logs').select('template_id, date').eq('user_id', userId).not('template_id', 'is', null).order('date', { ascending: false }).limit(20000),
  ]);
  const templates = (templatesRes.data ?? []) as Row[];

  const lastUsed = new Map<string, string>();
  for (const log of (logsRes.data ?? []) as Row[]) {
    const id = str(log.template_id);
    const date = str(log.date);
    if (id && date && !lastUsed.has(id)) lastUsed.set(id, date);
  }

  const rowsOf = (t: Row) => (Array.isArray(t.workout_template_exercises) ? (t.workout_template_exercises as Row[]) : []);
  const allRows = templates.flatMap(rowsOf);
  const exerciseIds = allRows.map((r) => str(r.exercise_id)).filter((v): v is string => !!v);
  const equipmentIds = allRows.map((r) => str(r.equipment_id)).filter((v): v is string => !!v);
  const workoutCategoryIds = templates.map((t) => str(t.category_id)).filter((v): v is string => !!v);

  const [exercises, equipment, workoutCategories] = await Promise.all([
    byIds(db, 'exercises', 'id, category_id, primary_muscles, equipment_needed', exerciseIds),
    byIds(db, 'equipment', 'id, name', equipmentIds),
    byIds(db, 'workout_categories', 'id, name', workoutCategoryIds),
  ]);
  const exerciseCategories = await byIds(
    db, 'exercise_categories', 'id, name',
    [...exercises.values()].map((e) => str(e.category_id)).filter((v): v is string => !!v),
  );

  const collections = new Set<string>();
  const tags = new Map<string, string>();
  const out: TemplateLibraryInfo[] = templates.map((t) => {
    const rows = rowsOf(t);
    const groupExercises: GroupExercise[] = rows.map((r) => {
      const linked = exercises.get(str(r.exercise_id) ?? '');
      const category = linked ? exerciseCategories.get(str(linked.category_id) ?? '') : undefined;
      return {
        name: str(r.name) ?? '',
        is_bodyweight: r.is_bodyweight === true,
        is_timed: r.is_timed === true,
        phase: str(r.phase),
        sets: num(r.sets),
        duration_sec: num(r.duration_sec),
        rest_sec: num(r.rest_sec),
        rest_sec_min: num(r.rest_sec_min),
        block_key: str(r.block_key),
        category_name: category ? str(category.name) : null,
        primary_muscles: linked && Array.isArray(linked.primary_muscles) ? (linked.primary_muscles as string[]) : null,
        equipment_needed: linked ? str(linked.equipment_needed) : null,
        equipment_name: str(equipment.get(str(r.equipment_id) ?? '')?.name),
      };
    });
    const templateTags = cleanTags(t.tags);
    const collection = cleanCollection(t.collection);
    // Templates inside a program are listed with their program, not in the library's collections.
    if (!t.program_id) {
      if (collection) collections.add(collection);
      for (const tag of templateTags) if (!tags.has(tag.toLowerCase())) tags.set(tag.toLowerCase(), tag);
    }
    return {
      id: String(t.id),
      groups: templateGroups({
        name: str(t.name) ?? '',
        description: str(t.description),
        category_name: str(workoutCategories.get(str(t.category_id) ?? '')?.name) ?? str(t.category),
        purpose: Array.isArray(t.purpose) ? (t.purpose as string[]) : null,
        source_label: str(t.source_label),
        collection,
        tags: templateTags,
        estimated_duration_min: num(t.estimated_duration_min),
        blocks: t.blocks,
        exercises: groupExercises,
      }),
      last_used: lastUsed.get(String(t.id)) ?? null,
      exercise_names: groupExercises.map((e) => e.name).filter(Boolean),
    };
  });

  return {
    ready,
    templates: out,
    collections: [...collections].sort((a, b) => a.localeCompare(b)),
    tags: [...tags.values()].sort((a, b) => a.localeCompare(b)),
  };
}
