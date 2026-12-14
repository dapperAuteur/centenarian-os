// app/api/workouts/logs/import/route.ts
// POST: bulk import workout logs from parsed CSV rows
// Groups rows by (name + date) → one workout_log per group, with exercises as child rows.
//
// Duplicates (lib/fitness-import/workouts.ts): a workout already logged under
// the same name (any case) on the same day is skipped and reported as
// "already logged", so importing one file twice adds nothing. allowRepeats:
// true imports it anyway (a real second session). dryRun: true (or ?dryRun=1)
// only counts. Existing logs are read page by page, past the row cap.
//
// A file from the workout export imports as it is: its headers are renamed
// (lib/workouts/csv-sets.ts), and a "Set Detail" cell becomes per-set rows,
// with the exercise's one-line summary taken from those sets.
//
// Optional columns external_id and start_time (the Garmin export converter
// writes both) go into workout_logs.external_id and started_at. A workout whose
// external_id is already stored is skipped whatever its name (migration 224's
// unique key), so a Garmin workout imported by scripts/import-garmin-workouts.mjs
// or renamed in Garmin is not added again.

import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createClient as createServiceClient } from '@supabase/supabase-js';
import { MAX_IMPORT_ROWS, validateDate } from '@/lib/csv/helpers';
import { FitnessImportError } from '@/lib/fitness-import/db';
import {
  cleanExternalId,
  cleanStartTime,
  describeWorkoutCounts,
  loadLoggedWorkouts,
  splitLoggedWorkouts,
  splitStoredExternalIds,
} from '@/lib/fitness-import/workouts';
import { chunk } from '@/lib/fitness-import/db';
import { decodeSetDetail, normalizeWorkoutCsvRow, type CsvSet } from '@/lib/workouts/csv-sets';
import { rollupSets } from '@/lib/workouts/prescription';
import { NOT_READY_MESSAGE, perSetReady } from '@/lib/workouts/session-server';

// Workouts are saved one at a time (each with its exercises and sets), so a
// large file needs more than the default function time.
export const maxDuration = 300;

function getDb() {
  return createServiceClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
  );
}

interface ParsedExercise {
  name: string;
  video_url: string | null;
  sets_completed: number | null;
  reps_completed: number | null;
  weight_lbs: number | null;
  duration_sec: number | null;
  rest_sec: number | null;
  rpe: number | null;
  tempo: string | null;
  percent_of_max: number | null;
  distance_miles: number | null;
  hold_sec: number | null;
  phase: string | null;
  side: string | null;
  feeling: number | null;
  is_circuit: boolean;
  is_negative: boolean;
  is_isometric: boolean;
  to_failure: boolean;
  is_superset: boolean;
  superset_group: number | null;
  is_balance: boolean;
  is_unilateral: boolean;
  notes: string | null;
  /** From the "Set Detail" cell; empty when the row has none. */
  sets: CsvSet[];
}

interface ParsedRow {
  name: string;
  date: string;
  duration_min: number | null;
  purpose: string[];
  overall_feeling: number | null;
  notes: string | null;
  warmup_notes: string | null;
  cooldown_notes: string | null;
  external_id: string | null;
  started_at: string | null;
  exercise: ParsedExercise | null;
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const body = await request.json();
  const rows = body.rows;
  const dryRunParam = request.nextUrl.searchParams.get('dryRun');
  const dryRun = body.dryRun === true || dryRunParam === '1' || dryRunParam === 'true';
  const allowRepeats = body.allowRepeats === true;

  if (!Array.isArray(rows) || rows.length === 0) {
    return NextResponse.json({ error: 'No rows provided' }, { status: 400 });
  }
  if (rows.length > MAX_IMPORT_ROWS) {
    return NextResponse.json({ error: `Maximum ${MAX_IMPORT_ROWS} rows per import` }, { status: 400 });
  }

  const db = getDb();

  // Parse and validate rows
  const parsed: ParsedRow[] = [];
  const errors: string[] = [];
  let skipped = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = normalizeWorkoutCsvRow(rows[i] ?? {});

    // Validate required: name
    const name = row.name?.trim();
    if (!name) {
      errors.push(`Row ${i + 1}: missing name`);
      skipped++;
      continue;
    }

    // Validate required: date
    if (!row.date || !validateDate(row.date)) {
      errors.push(`Row ${i + 1}: invalid or missing date`);
      skipped++;
      continue;
    }

