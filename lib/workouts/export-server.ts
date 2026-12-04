// lib/workouts/export-server.ts
// Export a workout template, a whole program, or a collection of templates
// (plan 76) as an import file (plan 75).
// GET /api/workouts/export calls this; the page saves it as .json, or as a
// spreadsheet (.csv) through lib/workouts/sheet-import.ts.

import type { SupabaseClient } from '@supabase/supabase-js';
import { isUuid } from '@/lib/auth/ownership';
import { IMPORT_FORMAT } from './import-format';
import { fileSlug, sourceToImport, templateToImport, uniqueNames } from './export-format';
import type { Outcome } from './session-server';
import { cleanCollection } from './library-groups';
import { libraryReady } from './library-server';

type Row = Record<string, unknown>;

const fail = <T>(status: 400 | 404 | 500, error: string): Outcome<T> => ({ ok: false, status, error });

export interface ExportedFile {
  file: Row;
  /** Without an extension: "12-week-strength". */
  filename: string;
}

export async function exportWorkouts(
  db: SupabaseClient,
  userId: string,
  target: { template?: string | null; program?: string | null; collection?: string | null },
): Promise<Outcome<ExportedFile>> {
  if (target.template) {
    if (!isUuid(target.template)) return fail(404, 'That workout was not found.');
    const { data, error } = await db
      .from('workout_templates')
      .select('*, workout_template_exercises(*)')
      .eq('id', target.template)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) return fail(500, 'Could not export the workout');
    if (!data) return fail(404, 'That workout was not found.');
    const t = data as Row;
    return {
      ok: true,
      value: { file: { format: IMPORT_FORMAT, templates: [templateToImport(t, String(t.name))] }, filename: fileSlug(String(t.name)) },
    };
  }

  if (target.program) {
    if (!isUuid(target.program)) return fail(404, 'That program was not found.');
    const { data: program, error } = await db
      .from('workout_programs')
      // '*' so the source columns (migration 239) come along once they exist.
      .select('*')
      .eq('id', target.program)
      .eq('user_id', userId)
      .maybeSingle();
    if (error) return fail(500, 'Could not export the program');
    if (!program) return fail(404, 'That program was not found.');
    const p = program as Row;
    const { data: dayRows, error: daysError } = await db
      .from('workout_program_days')
      .select('week_number, day_number, label, block_label, rest_day_after, template_id')
      .eq('program_id', p.id as string)
      .order('week_number', { ascending: true })
      .order('day_number', { ascending: true });
    if (daysError) return fail(500, 'Could not export the program');
    const days = ((dayRows ?? []) as Row[]).filter((d) => isUuid(d.template_id));
    const ids = [...new Set(days.map((d) => d.template_id as string))];
    const { data: templateRows, error: tError } = ids.length
      ? await db.from('workout_templates').select('*, workout_template_exercises(*)').in('id', ids).eq('user_id', userId)
      : { data: [], error: null };
    if (tError) return fail(500, 'Could not export the program');
    const templates = ((templateRows ?? []) as Row[]).sort((a, b) => ids.indexOf(a.id as string) - ids.indexOf(b.id as string));
    const names = uniqueNames(templates.map((t) => String(t.name ?? 'Workout')));
    const keyOf = new Map(templates.map((t, i) => [t.id as string, names[i]]));
    const file: Row = {
      format: IMPORT_FORMAT,
      templates: templates.map((t, i) => templateToImport({ ...t, name: names[i] }, names[i])),
      programs: [{
        name: p.name,
        ...(p.description ? { description: p.description } : {}),
        ...(p.source_note ? { source_note: p.source_note } : {}),
        ...(sourceToImport(p) ? { source: sourceToImport(p) } : {}),
        progression_percent: Number(p.progression_percent ?? 10),
        days: days
          .filter((d) => keyOf.has(d.template_id as string))
          .map((d) => ({
            week: d.week_number,
            day: d.day_number,
            template: keyOf.get(d.template_id as string),
            ...(d.label ? { label: d.label } : {}),
            ...(d.block_label ? { block: d.block_label } : {}),
            ...(d.rest_day_after ? { rest_day_after: true } : {}),
          })),
      }],
    };
    return { ok: true, value: { file, filename: fileSlug(String(p.name)) } };
  }

  if (target.collection) {
    // Every template in the collection (migration 241), outside programs, in one file.
    const name = cleanCollection(target.collection);
    if (!name) return fail(404, 'That collection was not found.');
    if (!(await libraryReady(db))) return fail(404, 'That collection was not found.');
    const { data, error } = await db
      .from('workout_templates')
      .select('*, workout_template_exercises(*)')
      .eq('user_id', userId)
      .eq('collection', name)
      .is('program_id', null)
      .order('name', { ascending: true });
    if (error) return fail(500, 'Could not export the collection');
    const rows = (data ?? []) as Row[];
    if (rows.length === 0) return fail(404, 'That collection was not found.');
    const names = uniqueNames(rows.map((t) => String(t.name ?? 'Workout')));
    const templates = rows.map((t, i) => {
      // The file's own "collection" names it once for every template.
      const out = templateToImport({ ...t, name: names[i] }, names[i]);
      delete out.collection;
      return out;
    });
    return { ok: true, value: { file: { format: IMPORT_FORMAT, collection: name, templates }, filename: fileSlug(name) } };
  }

  return fail(400, 'Say what to export: ?template=<id>, ?program=<id> or ?collection=<name>.');
}