    const durationMin = row.duration_min ? parseFloat(row.duration_min) : null;
    const exerciseName = row.exercise_name?.trim();
    const parseBool = (v: string | undefined) => v === 'true' || v === '1' || v === 'yes';
    const parseNum = (v: string | undefined) => v ? parseFloat(v) : null;
    const parseInt10 = (v: string | undefined) => v ? parseInt(v, 10) : null;

    let exercise: ParsedExercise | null = null;
    if (exerciseName) {
      const detail = decodeSetDetail(row.set_detail);
      if (detail.error) {
        errors.push(`Row ${i + 1}: the set detail was not read (${detail.error}) "${exerciseName}" is imported as one line.`);
      }
      exercise = {
        name: exerciseName,
        video_url: row.video_url?.trim() || null,
        sets_completed: parseInt10(row.sets_completed),
        reps_completed: parseInt10(row.reps_completed),
        weight_lbs: parseNum(row.weight_lbs),
        duration_sec: parseInt10(row.duration_sec),
        rest_sec: parseInt10(row.rest_sec),
        rpe: parseInt10(row.rpe),
        tempo: row.tempo?.trim() || null,
        percent_of_max: parseNum(row.percent_of_max),
        distance_miles: parseNum(row.distance_miles),
        hold_sec: parseInt10(row.hold_sec),
        phase: row.phase?.trim() || null,
        side: row.side?.trim() || null,
        feeling: parseInt10(row.feeling),
        is_circuit: parseBool(row.is_circuit),
        is_negative: parseBool(row.is_negative),
        is_isometric: parseBool(row.is_isometric),
        to_failure: parseBool(row.to_failure),
        is_superset: parseBool(row.is_superset),
        superset_group: parseInt10(row.superset_group),
        is_balance: parseBool(row.is_balance),
        is_unilateral: parseBool(row.is_unilateral),
        notes: row.notes?.trim() || null,
        sets: detail.sets,
      };
    }

    const purpose = row.purpose ? row.purpose.split(';').map((s: string) => s.trim()).filter(Boolean) : [];
    const overallFeeling = parseInt10(row.overall_feeling);
    const externalId = cleanExternalId(row.external_id);
    if (row.external_id?.trim() && !externalId) errors.push(`Row ${i + 1}: external_id is too long and was left out`);
    const startedAt = cleanStartTime(row.start_time);
    if (row.start_time?.trim() && !startedAt) {
      errors.push(`Row ${i + 1}: start_time was not read (use a time with a zone, like 2026-01-05T14:30:00Z) and was left out`);
    }

    parsed.push({
      name,
      date: row.date,
      duration_min: durationMin && !isNaN(durationMin) ? durationMin : null,
      purpose,
      overall_feeling: overallFeeling && !isNaN(overallFeeling) ? overallFeeling : null,
      // The workout's own notes: their own column, or the Notes column on a row with no exercise.
      notes: row.workout_notes?.trim() || (!exerciseName ? (row.notes?.trim() || null) : null),
      warmup_notes: row.warmup_notes?.trim() || null,
      cooldown_notes: row.cooldown_notes?.trim() || null,
      external_id: externalId,
      started_at: startedAt,
      exercise,
    });
  }

  if (parsed.length === 0) {
    return NextResponse.json({ error: 'No valid rows', details: errors.slice(0, 10) }, { status: 400 });
  }

  // Group rows by (name + date) → one workout_log per group
  const groupKey = (name: string, date: string) => `${name.toLowerCase()}::${date}`;
  const groups = new Map<string, {
    name: string;
    date: string;
    duration_min: number | null;
    purpose: string[];
    overall_feeling: number | null;
    notes: string | null;
    warmup_notes: string | null;
    cooldown_notes: string | null;
    external_id: string | null;
    started_at: string | null;
    exercises: ParsedExercise[];
  }>();

  for (const p of parsed) {
    const key = groupKey(p.name, p.date);
    const existing = groups.get(key);

    if (existing) {
      if (!existing.duration_min && p.duration_min) existing.duration_min = p.duration_min;
      if (!existing.notes && p.notes) existing.notes = p.notes;
      if (!existing.warmup_notes && p.warmup_notes) existing.warmup_notes = p.warmup_notes;
      if (!existing.cooldown_notes && p.cooldown_notes) existing.cooldown_notes = p.cooldown_notes;
      if (p.purpose.length > 0 && existing.purpose.length === 0) existing.purpose = p.purpose;
      if (!existing.overall_feeling && p.overall_feeling) existing.overall_feeling = p.overall_feeling;
      if (!existing.external_id && p.external_id) existing.external_id = p.external_id;
      if (!existing.started_at && p.started_at) existing.started_at = p.started_at;
      if (p.exercise) existing.exercises.push(p.exercise);
    } else {
      groups.set(key, {
        name: p.name,
        date: p.date,
        duration_min: p.duration_min,
        purpose: p.purpose,
        overall_feeling: p.overall_feeling,
        notes: p.notes,
        warmup_notes: p.warmup_notes,
        cooldown_notes: p.cooldown_notes,
        external_id: p.external_id,
        started_at: p.started_at,
        exercises: p.exercise ? [p.exercise] : [],
      });
    }
  }

  // Workouts already logged under the same name that day are skipped (unless allowRepeats).
  const dates = [...groups.values()].map((g) => g.date).sort();
  let existingLogs: Awaited<ReturnType<typeof loadLoggedWorkouts>>;
  try {
    existingLogs = await loadLoggedWorkouts(db, user.id, dates[0], dates[dates.length - 1]);
  } catch (error) {
    if (error instanceof FitnessImportError) {
      return NextResponse.json({ error: error.message, code: error.code }, { status: error.status });
    }
    throw error;
  }
  // A workout whose external_id is already stored is skipped first, even with allowRepeats.
  const fileIds = [...new Set([...groups.values()].map((g) => g.external_id).filter((v): v is string => !!v))];
  const storedIds = new Set<string>();
  for (const ids of chunk(fileIds, 100)) {
    const { data, error } = await db.from('workout_logs').select('external_id').eq('user_id', user.id).in('external_id', ids);
    if (error) {
      return NextResponse.json({ error: `Could not read the workouts already imported: ${error.message}` }, { status: 500 });
    }
    for (const r of (data ?? []) as Array<{ external_id: string | null }>) if (r.external_id) storedIds.add(r.external_id);
  }
  const { fresh, stored } = splitStoredExternalIds([...groups.values()], storedIds);
  const split = splitLoggedWorkouts(fresh, existingLogs, allowRepeats);
  const toInsert = split.toInsert;
  const alreadyLogged = [...stored, ...split.alreadyLogged];
  const repeats = new Set(split.alreadyLogged);
  const counts = { inserted: 0, already_logged: alreadyLogged.length, imported_anyway: 0, invalid: skipped };

  if (dryRun) {
    for (const group of toInsert) {
      if (repeats.has(group)) counts.imported_anyway += 1;
      else counts.inserted += 1;
    }
    return NextResponse.json({
      dryRun: true,
      ...counts,
      imported: 0,
      skipped,
      message: `${describeWorkoutCounts(counts, true)}.`,
      already_logged_workouts: alreadyLogged.slice(0, 50).map((g) => ({ name: g.name, date: g.date })),
      errors: errors.length > 0 ? errors.slice(0, 10) : undefined,
    });
  }

  // Build exercise name → id/video_url map for linking and enrichment
  const { data: userExercises } = await db
    .from('exercises')
    .select('id, name, video_url')
    .eq('user_id', user.id)
    .eq('is_active', true);

  const exerciseMap = new Map(
    (userExercises || []).map((e: { id: string; name: string; video_url: string | null }) => [
      e.name.toLowerCase(),
      { id: e.id, video_url: e.video_url },
    ]),
  );

  // Enrich exercises: fill in missing video_url on library entries
  for (const group of toInsert) {
    for (const ex of group.exercises) {
      if (!ex.video_url) continue;
      const match = exerciseMap.get(ex.name.toLowerCase());
      if (match && !match.video_url) {
        await db.from('exercises').update({ video_url: ex.video_url }).eq('id', match.id);
        match.video_url = ex.video_url;
      }
    }
  }

  // Per-set rows need the table from migration 235. Without it the workouts
  // still import, as one line per exercise, and the result says so.
  const hasSetDetail = toInsert.some((group) => group.exercises.some((ex) => ex.sets.length > 0));
  const keepSets = hasSetDetail && (await perSetReady(db));
  if (hasSetDetail && !keepSets) {
    errors.unshift(`The per-set detail in this file was left out. ${NOT_READY_MESSAGE}`);
  }
  let setsImported = 0;

  // Insert workout_logs and their exercises
  let imported = 0;

  for (const group of toInsert) {
    const { data: log, error: logErr } = await db
      .from('workout_logs')
      .insert({
        user_id: user.id,
        name: group.name,
        date: group.date,
        duration_min: group.duration_min,
        notes: group.notes,
        warmup_notes: group.warmup_notes,
        cooldown_notes: group.cooldown_notes,
        purpose: group.purpose.length > 0 ? group.purpose : [],
        overall_feeling: group.overall_feeling,
        // Named only when the file has them, so a file without these columns imports as before.
        ...(group.external_id ? { external_id: group.external_id } : {}),
        ...(group.started_at ? { started_at: group.started_at } : {}),
      })
      .select('id')
      .single();

    if (logErr?.code === '23505' && group.external_id) {
      // Stored since the check above (two imports at once): already there, not an error.
      counts.already_logged += 1;
      continue;
    }
    if (logErr || !log) {
      errors.push(`Failed to insert workout "${group.name}" on ${group.date}: ${logErr?.message}`);
      continue;
    }

    // Insert exercises
    if (group.exercises.length > 0) {
      const exerciseRows = group.exercises.map((ex, i) => {
        // With sets, the one-line summary comes from them, so the two agree.
        const rollup = keepSets && ex.sets.length > 0 ? rollupSets(ex.sets) : null;
        const fromSets = rollup != null && rollup.sets_completed != null;
        const working = ex.sets.filter((s) => s.kind === 'working').length;
        return {
          log_id: log.id,
          name: ex.name,
          exercise_id: exerciseMap.get(ex.name.toLowerCase())?.id || null,
          sets_completed: fromSets ? rollup.sets_completed : ex.sets_completed,
          reps_completed: fromSets ? rollup.reps_completed : ex.reps_completed,
          weight_lbs: fromSets ? rollup.weight_lbs : ex.weight_lbs,
          // The column exists only after migration 235, so it is named only then.
          ...(keepSets ? { sets_planned: working > 0 ? working : null } : {}),
          duration_sec: ex.duration_sec,
          rest_sec: ex.rest_sec ?? 60,
          sort_order: i,
          notes: ex.notes,
          rpe: ex.rpe,
          tempo: ex.tempo,
          percent_of_max: ex.percent_of_max,
          distance_miles: ex.distance_miles,
          hold_sec: ex.hold_sec,
          phase: ex.phase,
          side: ex.side,
          feeling: ex.feeling,
          is_circuit: ex.is_circuit,
          is_negative: ex.is_negative,
          is_isometric: ex.is_isometric,
          to_failure: ex.to_failure,
          is_superset: ex.is_superset,
          superset_group: ex.superset_group,
          is_balance: ex.is_balance,
          is_unilateral: ex.is_unilateral,
        };
      });

      const { data: insertedRows, error: exErr } = await db
        .from('workout_log_exercises')
        .insert(exerciseRows)
        .select('id, sort_order');

      if (exErr) {
        errors.push(`Exercises for "${group.name}" on ${group.date}: ${exErr.message}`);
      } else if (keepSets) {
        const idAt = new Map((insertedRows ?? []).map((r: { id: string; sort_order: number }) => [r.sort_order, r.id]));
        const setRows = group.exercises.flatMap((ex, i) => {
          const rowId = idAt.get(i);
          if (!rowId) return [];
          return ex.sets.map((s) => ({
            log_exercise_id: rowId,
            user_id: user.id,
            kind: s.kind,
            set_number: s.set_number,
            weight: s.weight,
            weight_unit: s.weight_unit,
            reps: s.reps,
            duration_sec: s.duration_sec,
            rpe: s.rpe,
            extra_reps: s.extra_reps,
          }));
        });
        if (setRows.length > 0) {
          const { error: setErr } = await db.from('workout_log_sets').insert(setRows);
          if (setErr) errors.push(`Sets for "${group.name}" on ${group.date} were not saved: ${setErr.message}`);
          else setsImported += setRows.length;
        }
      }
    }

    imported++;
    if (repeats.has(group)) counts.imported_anyway += 1;
    else counts.inserted += 1;
  }

  return NextResponse.json({
    dryRun: false,
    ...counts,
    imported,
    skipped,
    sets_imported: setsImported,
    errors: errors.length > 0 ? errors.slice(0, 10) : undefined,
    message: `${describeWorkoutCounts(counts, false)}.${setsImported > 0 ? ` ${setsImported} ${setsImported === 1 ? 'set was' : 'sets were'} imported with them.` : ''}`,
  });
}
